import React, {useRef, useState} from 'react';
import {Archive, RotateCcw, Search} from 'lucide-react';
import {api} from '../api';
import type {ChatSession} from '../types';

type Hit = Awaited<ReturnType<typeof api.searchArchive>>['data'][number];
export function ConversationMemory({session,disabled,onRestore}:{
  session:ChatSession; disabled:boolean; onRestore:()=>void;
}){
  const [query,setQuery]=useState('');
  const [hits,setHits]=useState<Hit[]|null>(null);
  const [notice,setNotice]=useState('');
  const active=useRef(0);
  const item=session.archive;
  if(!item)return null;
  const search=async()=>{
    if(!query.trim())return;
    const count=++active.current;
    setNotice('검색 중…');setHits(null);
    try{
      const res=await api.searchArchive(session.id,query);
      if(active.current===count){setHits(res.data);setNotice(res.data.length?'':'일치하는 기록이 없습니다.')}
    }catch{if(active.current===count)setNotice('검색에 실패했습니다. 보관 파일을 확인하세요.')}
  };
  return <details className="rounded-2xl border border-indigo-300/20 bg-indigo-400/5 text-xs text-slate-300">
    <summary className="cursor-pointer px-4 py-3 text-indigo-200">
      <Archive className="inline w-4 h-4 mx-1.5" />원문 {item.total.toLocaleString()}개 보관 중 · 검색 및 복원
    </summary>
    <div className="px-4 pb-4 space-y-3">
      <div className="flex flex-wrap gap-2">
        <input aria-label="보관한 대화 검색" type="search" className="min-w-0 flex-1 rounded-lg bg-black/25 px-3 py-2 border border-white/10" placeholder="과거 대화에서 찾기"
          value={query} onKeyDown={e=>{if(e.key==='Enter'&&!e.nativeEvent.isComposing){e.preventDefault();void search()}}}
          onChange={e=>{active.current++;setQuery(e.target.value);setHits(null);setNotice('')}}/>
        <button type="button" onClick={search} className="rounded-lg bg-indigo-400/15 px-3 py-2"><Search className="w-3 h-3 inline mr-1"/>검색</button>
      </div>
      {notice&&<p role="status">{notice}</p>}
      {hits?<div className="max-h-60 overflow-y-auto space-y-2">{hits.map(h=>
        <div key={h.seq+'-'+h.part} className="rounded-lg bg-black/20 p-3 whitespace-pre-wrap break-words">
          <div className="text-indigo-300 mb-1">#{h.seq} · {h.kind}</div>{h.text}
        </div>)}</div>:<>
        {item.brief?.text?<>
          <p>보관한 구간 요약 · {item.brief.model} · 원문을 복원해도 이후 대화는 유지됩니다.</p>
          <div className="max-h-64 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed">{item.brief.text}</div>
          <details>
            <summary className="cursor-pointer text-indigo-200/80">원문 발췌 보기</summary>
            <div className="mt-2 max-h-48 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed">{item.summary}</div>
          </details>
        </>:<>
          <p>최근 보관 구간 발췌 · 원문을 복원해도 이후 대화는 유지됩니다.</p>
          <div className="max-h-48 overflow-y-auto whitespace-pre-wrap break-words leading-relaxed">{item.summary}</div>
        </>}
      </>}
      <button type="button" disabled={disabled} onClick={onRestore} className="rounded-lg px-3 py-2 bg-white/10 hover:bg-white/15 disabled:opacity-50">
        <RotateCcw className="w-3.5 h-3.5 inline mr-1"/>최근 {item.size.toLocaleString()}개 원문 복원
      </button>
    </div>
  </details>;
}
