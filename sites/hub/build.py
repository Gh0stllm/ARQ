"""Assemble public web assets only. Run on the model gateway with a new output path."""
import pathlib,shutil,re,sys
P=pathlib.Path
here=P(__file__).resolve().parent
out=P(sys.argv[1])
out.mkdir(mode=0o755)
q=P('/opt/arq-qwen/web')
g=P('/opt/arq-ai-stage/web')
studio=P('/opt/arq-studio/current')
routes={'phi':'phi','gemma':'gemma','glm-open':'phi/glm-open','glm':'gemma/glm','huihui':'gemma/huihui',
        'dolphin':'phi/dolphin','gpt':'phi/gpt-distill','kimi':'gemma/kimi-distill','opus':'gemma/opus-distill'}
links={}
for key,path in routes.items():
 host,_,sub=path.partition('/')
 if key in ('gpt','kimi','opus'):host,sub=key,''
 links['https://'+host+'.arq.fyi/'+(sub+'/' if sub else '')]='/'+key+'/'
links.update({'https://qwen.arq.fyi/':'/qwen/','https://gpt2.arq.fyi/':'/gpt2/'})
def copy(src,dst,names):
 for n in names.split():
  assert (src/n).is_file() and not (src/n).is_symlink()
  shutil.copyfile(src/n,dst/n)
def page(src,dst,slug):
 text=src.read_text()
 text=re.sub(r'((?:href|src)=")/(?!/|assets/)',r'\1/'+slug+'/',text)
 text=text.replace('="./assets/','="/assets/')
 # Match the nested model paths before the parent host.
 for old in sorted(links,key=len,reverse=True):
  text=text.replace('href="'+old,'href="'+links[old])
 text=text.replace('href="https://ai.arq.fyi/','href="/')
 text=text.replace('href="https://arq.fyi/"','href="/" title="All ARQ models"')
 text=text.replace('rel="canonical" href="/','rel="canonical" href="https://ai.arq.fyi/')
 if slug in ('dolphin','glm-open','huihui','opus'):
  text=text.replace(' · ARQ</title>',' (Uncensored) · ARQ</title>')
  text=text.replace('<span></span></div>\n<h1>', ' (Uncensored)<span></span></div>\n<h1>')
 text=text.replace('<div id="library"', '<a class="link" href="/">All ARQ models ↗</a>\n<div id="library"')
 if 'data-route="' in text:
  choices=re.findall(r'<a href="([^"]+)" data-route="([^"]+)"',text)
  assert len(choices)==10 and all(url=='/'+model.removesuffix('-distill')+'/' for url,model in choices),choices
 dst.write_text(text)
copy(here,out,'index.html hub.css hub.js signatures.js directory.js')
(out/'assets').mkdir()
copy(q/'assets',out/'assets','arq-icon.png editorial.woff2 ibm-plex-mono.woff2 space-grotesk.ttf')
for base in [q,g,studio/'gemma']:
 for n in ['font-licenses.txt','IBM-Plex-Mono-LICENSE.txt']:
  if (base/'assets'/n).is_file():copy(base/'assets',out/'assets',n)
for slug,path in routes.items():
 dst=out/slug;dst.mkdir()
 base=studio/path.split('/')[0]
 page(studio/path/'index.html',dst/'index.html',slug)
 copy(base,dst,'app.js field.js studio.css signatures.js')
 css=dst/'studio.css'
 css.write_text(css.read_text().replace('url(./assets/','url(/assets/'))
for slug,src in [('qwen',q),('gpt2',g)]:
 dst=out/slug;dst.mkdir()
 page(src/'index.html',dst/'index.html',slug)
 copy(src,dst,'app.js activity.css activity.js chat.css ghost.js model.css public.css studio.js')
copy(q,out/'qwen','fees.js mainnet.bundle.js public.js')
page(q/'public.html',out/'qwen/public.html','qwen')
copy(g,out/'gpt2','tokenizer.js field.js LICENSE.txt')
copy(g,out,'tokenizer.json')
for slug,base in [('qwen',q),('gemma',studio/'gemma'),('phi',studio/'phi')]:
 dst=out/slug
 copy(base,dst,'private.css private-licenses.txt')
 copy(here,dst,'private.js')
 page(base/'private.html',dst/'private.html',slug)
for f in out.rglob('*'):f.chmod(0o755 if f.is_dir() else 0o644)
out.chmod(0o755)
