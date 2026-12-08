"""Show one bridge payment on loopback, using only confirmed relayer receipts."""
import argparse
from decimal import Decimal
from http.server import BaseHTTPRequestHandler, HTTPServer
import html
import json
from pathlib import Path
import re

parser = argparse.ArgumentParser()
parser.add_argument("journal", type=Path, help="Relayer console receipt log")
parser.add_argument("recipient")
parser.add_argument("units", type=int)
parser.add_argument("--expected-transactions",type=int)
parser.add_argument("--port", type=int, default=18797)
args = parser.parse_args()
assert re.fullmatch(r"0x[0-9a-fA-F]{40}", args.recipient)
assert args.units > 0
amount = f"{Decimal(args.units) / 10**9:,.9f}".rstrip("0").rstrip(".")
page = """<!doctype html><meta charset=utf-8><meta name=viewport content="width=device-width">
<title>GH0ST Wallet · Bridge</title><style>
*{box-sizing:border-box}body{background:#111310;color:#f7f8f3;font:17px system-ui;margin:0}main{max-width:620px;margin:12vh auto;padding:28px}header{color:#b9c0b3;font-size:.9rem}h1{font-size:2.5rem;margin:.4em 0}h2{font-size:1.2rem}code{overflow-wrap:anywhere}small{color:#bdc3ba}li{padding:.45em}#state{color:#d6f2af}</style>
<main><header>GH0ST Wallet / Bridge</header><h1>AMOUNT GH0ST</h1><p>ARQ → Robinhood</p>
<h2 id=state>Checking transfer…</h2><ol><li>Return signed on ARQ</li><li id=proof>Robinhood verification</li><li id=payout>GH0ST payout pending</li></ol>
<p><small>Robinhood recipient</small><br><code>RECIPIENT</code></p><p id=tx></p></main>
<script>async function refresh(){try{const r=await fetch('/status',{cache:'no-store'});if(!r.ok)throw Error();const s=await r.json();document.querySelector('#state').textContent=s.done?'Delivered':'Verifying on Robinhood';document.querySelector('#proof').textContent=s.count+(s.total?' of '+s.total:'')+' relayer transactions confirmed';if(!s.done)document.querySelector('#payout').textContent='Your relayer is paying for proof verification. No signature needed.';if(s.done){document.querySelector('#payout').textContent='GH0ST delivered';document.querySelector('#tx').textContent='Release transaction '+s.hash;return}}catch{document.querySelector('#state').textContent='Reconnecting…'}setTimeout(refresh,5000)}refresh()</script>"""
page = page.replace("AMOUNT", amount).replace("RECIPIENT", html.escape(args.recipient))

class Handler(BaseHTTPRequestHandler):
    def do_GET(self):
        if self.path == "/status":
            lines = args.journal.read_text().splitlines()
            hashes = {x.split()[1] for x in lines if re.fullmatch(r"[\w-]+ 0x[0-9a-f]{64}", x)}
            result = next((m for line in reversed(lines) if (m := re.fullmatch(
                r"released (0x[0-9a-f]{64}) (0x[0-9A-Fa-f]{40}) ([0-9.]+)", line))), None)
            done = bool(result and result[2].lower() == args.recipient.lower()
                        and Decimal(result[3]) * 10**9 == args.units)
            body = json.dumps(dict(count=len(hashes), total=args.expected_transactions, done=done, hash=result[1] if done else None))
            mime = "application/json"
        elif self.path == "/":
            body, mime = page, "text/html; charset=utf-8"
        else:
            self.send_error(404)
            return
        self.send_response(200)
        self.send_header("Content-Type", mime)
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body.encode())

HTTPServer(("127.0.0.1", args.port), Handler).serve_forever()
