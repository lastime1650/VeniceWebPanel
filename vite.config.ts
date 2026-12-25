import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

// ── 글래스 UI (Liquid Glass) 시험판: `vite --mode glass` / `vite build --mode glass` → dist-glass/ (46675 에서 확인)
//  src/glass/ 는 src/ 위에 겹치는 층: src/glass/X 가 있으면 그것을, 없으면 src/X 를 씀 (상대 경로 import 도 같은 규칙).
//  기본 빌드(3847 이 내는 dist/)는 src/glass/ 를 전혀 쓰지 않음 → 승인 전까지 3847 화면은 그대로.
const SRC = fileURLToPath(new URL('./src', import.meta.url)).replace(/\\/g, '/');
const OVL = SRC + '/glass';
function glassOverlay(): Plugin {
  const norm = (p: string) => p.replace(/\\/g, '/').split('?')[0];
  return {
    name: 'glass-overlay',
    enforce: 'pre',
    async resolveId(source, importer, opts) {
      let imp = importer ? norm(importer) : '';
      let src = source;
      if (src.startsWith('/src/')) { src = SRC + src.slice(4); imp = ''; }
      else if (!src.startsWith('.') || !imp) return null;
      if (imp.startsWith(OVL + '/')) imp = SRC + imp.slice(OVL.length);   // 겹친 파일도 제자리(src/)에 있는 것처럼 상대 경로를 풂
      else if (imp && !imp.startsWith(SRC + '/')) return null;
      const r = await this.resolve(src, imp || undefined, { ...opts, skipSelf: true });
      if (!r || r.external) return r;
      const id = norm(r.id);
      if (!id.startsWith(SRC + '/') || id.startsWith(OVL + '/')) return r;
      const ov = OVL + id.slice(SRC.length);
      return fs.existsSync(ov) ? path.normalize(ov) : r;
    },
  };
}

// ── public/ 새 파일 즉시 제공 (2026-12-12, 메인)
//  vite 6 은 서버 시작 때 public 파일 목록(Set)을 만들고 감시 이벤트로만 고침. 원자적 쓰기(임시 파일 → rename)로
//  새로 생긴 파일은 Windows 에서 add 이벤트를 놓쳐 목록에 없고, 요청이 SPA html(200) 로 떨어짐(식생 세션 발견).
//  서버 시작 뒤 쓰인 public 파일만 여기서 디스크를 직접 보고 내줌. 시작 전부터 있던 파일은 지금처럼 vite 가 냄.
/** 감시 오류 방어 (오케스트레이터 2026-12-14): Windows에서 원자 쓰기 임시 파일(tmpXXXX, *.tmp)을 감시하다 EBUSY가 나면
 *  chokidar가 'error'를 내는데 듣는 쪽이 없어 dev 서버가 통째로 죽었다(2026-12-14 19:24, 20:14). 오류는 한 번씩 기록만 하고 서버는 계속 돈다. */
function watcherErrorGuard(): Plugin {
  return {
    name: 'watcher-error-guard',
    apply: 'serve',
    configureServer(server) {
      const seen = new Set<string>();
      server.watcher.on('error', (e: any) => {
        const key = `${e?.code ?? ''} ${e?.path ?? e?.filename ?? ''}`.trim() || String(e);
        if (seen.has(key)) return;
        seen.add(key);
        console.warn(`[watcher-error-guard] ${key}`);
      });
    },
  };
}

function livePublicFiles(): Plugin {
  const TYPES: Record<string, string> = {
    '.json': 'application/json', '.geojson': 'application/json', '.glb': 'model/gltf-binary', '.gltf': 'model/gltf+json',
    '.bin': 'application/octet-stream', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
    '.webp': 'image/webp', '.avif': 'image/avif', '.ktx2': 'image/ktx2', '.svg': 'image/svg+xml',
    '.wasm': 'application/wasm', '.js': 'text/javascript', '.mjs': 'text/javascript', '.css': 'text/css',
    '.txt': 'text/plain; charset=utf-8', '.csv': 'text/csv; charset=utf-8', '.html': 'text/html; charset=utf-8',
    '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.ogg': 'audio/ogg', '.mp4': 'video/mp4', '.webm': 'video/webm',
    '.gz': 'application/gzip', '.pbf': 'application/x-protobuf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.ttf': 'font/ttf',
  };
  return {
    name: 'live-public-files',
    apply: 'serve',
    configureServer(server) {
      const dir = server.config.publicDir;
      if (!dir) return;
      const root = path.resolve(dir);
      const started = Date.now() - 5000;
      server.middlewares.use((req, res, next) => {
        if (req.method !== 'GET' && req.method !== 'HEAD') return next();
        const url = req.url || '';
        const q = url.indexOf('?');
        if (q >= 0 && /[?&](import|url|raw|worker|sharedworker|inline)(&|=|$)/.test(url.slice(q))) return next();
        let p = q >= 0 ? url.slice(0, q) : url;
        if (p.startsWith('/@') || p.endsWith('/')) return next();
        try { p = decodeURI(p); } catch { /* keep raw */ }
        const file = path.resolve(root, '.' + p);
        if (!file.startsWith(root + path.sep)) return next();
        let st: fs.Stats;
        try { st = fs.statSync(file); } catch { return next(); }
        if (!st.isFile() || Math.max(st.mtimeMs, st.birthtimeMs) < started) return next();
        res.statusCode = 200;
        res.setHeader('Content-Type', TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream');
        res.setHeader('Content-Length', String(st.size));
        res.setHeader('Cache-Control', 'no-cache');
        if (req.method === 'HEAD') { res.end(); return; }
        const s = fs.createReadStream(file);
        s.on('error', () => { if (!res.headersSent) next(); else res.destroy(); });
        s.pipe(res);
      });
    },
  };
}

export default defineConfig(({ mode }) => {
  const glass = mode === 'glass';
  return {
  plugins: [...(glass ? [glassOverlay()] : []), react(), tailwindcss(), livePublicFiles(), watcherErrorGuard()],
  define: { __GLASS__: JSON.stringify(glass) },
  // 글래스 시험판은 public/(지도·텍스처 수 GB)을 복사하지 않음 — 46675 서버가 없는 파일은 3847 로 넘김
  ...(glass ? { publicDir: false as const } : {}),
  // 앱 진입점만 스캔 (vrm-studio/, bench/ 의 독립 HTML은 CDN import를 쓰므로 제외)
  optimizeDeps: {
    entries: ['index.html'],
  },
  server: {
    // 서버가 계속 쓰는 data/ 등은 감시 제외 → 개발 중 페이지가 저절로 새로고침되는 문제 방지
    watch: {
      // refs/ (캡처·비교·잠금 파일)와 간판 작업물은 렌더 도중 써도 열린 maplab 페이지를 새로고침하지 않게
      ignored: ['**/backup/**', '**/docs/**', '**/*.tmp', '**/data/**', '**/bench/**', '**/vrm-studio/**', '**/research_notes/**', '**/reports/**', '**/dist/**', '**/models/**', '**/server/**', '**/refs/**', '**/public/replica/signs/**', '**/public/replica/yangjae.signs.json', '**/dist-glass/**', '**/pipelines/**', '**/.tmp.driveupload/**', '**/release/**'],
    },
    host: glass ? '127.0.0.1' : '0.0.0.0',
    port: glass ? 5191 : 5173,
    proxy: {
      // 실시간 캐릭터 대화 라우트: 기본은 본 서버, 개발 중에는 RT_TARGET으로 별도 서버 지정 가능
      '/api/rt': {
        target: process.env.RT_TARGET || 'http://127.0.0.1:3847',
        changeOrigin: true,
      },
      // 실제 서울 맵 자료: 실시간 라우트와 같은 서버로
      '/api/seoul': {
        target: process.env.RT_TARGET || 'http://127.0.0.1:3847',
        changeOrigin: true,
      },
      '/api': {
        target: 'http://127.0.0.1:3847',
        changeOrigin: true,
      },
      '/media': {
        target: 'http://127.0.0.1:3847',
        changeOrigin: true,
      },
    },
  },
  build: glass ? {
    outDir: 'dist-glass',
    emptyOutDir: true,
    rollupOptions: { input: { index: fileURLToPath(new URL('./index.html', import.meta.url)) } },
  } : {
    outDir: 'dist',
    emptyOutDir: true,
    // 앱 + 맵 실험실 (폰에서 https://…/maplab/ 로 열기 — 사용자 결정 2026-12-10)
    rollupOptions: {
      input: {
        index: fileURLToPath(new URL('./index.html', import.meta.url)),
        maplab: fileURLToPath(new URL('./maplab/index.html', import.meta.url)),
        beta: fileURLToPath(new URL('./beta/index.html', import.meta.url)),
        // The voice of the phone app's small chat (no picture of its own)
        handsfree: fileURLToPath(new URL('./handsfree/index.html', import.meta.url)),
        // The 3D character that stands on the phone's screen meanwhile
        character: fileURLToPath(new URL('./handsfree/character.html', import.meta.url)),
      },
    },
  },
};
});
