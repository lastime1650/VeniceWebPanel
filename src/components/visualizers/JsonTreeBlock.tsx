import React, { useMemo, useState } from 'react';
import { ChevronDown, ChevronRight, Copy, Search, ChevronsUpDown } from 'lucide-react';
import { useContextMenu } from '../ContextMenu';
// 글래스 UI 판: 필터 = GlassInput, 모두 펼치기/접기 = 유리 버튼 묶음 (트리 줄은 평범한 줄 + 부드러운 hover)
import { GlassButtonGroup, GlassButtonGroupItem } from '../liquid-glass/glass-button-group';
import { GlassInput } from '../liquid-glass/glass-input';

interface JsonTreeProps {
  data: any;
  defaultOpenDepth?: number;
}

const JsonNode: React.FC<{
  name?: string;
  value: any;
  path: string;
  depth: number;
  defaultOpenDepth: number;
  forceState: { version: number; open: boolean } | null;
  filter: string;
}> = ({ name, value, path, depth, defaultOpenDepth, forceState, filter }) => {
  const { openContextMenu, copyText } = useContextMenu();
  const [open, setOpen] = useState(depth < defaultOpenDepth);

  React.useEffect(() => {
    if (forceState) setOpen(forceState.open);
  }, [forceState]);

  const isArray = Array.isArray(value);
  const isObj = value !== null && typeof value === 'object' && !isArray;
  const isExpandable = isArray || isObj;

  const entries = useMemo(() => {
    if (!isExpandable) return [];
    const list = isArray
      ? value.map((v: any, idx: number) => [String(idx), v] as const)
      : Object.entries(value);
    if (!filter) return list;
    const needle = filter.toLowerCase();
    return list.filter(([k, v]) => {
      if (k.toLowerCase().includes(needle)) return true;
      if (v === null || typeof v !== 'object') return String(v).toLowerCase().includes(needle);
      try {
        return JSON.stringify(v).toLowerCase().includes(needle);
      } catch {
        return true;
      }
    });
  }, [value, isArray, isExpandable, filter]);

  const handleNodeContextMenu = (e: React.MouseEvent) => {
    const formatted =
      typeof value === 'string' ? value : JSON.stringify(value, null, 2);
    openContextMenu(e, {
      title: name ?? 'root',
      subtitle: path,
      items: [
        {
          label: '값 복사',
          icon: Copy,
          onSelect: () => copyText(formatted, '값을 복사했습니다.'),
        },
        {
          label: 'JSON 경로 복사',
          icon: Copy,
          onSelect: () => copyText(path, `경로(${path})를 복사했습니다.`),
        },
        ...(isExpandable
          ? [
              {
                label: open ? '노드 접기' : '노드 펼치기',
                icon: open ? ChevronDown : ChevronRight,
                onSelect: () => setOpen((v) => !v),
              },
            ]
          : []),
      ],
    });
  };

  if (!isExpandable) {
    let valEl: React.ReactNode;
    if (value === null) {
      valEl = <span className="text-slate-500 italic">null</span>;
    } else if (typeof value === 'boolean') {
      valEl = <span className="text-violet-300 font-semibold">{String(value)}</span>;
    } else if (typeof value === 'number') {
      valEl = <span className="text-amber-300">{String(value)}</span>;
    } else {
      const str = String(value);
      const isColor = /^(#([0-9a-f]{3}|[0-9a-f]{6}|[0-9a-f]{8})|rgba?\([^)]+\)|hsla?\([^)]+\))$/i.test(str.trim());
      valEl = (
        <span className="text-emerald-300 break-all">
          {isColor && (
            <span
              className="inline-block w-2.5 h-2.5 rounded-xs border border-white/25 mr-1 align-middle"
              style={{ backgroundColor: str.trim() }}
            />
          )}
          &quot;{str}&quot;
        </span>
      );
    }

    return (
      <div
        onContextMenu={handleNodeContextMenu}
        className="flex items-start gap-1.5 py-0.5 px-1.5 rounded-lg hover:bg-[#2e3038]/45 font-mono text-[12px] leading-relaxed"
        style={{ paddingLeft: `${depth * 14 + 6}px` }}
      >
        {name !== undefined && <span className="text-indigo-300 shrink-0">&quot;{name}&quot;:</span>}
        {valEl}
      </div>
    );
  }

  const count = isArray ? value.length : Object.keys(value).length;

  return (
    <div>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        onContextMenu={handleNodeContextMenu}
        className="w-full flex items-center gap-1 py-0.5 px-1.5 rounded-lg hover:bg-[#33353d]/45 text-left font-mono text-[12px] cursor-pointer"
        style={{ paddingLeft: `${depth * 14 + 4}px` }}
      >
        {open ? (
          <ChevronDown className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        ) : (
          <ChevronRight className="w-3.5 h-3.5 text-slate-500 shrink-0" />
        )}
        {name !== undefined && <span className="text-indigo-300">&quot;{name}&quot;:</span>}
        <span className="text-slate-400">
          {isArray ? `[${count}]` : `{${count}}`}
        </span>
      </button>
      {open &&
        entries.map(([k, v]) => (
          <JsonNode
            key={k}
            name={k}
            value={v}
            path={isArray ? `${path}[${k}]` : `${path}.${k}`}
            depth={depth + 1}
            defaultOpenDepth={defaultOpenDepth}
            forceState={forceState}
            filter={filter}
          />
        ))}
    </div>
  );
};

export const JsonTreeBlock: React.FC<JsonTreeProps> = ({ data, defaultOpenDepth = 2 }) => {
  const [filter, setFilter] = useState('');
  const [forceState, setForceState] = useState<{ version: number; open: boolean } | null>(null);

  return (
    <div className="bg-[#080a10]">
      <div className="px-3 py-2 border-b border-white/[0.06] flex items-center gap-2 flex-wrap">
        <GlassInput
          size="sm"
          value={filter}
          onValueChange={(v: string) => setFilter(v)}
          placeholder="키 / 값 필터..."
          aria-label="키 / 값 필터"
          clearLabel="지우기"
          start={<Search />}
          className="w-auto min-w-[140px] !flex-1"
        />
        <GlassButtonGroup size="sm" material="clear" aria-label="트리 펼치기">
          <GlassButtonGroupItem
            onClick={() => setForceState((p) => ({ version: (p?.version || 0) + 1, open: true }))}
          >
            <ChevronsUpDown /> 모두 펼치기
          </GlassButtonGroupItem>
          <GlassButtonGroupItem
            onClick={() => setForceState((p) => ({ version: (p?.version || 0) + 1, open: false }))}
          >
            접기
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>
      <div className="p-2 max-h-[420px] overflow-auto">
        <JsonNode
          value={data}
          path="$"
          depth={0}
          defaultOpenDepth={defaultOpenDepth}
          forceState={forceState}
          filter={filter.trim()}
        />
      </div>
    </div>
  );
};
