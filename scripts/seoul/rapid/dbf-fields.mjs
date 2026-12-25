import fs from 'node:fs';
import iconv from 'iconv-lite';
const f = process.argv[2];
const fd = fs.openSync(f, 'r');
const hd = Buffer.alloc(32); fs.readSync(fd, hd, 0, 32, 0);
const nRec = hd.readUInt32LE(4), hLen = hd.readUInt16LE(8), rLen = hd.readUInt16LE(10);
const hb = Buffer.alloc(hLen); fs.readSync(fd, hb, 0, hLen, 0);
const fields = [];
for (let p = 32, off = 1; p + 32 <= hLen && hb[p] !== 0x0d; p += 32) { const name = hb.slice(p, p + 11).toString('latin1').replace(/\0.*$/, ''); fields.push({ name, type: String.fromCharCode(hb[p+11]), off, len: hb[p + 16] }); off += hb[p + 16]; }
console.log(nRec, rLen, fields.map(f=>`${f.name}:${f.type}${f.len}`).join(' '));
const rec = Buffer.alloc(rLen);
const stats = {};
const N = Math.min(nRec, 200000);
for (let i = 0; i < N; i++) {
  fs.readSync(fd, rec, 0, rLen, hLen + Math.floor(i * nRec / N) * rLen);
  for (const fl of fields) { const v = iconv.decode(rec.slice(fl.off, fl.off+fl.len), 'cp949').trim(); const s = (stats[fl.name] ??= { fill: 0, ex: [] }); if (v && v !== '0' && v !== '0.0' && !/^0\.0+$/.test(v)) { s.fill++; if (s.ex.length < 4 && Math.random() < 0.01) s.ex.push(v); } }
}
for (const [k, s] of Object.entries(stats)) console.log(k, (s.fill / N * 100).toFixed(1) + '%', JSON.stringify(s.ex));
