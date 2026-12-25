import React, { useMemo, useState } from 'react';
import {
  Table2,
  BarChart3,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Search,
  Copy,
  Check,
  Download,
} from 'lucide-react';
import { safeCopyText, useContextMenu } from '../ContextMenu';
import { ChartBlock, type NormalizedChartSpec } from './ChartBlock';
// 글래스 UI 판: 표/차트 = GlassTabs, 검색 = GlassInput, CSV 도구 = 유리 버튼 묶음 (표 그리기·정렬 머리는 그대로)
import { GlassButtonGroup, GlassButtonGroupItem } from '../liquid-glass/glass-button-group';
import { GlassInput } from '../liquid-glass/glass-input';
import { GlassTabs } from '../liquid-glass/glass-tabs';

export interface TableTokenData {
  headers: string[];
  headerHtmls: string[];
  rows: string[][];
  rowHtmls: string[][];
  rawMarkdown: string;
}

function parseNumericCell(raw: string): number | null {
  const s = raw
    .replace(/<[^>]+>/g, '')
    .replace(/[*_`~]/g, '')
    .trim();
  if (!s || s === '-' || s === 'N/A') return null;
  const match = s.match(/^[$₩€£+]?\s*(-?\d[\d,]*(?:\.\d+)?)\s*(%|ms|s|kb|mb|gb|tb|k|m|b)?$/i);
  if (!match) return null;
  const num = Number(match[1].replace(/,/g, ''));
  return Number.isFinite(num) ? num : null;
}

function toCsv(headers: string[], rows: string[][]): string {
  const esc = (cell: string) => {
    const clean = cell.replace(/<[^>]+>/g, '').replace(/\r?\n/g, ' ').trim();
    if (/[",]/.test(clean)) return `"${clean.replace(/"/g, '""')}"`;
    return clean;
  };
  return [headers.map(esc).join(','), ...rows.map((r) => r.map(esc).join(','))].join('\n');
}

export const RichTableBlock: React.FC<{ table: TableTokenData }> = ({ table }) => {
  const { openContextMenu, copyText, showToast } = useContextMenu();
  const [view, setView] = useState<'table' | 'chart'>('table');
  const [sortCol, setSortCol] = useState<number | null>(null);
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('asc');
  const [search, setSearch] = useState('');
  const [copiedCsv, setCopiedCsv] = useState(false);

  const chartSpec = useMemo<NormalizedChartSpec | null>(() => {
    if (table.rows.length < 2 || table.headers.length < 2) return null;
    const numericCols: number[] = [];
    for (let c = 1; c < table.headers.length; c++) {
      let validCount = 0;
      for (const r of table.rows) {
        if (parseNumericCell(r[c] || '') !== null) validCount++;
      }
      if (validCount >= Math.ceil(table.rows.length * 0.6)) {
        numericCols.push(c);
      }
    }
    if (numericCols.length === 0) return null;

    const labels = table.rows.map((r, i) => (r[0] || `${i + 1}`).replace(/[*_`]/g, '').trim());
    const datasets = numericCols.map((c) => ({
      label: table.headers[c].replace(/[*_`]/g, '').trim(),
      data: table.rows.map((r) => parseNumericCell(r[c] || '') ?? 0),
    }));

    return {
      type: 'bar',
      labels,
      datasets,
    };
  }, [table]);

  const processedRows = useMemo(() => {
    let indexed = table.rows.map((cells, idx) => ({ cells, htmls: table.rowHtmls[idx] || cells }));
    const q = search.trim().toLowerCase();
    if (q) {
      indexed = indexed.filter((r) => r.cells.some((c) => c.toLowerCase().includes(q)));
    }
    if (sortCol !== null) {
      indexed = [...indexed].sort((a, b) => {
        const av = a.cells[sortCol] || '';
        const bv = b.cells[sortCol] || '';
        const an = parseNumericCell(av);
        const bn = parseNumericCell(bv);
        let cmp = 0;
        if (an !== null && bn !== null) cmp = an - bn;
        else cmp = av.localeCompare(bv, undefined, { numeric: true, sensitivity: 'base' });
        return sortDir === 'asc' ? cmp : -cmp;
      });
    }
    return indexed;
  }, [table, search, sortCol, sortDir]);

  const handleSort = (colIdx: number) => {
    if (sortCol === colIdx) {
      if (sortDir === 'asc') setSortDir('desc');
      else setSortCol(null);
    } else {
      setSortCol(colIdx);
      setSortDir('asc');
    }
  };

  const handleDownloadCsv = () => {
    const csv = '\uFEFF' + toCsv(table.headers, table.rows);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'venice-table.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast('CSV 파일로 저장했습니다.', 'success');
  };

  const handleCopyCsv = async () => {
    const ok = await safeCopyText(toCsv(table.headers, table.rows));
    if (ok) {
      setCopiedCsv(true);
      showToast('CSV 데이터를 복사했습니다.', 'success');
      setTimeout(() => setCopiedCsv(false), 1200);
    }
  };

  return (
    <div
      onContextMenu={(e) =>
        openContextMenu(e, {
          title: '데이터 표',
          subtitle: `${table.rows.length}행 × ${table.headers.length}열`,
          items: [
            ...(chartSpec
              ? [
                  {
                    label: view === 'table' ? '인터랙티브 차트로 보기' : '표로 보기',
                    icon: view === 'table' ? BarChart3 : Table2,
                    onSelect: () => setView((v) => (v === 'table' ? 'chart' : 'table')),
                  },
                  { type: 'separator' as const },
                ]
              : []),
            { label: 'CSV 복사', icon: Copy, onSelect: handleCopyCsv },
            { label: 'CSV 파일 다운로드', icon: Download, onSelect: handleDownloadCsv },
            {
              label: 'Markdown 표 복사',
              icon: Copy,
              onSelect: () => copyText(table.rawMarkdown, 'Markdown 표를 복사했습니다.'),
            },
            ...(sortCol !== null
              ? [
                  { type: 'separator' as const },
                  { label: '정렬 초기화', icon: ArrowUpDown, onSelect: () => setSortCol(null) },
                ]
              : []),
          ],
        })
      }
      className="my-3 rounded-2xl overflow-hidden border border-white/10 bg-[#0b0d13]"
    >
      {/* Toolbar */}
      <div className="px-3 py-2 bg-[#111524] border-b border-white/[0.08] flex items-center justify-between gap-2 flex-wrap">
        <div className="flex items-center gap-2 flex-wrap">
          {chartSpec ? (
            <GlassTabs
              aria-label="표 보기"
              size="sm"
              value={view}
              onValueChange={(v) => setView(v)}
              options={[
                { value: 'table', icon: <Table2 />, label: '표' },
                { value: 'chart', icon: <BarChart3 />, label: '차트 보기' },
              ]}
              highlightClassName="bg-white/90 dark:bg-indigo-500/45"
            />
          ) : (
            <span className="inline-flex items-center gap-1 text-[11px] font-mono text-slate-400">
              <Table2 className="w-3.5 h-3.5 text-indigo-300" /> {table.rows.length}×{table.headers.length}
            </span>
          )}

          {view === 'table' && table.rows.length >= 4 && (
            <GlassInput
              size="sm"
              value={search}
              onValueChange={(v: string) => setSearch(v)}
              placeholder="표 검색..."
              aria-label="표 검색"
              clearLabel="지우기"
              start={<Search />}
              className="w-40 sm:w-52"
            />
          )}
        </div>

        <GlassButtonGroup size="sm" material="clear" aria-label="표 도구">
          <GlassButtonGroupItem onClick={handleCopyCsv}>
            {copiedCsv ? <Check className="text-emerald-400" /> : <Copy />}
            CSV
          </GlassButtonGroupItem>
          <GlassButtonGroupItem onClick={handleDownloadCsv} aria-label="CSV 파일 다운로드" title="CSV 파일 다운로드" className="px-0">
            <Download />
          </GlassButtonGroupItem>
        </GlassButtonGroup>
      </div>

      {view === 'chart' && chartSpec ? (
        <ChartBlock directSpec={chartSpec} compact />
      ) : (
        <div className="w-full overflow-x-auto">
          <table className="ag-rich-table w-full border-collapse text-xs m-0">
            <thead>
              <tr className="bg-[#1e2029]/45 border-b border-white/[0.09]">
                {table.headerHtmls.map((h, idx) => (
                  <th
                    key={idx}
                    onClick={() => handleSort(idx)}
                    className="px-3 py-2 text-left font-semibold text-slate-200 whitespace-nowrap cursor-pointer hover:bg-[#292a33]/45 select-none"
                  >
                    <span className="inline-flex items-center gap-1">
                      <span dangerouslySetInnerHTML={{ __html: h }} />
                      {sortCol === idx ? (
                        sortDir === 'asc' ? (
                          <ArrowUp className="w-3 h-3 text-indigo-300 shrink-0" />
                        ) : (
                          <ArrowDown className="w-3 h-3 text-indigo-300 shrink-0" />
                        )
                      ) : (
                        <ArrowUpDown className="w-2.5 h-2.5 text-slate-600 shrink-0" />
                      )}
                    </span>
                  </th>
                ))}
              </tr>
            </thead>
            <tbody className="divide-y divide-white/[0.06]">
              {processedRows.length === 0 ? (
                <tr>
                  <td colSpan={table.headers.length} className="px-3 py-5 text-center text-slate-500">
                    일치하는 행이 없습니다.
                  </td>
                </tr>
              ) : (
                processedRows.map((row, rIdx) => (
                  <tr key={rIdx} className="hover:bg-[#1e2029]/45 transition-colors">
                    {row.htmls.map((cellHtml, cIdx) => (
                      <td
                        key={cIdx}
                        className="px-3 py-2 text-slate-300 align-top"
                        dangerouslySetInnerHTML={{ __html: cellHtml }}
                      />
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
};
