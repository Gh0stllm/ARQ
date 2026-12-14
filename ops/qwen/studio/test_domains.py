import importlib.util
import tempfile
import unittest
from pathlib import Path

spec = importlib.util.spec_from_file_location('studio_build', Path(__file__).with_name('build.py'))
studio = importlib.util.module_from_spec(spec)
spec.loader.exec_module(studio)


class Domains(unittest.TestCase):
    def test_distinct_origins_and_legacy_routes(self):
        hosts = {'gemma':'192.0.2.1','phi':'192.0.2.2'}
        with tempfile.TemporaryDirectory() as tmp:
            root=Path(tmp)
            studio.build(root,hosts['gemma'],hosts['phi'])
            aliases=(root/'arq-distills').read_text()
            legacy=(root/'arq-studio').read_text()
            self.assertNotIn('@',aliases)
            self.assertEqual(aliases.count('listen 443 ssl;'),3)
            self.assertNotIn('/api/sealed',aliases)
            for key,host in [('opus','gemma'),('gpt','phi'),('kimi','gemma')]:
                slug=key+'-distill'
                name=key+'.arq.fyi'
                site=aliases.split('server_name '+name+';',1)[1].split('\n}',1)[0]
                self.assertIn('https://'+hosts[host]+':18466/'+slug+'/chat;',site)
                self.assertIn('proxy_ssl_name '+host+'.arq.internal;',site)
                self.assertIn('proxy_ssl_verify on;',site)
                self.assertIn('if ($http_origin != "https://'+name+'")',site)
                self.assertIn('try_files /'+slug+'/index.html =404;',site)
                self.assertIn('location / { return 404; }',site)
                self.assertIn('location = /'+slug+'/chat',legacy)
                page=(root/host/slug/'index.html').read_text()
                self.assertIn('rel="canonical" href="https://'+name+'/"',page)
                self.assertIn('data-model="'+slug+'"',page)
                self.assertIn('href="https://'+host+'.arq.fyi/"',page)
                self.assertNotIn('href="/"',page)
