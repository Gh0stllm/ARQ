"""Compare the shipped content to the two immutable site builds."""
import json,sys,pathlib,hashlib,os,subprocess,concurrent.futures
from pathlib import Path
t=Path(__file__).resolve().parents[1]
def fetch(url,headers=False):
 return subprocess.check_output(['curl','-fsS','--max-time','150','--retry','2']+(['-D','-','-o','/dev/null'] if headers else [])+[url])
def check(role):
 mode=sys.argv[1]
 build=t/'dist' if role=='wallet' else t/'signer/dist'
 name='wallet.arq.fyi' if role=='wallet' else 'signer.arq.fyi'
 base=os.environ[role.upper()+'_PREVIEW'] if mode=='preview' else 'https://'+name
 paths=['/index.html','/identity.js','/hub.js','/hub.css','/download/index.html'] if role=='wallet' else ['/index.html','/sign.js','/sign.css']
 for p in paths:
  b=fetch(base+p.replace('index.html',''))
  assert b==(build/p[1:]).read_bytes(),p
 headers=fetch(base+'/',True).decode().lower()
 for rule in ['script-src \'sha384-','frame-ancestors \'none\'','no-store','no-referrer','nosniff']:
  assert rule in headers,rule
 if role=='wallet':
  assert 'same-origin-allow-popups' in headers
  for row in (build/'download/SHA256SUMS.txt').read_text().splitlines():
   digest,filename=row.split()
   assert hashlib.sha256(fetch(base+'/download/'+filename)).hexdigest()==digest,filename
  for filename in ['SHA256SUMS.txt','download.css']:
   assert fetch(base+'/download/'+filename)==(build/'download'/filename).read_bytes()
 else:
  if mode=='live':
   for path in ['/index.html','/sign.js']:
    legacy=fetch('https://gh0st-arq-signer.netlify.app'+path.replace('index.html',''))
    assert legacy==(build/path[1:]).read_bytes()
  a='1'*64
  account=json.loads(fetch(base+'/v1/accounts/'+a))
  assert account['address']==a and account['chain']=='72fcbbe271667665243fcf28c4c4a15fcdd38c7ab7255465b7e9a421a28c817f'
  assert 'publickey-credentials-get=(self)' in headers
 print(name,mode,'hashes, response policies and route checks passed')
with concurrent.futures.ThreadPoolExecutor(2) as pool:list(pool.map(check,sys.argv[2:]))
