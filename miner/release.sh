set -eu
node build.cjs
mkdir -p public
python3 - <<'PY'
import hashlib,zipfile,pathlib,re
P=pathlib.Path
files=['START HERE.txt','ARQ Miner.html','arq-miner.mjs','trial-pool.mjs','LICENSES.txt','Start on Mac.command','start-linux.sh','Start on Windows.cmd']
dest=P('public/arq-miner.zip')
with zipfile.ZipFile(dest,'w',compression=zipfile.ZIP_DEFLATED) as z:
 for name in files:z.write(P('dist')/name,'ARQ Miner/'+name)
P('public/sha256.txt').write_text(hashlib.sha256(dest.read_bytes()).hexdigest()+'  arq-miner.zip\n')
P('public/licenses.txt').write_bytes(P('dist/LICENSES.txt').read_bytes())
html=P('dist/ARQ Miner.html').read_text().replace("connect-src 'self'","connect-src 'none'")
P('public/index.html').write_text(html)
digest=re.search("script-src '(sha384-[^']+)'",html)[1]
P('public/_headers').write_text(f"""/*
  Content-Security-Policy: default-src 'none'; script-src '{digest}'; style-src 'unsafe-inline'; img-src data:; font-src data:; connect-src 'none'; worker-src blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'
  Cache-Control: no-store
  X-Frame-Options: DENY
  Referrer-Policy: no-referrer
  X-Content-Type-Options: nosniff
  Cross-Origin-Opener-Policy: same-origin
  Strict-Transport-Security: max-age=31536000
  Permissions-Policy: camera=(), microphone=(), geolocation=(), payment=(), publickey-credentials-create=(), publickey-credentials-get=()
/arq-miner.zip
  Content-Disposition: attachment; filename="arq-miner.zip"
""")
PY
(cd public && shasum -a 256 -c sha256.txt && unzip -tq arq-miner.zip)
