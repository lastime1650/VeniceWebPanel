"""Read and compare rendered JPEG pixels at fixed poses. No image is rewritten.
The result flags outliers for review. It is not a score for matching Seoul.
"""
from collections import Counter
from statistics import median
import argparse
import numpy as np
from PIL import Image
from residence_sources import root,save,load

def pixels(path,dimensions):
    with Image.open(path) as im:
        assert im.format=='JPEG' and im.size==dimensions,(path,im.size,dimensions)
        rgb=np.asarray(im,dtype=np.int16)
        assert rgb.shape==(dimensions[1],dimensions[0],3)
        # Large unpainted areas or a very dark frame can be a tile loading error.
        grey=rgb[::3,::3,1]
        assert grey.std()>3 and 3<grey.mean()<251,(path,grey.mean(),grey.std())
        return rgb

def compare(a,b):
    err=np.abs(a-b)
    return dict(mae=round(float(err.mean()),3),change=round(float((np.max(err,axis=2)>12).mean()),5))

def main(tag):
    qa=load(root/tag/'qa.json')
    frames={v['pose'][0]:v for v in qa['shots']}
    rows=[]
    for n in (70,71,72):
        sources=load(root/'baseline'/f'batch-{n}.json')['plan']['sites']
        for point in sources:
            for key in point['poses']:
                size=(1400,860) if point['photos'] else (1280,760)
                path=key+'.jpg'
                this=pixels(root/tag/path,size)
                field=frames[key].get('field',{}).get('file')
                if field:
                    pixels(root/tag/field,size)
                row=dict(key=key,site=point['id'],district=point['gu'],additional=bool(field))
                row.update(compare(this,pixels(root/'baseline'/path,size)))
                if tag=='dist':
                    row['dev']=compare(this,pixels(root/'final'/path,size))
                rows.append(row)
    assert len(rows)==170 and len({r['key'] for r in rows})==len(rows)
    result={'shots':len(rows),'additional':sum(r['additional'] for r in rows),
            'districts':dict(Counter(r['district'] for r in rows)),
            'note':'Pixel differences include light, LOD, exposure and temporal noise. No claim of survey accuracy.',
            'rows':rows}
    if tag=='dist':
        result['devMedian']=median(r['dev']['mae'] for r in rows)
        ordered=sorted(rows,key=lambda r:r['dev']['mae'],reverse=True)
        print('development to built, median and largest mean absolute RGB differences (8 bit)')
        print(result['devMedian'],[(r['key'],r['dev']['mae']) for r in ordered[:8]])
    save(root/tag/'pixels.json',result)
    print(tag,len(rows),result['additional'],len(result['districts']))
if __name__=='__main__':
    parser=argparse.ArgumentParser()
    parser.add_argument('tag',choices=['final','dist'])
    main(parser.parse_args().tag)
