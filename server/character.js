// The 3D character of the hands-free talk: the user's own VRM file, or the sample.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';

const SAMPLE = 'https://pixiv.github.io/three-vrm/packages/three-vrm/examples/models/VRM1_Constraint_Twist_Sample.vrm';
const LARGEST = 200 * 1024 * 1024;
const refuse = (message, status) => Object.assign(new Error(message), { status });

export function characterRoutes(app, dir) {
  const file = path.join(dir, 'character.vrm'), at = '/api/mobile/character';
  const now = () => { const s = fs.existsSync(file) ? fs.statSync(file) : null; return { own: Boolean(s), size: s?.size || 0 }; };
  app.get(at, (req, res) => {
    if (req.query.about) return res.json(now());
    res.setHeader('Cache-Control', 'no-cache');
    if (!now().own) return res.redirect(302, SAMPLE);
    res.setHeader('Content-Type', 'model/gltf-binary');
    res.sendFile(file);
  });
  app.put(at, async (req, res) => {
    const tmp = `${file}.${crypto.randomUUID()}.tmp`;
    let size = 0, head = Buffer.alloc(0);
    try {
      fs.mkdirSync(dir, { recursive: true });
      await pipeline(req, async function* (source) {
        for await (const part of source) {
          if ((size += part.length) > LARGEST) throw refuse('200MB보다 큰 파일은 쓸 수 없어요.', 413);
          if (head.length < 4) {
            head = Buffer.concat([head, part.subarray(0, 4)]);
            if (head.length >= 4 && head.toString('latin1', 0, 4) !== 'glTF') throw refuse('VRM 파일이 아니에요.', 400);
          }
          yield part;
        }
      }, fs.createWriteStream(tmp));
      if (size < 1000) throw refuse('VRM 파일이 아니에요.', 400);
      fs.renameSync(tmp, file);
      res.json(now());
    } catch (e) {
      if (!res.headersSent && !res.destroyed) res.status(e.status || 500).json({ error: e.message });
    } finally { fs.rm(tmp, { force: true }, () => {}); }
  });
  app.delete(at, (_req, res) => { fs.rmSync(file, { force: true }); res.json(now()); });
}
