"""Generate only ai.arq.fyi. Reuse the same worker identities, limits and sockets."""
import pathlib,re,ipaddress
P=pathlib.Path
print('''server {
 listen 80;
 listen [::]:80;
 server_name ai.arq.fyi;
 access_log off;
 location ^~ /.well-known/acme-challenge/ { root /var/www/html; }
 location / { return 308 https://ai.arq.fyi$request_uri; }
}
server {
 listen 443 ssl;
 listen [::]:443 ssl;
 server_name ai.arq.fyi;
 ssl_certificate /etc/letsencrypt/live/ai.arq.fyi/fullchain.pem;
 ssl_certificate_key /etc/letsencrypt/live/ai.arq.fyi/privkey.pem;
 ssl_protocols TLSv1.2 TLSv1.3;
 root /opt/arq-hub/live;
 index index.html;
 access_log off;
 server_tokens off;
 client_max_body_size 32k;
 client_body_buffer_size 32k;
 client_body_timeout 8s;
 add_header Content-Security-Policy "default-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'; object-src 'none'" always;
 add_header X-Content-Type-Options nosniff always;
 add_header Referrer-Policy no-referrer always;
 add_header Cache-Control no-store always;
 add_header Strict-Transport-Security "max-age=2592000" always;
 limit_req_status 429;
 limit_conn_status 429;
 proxy_ssl_verify on;
 proxy_ssl_trusted_certificate /etc/ssl/certs/ca-certificates.crt;
 proxy_ssl_server_name on;
 proxy_buffering off;
 proxy_connect_timeout 5s;
 proxy_pass_request_headers off;
 location / { try_files $uri $uri/ =404; }
''')
# Only translate to a worker's canonical origin after checking the browser origin.
guard='''if ($request_method != POST) { return 405; }
 if ($http_origin != "https://ai.arq.fyi") { return 403; }
 if ($content_type != "application/json") { return 415; }
 gzip off;
 proxy_set_header Content-Type application/json;'''
read='if ($request_method != GET) { return 405; }'
for service,api in [('qwen',['api/status','api/ask','api/poll','api/public','api/public-status','api/sealed','api/sealed-key']),('gpt2',['profile','run','resume'])]:
 socket='arq-qwen/chat' if service=='qwen' else 'arq-ai-stage/api'
 for name in api:
  print('location = /'+name+' {',read if name in ('profile','api/status') else guard)
  print(f'''client_max_body_size {'16k' if service=='qwen' else '1024'};
  limit_req zone={service}_read burst=12 nodelay;
  limit_req zone={service}_send burst={3 if service=='qwen' else 12} nodelay;
  limit_conn {service}_connections {4 if 'sealed' in name else 16};
  proxy_read_timeout {145 if service=='gpt2' else 130 if 'sealed' in name else 8}s;
  proxy_set_header Host {service}.arq.fyi;
  proxy_set_header Origin https://{service}.arq.fyi;
  proxy_set_header X-Real-IP $remote_addr;
  proxy_pass http://unix:/run/{socket}.sock;
 }}''')
print('''location ~ "^/v1/(qwen/[0-9a-f]{64}|participation)$" {
 limit_except GET { deny all; }
 limit_req zone=qwen_read burst=12 nodelay;
 proxy_pass http://127.0.0.1:18769;
}
location ~ "^/activity/([a-f0-9]{64})$" {
 limit_except GET { deny all; }
 limit_req zone=model_status burst=16 nodelay;
 proxy_pass http://127.0.0.1:18769/v1/qwen/$1;
}''')
conf=P('/etc/nginx/sites-enabled/arq-studio').read_text()
for host,models in [('gemma',{'gemma':'','glm':'glm/','huihui':'extra/','opus':'opus-distill/','kimi':'kimi-distill/'}),('phi',{'phi':'','glm-open':'glm/','dolphin':'extra/','gpt':'gpt-distill/'})]:
 section=conf.split('server_name '+host+'.arq.fyi;',1)[1].split('server {',1)[0]
 ips=set(re.findall(r'proxy_pass https://([0-9.]+):18466',section))
 assert len(ips)==1
 ip=ipaddress.IPv4Address(ips.pop())
 for slug,prefix in models.items():
  for name in ['chat','status']+(['api/sealed','api/sealed-key'] if host==slug else []):
   print('location = /'+slug+'/'+name+' {')
   if name=='status':print(read,'limit_req zone=model_status burst=5 nodelay;')
   else:
    print(guard,'limit_req zone=model_send burst=3 nodelay;')
    print('limit_conn '+('distill_client' if 'distill' in prefix else 'model_client')+' '+('1;' if prefix else '2;'))
   print(f'''proxy_ssl_name {host}.arq.internal;
   proxy_ssl_trusted_certificate /etc/nginx/arq-studio/{host}.crt;
   proxy_read_timeout {130 if name.startswith('api') else 80}s;
   proxy_pass https://{ip}:18466/{prefix}{name};
  }}''')
print('}')
