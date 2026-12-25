"""Uncertainties retained as records, never counted as successful reconstructions."""
from stock import *
from contacts import visible
from shapely.ops import substring
from direction import tangent
def check():
    verify=read(ref/'check.json')
    plan=read(ref/'placement.json')
    patches=json.loads(gzip.decompress(Path('public/seoul-pavement/paint-v1.bin').read_bytes()))['tiles']
    tally=Counter();items=[];headings=[]
    for v in cached('arrows'):
        k,i,code,kind,x,z,ang,l,w,y,link,d,b,source,_=v
        a=patches.get(k,{}).get('a',{}).get(str(i),ang)
        if a is None:continue
        if b is None:
            headings.append([code,kind,x,z,link]);continue
        delta=a[0] if isinstance(a,list) else a
        if cos(delta-ang)<0:tally[source+'Flip']+=1
        tally[source]+=1
    assert len(headings)==verify['arrows']['unknown']
    contacts=read(ref/'contacts.json')
    b3=cached('b3')
    ids={r[2]for r in contacts}
    raw={e['id']:line(e['parts'][0][:,[0,2,1]]) for e in stream('B2')if e['id'] in ids}
    for key,i,code,kind,arrow,a,b,state in contacts:
        if state=='ink':continue
        st,s0,c,y,labels=data(key)[0][i];road=line(c);q=road.interpolate((a+b)/2)
        g=raw[code];z=g.interpolate(g.project(q)).z
        dz=round(abs(z-b3[arrow][1]),3)
        mode='level' if dz>1.5 else 'unresolved'
        tally[mode]+=1
        items.append(dict(tile=key,run=i,line=code,kind=kind,glyph=arrow,x=q.x,z=q.y,vertical=dz,mode=mode))
    # A2 tapers can run close to an adjacent boundary. Keep both records and
    # identify whether a dash was present on this exact, source-supported span.
    center=[]
    for k,i,a,b,kind,id_,link,x,z,d,linked,adj,le,ri,reason in read(ref/'center.json')['rows']:
        if reason!='candidate':continue
        st,s0,c,y,ls=data(k)[0][i]
        center.append(dict(tile=k,run=i,x=x,z=z,line=id_,lane=link,linked=linked,kind=kind,vertical=d,
                           neighbours=adj,length=round(b-a,3),paint=round(visible(ix['styles'][st],s0,a,b),3)))
    save(ref/'exceptions.json',dict(counts=tally,heading=headings,contacts=items,center=center))
    print(tally)
if __name__=='__main__':check()
