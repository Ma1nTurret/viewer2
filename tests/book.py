from io import BytesIO
from zipfile import ZipFile
import sys
f=BytesIO()
with ZipFile(f,'w',compression=int(sys.argv[1])) as z:
 for i in reversed(range(1,501)):
  z.writestr('권'+str((i-1)//100+1)+'/p'+str(i)+'.png',b'\x89PNG\r\n\x1a\n\x00\x00\x00\rIHDR'+(1600).to_bytes(4,'big')+(2400).to_bytes(4,'big')+bytes(20000))
 z.writestr('__MACOSX/1.png','ignore')
 z.writestr('info.txt','text')
sys.stdout.buffer.write(f.getvalue())
