"""Enable the test checkpoint on seat 3 after the three incoming votes are durable."""
import fcntl
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
from datetime import datetime, timezone
from proof import BASE, DATA, CHAIN_STATE, CHAIN, HEIGHT, TX, SIZE, checked, require

UNIT="arq-validator@3.service"
def seat_info():
    return dict(line.split("=",1) for line in checked(["systemctl","show",UNIT,"-p","InvocationID","-p","MainPID","-p","ActiveState"]).splitlines())
def tips():
    return json.loads(checked(["runuser","-u","arq-chain","--","python3","-B","/opt/arq-chain/fleet.py","status"]))
def install(src,dest):
    subprocess.run(["install","-m","0644",src,dest],check=True)
def main():
    evidence=BASE/"restart.json"
    require(not evidence.exists(),"restart evidence already exists")
    with (CHAIN_STATE/"submit.lock").open("a") as lock:
        fcntl.flock(lock,fcntl.LOCK_EX)
        initial=tips()
        require(len(initial)==4 and all(t==initial[0] for t in initial) and int(initial[0]["height"])==HEIGHT,"unexpected replica tips")
        records={}
        for seat in range(3):
            src=DATA/"received"/f"{seat}.vote"
            require(src.stat().st_size==SIZE,"missing vote")
            dest=BASE/"checkpoint"/src.name
            install(src,dest)
            records[seat]=hashlib.sha256(dest.read_bytes()).hexdigest()
        old=seat_info()
        checked(["runuser","-u","arq-chain","--","python3","-B",BASE/"proof.py","gate"])
        drop=Path("/etc/systemd/system")/(UNIT+".d")/"20-cat5-checkpoint.conf"
        drop.parent.mkdir(exist_ok=True)
        require(not drop.exists(),"checkpoint drop-in already exists")
        install(BASE/"checkpoint-start.conf",drop)
        checked(["systemctl","daemon-reload"])
        try:
            checked(["systemctl","restart",UNIT])
            new=seat_info()
            require(new["ActiveState"]=="active" and new["InvocationID"]!=old["InvocationID"] and new["MainPID"]!="0","restart failed")
            log=checked(["journalctl","--no-pager","-o","cat","_SYSTEMD_INVOCATION_ID="+new["InvocationID"]])
            require("Verified mainnet checkpoint" in log and TX in log,"startup checkpoint verification missing")
            end=tips()
            require(end==initial,"replica state changed during restart")
        except Exception:
            # Restore the original service definition if this operational test fails.
            drop.unlink()
            checked(["systemctl","daemon-reload"]); checked(["systemctl","restart",UNIT])
            raise
        evidence.write_text(json.dumps(dict(checked_at_utc=datetime.now(timezone.utc).isoformat(),
                chain=CHAIN,height=HEIGHT,tx=TX,tested_seat=3,before=old,after=new,
                before_replicas=initial,after_replicas=end,packet_bytes=SIZE,vote_sha256=records,
                startup_journal=log.splitlines()),indent=2))
    # Publish only the proofs, committed envelope and public key enrollments.
    public=Path("/opt/arq-public/site/cat5")
    public.mkdir(exist_ok=True)
    with tempfile.TemporaryDirectory(dir=public) as tmp:
        stage=Path(tmp)/TX; stage.mkdir(mode=0o755)
        install(BASE/"public/roster.json",stage/"roster.json")
        for i in range(3): install(BASE/"checkpoint"/f"{i}.vote",stage/f"{i}.vote")
        wire=CHAIN_STATE/"rounds"/str(HEIGHT)/"candidate.tx"
        require(hashlib.sha3_256(wire.read_bytes()).hexdigest()==TX,"public envelope mismatch")
        install(wire,stage/"payment.arqtx")
        (stage/"receipt.json").write_text(json.dumps(dict(tx=TX,seats=[0,1,2],height=HEIGHT,chain=CHAIN)))
        (stage/"receipt.json").chmod(0o644)
        stage.rename(public/TX)
if __name__=="__main__":main()
