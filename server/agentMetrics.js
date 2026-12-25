// Charge same-model inline work to its owning turn. Do not retain arguments,
// tool output, user text, filenames or model-generated identifiers here.
export function linkedUsage(options) {
  const {usage,check,save} = options;
  return {
    get limited() { return options.limited; },
    check,
    charge(kind,actual,prompt,answer) {
      const n = x => Number.isFinite(+x) && +x >= 0 ? Math.floor(+x) : 0;
      const estimate = text => Math.ceil(String(text || '').length / 3);
      const p = n(actual?.prompt_tokens) || estimate(prompt);
      const c = actual?.completion_tokens == null ? estimate(answer) : n(actual.completion_tokens);
      const total = Math.max(p+c, n(actual?.total_tokens));
      if (!actual?.prompt_tokens || actual?.completion_tokens == null) usage.estimated = true;
      usage.prompt_tokens += p;
      usage.completion_tokens += c;
      usage.total_tokens += total;
      const key = kind === 'research' ? 'research_tokens' : 'inline_tokens';
      usage[key] = (usage[key] || 0) + total;
      usage.nested_calls = (usage.nested_calls || 0) + 1;
      save();
    }
  };
}

export async function mapWithinBudget(items,account,run) {
  // A parallel batch cannot observe the previous bill until it finishes.
  // Only serialize when an explicit token or cost budget is shared.
  if (!account?.limited) return Promise.all(items.map(run));
  const results=[];
  for (const [i,item] of items.entries()) {
    account.check();
    results.push(await run(item,i));
  }
  return results;
}

export function summarizeAgents(entries) {
  const rows = entries.map(e=>e.agent).filter(a=>a?.version===3);
  const durations = rows.map(a=>a.elapsedMs).sort((a,b)=>a-b);
  const sum = k => rows.reduce((n,a)=>n+(Number(a[k])||0),0);
  const count = k => rows.filter(a=>a.outcome===k).length;
  return {
    version:3, runs:rows.length, completed:count('completed'), paused:count('paused'),
    stopped:count('stopped'), failed:count('failed'), pending:count('pending'), unverified:count('unverified'),
    truncated:count('truncated'),
    verified:sum('verified'), rechecks:sum('rechecks'), stale:sum('stale'),
    toolCalls:sum('toolCalls'), toolErrors:sum('toolErrors'), rejected:sum('rejected'),
    repairs:sum('repairs'), retries:sum('retries'), resumed:sum('resumed'),
    inlineTokens:sum('inlineTokens'), researchTokens:sum('researchTokens'),
    nestedCalls:sum('nestedCalls'), estimatedRuns:sum('estimated'),
    p50Ms:durations[Math.ceil(rows.length*0.5)-1]??null, p95Ms:durations[Math.ceil(rows.length*0.95)-1]??null
  };
}
