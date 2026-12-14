"""Serve a single unsigned deployment on loopback. Wallet confirmation is manual."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
import re
import json
import os
import subprocess
from tempfile import NamedTemporaryFile
from threading import Lock

quote_lock=Lock()

class Handler(BaseHTTPRequestHandler):
    def valid_host(self):
        return self.headers.get("Host") == f"127.0.0.1:{self.server.server_port}"

    def do_GET(self):
        if self.valid_host() and self.path=="/live-quote":
            try:
                with quote_lock:
                    if options.quote.with_suffix(".txhash").exists():
                        raise ValueError("Deployment already submitted. Check the recorded receipt.")
                    if options.instant_hash:
                        import hashlib
                        body=options.quote.read_bytes()
                        if hashlib.sha256(body).hexdigest()!=options.instant_hash:
                            raise ValueError("Unsigned deployment changed")
                        plan=json.loads(body)
                        tx=plan['transaction']
                        if (plan.get('stage')!='instant' or tx.get('to') is not None or
                            tx.get('value')!='0x0' or tx.get('chainId')!='0x1237' or
                            tx['from']!=plan['from'] or int(tx['nonce'],16)!=plan['nonce'] or
                            int(tx['gas'],16)*int(tx['maxFeePerGas'],16)>70_000_000_000_000):
                            raise ValueError("Paused deployment does not match the approved scope")
                    else:
                        script=Path(__file__).resolve().parent.parent/"prepare-deploy.cjs"
                        r=subprocess.run(["node",str(script),"--live",str(options.quote)],capture_output=True,timeout=65)
                        if r.returncode:
                            reason=r.stderr.decode(errors="replace").strip()
                            allowed=("resolve pending wallet transaction first", "inspect the earlier contract creation first", "previous verifier already has code", "deployment address already in use", "current fees exceed the previous deployment cap", "insufficient ETH for this deployment")
                            raise ValueError(next((x for x in allowed if x in reason),"Could not confirm wallet history. Wait a moment and reconnect."))
                        body=r.stdout
                        json.loads(body)
                        with NamedTemporaryFile(dir=options.quote.parent,delete=False) as f:
                            f.write(body)
                            f.flush()
                            os.fsync(f.fileno())
                        os.replace(f.name,options.quote)
                code=200
            except (OSError,ValueError,subprocess.TimeoutExpired) as exc:
                body=json.dumps({"error":str(exc)}).encode()
                code=409
            self.send_response(code)
            self.send_header("Content-Type","application/json")
            self.send_header("Cache-Control","no-store")
            self.send_header("Content-Length",str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        files={"/":"index.html","/style.css":"style.css","/page.js":"page.js","/verifier.json":"verifier.json"}
        if not self.valid_host() or self.path not in files:
            return self.send_error(404)
        name=files[self.path]
        file=options.quote if name=="verifier.json" else Path(__file__).with_name(name)
        body=file.read_bytes()
        types={".html":"text/html; charset=utf-8",".css":"text/css",".js":"application/javascript",".json":"application/json"}
        self.send_response(200)
        self.send_header("Content-Type",types[file.suffix])
        self.send_header("Content-Length",str(len(body)))
        self.send_header("Cache-Control","no-store")
        self.send_header("X-Content-Type-Options","nosniff")
        self.send_header("Content-Security-Policy","default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'none'")
        self.end_headers()
        self.wfile.write(body)

    def do_POST(self):
        origin=f"http://127.0.0.1:{self.server.server_port}"
        if not self.valid_host() or self.headers.get("Origin")!=origin or self.path!="/receipt" or self.headers.get("Content-Length")!="66":
            return self.send_error(403)
        tx=self.rfile.read(66)
        if not re.fullmatch(rb"0x[0-9a-fA-F]{64}",tx):return self.send_error(400)
        file=options.quote.with_suffix(".txhash")
        try:
            with file.open("xb") as f:f.write(tx)
        except FileExistsError:
            if file.read_bytes()!=tx:return self.send_error(409)
        self.send_response(204)
        self.end_headers()

if __name__=="__main__":
    parser=argparse.ArgumentParser()
    parser.add_argument("quote",type=Path)
    parser.add_argument("--port",type=int,default=18788)
    parser.add_argument("--instant-hash",help="Serve a fixed SHA-256 checked, unsigned instant deployment")
    options=parser.parse_args()
    ThreadingHTTPServer(("127.0.0.1",options.port),Handler).serve_forever()
