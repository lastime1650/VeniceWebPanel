"""Read local 1:5000 DBF address fields intentionally absent in rapid/ngii.
RDnm is a road number scoped by gu, not itself a street name.
"""
from pathlib import Path
import numpy as np,struct,json
F=Path('data/seoul/src/ngii/contin5000/x_N3A_B0010000/N3A_B0010000.dbf')
with F.open('rb')as q:
 n,h,r=struct.unpack('<IHH',q.read(32)[4:12]);fl=[('_','S1')]
 while True:
  f=q.read(32)
  if f[0]==13:break
  fl.append((f[:11].split(b'\0')[0].decode(),'S%d'%f[16]))
arr=np.memmap(F,dtype=np.dtype(fl),mode='r',offset=h,shape=n)
de=lambda row,k:row[k].decode('cp949','replace').strip()
def ngAddress(i):
 row=arr[i]
 return {'bj':de(row,'BJCD'),'roadCode':de(row,'RDNM'),'mainNo':int(de(row,'BONU') or 0),'subNo':int(de(row,'BUNU') or 0),'alias':de(row,'ANNO'),'name':de(row,'NAME'),'floor':de(row,'NMLY')}
def subset(ids):
 match=np.isin(np.char.strip(arr['UFID']),np.array([i.encode('ascii') for i in ids],dtype='S34'))
 return {de(arr[i],'UFID'):ngAddress(i) for i in np.flatnonzero(match)}
