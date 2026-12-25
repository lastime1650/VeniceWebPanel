// 개발용: 실시간 대화 라우트(/api/rt/*)만 따로 띄우는 서버.
// 본 서버(3847)를 재시작하지 않고 새 라우트를 시험할 때 사용:
//   node server/rt-dev-server.js   (기본 포트 3848)
//   RT_TARGET=http://127.0.0.1:3848 npx vite
import express from 'express';
import multer from 'multer';
import { registerRealtimeRoutes } from './realtime.js';

const app = express();
app.use(express.json({ limit: '10mb' }));
const upload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 20 * 1024 * 1024 } });
registerRealtimeRoutes(app, upload);

const PORT = Number(process.env.RT_PORT) || 3848;
app.listen(PORT, '127.0.0.1', () => console.log(`rt dev server on http://127.0.0.1:${PORT}`));
