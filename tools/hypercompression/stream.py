"""Bundle the local codec modules for python3 -IBu - without installing files."""
from pathlib import Path
import sys

print('import types,sys')
for name in ('ahp','tree2','codec2'):
    if Path(name+'.py').exists():
        print(f"{name}=sys.modules['{name}']=types.ModuleType('{name}')")
        print(f"exec({Path(name+'.py').read_text()!r},{name}.__dict__)")
print(Path(sys.argv[1]).read_text())
