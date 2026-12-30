import './glass/motion';   // 맨 먼저: 글래스 UI 가 움직임 설정을 묻기 전에 (Windows 애니메이션 효과가 꺼져 있어도 움직이게)
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { MIRROR, setGlassTempo } from './components/liquid-glass/engine';
import { glassPrefs } from './glass/prefs';
import './index.css';
import './glass/glass.css';
import { watchScreenRoom } from './viewport';

document.documentElement.classList.add('glass-ui');
if (glassPrefs.lite()) {
  document.documentElement.classList.add('glass-lite');
} else {
  setGlassTempo('quick');
  // Reflect the current surroundings directly. Cross-fading two rim snapshots
  // reads the canvas back to the CPU on every refresh of every clear button.
  MIRROR.fade = 0;
}

watchScreenRoom();

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <App />
  </React.StrictMode>
);

if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  });
}
