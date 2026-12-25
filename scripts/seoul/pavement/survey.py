from stock import *
def build():
    b2={}
    for e in stream('B2'):
        a=e['attr']
        b2[e['id']]=(a['Kind'],a['Type'],a.get('L_LinkID',''),a.get('R_LinkID',''),e['set'])
    dump('b2',b2)
    summary=Counter();outside=0;overhang=0;missing=0;ids=defaultdict(list)
    for k,j,(st,s,c,y,ls)in allrows(0):
        i,h=map(int,k.split('_'))
        mid=(c[1:]+c[:-1])*.5
        extent=np.abs(mid-[i*1000+500,h*1000+500])
        outside+=int(((extent[:,0]>500)|(extent[:,1]>500)).any())
        if mid.size:overhang=max(overhang,float(extent.max()-500))
        if len(ls)==0:missing+=1;continue
        for label,ss,ee,*_ in ls:
            ids[label].append((k,j,ss,ee,st))
            if label not in b2:missing+=1;continue
            summary[st,b2[label][0]]+=1
    print('outside',outside,overhang,missing)
    print(summary.most_common(34))
    dump('lines',ids)
    print('multi',len(ids),sum(len(v)>1 for v in ids.values()))
    print('examples',next(v for v in ids.values()if len(v)>2)[:4])
if __name__=='__main__':build()
