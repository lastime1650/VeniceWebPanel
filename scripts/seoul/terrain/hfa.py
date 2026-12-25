"""최소 ERDAS IMAGINE (.img, HFA) 읽기 — 압축 없는 한 밴드 (NGII 공개 DEM 90 m). GDAL 없이 (terrain-core 2026-12-14)."""
import struct, numpy as np
def read(path):
    b = open(path, 'rb').read(); assert b[:15] == b'EHFA_HEADER_TAG'
    hp = struct.unpack_from('<I', b, 16)[0]; ver, freel, root, ehl, dic = struct.unpack_from('<iIIiI', b, hp)
    ents = {}
    def walk(off, path=''):
        while off:
            nxt, prv, par, ch, dat, dsz = struct.unpack_from('<IIIIIi', b, off)
            name = b[off + 24:off + 88].split(b'\0')[0].decode('latin1'); typ = b[off + 88:off + 120].split(b'\0')[0].decode('latin1')
            ents.setdefault(typ, []).append(dict(name=name, path=path + '/' + name, data=dat, size=dsz))
            if ch: walk(ch, path + '/' + name)
            off = nxt
    walk(root)
    L = ents['Eimg_Layer'][0]; w, h, lt, pt, bw, bh = struct.unpack_from('<iiHHii', b, L['data'])
    S = ents['Edms_State'][0]; d = S['data']; nvb, nob, nxo, ct = struct.unpack_from('<iiiH', b, d)
    cnt, ptr = struct.unpack_from('<II', b, d + 14); bi = []
    for k in range(cnt):
        fc, o, sz, lv, c = struct.unpack_from('<hIIHH', b, ptr + k * 14); bi.append((o, sz, lv, c))
    dt = {9: '<f4', 10: '<f8', 3: 'u1', 4: '<i2', 5: '<u2', 6: '<i4', 7: '<u4'}.get(pt)   # EPT_f32 = 9
    assert dt, f'pixelType {pt}'
    nbx = (w + bw - 1) // bw; nby = (h + bh - 1) // bh; out = np.full((nby * bh, nbx * bw), np.nan, np.float32)
    for k, (o, sz, lv, c) in enumerate(bi):
        if not lv or c: continue
        a = np.frombuffer(b, dt, bw * bh, o).reshape(bh, bw); by, bx = divmod(k, nbx); out[by * bh:(by + 1) * bh, bx * bw:(bx + 1) * bw] = a
    meta = {}
    if 'Eprj_MapInfo' in ents:
        m = ents['Eprj_MapInfo'][0]['data']; meta['mapinfo_raw'] = b[m:m + ents['Eprj_MapInfo'][0]['size']]
    return out[:h, :w], dict(w=w, h=h, pixelType=pt, block=(bw, bh), compressed=sorted(set(c for _, _, _, c in bi)), types=sorted(ents), **meta)
if __name__ == '__main__':
    import sys; a, m = read(sys.argv[1]); print(a.shape, np.nanmin(a), np.nanmax(a), {k: v for k, v in m.items() if k != 'mapinfo_raw'}); print(m.get('mapinfo_raw', b'')[:200])
