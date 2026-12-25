from ground import *
import math
sites=[]
def site(tile,label,obj,selector):
    g=ground(tile)
    fac=read(rd/'fac'/(tile+'.json'))['items']
    poles={r['id']:r for r in fac if r['t']=='C6'}
    def check(x,z):return inside(g,2,x,z) and not inside(g,0,x,z) and not inside(g,1,x,z)
    if obj in ('sign','signal','ped'):
        for h in fac:
            if h.get('post') not in poles or h['y']==None or h['hdg']==None:continue
            p=poles[h['post']];x,z=p['x'],p['z']
            if not check(x,z) or p['y']==None:continue
            dist=math.hypot(h['x']-x,h['z']-z)
            if obj=='signal' and (h['t']!='C1' or h['type']!=selector or not 3<dist<10 or not 4.85<h['y']-p['y']<6.4):continue
            if obj=='ped' and (h['t']!='C1' or h['type']!='11' or dist>1):continue
            if obj=='sign' and (h['t']!='B1' or dist>.8 or not (h.get('rem')==selector or h.get('sub')==selector) or not 1.92<h['y']-p['y']<3.2):continue
            if obj=='sign' and sum(v.get('post')==p['id'] for v in fac)>1:continue
            if obj=='signal':x,z=h['x'],h['z']
            s=dict(id=obj+'-'+selector,label=label,kind=obj,x=x,z=z,yaw=-float(h['hdg']),height=round(h['y']-p['y'],3),record=h['id'])
            break
        else:raise ValueError((tile,obj,selector))
    else:
        rows=read(op/(tile+'.json'))[obj]
        candidates=[(x,z,a) for x,z,a,*_ in rows if check(x,z)]
        x,z,a=max(candidates,key=lambda r:sum(inside(g,0,r[0]+t*math.sin(math.radians(r[2])),r[1]+t*math.cos(math.radians(r[2]))) for t in (2,3,4,6)))
        s=dict(id=obj+'-'+selector,label=label,kind=obj,x=x,z=z,yaw=a,height={'lamp':9,'smartPole':9.5,'cctv':5.55,'secLamp':5.75}[obj])
    sites.append(s)
    print(s)
if __name__=='__main__':
    site('-2_-2','4구 차량 신호','signal','2')
    site('-2_-2','실측 가로등','lamp','east')
    site('-13_-6','제한속도','sign','50')
    site('-13_-6','주정차 단속 카메라','cctv','west')
    site('-7_-9','3구 차량 신호','signal','1')
    site('-7_-9','보행 신호','ped','11')
    site('2_-4','횡단보도 표지','sign','횡단보도')
    site('2_-4','스마트폴','smartPole','east')
    site('2_-4','보안등','secLamp','east')
    site('-15_-4','실측 가로등과 지면','lamp','west')
    save(ref/'sites.json',sites)
