# imp_n 알파 = 수관 AO (간접광만, 2026-12-09) — 법선처럼 번져 채움
# 임포스터 아틀라스: 알파 0 자리의 색·법선을 칸 안 이웃 값으로 번져 채움 (알파는 그대로), 칸 경계는 넘지 않음
#  python scripts/seoul/tree-imp-fill.py imp_c.png imp_n.png <cell>
import sys
import numpy as np
from PIL import Image
from scipy import ndimage
c_p, n_p, cell = sys.argv[1], sys.argv[2], int(sys.argv[3])
C = np.asarray(Image.open(c_p).convert('RGBA')).copy(); Nn = np.asarray(Image.open(n_p).convert('RGBA')).copy()
A = C[..., 3] > 127
H, W = A.shape
for y in range(0, H, cell):
    for x in range(0, W, cell):
        a = A[y:y + cell, x:x + cell]
        if not a.any(): continue
        _, (iy, ix) = ndimage.distance_transform_edt(~a, return_indices=True)
        for img in (C, Nn):
            blk = img[y:y + cell, x:x + cell, :4 if img is Nn else 3]
            blk[:] = blk[iy, ix]
C[..., 3] = np.where(A, 255, 0)
Image.fromarray(C).save(c_p, optimize=True); Image.fromarray(Nn).save(n_p, optimize=True)
print('filled', c_p)
