"""Paved private sidewalks entirely inside mapped residential parcels.
Recheck this small source subset separately. A public sidewalk, crossing, or
cycleway must never be promoted just because an estate boundary is nearby.
"""
from importlib import import_module
import json,math
from pathlib import Path
import shapely as sh
import numpy as np
b=import_module('garden-bake')
geo=b.geo

def private_links():
    candidates=set()
    for f in sorted(geo.src.osm.glob('*.ndjson')):
        i,j=map(int,f.stem.split('_'))
        if i< -8 or i>1 or j< -6 or j>2:continue
        with f.open('rb') as stream:
            for line in stream:
                if b'"access":"private"' not in line or b'"footway":"sidewalk"' not in line:continue
                if b'"highway":"footway"' not in line:continue
                item=json.loads(line)
                tags=item['tags']
                if item['type']!='way' or tags.get('surface') in ('sand','unpaved','dirt','earth','ground','grass','gravel'):continue
                if tags.get('foot')=='no' or tags.get('indoor')=='yes':continue
                candidates.add('w'+str(item['id']))
    return candidates

def rebuild():
    _,sites,parcels,active=geo.load_sites()
    b.sites=sites;b.parcels=parcels
    selected=set();keys=set();total=0.
    for fid in sorted(private_links()):
        row=geo.osm.execute("select wkb from f where source=? and kind='walk'",(fid,)).fetchone()
        if not row:continue
        geom=sh.from_wkb(row[0])
        if geom.is_empty or geom.geom_type!='LineString':continue
        regions=[parcels.geometries[j] for j in parcels.query(geom,predicate='intersects') if sites[j][0]>=2]
        if not regions or not sh.union_all(regions).buffer(.45).covers(geom):continue
        selected.add(fid)
        total+=geom.length
        x,z,X,Z=geom.bounds
        for i in range(math.floor((x-b.H-4)/1000),math.floor((X+b.H+4)/1000)+1):
            for j in range(math.floor((z-b.H-4)/1000),math.floor((Z+b.H+4)/1000)+1):
                if (i,j) in active:keys.add((i,j))
    data={}
    source=geo.features
    def with_private(bounds):
        for kind,r,g,fid in source(bounds):
            if fid in selected and kind=='walk':kind='walkPaver'
            yield kind,r,g,fid
    try:
        geo.features=with_private
        for i,j in sorted(keys):
            data[f'{i}_{j}']=b.bake(i,j)
    finally:
        geo.features=source
    return data,dict(ways=len(selected),lengthM=round(total,1),tiles=sorted(data),source=sorted(selected))
