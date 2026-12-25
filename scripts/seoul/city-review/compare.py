"""Compare the two runtime builds and the baseline under identical camera poses.
Image change is a cue for visual review only, never a realism score."""
import cv2,sys
from stock import *
cv2.setNumThreads(1)

def run():
    keys=sorted(load(out/'audit.json')['poses'])
    partial='--partial' in sys.argv
    metrics=[]
    for key in keys:
        if partial and not (out/'dist'/(key+'.jpg')).exists():continue
        images=[cv2.imread(str(out/tag/(key+'.jpg')),cv2.IMREAD_COLOR) for tag in ['baseline','final','dist']]
        assert all(im is not None and im.shape==images[0].shape for im in images),key
        # Remove only the image footer (source credit and dynamic UI).
        base,dev,dist=(im[:-18] for im in images)
        delta=cv2.absdiff(dev,dist)
        metrics.append(dict(key=key,devDistMean=round(delta.mean(),3),
            devDistPixelsOver20=round(100*np.mean(delta.max(axis=2)>20),4),
            beforeAfterMean=round(cv2.absdiff(base,dist).mean(),3)))
    metrics.sort(key=lambda v:-v['devDistMean'])
    print(len(metrics),metrics[:5])
    if not partial:
        assert len(metrics)==56
        save(out/'image-delta.json',dict(samples=len(metrics),median=round(float(np.median([row['devDistMean'] for row in metrics])),3),views=metrics))
if __name__=='__main__':run()
