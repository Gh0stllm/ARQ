"""Pull opaque activity commitments from the two pinned Studio workers."""
import concurrent.futures
import http.client
import ipaddress
import json
import socket
import ssl
import time
from pathlib import Path

from ai_activity import commitment, store

def exchange(host,address,ack):
    context=ssl.create_default_context(cafile=f'/etc/nginx/arq-studio/{host}.crt')
    context.minimum_version=ssl.TLSVersion.TLSv1_2
    server=host+'.arq.internal'
    with socket.create_connection((str(ipaddress.ip_address(address)),18466),timeout=3) as tcp:
        with context.wrap_socket(tcp,server_hostname=server) as tls:
            conn=http.client.HTTPSConnection(server)
            conn.sock=tls
            conn.request('POST','/internal/events',json.dumps(ack),{'Content-Type':'application/json'})
            r=conn.getresponse()
            if r.status!=200:raise ValueError('worker unavailable')
            events=json.loads(r.read(16384))
            if not isinstance(events,list) or len(events)>32:raise ValueError('bad events')
            return events


def poll(host,address):
    allowed={'gemma':('gemma','huihui','glm','opus-distill','kimi-distill'),'phi':('phi','dolphin','glm-open','gpt-distill')}[host]
    ack=[]
    while True:
        try:
            events=exchange(host,address,ack)
            ack=[]
            for event in events:
                if event['model'] not in allowed:raise ValueError('unexpected model')
                key=commitment(event)
                store(event)
                ack.append(key)
        except (OSError,ValueError,http.client.HTTPException,KeyError,TypeError):
            time.sleep(3)
        time.sleep(1.5)


if __name__=='__main__':
    hosts=json.loads(Path('/etc/arq-execution-hosts.json').read_bytes())
    with concurrent.futures.ThreadPoolExecutor(2) as pool:
        jobs=[pool.submit(poll,k,hosts[k]) for k in ('gemma','phi')]
        for job in jobs:job.result()
