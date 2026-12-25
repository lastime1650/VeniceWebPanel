import React, { useEffect, useState } from 'react';
import { Folder, HardDrive, ArrowUp, X, Check, Clock, Copy, FolderOpen } from 'lucide-react';
import { api } from '../api';
import { useContextMenu } from './ContextMenu';
// 글래스 UI 판 (src/glass/ 겹침층): 창 = 떠오르는 GlassDialog, 드라이브 = 한 몸의 GlassButtonGroup,
// 경로 입력 = GlassInput, 이동·상위·선택 = GlassButton (폴더 목록은 촘촘한 목록이라 평범한 행)
import {
  GlassDialog,
  GlassDialogClose,
  GlassDialogContent,
  GlassDialogTitle,
} from './liquid-glass/glass-dialog';
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassInput } from './liquid-glass/glass-input';

interface FolderBrowserModalProps {
  open: boolean;
  currentWorkspace: string;
  recentWorkspaces: string[];
  title?: string;
  confirmLabel?: string;
  onClose: () => void;
  onSelect: (path: string) => void;
}

export const FolderBrowserModal: React.FC<FolderBrowserModalProps> = ({
  open,
  currentWorkspace,
  recentWorkspaces,
  title = 'Windows Workspace 선택',
  confirmLabel = '이 폴더 선택',
  onClose,
  onSelect,
}) => {
  const { openContextMenu, copyText } = useContextMenu();
  const [current, setCurrent] = useState(currentWorkspace);
  const [manualPath, setManualPath] = useState(currentWorkspace);
  const [parent, setParent] = useState<string | null>(null);
  const [drives, setDrives] = useState<string[]>([]);
  const [folders, setFolders] = useState<Array<{ name: string; path: string }>>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const loadDir = async (dirPath?: string) => {
    setLoading(true);
    setError('');
    try {
      const res = await api.browseDirectory(dirPath);
      setCurrent(res.current);
      setManualPath(res.current);
      setParent(res.parent);
      setDrives(res.drives);
      setFolders(res.folders);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (open) loadDir(currentWorkspace);
  }, [open, currentWorkspace]);

  // 닫힐 때도 그려 두어야 유리판이 가라앉는 움직임이 보임 (열림/닫힘은 open 으로만)
  return (
    <GlassDialog
      open={open}
      onOpenChange={(o) => {
        if (!o && open) onClose();
      }}
    >
      <GlassDialogContent className="!w-[min(42rem,calc(100%-1rem))] !gap-3 !px-4 !pt-4 sm:!px-5 sm:!pt-5">
        {/* 머리: 제목 + 닫기 */}
        <div className="flex items-center justify-between gap-3">
          <GlassDialogTitle className="flex items-center gap-2 min-w-0 !text-[15px]">
            <Folder className="w-4 h-4 text-indigo-300 shrink-0" />
            <span className="truncate">{title}</span>
          </GlassDialogTitle>
          <GlassDialogClose aria-label="닫기" className="w-12 !px-0 shrink-0">
            <X />
          </GlassDialogClose>
        </div>

        <div className="space-y-3">
          {/* Drive buttons + 상위 폴더 */}
          <div className="flex items-center gap-2 flex-wrap">
            {drives.length > 0 && (
              <GlassButtonGroup size="sm" material="clear" aria-label="드라이브">
                {drives.map((d) => (
                  <GlassButtonGroupItem key={d} onClick={() => loadDir(d)} className="font-mono text-xs">
                    <HardDrive className="text-sky-300" />
                    {d}
                  </GlassButtonGroupItem>
                ))}
              </GlassButtonGroup>
            )}
            {parent && (
              <GlassButton
                size="sm"
                icon={<ArrowUp />}
                iconPosition="start"
                onClick={() => loadDir(parent)}
                className="ml-auto"
              >
                상위 폴더
              </GlassButton>
            )}
          </div>

          {/* Direct path input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              loadDir(manualPath);
            }}
            className="flex items-center gap-2"
          >
            <div className="flex-1 min-w-0">
              <GlassInput
                value={manualPath}
                onValueChange={(v: string) => setManualPath(v)}
                placeholder="C:\Users\..."
                aria-label="폴더 경로"
                clearLabel="지우기"
                className="w-full"
                inputClassName="font-mono text-xs"
              />
            </div>
            <GlassButton type="submit">이동</GlassButton>
          </form>

          {recentWorkspaces.length > 0 && (
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
              <Clock className="w-3 h-3 text-slate-400 shrink-0" />
              {recentWorkspaces.slice(0, 5).map((rp) => (
                <button
                  key={rp}
                  type="button"
                  onClick={() => onSelect(rp)}
                  onContextMenu={(e) =>
                    openContextMenu(e, {
                      title: rp.split('\\').filter(Boolean).pop() || rp,
                      subtitle: rp,
                      items: [
                        { label: '이 워크스페이스 선택', icon: Check, onSelect: () => onSelect(rp) },
                        { label: '이 폴더 탐색', icon: FolderOpen, onSelect: () => loadDir(rp) },
                        { type: 'separator' },
                        { label: '전체 경로 복사', icon: Copy, onSelect: () => copyText(rp, '경로를 복사했습니다.') },
                      ],
                    })
                  }
                  className="px-2.5 py-1 rounded-full bg-[#2e3038]/45 hover:bg-indigo-500/25 text-[11px] font-mono text-slate-300 hover:text-indigo-100 truncate max-w-[200px] shrink-0 cursor-pointer transition-colors"
                  title={rp}
                >
                  {rp.split('\\').filter(Boolean).pop() || rp}
                </button>
              ))}
            </div>
          )}
        </div>

        {error && <div className="px-3 py-2 rounded-xl text-xs text-rose-300 bg-rose-500/12 border border-rose-400/20">{error}</div>}

        {/* 폴더 목록: 이 부분만 스크롤 (유리판 자체는 스크롤 상자가 되지 않음) */}
        <div className="min-h-[160px] max-h-[min(46dvh,420px)] overflow-y-auto rounded-2xl bg-[#1e2029]/45 border border-white/[0.07] p-1.5 grid grid-cols-1 sm:grid-cols-2 gap-0.5 content-start">
          {loading ? (
            <div className="col-span-full py-10 text-center text-xs text-slate-400">폴더 읽는 중...</div>
          ) : folders.length === 0 ? (
            <div className="col-span-full py-10 text-center text-xs text-slate-400">하위 폴더가 없습니다.</div>
          ) : (
            folders.map((f) => (
              <button
                key={f.path}
                type="button"
                onClick={() => loadDir(f.path)}
                onContextMenu={(e) =>
                  openContextMenu(e, {
                    title: f.name,
                    subtitle: f.path,
                    items: [
                      { label: '하위 폴더 열기', icon: FolderOpen, onSelect: () => loadDir(f.path) },
                      { label: '바로 워크스페이스로 선택', icon: Check, onSelect: () => onSelect(f.path) },
                      { type: 'separator' },
                      { label: '전체 경로 복사', icon: Copy, onSelect: () => copyText(f.path, '폴더 경로를 복사했습니다.') },
                    ],
                  })
                }
                className="flex items-center gap-2 px-3 py-2.5 sm:py-2 rounded-xl hover:bg-[#33353d]/45 text-left transition-colors cursor-pointer"
              >
                <Folder className="w-4 h-4 text-amber-300/80 shrink-0" />
                <span className="text-xs text-slate-200 truncate">{f.name}</span>
              </button>
            ))
          )}
        </div>

        {/* 바닥: 현재 경로 + 선택 (닫기는 부모의 onSelect 가 정함 — 원래처럼) */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 pt-1">
          <span className="text-[11px] font-mono text-slate-300/80 truncate min-w-0">{current}</span>
          <GlassButton
            size="lg"
            material="tinted"
            icon={<Check />}
            iconPosition="start"
            onClick={() => onSelect(current)}
            className="bg-indigo-500 text-white w-full sm:w-auto"
          >
            {confirmLabel}
          </GlassButton>
        </div>
      </GlassDialogContent>
    </GlassDialog>
  );
};
