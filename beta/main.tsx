// 베타: 서울(양재역 사거리)에 사는 그녀와 영상통화 — 통화 화면만 (에이전트 스튜디오 없이)
//  서버: server/beta-server.js (3850) 가 이 페이지와 /api/rt·/api/seoul 만 엶. 개발 중에는 vite 5173/beta/ 에서.
import React from 'react';
import ReactDOM from 'react-dom/client';
import { CharacterTalkView } from '../src/character/CharacterTalkView';
import '../src/index.css';

// 무대는 서울로 (주소에 ?scene= 가 없으면)
if (!new URLSearchParams(location.search).get('scene')) localStorage.setItem('rt.scene', 'seoul');

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <div className="h-full w-full">
      <CharacterTalkView />
    </div>
  </React.StrictMode>,
);
