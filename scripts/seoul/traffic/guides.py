"""Manual photo labels keyed by MOLIT register number and photo link digest. No photos in map data."""
from ground import *
from collections import Counter
# Cross-street name legible in the installation photo when the destination table omits it.
labels={40:'천호대로',41:'천호대로',69:'한천로',77:'문성로',88:'장승배기로',92:'장승배기로',
 94:'서달로',95:'서달로',101:'오목로',174:'삼양로',176:'한천로',177:'한천로',178:'한천로',
 241:'해등로',242:'해등로',373:'안암로',414:'오목로',416:'오목로',423:'신목로',427:'신목로',
 494:'은평터널로',497:'통일로',501:'은평로'}
distance={64:150,69:270,72:180,93:120,101:180,147:210,170:170,177:190,187:220,207:50,220:150,
 224:200,243:190,245:280,257:260,264:290,285:150,291:190,319:250,323:120,324:290,
 330:120,348:120,367:150,412:170,413:170,424:150,425:120,426:160,428:130,436:150,
 441:210,471:100,479:180,486:110,494:200,497:200,515:100,516:180,524:150,532:130,
 533:160,536:130,537:150,545:150,562:130,564:150,565:100,572:150,586:150,591:260,
 594:150,597:170,613:160,614:105,622:400}
source={s['id']:s for s in read(Path('public/road-signs/seoul-guide.json'))['signs']}
rows=read(Path(__file__).with_name('guides.json'))
refById={r['id']:r for r in read(work/'guide-list.json')}
decisions={};review=[]
for i,(id,layout,name) in enumerate(rows):
    item=source[id];photo=refById[id]
    assert name==photo['name'] and photo['format']=='03'
    available=(work/'guide-ref'/name).exists()
    if not available:layout='?'
    # Distinct street names on the two sides must not collapse to a shared name.
    bands=[next((d[1]for d in item['d'] if d[0]==turn),'') for turn in [3,2]]
    if i in labels:bands=[labels[i]]*2
    if layout=='B' and not any(bands):layout='S'
    if layout=='B' and i in (40,41):layout='S' # lettering unresolved
    if i==429:layout='g' # two rectangular faces, not a junction schematic
    if i==0:layout='S' # expressway with exit number and diagonal arrow
    if layout in 'gbBJ T'.replace(' ',''):
        data={'layout':layout}
        if i in [64,65,69,213,429,442,501]:data['singleArm']=True
        if i==501:data['place']='본서부병원앞'
        if i==213:data['english']={'천왕역':'Cheonwang Station','천왕2지구':'Cheonwang 2nd Residential Zn.'}
        if layout=='B':data['bands']=bands
        if i in distance and layout in 'BJT':data['metres']=distance[i]
        decisions[id]=data
    review.append([i,id,name,layout,available])
save(work/'guide.json',decisions)
save(ref/'guide-check.json',dict(records=len(source),photos=sum(r[-1]for r in review),applied=len(decisions),missingLink=sorted(set(source)-set(refById)),classes=dict(Counter(r[3]for r in review)),rows=review))
print(len(source),len(decisions),Counter(r[3]for r in review))
