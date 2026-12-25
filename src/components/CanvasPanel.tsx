import React, { useMemo, useRef, useState } from 'react';
import {
  Code2,
  Eye,
  Copy,
  Download,
  Sparkles,
  Save,
  History,
  Check,
  Maximize2,
  Wand2,
  Plus,
} from 'lucide-react';
import type { CanvasArtifact } from '../types';
import { MarkdownRenderer } from './MarkdownRenderer';
import { useContextMenu } from './ContextMenu';
import { api } from '../api';
// 글래스 UI 판: 보기 전환·버전 = GlassTabs, 도구 = 유리 버튼 묶음, 수정 요청 = GlassInput + 유리 버튼 (편집기 textarea 는 그대로)
import { GlassButton } from './liquid-glass/glass-button';
import { GlassButtonGroup, GlassButtonGroupItem } from './liquid-glass/glass-button-group';
import { GlassInput } from './liquid-glass/glass-input';
import { GlassTabs } from './liquid-glass/glass-tabs';

interface CanvasPanelProps {
  artifact: CanvasArtifact | null;
  workspacePath?: string;
  onUpdateArtifact: (next: CanvasArtifact) => void;
  onRequestInlineEdit: (prompt: string) => void;
  onSavedToWorkspace?: () => void;
}

function buildHtmlPreviewDoc(content: string, kind: CanvasArtifact['kind']) {
  if (kind === 'svg') {
    return `<!doctype html><html><head><meta charset="utf-8"/><style>html,body{margin:0;height:100%;display:flex;align-items:center;justify-content:center;background:#0a0b0f;color:#e6e8ef;overflow:auto;}svg{max-width:100%;max-height:100%;}</style></head><body>${content}</body></html>`;
  }
  if (/<!doctype|<html/i.test(content)) return content;
  return `<!doctype html><html><head><meta charset="utf-8"/><meta name="viewport" content="width=device-width,initial-scale=1"/><style>body{margin:0;padding:16px;font-family:system-ui,-apple-system,sans-serif;background:#0b0e17;color:#e6e8ef;}</style></head><body>${content}</body></html>`;
}

export const CanvasPanel: React.FC<CanvasPanelProps> = ({
  artifact,
  workspacePath,
  onUpdateArtifact,
  onRequestInlineEdit,
  onSavedToWorkspace,
}) => {
  const { copyText, showToast, askInput } = useContextMenu();
  const [viewMode, setViewMode] = useState<'preview' | 'code'>('preview');
  const [editInstruction, setEditInstruction] = useState('');
  const [copied, setCopied] = useState(false);
  const editorRef = useRef<HTMLTextAreaElement>(null);

  const currentVersion = artifact?.versions[artifact.activeVersionIndex] || artifact?.versions[artifact.versions.length - 1] || null;
  const content = currentVersion?.content || '';
  const canPreviewIframe = artifact?.kind === 'html' || artifact?.kind === 'svg';

  const iframeSrcDoc = useMemo(() => {
    if (!artifact || !canPreviewIframe) return '';
    return buildHtmlPreviewDoc(content, artifact.kind);
  }, [artifact, canPreviewIframe, content]);

  if (!artifact || !currentVersion) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-6 text-center text-xs text-slate-500 bg-[#090b10]">
        <Sparkles className="w-8 h-8 text-indigo-400/50 mb-2.5" />
        <div className="text-sm font-semibold text-slate-300 mb-1">Canvas / Artifacts 분할 뷰</div>
        <p className="max-w-xs leading-relaxed">
          채팅 응답의 HTML, SVG, 코드 블록 또는 문서에서 <span className="text-indigo-300 font-medium">Canvas 열기</span>를 누르면
          대형 실시간 미리보기, 버전 비교(v1/v2), 부분 수정 요청 및 파일 내보내기를 사용할 수 있습니다.
        </p>
      </div>
    );
  }

  const handleSaveManualEdit = (nextContent: string) => {
    const nextVersions = artifact.versions.map((v, idx) =>
      idx === artifact.activeVersionIndex ? { ...v, content: nextContent } : v
    );
    onUpdateArtifact({ ...artifact, versions: nextVersions });
  };

  const handleSnapshotVersion = () => {
    const vNum = artifact.versions.length + 1;
    const nextVersions = [
      ...artifact.versions,
      {
        id: `v_${Date.now().toString(36)}`,
        label: `v${vNum} (수동 스냅샷)`,
        content,
        createdAt: new Date().toISOString(),
      },
    ];
    onUpdateArtifact({ ...artifact, versions: nextVersions, activeVersionIndex: nextVersions.length - 1 });
    showToast(`버전 v${vNum} 스냅샷을 저장했습니다.`, 'success');
  };

  const handleExportDownload = () => {
    const ext =
      artifact.kind === 'html'
        ? 'html'
        : artifact.kind === 'svg'
        ? 'svg'
        : artifact.kind === 'markdown'
        ? 'md'
        : artifact.language || 'txt';
    const out = artifact.kind === 'html' ? buildHtmlPreviewDoc(content, 'html') : content;
    const blob = new Blob([out], { type: 'text/plain;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${artifact.title.replace(/[^a-zA-Z0-9가-힣_-]+/g, '_').slice(0, 40) || 'artifact'}.${ext}`;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('아티팩트 파일을 내보냈습니다.', 'success');
  };

  const handleSaveToWorkspace = async () => {
    if (!workspacePath) return;
    const ext = artifact.kind === 'html' ? 'html' : artifact.kind === 'svg' ? 'svg' : artifact.kind === 'markdown' ? 'md' : 'txt';
    const rel = await askInput({
      title: '워크스페이스에 아티팩트 저장',
      label: `저장할 경로 (${workspacePath})`,
      defaultValue: `canvas-${artifact.id.slice(-4)}.${ext}`,
      confirmText: '저장',
    });
    if (!rel) return;
    try {
      await api.saveFile(workspacePath, rel, content);
      onSavedToWorkspace?.();
      showToast(`"${rel}"에 저장했습니다.`, 'success');
    } catch (err: any) {
      showToast(`저장 실패: ${err.message}`, 'error');
    }
  };

  const handleSubmitInlineRefine = (e: React.FormEvent) => {
    e.preventDefault();
    const instr = editInstruction.trim();
    if (!instr) return;
    let selectedPart = '';
    if (viewMode === 'code' && editorRef.current) {
      const ta = editorRef.current;
      if (ta.selectionEnd > ta.selectionStart) {
        selectedPart = ta.value.slice(ta.selectionStart, ta.selectionEnd);
      }
    }
    const langTag = artifact.kind === 'html' ? 'html' : artifact.kind === 'svg' ? 'svg' : artifact.language || 'markdown';
    const prompt = selectedPart
      ? `[Canvas 부분 수정 요청 — ${artifact.title}]\n수정 지시: ${instr}\n\n선택된 영역:\n\`\`\`${langTag}\n${selectedPart}\n\`\`\`\n\n전체 문맥을 유지하며 위 영역을 반영한 완성된 전체 \`\`\`${langTag} 코드를 다시 출력해줘.`
      : `[Canvas 개선 요청 — ${artifact.title}]\n수정 지시: ${instr}\n\n현재 버전:\n\`\`\`${langTag}\n${content.slice(0, 12000)}\n\`\`\`\n\n요청 사항을 반영한 완전한 새 버전을 \`\`\`${langTag} 코드 블록으로 출력해줘.`;
    setEditInstruction('');
    onRequestInlineEdit(prompt);
  };

  return (
    <div className="flex-1 flex flex-col overflow-hidden bg-[#090b10]">
      {/* Canvas Header */}
      <div className="px-3 py-2 border-b border-white/[0.08] bg-[#0e111b] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-1.5 min-w-0">
          <Sparkles className="w-3.5 h-3.5 text-indigo-400 shrink-0" />
          <span className="text-xs font-semibold text-slate-100 truncate max-w-[140px]">{artifact.title}</span>
          <span className="px-1.5 py-0.2 rounded bg-indigo-500/20 text-indigo-200 font-mono text-[10px] uppercase shrink-0">
            {artifact.kind}
          </span>
        </div>

        <div className="flex items-center gap-2 shrink-0">
          <GlassTabs
            aria-label="Canvas 보기"
            size="sm"
            value={viewMode}
            onValueChange={(v) => setViewMode(v)}
            options={[
              { value: 'preview', icon: <Eye />, label: '미리보기' },
              { value: 'code', icon: <Code2 />, label: '편집' },
            ]}
            highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          />
          <GlassButtonGroup size="sm" material="clear" aria-label="Canvas 도구">
            <GlassButtonGroupItem
              onClick={() => {
                copyText(content, 'Canvas 내용을 복사했습니다.');
                setCopied(true);
                setTimeout(() => setCopied(false), 1200);
              }}
              aria-label="복사"
              title="복사"
              className="px-0"
            >
              {copied ? <Check className="text-emerald-400" /> : <Copy />}
            </GlassButtonGroupItem>
            <GlassButtonGroupItem onClick={handleExportDownload} aria-label="파일로 다운로드" title="파일로 다운로드" className="px-0">
              <Download />
            </GlassButtonGroupItem>
            {workspacePath && (
              <GlassButtonGroupItem
                onClick={handleSaveToWorkspace}
                aria-label="워크스페이스에 저장"
                title="워크스페이스에 저장"
                className="px-0"
              >
                <Save />
              </GlassButtonGroupItem>
            )}
          </GlassButtonGroup>
        </div>
      </div>

      {/* Version Strip */}
      <div className="px-3 py-1.5 border-b border-white/[0.06] bg-[#0c0f18] flex items-center gap-2 overflow-x-auto no-scrollbar">
        <History className="w-3 h-3 text-slate-500 shrink-0" />
        {/* 버전 고르기: 렌즈가 버전 사이를 오감 */}
        <GlassTabs
          aria-label="Canvas 버전"
          size="sm"
          value={String(artifact.activeVersionIndex)}
          onValueChange={(v) => onUpdateArtifact({ ...artifact, activeVersionIndex: Number(v) })}
          options={artifact.versions.map((v, idx) => ({
            value: String(idx),
            label: <span className="font-mono text-[10.5px]">{v.label}</span>,
          }))}
          highlightClassName="bg-white/90 dark:bg-indigo-500/45"
          className="shrink-0"
        />
        <GlassButton
          size="sm"
          onClick={handleSnapshotVersion}
          iconPosition="start"
          icon={<Plus />}
          className="ml-auto"
          title="현재 상태를 새 버전으로 스냅샷"
        >
          스냅샷
        </GlassButton>
      </div>

      {/* Body */}
      <div className="flex-1 overflow-hidden flex flex-col">
        {viewMode === 'preview' ? (
          canPreviewIframe ? (
            <div className="flex-1 relative bg-[#07090e]">
              <iframe
                title={artifact.title}
                sandbox="allow-scripts allow-modals"
                srcDoc={iframeSrcDoc}
                className="w-full h-full border-0 bg-[#0b0e17]"
              />
              <GlassButton
                size="sm"
                material="tinted"
                onClick={() => {
                  const w = window.open('', '_blank');
                  if (w) {
                    w.document.open();
                    w.document.write(iframeSrcDoc);
                    w.document.close();
                  }
                }}
                iconPosition="start"
                icon={<Maximize2 />}
                className="!absolute bottom-2.5 right-2.5 bg-[#040508] text-slate-100"
                title="새 창에서 크게 열기"
              >
                새 창
              </GlassButton>
            </div>
          ) : artifact.kind === 'markdown' ? (
            <div className="flex-1 overflow-y-auto p-4">
              <MarkdownRenderer content={content} />
            </div>
          ) : (
            <div className="flex-1 overflow-y-auto p-3">
              <MarkdownRenderer content={`\`\`\`${artifact.language || 'text'}\n${content}\n\`\`\``} />
            </div>
          )
        ) : (
          <textarea
            ref={editorRef}
            value={content}
            onChange={(e) => handleSaveManualEdit(e.target.value)}
            spellCheck={false}
            placeholder="코드를 직접 편집하거나 일부 영역을 드래그 선택한 뒤 아래 수정 지시를 입력하세요..."
            className="flex-1 w-full p-3 bg-[#090b10] font-mono text-[12px] leading-relaxed text-slate-200 outline-none resize-none"
          />
        )}
      </div>

      {/* Inline AI Refinement Prompt Bar */}
      <form
        onSubmit={handleSubmitInlineRefine}
        className="p-2 border-t border-white/[0.08] bg-[#0e111b] flex items-center gap-2"
      >
        <GlassInput
          size="sm"
          value={editInstruction}
          onValueChange={(v: string) => setEditInstruction(v)}
          placeholder={
            viewMode === 'code'
              ? '선택 영역 또는 전체 수정 지시 (예: 애니메이션 추가)...'
              : 'Canvas 수정 요청 (예: 다크 테마 카드 레이아웃 개선)...'
          }
          aria-label="Canvas 수정 지시"
          clearLabel="지우기"
          className="w-auto min-w-0 !flex-1"
        />
        <GlassButton
          type="submit"
          size="sm"
          material="tinted"
          disabled={!editInstruction.trim()}
          iconPosition="start"
          icon={<Wand2 />}
          className="bg-indigo-500 text-white"
        >
          수정
        </GlassButton>
      </form>
    </div>
  );
};
