// 실시간 대화 기억의 "범위" — 같은 캐릭터(페르소나)라도 누구와의 기억인지 나눈다
//
//  · 본 서버(3847)·개발 서버: 범위 없음 → 예전과 똑같이 sha1(페르소나) 로 data/rt-memory/ 에 저장
//  · 공개 베타 서버(beta-server.js): 요청마다 rtScope.run({ ns: 기기ID, dir: 'beta/rt-memory' }, …)
//      → 방문자(기기)마다 따로 기억, 저장 폴더도 따로
//  요청 안에서 시작한 비동기 작업(기억 정리·회상 미리 찾기)도 같은 범위를 이어받는다 (AsyncLocalStorage).
import { AsyncLocalStorage } from 'node:async_hooks';
import crypto from 'node:crypto';
import path from 'node:path';
import { DATA_DIR } from './config.js';

export const rtScope = new AsyncLocalStorage();

/** 기억 파일 이름 (16자) — 범위가 없으면 예전 memId 와 같은 값 */
export function scopedId(persona) {
  const s = rtScope.getStore();
  const key = (s?.ns ? `${s.ns}\u0000` : '') + String(persona || '').trim();
  return crypto.createHash('sha1').update(key).digest('hex').slice(0, 16);
}

/** 기억 폴더 — 범위가 없으면 data/rt-memory */
export function scopedDir() {
  const s = rtScope.getStore();
  return path.join(DATA_DIR, s?.dir || 'rt-memory');
}
