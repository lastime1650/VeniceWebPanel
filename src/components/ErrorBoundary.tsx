// 그리다가 난 오류를 그 자리에만 가둔다. 경계가 없으면 React가 앱 전체를 지워 빈 화면이 되고,
// 원인이 저장된 메시지일 때는 세션을 열 때마다 되풀이된다.
import React from 'react';

interface Props {
  /** Shown instead of the children after an error */
  fallback: React.ReactNode | ((error: Error, retry: () => void) => React.ReactNode);
  /** A new value tries the children again (streaming text, an edited message) */
  resetKey?: unknown;
  children: React.ReactNode;
}

export class ErrorBoundary extends React.Component<Props, { error: Error | null }> {
  state: { error: Error | null } = { error: null };

  static getDerivedStateFromError(error: unknown) {
    return { error: error instanceof Error ? error : new Error(String(error)) };
  }

  componentDidCatch(error: unknown, info: React.ErrorInfo) {
    console.error('[ui] render failed:', error, info.componentStack);
  }

  componentDidUpdate(prev: Props) {
    if (this.state.error && prev.resetKey !== this.props.resetKey) this.retry();
  }

  retry = () => this.setState({ error: null });

  render() {
    const { error } = this.state;
    if (!error) return this.props.children;
    const { fallback } = this.props;
    return typeof fallback === 'function' ? fallback(error, this.retry) : fallback;
  }
}

/** A studio tab (or the whole app) that could not be drawn */
export const ScreenError: React.FC<{ error: Error; onRetry: () => void }> = ({ error, onRetry }) => (
  <div role="alert" className="h-full w-full min-h-40 flex flex-col items-center justify-center gap-3 p-6 text-center">
    <div className="text-sm font-semibold text-slate-100">이 화면을 표시하지 못했습니다</div>
    <div className="max-w-lg text-xs text-slate-400 break-words">{error.message}</div>
    <div className="flex gap-2">
      <button type="button" onClick={onRetry} className="min-h-9 px-3 rounded-lg bg-indigo-600 text-white text-xs font-semibold cursor-pointer">
        다시 시도
      </button>
      <button type="button" onClick={() => window.location.reload()} className="min-h-9 px-3 rounded-lg border border-white/15 text-slate-200 text-xs cursor-pointer">
        새로고침
      </button>
    </div>
  </div>
);
