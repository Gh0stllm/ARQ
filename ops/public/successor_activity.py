"""Queue scheduled local payments under the existing admission lock.

The clock and finality belong to the distributed scheduler. Missing work
leaves an idle slot. Only the original service account has an activity key.
"""
from pathlib import Path
import json,os,time,subprocess,shutil
import tempfile
import fleet
from coordination import CHAIN,digest,require
from dispatch import enqueue,once
from proof_archive import profile,successor_record


def queue_batch(data,tx,attachments,prepared):
    parent=fleet.status(0)
    h=int(parent['height'])+1
    body=bytes(data)
    require(profile(h)[:2]==(12,8) and parent['chain']==CHAIN.hex()
            and digest(body).hex()==tx and body.startswith(
                (b'ARQ_TRANSFER_BATCH_V1',b'ARQ_QWEN_PAY_1',b'ARQ_QWEN_STEP_2')))
    state=fleet.STATE
    rd=state/'rounds'/str(h)
    if attachments:
        rd.mkdir(mode=0o700,exist_ok=True)
        once(rd/'candidate.tx',body)
        once(rd/'qwen.json',json.dumps(attachments).encode())
    if prepared is None:
        require(not body.startswith(b'ARQ_QWEN_STEP_2'))
        with tempfile.NamedTemporaryFile(dir=state) as candidate:
            candidate.write(body)
            candidate.flush()
            prepared=fleet.fields(fleet.run("arq-local-validator","preview-batch",
                                            fleet.db(0),candidate.name))
    elif not (body.startswith(b'ARQ_QWEN_STEP_2') and body[55:87].hex()==parent['root']):
        raise ValueError('stale execution preview')
    receipt=dict(prepared,chain=parent['chain'])
    enqueue(state/'bodies',parent,h,body,receipt,fleet.check_bridge)
    until=time.monotonic()+12
    while time.monotonic()<until:
        try:
            committed,row,_,_=successor_record(state,h,parent['chain'])
        except FileNotFoundError:
            time.sleep(.04)
            continue
        require(committed==body and all(row[k]==receipt[k] for k in
                    ('tx','chain','height','root','gas','success','output')))
        once(state/'receipts'/tx,json.dumps(row,sort_keys=True).encode())
        if attachments:
            once(rd/'receipt.json',json.dumps(row).encode())
        return
    raise RuntimeError('no certified local receipt')


def batch_window(height,age,pending,observed):
    """Wait outside the submission lock for the signed parent, then yield to payments."""
    if age < .09:
        return 'wait'
    if age >= 1.25:
        return 'skip'
    if pending and observed != height and age < .90:
        return 'wait'
    return 'submit'


def schedule(height,age):
    pending=(Path('/var/lib/arq-qwen-sponsor/pending').is_file()
             or Path('/opt/arq-wa-80520/upload').is_file())
    observed=None
    if pending:
        try:
            observed=json.loads(Path('/run/arq-qwen-guard/health.json').read_bytes())['height']
        except (OSError,ValueError,KeyError,TypeError):
            pass
    # This is only a scheduling hint. The producer independently verifies
    # the complete guard result, state root, freshness and four previews.
    return batch_window(height,age,pending,observed)


def run(key):
    # The activity producer uses this transport exclusively in this process.
    fleet.propose=queue_batch
    last=-1
    while True:
        try:
            with (fleet.STATE/'val-0/db/snapshot').open('rb') as f:
                header=f.read(55)
            require(len(header)==55 and header[:47]==b'ARQ_LOCAL_DB_V1'+CHAIN)
            h=int.from_bytes(header[47:],'little')
            if (h>last and profile(h)[0]==12 and
                    shutil.disk_usage(fleet.STATE).free>10*1024**3):
                stamp=(fleet.STATE/'val-0/receipts'/str(h)).stat().st_mtime
                age=time.time()-stamp
                decision=schedule(h,age)
                if decision=='submit':
                    with fleet.lock(fleet.STATE/'submit.lock'):
                        if (int(fleet.status(0)['height'])==h and
                                not (fleet.STATE/'bodies'/str(h+1)).exists()):
                            last=h
                            fleet.produce_activity(key)
                            continue
                elif decision=='skip':
                    last=h
        except BlockingIOError:
            pass
        except (OSError,ValueError,KeyError,RuntimeError,subprocess.SubprocessError) as exc:
            print('scheduled batch deferred',type(exc).__name__,flush=True)
        time.sleep(.042)


if __name__=='__main__':
    run(os.environ['ARQ_ACTIVITY_KEY'])
