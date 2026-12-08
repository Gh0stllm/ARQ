"""Create or check an encrypted macOS vault for the five ARQ genesis receiving wallets."""
import argparse
from contextlib import contextmanager
from getpass import getpass
import hashlib
import json
import os
from pathlib import Path
import re
import subprocess
import sys
import tempfile

WALLET = Path(__file__).resolve().parents[1] / 'target/release/arq-wallet'
ROLES = ('treasury', 'validator-1-operating', 'validator-2-operating',
         'validator-3-operating', 'validator-4-operating')


def disk(args, password=None):
    subprocess.run(['/usr/bin/hdiutil', *args], check=True, stdout=subprocess.DEVNULL,
                   input=None if password is None else password.encode() + b'\0')


@contextmanager
def mounted(image, password, readonly):
    mount = Path(tempfile.mkdtemp(prefix='arq-vault-'))
    try:
        opts = ['-readonly'] if readonly else []
        disk(['attach', '-stdinpass', '-nobrowse', '-owners', 'on', *opts,
              '-mountpoint', str(mount), str(image)], password)
        try:
            yield mount
        finally:
            disk(['detach', str(mount)])
    finally:
        # Never recursively remove a mount, even if macOS refuses to detach it.
        mount.rmdir()


def addresses(image, password, create=False):
    result = {}
    with mounted(image, password, readonly=not create) as mount:
        for role in ROLES:
            key = mount / (role + '.arqkey')
            if create:
                # Treasury requires both algorithms; operating wallets use ML-DSA-65.
                scheme = 'both' if role == 'treasury' else 'ml'
                subprocess.run([WALLET, 'keygen', scheme, key], check=True, stdout=subprocess.DEVNULL)
                subprocess.run([WALLET, 'export-policy', key, mount / (role+'.policy')], check=True)
            address = subprocess.check_output([WALLET, 'address', key], text=True).strip()
            policy = (mount / (role+'.policy')).read_bytes()
            expected_tag = 3 if role == 'treasury' else 1
            if policy[:1] != bytes([expected_tag]) or not re.fullmatch('[0-9a-f]{64}', address):
                raise ValueError('Invalid wallet for '+role)
            if hashlib.sha3_256(b'ARQ_ACCOUNT_V1' + policy).hexdigest() != address:
                raise ValueError('Public policy disagrees with spending key for '+role)
            result[role] = address
    if len(set(result.values())) != len(ROLES):
        raise ValueError('Repeated wallet address')
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('action', choices=['create','verify-backup'])
    parser.add_argument('image', type=Path)
    parser.add_argument('public_addresses', type=Path)
    args = parser.parse_args()
    os.umask(0o077)
    if not sys.stdin.isatty() or not WALLET.is_file():
        parser.error('Run interactively on the Mac with the built arq-wallet binary.')
    image = args.image.expanduser().absolute()
    public = args.public_addresses.expanduser().absolute()
    if args.action == 'verify-backup':
        expected = json.loads(public.read_text())
        if addresses(image, getpass('Backup vault password: ')) != expected:
            raise ValueError('Backup wallets differ from the public address list')
        print('All five spending keys in the backup match the public address list.')
        return
    if image.exists() or public.exists() or image==public or image.suffix != '.dmg':
        parser.error('Choose a new .dmg path and a separate new public address file.')
    if not image.parent.is_dir() or not public.parent.is_dir():
        parser.error('Both output folders must already exist.')
    password = getpass('New vault password (at least 16 characters): ')
    if len(password)<16 or '\0' in password or password!=getpass('Confirm vault password: '):
        parser.error('Passwords must match and contain at least 16 characters.')
    disk(['create','-size','32m','-fs','HFS+','-volname','ARQ Wallets','-encryption','AES-256',
          '-stdinpass',str(image)],password)
    result = addresses(image,password,create=True)
    if addresses(image,password) != result:
        raise ValueError('Reopened vault differs from the original addresses')
    with public.open('x') as out:
        json.dump(result,out,indent=2)
        out.write('\n')
    print('Vault closed. Five verified public addresses saved to',public)
    print('Copy the closed .dmg to a separate offline device and run verify-backup on that copy.')


if __name__=='__main__':
    main()
