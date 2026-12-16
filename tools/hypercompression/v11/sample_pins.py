"""Run with the pinned v10 input directory to derive the fixed sample statements."""
import contextlib,io,json,runpy,struct,sys
from pathlib import Path
base=Path(__file__).resolve().parent
with contextlib.redirect_stdout(io.StringIO()):
    m=runpy.run_path(str(base/'manifest.py'))
expected=json.loads((base/'expected.json').read_text())
if m['root'].hex()!=expected['journal']: raise ValueError('wrong historical root')
rows=json.loads((base/'h100.json').read_text())
print('const IMAGE:[u32;8]=',list(struct.unpack('<8I',m['image'])),';')
print('const SAMPLES:&[[u8;144]]=&[')
for row in rows:
    print(list(m['tree'](row['first'],row['last'])),',')
print('];')
