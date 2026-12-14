"""Generate self-contained chat sites and a pair of nginx virtual hosts."""
import ipaddress,sys,shutil
from pathlib import Path
base=Path(__file__).resolve().parents[3]
here=Path(__file__).resolve().parent

def build(dst,gemma_ip,phi_ip):
    source=base/'sites/studio'
    conf=(here/'common.conf').read_text()
    for slug,address,name,short,maker,head,italic in [
        ('gemma',gemma_ip,'Gemma 3 4B','Gemma','Google','What are you','curious about?'),
        ('phi',phi_ip,'Phi-4 Mini','Phi','Microsoft','What shall we','figure out?')]:
        out=dst/slug
        out.mkdir(parents=True,exist_ok=True)
        shutil.copytree(base/'sites/qwen/assets',out/'assets',dirs_exist_ok=True)
        for filename in ['app.js','studio.css','field.js','onchain.css','onchain.js']:
            shutil.copyfile(source/filename,out/filename)
        for entry in ('index.html','onchain.html'):
            text=(source/entry).read_text()
            for k,v in dict(MODEL=slug,NAME=name,SHORT=short,MAKER=maker,HEAD=head,ITALIC=italic,
                            GEMMA='https://gemma.arq.fyi/',PHI='https://phi.arq.fyi/').items():
                text=text.replace('@'+k+'@',v)
            (out/entry).write_text(text)
        extra,label,org,hook,focus=(
            ('huihui','Huihui Qwen3 4B','Huihui AI','Where should','we begin?')
            if slug=='gemma' else ('dolphin','Dolphin Mistral 7B','Dolphin','What should','we explore?'))
        glm,glm_label=('glm','GLM-4.7 Flash') if slug=='gemma' else ('glm-open','Huihui GLM-4.7 Flash')
        for key,title,vendor,lead,tail in [(extra,label,org,hook,focus),
                (glm,glm_label,'Z.ai' if glm=='glm' else 'Huihui AI','What are you','working on?')]:
            child=out/key
            child.mkdir(exist_ok=True)
            text=(source/'index.html').read_text()
            for k,v in dict(MODEL=key,NAME=title,SHORT=title.split()[0],MAKER=vendor,HEAD=lead,ITALIC=tail,
                            GEMMA='https://gemma.arq.fyi/',PHI='https://phi.arq.fyi/').items():
                text=text.replace('@'+k+'@',v)
            text=text.replace('./assets/','/assets/').replace('./app.js','/app.js').replace('./studio.css','/studio.css')
            text=text.replace('href="/private.html">Private','href="/">'+short+' chat')
            text=text.replace('Browser encryption. The server sees your text.', 'Private mode is available in '+short+'.')
            if key!='glm':
                text=text.replace('ARQ posts activity receipts','This community model has fewer content filters. ARQ posts activity receipts')
            (child/'index.html').write_text(text)
        extra_conf=(here/'extra.conf').read_text().replace('@EXTRA@',extra).replace('@GLM@',glm)
        conf+=(here/'host.conf').read_text().replace('    location = /status {',extra_conf+'    location = /status {').replace('@MODEL@',slug).replace('@IP@',str(ipaddress.IPv4Address(address)))
    (dst/'arq-studio').write_text(conf)
if __name__=='__main__':build(Path(sys.argv[1]),*sys.argv[2:])
