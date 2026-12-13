"""Read-only checks for the primary and fallback ARQ EVM RPCs."""
import json
import time
from urllib.request import Request, urlopen

RPC = "https://rpc.arq.fyi/"
FALLBACK = "https://arq.fyi/rpc"

def query(endpoint, obj):
    request = Request(endpoint, data=json.dumps(obj).encode(), headers={
        "Content-Type": "application/json", "Origin": "https://wallet.arq.fyi"})
    with urlopen(request, timeout=15) as r:
        assert r.status == 200 and r.geturl() == endpoint
        assert r.headers.get("Access-Control-Allow-Origin") == "*"
        return json.load(r)

def req(method, params=None, i=1):
    return dict(jsonrpc="2.0", method=method, params=params or [], id=i)

def block(endpoint, number):
    return query(endpoint, req("eth_getBlockByNumber", [number, False]))["result"]

if __name__ == "__main__":
    with urlopen(RPC, timeout=12) as page:
        assert b'<code id="url">https://rpc.arq.fyi</code>' in page.read()
    preflight = Request(RPC, method="OPTIONS", headers={
        "Origin": "https://wallet.arq.fyi",
        "Access-Control-Request-Method": "POST",
        "Access-Control-Request-Headers": "content-type"})
    with urlopen(preflight, timeout=12) as r:
        assert r.status == 204 and "POST" in r.headers["Access-Control-Allow-Methods"]
    calls = [req(m, i=i) for i, m in enumerate(("eth_chainId","eth_blockNumber","eth_gasPrice"))]
    values = {r["id"]: r["result"] for r in query(RPC, calls)}
    assert values[0] == "0x41525101" and int(values[2], 16) == 10**9
    first = block(RPC, values[1])
    assert first == block(FALLBACK, values[1])
    n = int(values[1], 16)
    with urlopen("https://vmi3773799.contaboserver.net/v1/blocks/" + str(n), timeout=15) as r:
        native = json.load(r)
    assert first["hash"] == "0x" + native["root"]
    assert native["profile"] == "ARQ_CAT5_BLOCK_V1" and len(set(native["seats"])) >= 3
    print("Matching state root", n, first["hash"], "validator seats", native["seats"])
    time.sleep(5)
    second = block(RPC, "latest")
    assert int(second["number"],16) > n
    print("Chain ID",int(values[0],16),"Latest block",int(second["number"],16))
