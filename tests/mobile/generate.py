"""Run in a temporary copy of dist/ beside check.html. Uses only Python stdlib."""
from zipfile import ZipFile
import struct,zlib
def chunk(k,b):
 return struct.pack('>I',len(b))+k+b+struct.pack('>I',zlib.crc32(k+b))
def png(i):
 w,h=(2400,6200) if i==20 else (900,(1200,1650,950,1380,2150)[i%5])
 pixels=b'\0'+bytes((i*21%255,i*14%255,120))*w
 return b'\x89PNG\r\n\x1a\n'+chunk(b'IHDR',struct.pack('>2I5B',w,h,8,2,0,0,0))+chunk(b'IDAT',zlib.compress(pixels*h,2))+chunk(b'IEND',b'')
img=[png(i) for i in range(15)]
for name,c in [('part2.zip',8),('part10.zip',0)]:
 with ZipFile(name,'w',compression=c) as z:
  for i in range(500,0,-1):
   data=png(20) if c==0 and i==1 else (img[i%15] if i!=370 else b'invalid')
   z.writestr('section'+str((i-1)//50+1)+'/page'+str(i)+'.png',data)
