"""Queue successful burns from the local ARQ public API in finalized height order."""
import json
import sqlite3
from urllib.request import urlopen

BASE = "http://127.0.0.1:18769/v1"
CHAIN = "72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f"
BOX = "0xda369b5a2109441e9d74d9e909c65d0a661ee609"
def read(route):
    with urlopen(BASE+route, timeout=5) as response:
        return json.load(response)
with sqlite3.connect("/var/lib/gh0st-relayer/jobs.sqlite") as db:
    db.execute("CREATE TABLE IF NOT EXISTS cursor(height INTEGER PRIMARY KEY)")
    db.execute("CREATE TABLE IF NOT EXISTS burns(id TEXT PRIMARY KEY,height INTEGER UNIQUE,recipient TEXT,units TEXT)")
    last = db.execute("SELECT MAX(height) FROM cursor").fetchone()[0] or 5846
    head=read("/status")
    if head["chain"]!=CHAIN: raise ValueError("wrong network")
    while last<head["height"]:
        end=min(last+100,head["height"])
        rows=list(reversed(read(f"/blocks?limit={end-last}&before={end+1}")["blocks"]))
        if [r["height"] for r in rows]!=list(range(last+1,end+1)): raise ValueError("incomplete block range")
        for row in rows:
            if row["chain"]!=CHAIN: raise ValueError("wrong block network")
            if row.get("action")=="wgh0st-burn" and row["success"] and row["robinhood_escrow"].lower()==BOX:
                db.execute("INSERT INTO burns VALUES(?,?,?,?)",(row["tx"],row["height"],row["robinhood_recipient"],row["amount"]))
        db.execute("DELETE FROM cursor")
        db.execute("INSERT INTO cursor VALUES(?)",(end,))
        db.commit()
        last=end
