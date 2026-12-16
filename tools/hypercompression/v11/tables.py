"""Create both public-key tables from the pinned handover. Never accept custom keys."""
from pathlib import Path
import struct, hashlib, sys
roster=Path(sys.argv[1]).read_bytes()[:55308]
if hashlib.sha256(roster).hexdigest()!='3609dd2a0906ff21f75fc6b0771af7c35fc3e3a5d0bbc520851683c34fd4ff6b':
    raise ValueError("unexpected roster")
out=Path(sys.argv[2])
(out/'slh.bin').write_bytes(b''.join(roster[23436+i*2656+2592:23436+(i+1)*2656] for i in range(12)))
q=8380417
for name,k,l in [('65',6,5),('87',8,7)]:
    table=bytearray()
    for i in range(12):
        off=1953*i+1 if k==6 else 23436+2656*i
        pk=roster[off:off+32+320*k]
        table.extend(hashlib.shake_256(pk).digest(64))
        for row in range(k):
            for col in range(l):
                buf=hashlib.shake_128(pk[:32]+bytes([col,row])).digest(168*8)
                vals=[int.from_bytes(buf[j:j+3],'little')&0x7fffff for j in range(0,len(buf),3)]
                table.extend(struct.pack('<256I',*[x for x in vals if x<q][:256]))
            t=int.from_bytes(pk[32+320*row:352+320*row],'little')
            x=[((t>>(10*j))&1023)<<13 for j in range(256)]
            z=0
            for half in (128,64,32,16,8,4,2,1):
                for j in range(0,256,half*2):
                    z+=1
                    root=pow(1753,int(f'{z:08b}'[::-1],2),q)
                    for a in range(j,j+half):
                        u,v=x[a],x[a+half]*root
                        x[a],x[a+half]=(u+v)%q,(u-v)%q
            table.extend(struct.pack('<256I',*[(-v)%q for v in x]))
    (out/('ml'+name+'.bin')).write_bytes(table)
