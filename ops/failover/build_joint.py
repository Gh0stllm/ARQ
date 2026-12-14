"""Prepare a joint handoff for a new --fresh --instant disposable build only."""
from pathlib import Path
import hashlib, json, os, re, shutil, subprocess, sys
from build_fleet import edit

HERE = Path(__file__).resolve().parent
LIVE = '72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'


def prepare(d):
    net = d / 'net'
    plan = json.loads((net / 'plan.json').read_text())
    chain = bytes.fromhex(plan['chain'])
    if (not __debug__ or len(chain) != 32 or plan['chain'] == LIVE or not plan.get('instant')
            or not plan.get('fresh') or plan['voting_threshold'] != 8 or plan.get('joint')):
        raise ValueError('new disposable instant trial required')
    keys = [(net/f'public/vote-{i}').read_bytes() for i in range(12)]
    pairs = [(net/f'cat{i}/key.pub').read_bytes() for i in range(12)]
    assert len(set(keys)) == len(set(pairs)) == 12
    for path, group in [('bridge/burn-verifier/src/voting-roster.bin', keys),
                        ('bin/arq-local-validator/src/mainnet/category5-roster.bin', pairs)]:
        live = (HERE.parents[1]/path).read_bytes()
        assert all(k not in live for k in group)
    def pins(n):
        data = b''.join(k + bytes([1]) + bytes(7) for k in keys[:n])
        return (hashlib.sha3_256(b'ARQ_COMMITTEE_V1'+data).hexdigest(),
                hashlib.sha3_256(b'ARQ_CAT5_ROSTER_V1'+chain+b''.join(pairs[:n])).hexdigest())
    prev, new = pins(4), pins(12)
    assert new[1] == plan['roster']
    src = d/'bin/arq-local-validator/src'
    path = src/'handoff.rs'
    hashes = re.findall('"([0-9a-f]{64})"',path.read_text().split('const ENTRY')[0])
    assert len(hashes)==5 and hashes[0]==LIVE and not set(hashes)&set(prev+new)
    # This synthetic ledger starts after three account registrations.
    edit(path,list(zip(hashes,(plan['chain'],*prev,*new)))+
         [('(4..9_007_199_254_740_991)','(3..9_007_199_254_740_991)')])
    edit(d/'crates/consensus/src/certificates/signer.rs',[('first > 4 &&','first > 3 &&')])
    edit(src/'main.rs',[('category5::required(ledger.chain(), ledger.height()), "stale candidate scope"',
                        'category5::required(ledger.chain(), h), "stale candidate scope"')])
    edit(d/'bin/arq-cat5/src/lib.rs',[('statement.height > 4','statement.height >= 4')])
    (src/'bin').mkdir(exist_ok=True)
    fixture=src/'bin/fixture-transition.rs'
    shutil.copyfile(HERE/'fixture_transition.rs',fixture)
    edit(fixture, [('2, 4, 5, 6,','2, 3, 4, 5, 6,'),
                   ('releases.extend(records.pop().unwrap());',
                    'if i < 3 { releases.extend(records.pop().unwrap()); }')])
    # Verify the joint bundle at every signer entry. Exercise the original
    # sealed directory. Check the full history again after the fault run.
    edit(src/'quorum.rs',[
        ('let vote=if h==4 {\n                authority.local_vote(me,&statement)?\n            } else {','let vote={'),
        ('let mut journal = Journal::open(&dir.join("signer"), chain, &k.policy())?;', '''
        let start=Store::read_snapshot(&root.join("genesis"))?;
        let mut epoch=arq_local_validator::handoff::verified_successor(
            &root.join("genesis/transition.bin"),chain,start.height(),start.root())?;
        let mut journal=epoch.signer(&dir.join("signer"),me as u8,&k)?;
        epoch.fixture_tip(&store.load()?,h,committee.id())?;
        '''),
        ('let epoch = arq_local_validator::handoff::fixture_epoch(chain,h-1,parent,voters.clone(),category5::KEYS)?;', '')])
    contents=path.read_text().split('// Only linked into a disposable 12-seat trial')[0]
    path.write_text(contents+'''
impl Successor {
    pub fn fixture_tip(&mut self, local:&arq_state::Ledger, h:u64, set:Id)->Result<()> {
        ensure!(self.chain==local.chain() && self.committee==set && self.height==3 &&
            local.height()+1==h && (4..=24).contains(&h),"bad test tip");
        self.height=local.height();
        self.root=local.root();
        Ok(())
    }
}
''')
    (net/'genesis/checkpoint').mkdir()
    shutil.copyfile(net/'val-0/db/snapshot',net/'genesis/checkpoint/snapshot')
    edit(fixture,[('root.join("genesis")','root.join("genesis/checkpoint")')])
    edit(src/'quorum.rs',[('root.join("genesis")','root.join("genesis/checkpoint")')])
    edit(src/'main.rs',[('let mut ledger=Store::read_snapshot(&root.join("genesis"))?;',
                        'let mut ledger=Store::read_snapshot(&root.join("genesis/checkpoint"))?;')])
    env=dict(os.environ,CARGO_TARGET_DIR=str(d/'target'),
             CARGO_TARGET_X86_64_UNKNOWN_LINUX_MUSL_LINKER='rust-lld')
    for flags in [[],['--target','x86_64-unknown-linux-musl']]:
        subprocess.run(['cargo','build','--release','--locked','--offline','-p',
                        'arq-local-validator',*flags],cwd=d,env=env,check=True)
    subprocess.run([d/'target/release/fixture-transition'],cwd=d,check=True)
    for i in range(12):
        p = net/f'val-{i}/signer'
        p.rename(net/f'val-{i}/bootstrap')
        (net/f'fixture-retired/{i}').rename(p)
    plan.update(joint=True,committee=new[0])
    (net/'plan.json').write_text(json.dumps(plan))


if __name__=='__main__':
    os.umask(0o077)
    prepare(Path(sys.argv[1]).resolve())
