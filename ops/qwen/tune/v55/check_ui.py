"""Run both chat pages against synthetic local responses. No wallet or sponsor required."""
from http.server import SimpleHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
import argparse
import functools
import re
import shutil
import subprocess
import tempfile
import threading

SITE=Path(__file__).resolve().parents[4]/'sites/qwen'
STUB="""<script>
const question='I am on Robinhood Chain to deposit GH0ST. Is the fee charged in GH0ST or ETH?'
const answer='Original model answer'
const isPublic=location.pathname==='/public.html'
const posts=[]
window.fetch=async (path,opts={})=>{
  if(path==='/api/status')return Response.json({ready:true,block:{votes:4,height:10,count:0,txs:[]},height:10})
  if(path==='/api/public'){
    const body=JSON.parse(opts.body)
    posts.push(body)
    return Response.json({id:body.id,state:'complete',request:'f'.repeat(64),
       fee:1,heights:[1,2,3,4,5,6],text:answer})
  }
  throw Error('unexpected request')
}
if(!isPublic)sessionStorage.setItem('arq-qwen-1',JSON.stringify({current:'test',chats:[
  {id:'test',title:question,draft:'',rows:[{mine:true,text:question},{text:answer},
     {mine:true,text:'Write a poem'},{text:'A poem'}]}]}))
window.addEventListener('load',()=>setTimeout(()=>{
  if(isPublic){
    const q=document.getElementById('question'),ok=document.getElementById('ok')
    q.value=question
    q.oninput()
    if(!document.getElementById('send').disabled)throw Error('missing consent')
    ok.checked=true
    ok.onchange()
    document.getElementById('composer').requestSubmit()
  }
  setTimeout(()=>{
    const notes=document.querySelectorAll('.networkFees')
    const assets=Array.from(document.querySelectorAll('.networkFees dd')).map(el=>el.textContent)
    const correct=notes.length===1 && assets.join(',')==='ETH,wGH0ST,ARQ'
        && notes[0].parentNode.querySelector('.answer')?.textContent===answer
        && notes[0].scrollWidth<=notes[0].clientWidth+1
        && posts.length===(isPublic?1:0)
        && (!isPublic||(posts[0].prompt===question && posts[0].consent==='publish-this-prompt-and-output-v1'
           && Object.keys(posts[0]).sort().join(',')==='consent,id,prompt'))
    document.body.dataset.test=correct?'passed':'failed'
  },400)
},150))
</script>"""


class Handler(SimpleHTTPRequestHandler):
    def log_message(self,*args):
        pass


def run(browser):
    with tempfile.TemporaryDirectory() as name:
        work=Path(name)
        site=work/'site'
        shutil.copytree(SITE,site)
        for page in ['index.html','public.html']:
            p=site/page
            p.write_text(p.read_text().replace('<head>','<head>'+STUB))
        with ThreadingHTTPServer(('127.0.0.1',0),functools.partial(Handler,directory=str(site))) as server:
            threading.Thread(target=server.serve_forever,daemon=True).start()
            try:
                for page in ['index.html','public.html']:
                    for width in (390,1280):
                        flags=['--headless','--no-first-run','--disable-extensions','--disable-background-networking',
                               '--disable-sync','--disable-gpu',f'--user-data-dir={work}/profile-{page}-{width}',
                               f'--window-size={width},820','--virtual-time-budget=1900','--dump-dom']
                        result=subprocess.run([browser,*flags,f'http://127.0.0.1:{server.server_port}/{page}'],
                                              timeout=40,capture_output=True,text=True,check=True)
                        if not re.search(r'<body[^>]*data-test="passed"',result.stdout):
                            raise RuntimeError((page,width,'check failed'))
                        print(page,width,'passed')
            finally:
                server.shutdown()


if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('browser')
    run(parser.parse_args().browser)
