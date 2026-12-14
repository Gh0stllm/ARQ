"""Prepare verified paths outside block production. No keys, RPC or signing."""
import json
from pathlib import Path
import os
import shutil
import struct
from model_archive import IMAGES, FIRST, WIDTH, decode

CACHE = Path('/opt/arq-models-v1')
CONFIG = Path('/opt/arq-wa-80520')
ENABLE = CONFIG/'upload'


def build():
    from manifest import tree, proof
    for name, size, sha, root in IMAGES:
        levels = tree(CACHE/(name+'.gguf'), sha, size)
        if levels[-1][0].hex() != root:
            raise ValueError('wrong image tree')
        dest = CONFIG/(name+'.paths')
        temp = dest.with_suffix('.next')
        with temp.open('wb') as output:
            for index in range(len(levels[0])):
                output.write(proof(levels, index))
            output.flush()
            os.fsync(output.fileno())
        temp.chmod(0o644)
        temp.replace(dest)


def attach(header, state, payments):
    height = int(state['height'])+1
    if (height < FIRST or state.get('active') != 'false' or state.get('updated') != '11'
        or not ENABLE.is_file() or shutil.disk_usage('/var/lib').free < 64*1024**3):
        return None
    # Root-owned cumulative limits allow a single part canary. Missing means stop.
    policy = json.loads(ENABLE.read_bytes())
    if not isinstance(policy, dict) or set(policy) != {'gemma','phi'}:
        return None
    for model, (name, size, _, _) in enumerate(IMAGES):
        index = int(state[name+'_parts'])
        parts = (size+WIDTH-1)//WIDTH
        if type(policy[name]) is not int or not 0 <= index < policy[name] <= parts:
            continue
        length = 32*(parts-1).bit_length()
        with (CONFIG/(name+'.paths')).open('rb') as paths:
            paths.seek(index*length)
            proof = paths.read(length)
        with (CACHE/(name+'.gguf')).open('rb') as image:
            image.seek(index*WIDTH)
            data = image.read(WIDTH)
        body = (header+struct.pack('<BBH',6,model,index)+data+proof+
                struct.pack('<I',len(payments))+payments)
        if decode(body,height)[0] != payments:
            raise ValueError('payment mismatch')
        return body, None
    return None


if __name__ == '__main__':
    build()
