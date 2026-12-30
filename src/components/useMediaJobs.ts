// 영상·음악 주문의 진행 상황. 결과를 받아 갤러리에 저장하는 일은 서버가 한다 (server/mediaJobs.js):
// 이 화면을 떠나거나 브라우저를 닫아도 이미 결제된 결과를 잃지 않는다. 여기서는 목록만 보여 준다.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api } from '../api';
import type { MediaJob } from '../types';

export function useMediaJobs(kind: MediaJob['kind'], onCompleted: () => void, onFailed: (job: MediaJob) => void) {
  const [jobs, setJobs] = useState<MediaJob[]>([]);
  const told = useRef(new Set<string>());
  const handlers = useRef({ onCompleted, onFailed });
  handlers.current = { onCompleted, onFailed };

  const refresh = useCallback(async () => {
    let list: MediaJob[];
    try {
      list = await api.getMediaJobs(kind);
    } catch {
      return; // server restarting: the next check finds the jobs again
    }
    setJobs(list.filter((j) => j.status !== 'COMPLETED' && j.status !== 'FAILED'));
    for (const job of list) {
      if ((job.status !== 'COMPLETED' && job.status !== 'FAILED') || told.current.has(job.queue_id)) continue;
      told.current.add(job.queue_id);
      if (job.status === 'COMPLETED') handlers.current.onCompleted();
      else handlers.current.onFailed(job);
      api.dismissMediaJob(job.queue_id).catch(() => {});
    }
  }, [kind]);

  useEffect(() => {
    void refresh();
  }, [refresh]);
  const waiting = jobs.length > 0;
  useEffect(() => {
    if (!waiting) return;
    const timer = window.setInterval(() => void refresh(), 5000);
    return () => window.clearInterval(timer);
  }, [waiting, refresh]);

  return { jobs, refresh };
}
