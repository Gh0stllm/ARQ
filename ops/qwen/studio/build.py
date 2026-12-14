"""Generate self-contained chat sites and a pair of nginx virtual hosts."""
import ipaddress,sys,shutil
from pathlib import Path
base=Path(__file__).resolve().parents[3]
here=Path(__file__).resolve().parent

DISTILLS={
    'gemma':[
        ('opus-distill','Opus 4.6 Distill','Qwen3.5 4B Heretic','What should','we tackle?'),
        ('kimi-distill','Kimi 2.5 Distill','Qwen3 4B','What are you','exploring?')],
    'phi':[('gpt-distill','GPT-5.2 High Distill','Qwen3 4B','What can we','solve?')]}
def domains(addresses):
    # Use the same worker, origin check and limits as each path-based chat.
    output=(here/'domains-http.conf').read_text()
    prefix=(here/'host.conf').read_text().split('    location = /status {',1)[0]
    prefix=prefix.replace('server_name @MODEL@.', 'server_name @SUB@.')
    prefix=prefix.replace('/letsencrypt/live/arq-studio/','/letsencrypt/live/arq-distills/')
    receipt=(here/'extra.conf').read_text().split('    location = /@EXTRA@/',1)[0]
    routes=(here/'distill.conf').read_text()
    routes=routes.replace('location = /@ROUTE@/','location = /')
    routes=routes.replace('https://@MODEL@.arq.fyi','https://@SUB@.arq.fyi')
    static=r"""    location = / { try_files /@ROUTE@/index.html =404; }
    location ~ ^/(app\.js|field\.js|signatures\.js|studio\.css)$ { try_files $uri =404; }
    location ^~ /assets/ { try_files $uri =404; }
    location / { return 404; }
}
"""
    for model,items in DISTILLS.items():
        for key,*_ in items:
            site=prefix+receipt+routes+static
            for tag,val in dict(MODEL=model,ROUTE=key,SUB=key.split('-')[0],
                                IP=str(ipaddress.IPv4Address(addresses[model]))).items():
                site=site.replace('@'+tag+'@',val)
            output+=site
    return output

def build(dst,gemma_ip,phi_ip):
    source=base/'sites/studio'
    conf=(here/'common.conf').read_text()
    for slug,address,name,short,maker,head,italic in [
        ('gemma',gemma_ip,'Gemma 3 4B','Gemma','Google','What are you','curious about?'),
        ('phi',phi_ip,'Phi-4 Mini','Phi','Microsoft','What shall we','figure out?')]:
        out=dst/slug
        out.mkdir(parents=True,exist_ok=True)
        shutil.copyfile(base/'sites/explorer/models/signatures.js',out/'signatures.js')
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
                (glm,glm_label,'Z.ai' if glm=='glm' else 'Huihui AI','What are you','working on?')]+DISTILLS[slug]:
            child=out/key
            child.mkdir(exist_ok=True)
            text=(source/'index.html').read_text()
            for k,v in dict(MODEL=key,NAME=title,SHORT=title.split()[0],MAKER=vendor,HEAD=lead,ITALIC=tail,
                            GEMMA='https://gemma.arq.fyi/',PHI='https://phi.arq.fyi/').items():
                text=text.replace('@'+k+'@',v)
            text=text.replace('./assets/','/assets/').replace('./app.js','/app.js').replace('./studio.css','/studio.css')
            text=text.replace('href="/private.html">Private','href="https://'+slug+'.arq.fyi/">'+short+' chat')
            text=text.replace('Browser encryption. The server sees your text.', 'Private mode is available in '+short+'.')
            if key.endswith('-distill'):
                text=text.replace('<title>', '<link rel="canonical" href="https://'+key.split('-')[0]+'.arq.fyi/">\n<title>')
                teacher={'opus-distill':'Claude Opus 4.6','gpt-distill':'GPT-5.2 High','kimi-distill':'Kimi 2.5'}[key]
                precision={'opus-distill':'Q5_K_M','kimi-distill':'Q6_K','gpt-distill':'Q4_K_M'}[key]
                text=text.replace('Q4_K_M</dd>',precision+'</dd>')
                intro=vendor+' trained on '+teacher+' examples. '
                text=text.replace('ARQ posts activity receipts',intro+'ARQ posts activity receipts')
                text=text.replace('In regular chat,',intro+'This community model runs locally on ARQ. '+teacher+' does not receive your messages. In regular chat,')
            elif key!='glm':
                text=text.replace('ARQ posts activity receipts','This community model has fewer content filters. ARQ posts activity receipts')
            (child/'index.html').write_text(text)
        extra_conf=(here/'extra.conf').read_text().replace('@EXTRA@',extra).replace('@GLM@',glm)
        for key,*_ in DISTILLS[slug]:
            extra_conf+=(here/'distill.conf').read_text().replace('@ROUTE@',key)
        conf+=(here/'host.conf').read_text().replace('    location = /status {',extra_conf+'    location = /status {').replace('@MODEL@',slug).replace('@IP@',str(ipaddress.IPv4Address(address)))
    (dst/'arq-studio').write_text(conf)
    (dst/'arq-distills').write_text(domains(dict(gemma=gemma_ip,phi=phi_ip)))
if __name__=='__main__':build(Path(sys.argv[1]),*sys.argv[2:])
