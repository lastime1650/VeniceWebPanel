import React from 'react';
import {
  FileCode2,
  GitBranch,
  Globe,
  Download,
  Brain,
  BookOpen,
  Minimize2,
  Code2,
  Bug,
  FilePlus2,
  Swords,
  Mic,
  Plus,
  ClipboardList,
  Search,
  Layers,
} from 'lucide-react';

export interface PaletteOption {
  id: string;
  trigger: '@' | '/';
  label: string;
  subtitle: string;
  kind:
    | 'file'
    | 'git-diff'
    | 'browser'
    | 'downloads'
    | 'memory'
    | 'vault'
    | 'slash-compact'
    | 'slash-review'
    | 'slash-fix'
    | 'slash-init-agents'
    | 'slash-memory'
    | 'slash-arena'
    | 'slash-voice'
    | 'slash-clear'
    | 'slash-plan'
    | 'slash-git'
    | 'slash-canvas'
    | 'slash-research';
  workspace?: string;
  path?: string;
}

export const SLASH_COMMANDS: PaletteOption[] = [
  {
    id: '/plan',
    trigger: '/',
    label: '/plan',
    subtitle: 'Plan 모드 토글 (읽기 전용 분석 → 계획 승인 후 실행)',
    kind: 'slash-plan',
  },
  {
    id: '/research',
    trigger: '/',
    label: '/research',
    subtitle: 'Deep Research 다중 경로 심층 리서치 스튜디오 열기',
    kind: 'slash-research',
  },
  {
    id: '/git',
    trigger: '/',
    label: '/git',
    subtitle: 'Git 워크플로우 패널 (Stage · AI 커밋 · Push · Branch)',
    kind: 'slash-git',
  },
  {
    id: '/canvas',
    trigger: '/',
    label: '/canvas',
    subtitle: 'Canvas / Artifacts 대형 분할 뷰 열기',
    kind: 'slash-canvas',
  },
  {
    id: '/compact',
    trigger: '/',
    label: '/compact',
    subtitle: '지금 압축합니다 ("/compact 인증 위주로"처럼 초점 지정). "/compact 700000"·"/compact 70만"은 이 세션의 자동 압축 기준, "off"는 끄기, "auto"는 기본값.',
    kind: 'slash-compact',
  },
  {
    id: '/review',
    trigger: '/',
    label: '/review',
    subtitle: '현재 워크스페이스의 Git 변경사항을 즉시 코드 리뷰',
    kind: 'slash-review',
  },
  {
    id: '/fix',
    trigger: '/',
    label: '/fix',
    subtitle: '최근 터미널·브라우저 콘솔 오류 원인을 분석하고 수정',
    kind: 'slash-fix',
  },
  {
    id: '/init-agents',
    trigger: '/',
    label: '/init-agents',
    subtitle: '현재 프로젝트에 기본 지침 파일 AGENTS.md 자동 생성/갱신',
    kind: 'slash-init-agents',
  },
  {
    id: '/memory',
    trigger: '/',
    label: '/memory',
    subtitle: '영구 메모리 & AGENTS.md / SKILLS.md 허브 열기',
    kind: 'slash-memory',
  },
  {
    id: '/arena',
    trigger: '/',
    label: '/arena',
    subtitle: 'Model Arena (2~3개 모델 동시 비교) 열기',
    kind: 'slash-arena',
  },
  {
    id: '/voice',
    trigger: '/',
    label: '/voice',
    subtitle: '핸즈프리 음성 대화(Whisper + TTS) 토글',
    kind: 'slash-voice',
  },
  {
    id: '/clear',
    trigger: '/',
    label: '/clear',
    subtitle: '새 세션 시작',
    kind: 'slash-clear',
  },
];

export const SPECIAL_MENTIONS: PaletteOption[] = [
  {
    id: '@git-diff',
    trigger: '@',
    label: '@git-diff',
    subtitle: '현재 작업 폴더의 Git 상태 및 변경 Diff 첨부',
    kind: 'git-diff',
  },
  {
    id: '@browser',
    trigger: '@',
    label: '@browser',
    subtitle: '현재 라이브 브라우저 스크린샷(Vision) 첨부',
    kind: 'browser',
  },
  {
    id: '@downloads',
    trigger: '@',
    label: '@downloads',
    subtitle: '최근 브라우저 다운로드 파일 목록 컨텍스트 삽입',
    kind: 'downloads',
  },
  {
    id: '@memory',
    trigger: '@',
    label: '@memory',
    subtitle: '저장된 영구 메모리 목록 참조 지시 삽입',
    kind: 'memory',
  },
  {
    id: '@vault',
    trigger: '@',
    label: '@vault',
    subtitle: '로컬 지식 창고(PDF/문서 RAG) 검색 지시 삽입',
    kind: 'vault',
  },
];

function iconFor(kind: PaletteOption['kind']) {
  switch (kind) {
    case 'file':
      return FileCode2;
    case 'git-diff':
      return GitBranch;
    case 'browser':
      return Globe;
    case 'downloads':
      return Download;
    case 'memory':
    case 'slash-memory':
      return Brain;
    case 'vault':
      return BookOpen;
    case 'slash-compact':
      return Minimize2;
    case 'slash-review':
      return Code2;
    case 'slash-fix':
      return Bug;
    case 'slash-init-agents':
      return FilePlus2;
    case 'slash-arena':
      return Swords;
    case 'slash-voice':
      return Mic;
    case 'slash-plan':
      return ClipboardList;
    case 'slash-git':
      return GitBranch;
    case 'slash-canvas':
      return Layers;
    case 'slash-research':
      return Search;
    default:
      return Plus;
  }
}

export const MentionPalette: React.FC<{
  options: PaletteOption[];
  selectedIndex: number;
  onSelect: (opt: PaletteOption) => void;
}> = ({ options, selectedIndex, onSelect }) => {
  if (options.length === 0) return null;

  // 글래스 UI 판 (src/glass/ 겹침층): 젖빛 판 위의 촘촘한 목록 — 행은 유리 대신 부드러운 둥근 강조 (키보드 동작은 부모 그대로)
  return (
    <div
      role="listbox"
      className="mb-2 rounded-2xl bg-[#111522]/80 border border-white/12 shadow-2xl shadow-black/50 backdrop-blur-2xl overflow-hidden max-h-60 overflow-y-auto"
    >
      <div className="sticky top-0 z-10 px-3.5 py-1.5 bg-[#0b0e17]/70 backdrop-blur-xl border-b border-white/[0.07] text-[10px] font-mono text-slate-400 flex justify-between">
        <span>{options[0].trigger === '/' ? '슬래시 명령어 (/)' : '컨텍스트 멘션 (@)'}</span>
        <span>↑↓ 이동 · Enter/Tab 선택</span>
      </div>
      <div className="p-1.5 space-y-0.5">
        {options.map((opt, idx) => {
          const Icon = iconFor(opt.kind);
          const active = idx === selectedIndex;
          return (
            <button
              key={opt.id}
              type="button"
              role="option"
              aria-selected={active}
              onMouseDown={(e) => {
                e.preventDefault();
                onSelect(opt);
              }}
              className={`w-full px-3 py-2 rounded-xl flex items-center gap-3 text-left transition-colors cursor-pointer ${
                active
                  ? 'bg-indigo-500/25 text-white ring-1 ring-inset ring-indigo-300/25'
                  : 'hover:bg-[#33353d]/45 text-slate-200'
              }`}
            >
              <span
                className={`w-7 h-7 rounded-lg flex items-center justify-center shrink-0 ${
                  active ? 'bg-sky-400/15 text-sky-300' : 'bg-[#292a33]/45 text-indigo-300'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="text-xs font-mono font-medium truncate">{opt.label}</div>
                <div className="text-[10.5px] text-slate-400 truncate">{opt.subtitle}</div>
              </div>
            </button>
          );
        })}
      </div>
    </div>
  );
};
