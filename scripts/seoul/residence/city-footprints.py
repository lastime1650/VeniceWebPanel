"""Check ground plans separately from height-only edits, before considering
whether a contact is real or an existing map join. No imagery is fetched."""
import runpy, math
lib=runpy.run_path('scripts/seoul/residence/flats-spatial.py')
globals().update({k:v for k,v in lib.items() if not k.startswith('_')})
pack=load('footprints')
rows=pack['rows']
polygons=[polys(q['rings'])for q in rows]
tr=sh.STRtree(polygons)
contacts=[];roads=[];valid=0;covered=set()
for i,r in sorted(enumerate(rows[:pack['count']]),key=lambda q:q[1]['id']):
    p=polygons[i]
    assert p.is_valid and not p.is_empty and p.area>1,r['id']
    valid+=1
    for j,a,part,other in query(tr,p,.0001):
        if i==j:continue
        v=rows[j]
        k=tuple(sorted([r['id'],v['id']]))
        if k in covered:continue
        covered.add(k)
        contacts.append(dict(ref=k,area=round(a,5),changed=bool(r['change'] or v.get('change')),base=[r['base'],v['base']],names=[r['name'],v['name']]))
    overlaps=clear(p)
    if overlaps:roads.append(dict(id=r['id'],name=r['name'],changed=r['change'],area=overlaps))
fresh=sum(r['fresh']for r in rows[:pack['count']])
changed=sum(r['change']for r in rows[:pack['count']])
counts=dict(checked=valid,fresh=fresh,geometryChanged=changed-fresh,nearby=len(rows)-valid,
    newPlanContacts=sum(v['changed'] for v in contacts),newPlanHD=sum(v['changed']for v in roads),
    existingContacts=sum(not v['changed'] for v in contacts),existingHD=sum(not v['changed']for v in roads))
store('overlap',dict(summary=counts,contacts=contacts,hd=roads))
print(counts)
print([v for v in contacts if v['changed']][:7])
print([v for v in roads if v['changed']][:7])
