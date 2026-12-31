import {changedEvidence} from './persistentJournal.js';
// Receipts and assertions share one committed journal offset.
// Only public observations are sent to the worker or the independent reviewer.
export const recallTool = { type: 'function', function: {
  name: 'recall_evidence',
  description: 'Read past tool observations in this Persistent run, including before a restart. Use ids or filter by stepId or text. Pages are oldest first. Historical observations do not prove the current state.',
  parameters: { type: 'object', additionalProperties: false, properties: {
    ids: { type:'array', items:{type:'integer',minimum:1}, minItems:1, maxItems:20 },
    stepId: { type:'string', maxLength:120 },
    query: { type:'string', maxLength:160 },
    after: { type:'integer', minimum:0, description:'Return results with observation ID above this cursor.' },
    limit: { type:'integer', minimum:1, maximum:20 },
  } },
} };

export function publicObservation(state, e) {
  const {suite, ...receipt} = e;
  const proof = state.assertions?.[e.id];
  return { ...receipt, replacedBy:proof?.replacedBy };
}

export function stepIndex(state) {
  const steps = new Map();
  for (const e of state.evidence) {
    const key = e.stepId ?? null;
    if (!steps.has(key)) steps.set(key, {stepId:key, first:e.id, count:0});
    const step = steps.get(key);
    step.count++;
    step.last = e.id;
    if (!e.good || e.stale || state.assertions?.[e.id]?.replacedBy) continue;
    step.firstSuccess ??= e.id;
    step.lastSuccess = e.id;
    if (e.fileVerified || ['assert_state','run_tests','ask_user'].includes(e.tool)) step.check = e.id;
  }
  return [...steps.values()];
}


export function recallEvidence(state, {ids, stepId, query, after=0, limit=10}) {
  const wanted = ids && new Set(ids);
  const text = query?.trim().toLowerCase();
  const observations = [];
  let next;
  for (const e of state.evidence) {
    if (e.id <= after || (wanted && !wanted.has(e.id)) || (stepId && stepId !== e.stepId)) continue;
    if (text && ![e.target,e.tool,e.result].some(s=>s?.toLowerCase().includes(text))) continue;
    if (observations.length >= Math.min(20, limit)) {
      next = observations.at(-1)?.id;
      break;
    }
    // Record the lookup on the original receipt, never as another observation.
    // A user may explicitly require looking back after a particular milestone.
    e.recalledAfter = state.sequence;
    changedEvidence(state,e.id);
    observations.push(publicObservation(state,e));
  }
  // A re-read cannot satisfy reviewedThrough or create a receipt about itself.
  state.recalledIds = [...new Set([...(state.recalledIds || []), ...observations.map(e=>e.id)])].slice(-40);
  return {output:JSON.stringify({historical:true, observations, nextAfter:next}), meta:{noEvidence:true}};
}

// Keep the complete checkpoint independent of the model's context window.
// If space is tight, include recalled and step-specific receipts before filling
// the remaining space from recent history. Never change the original IDs.
export function selectObservations(state, rows, maxBytes) {
  const sizes = rows.map(e=>Buffer.byteLength(JSON.stringify(e)) + 1);
  if (sizes.reduce((a,b)=>a+b,0) <= maxBytes) return rows;
  const byId = new Map(rows.map((e,i)=>[e.id,i]));
  const chosen = new Set();
  function add(id) {
    const i = byId.get(id);
    if (i === undefined || chosen.has(i) || sizes[i] > maxBytes) return;
    chosen.add(i);
    maxBytes -= sizes[i];
  }
  add(rows.findLast(e=>e.good && !e.stale && !e.replacedBy)?.id);
  for (const id of (state.recalledIds || []).slice().reverse()) add(id);
  const steps = stepIndex(state);
  for (const key of ['check','firstSuccess','lastSuccess','first','last']) {
    for (const step of steps) add(step[key]);
  }
  for (let i=rows.length-1; i>=0 && maxBytes>0; i--) add(rows[i].id);
  return rows.filter((_,i)=>chosen.has(i));
}
