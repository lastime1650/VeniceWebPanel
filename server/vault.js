import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import {createHash} from 'node:crypto';
import { DATA_DIR, loadSettings, saveSettings, writeJsonAtomic } from './config.js';
import { parseDocumentBuffer } from './venice.js';

const VAULT_INDEX_PATH = path.join(DATA_DIR, 'vault-index.json');
function sourceId(index,chunk){
  const hash=createHash('sha256').update(chunk.fullPath).update('\0'+chunk.chunkIndex+'\0'+chunk.text).digest('hex');
  return index+'-'+hash.slice(0,24);
}

function inside(parent,file){
  const rel=path.relative(parent,file);
  return rel!=='..' && !rel.startsWith('..'+path.sep) && !path.isAbsolute(rel);
}

const INDEXABLE_EXTS = new Set([
  '.md', '.markdown', '.txt', '.pdf', '.docx',
  '.json', '.yaml', '.yml', '.toml', '.csv', '.tsv', '.xml', '.html', '.htm',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.cpp', '.c', '.h', '.hpp', '.cs', '.go', '.rs', '.java', '.sql', '.ps1', '.sh',
]);

const SKIP_DIRS = new Set([
  'node_modules', '.git', 'dist', 'build', '.next', '.vite', 'bin', 'obj', 'x64', 'x86', '.vs', '__pycache__', '.venv', 'venv',
]);

// Bilingual conceptual synonym groups for cross-lingual semantic boosting (KO <-> EN)
const CONCEPT_EXPANSIONS = [
  ['auth', 'authentication', 'jwt', 'token', 'oauth', 'login', 'session', '인증', '로그인', '토큰', '세션'],
  ['memory', 'ram', 'pointer', 'kernel', 'driver', '메모리', '커널', '드라이버', '포인터'],
  ['database', 'db', 'sql', 'query', 'schema', 'table', '데이터베이스', '쿼리', '스키마', '테이블'],
  ['error', 'bug', 'exception', 'crash', 'fix', 'debug', '오류', '에러', '버그', '예외', '수정', '디버깅'],
  ['api', 'endpoint', 'route', 'http', 'rest', 'fetch', '서버', '라우트', '엔드포인트'],
  ['ui', 'frontend', 'layout', 'css', 'mobile', 'responsive', '화면', '레이아웃', '모바일', '반응형'],
  ['security', 'permission', 'access', 'encrypt', 'secret', '보안', '권한', '암호화', '취약점'],
  ['deploy', 'build', 'docker', 'ci', 'pipeline', 'release', '배포', '빌드', '파이프라인'],
  ['browser', 'playwright', 'cdp', 'dom', 'screenshot', '브라우저', '스크린샷', '클릭'],
  ['schedule', 'cron', 'timer', 'automation', '예약', '자동화', '스케줄'],
];

const CONCEPT_MAP = new Map();
for (let i = 0; i < CONCEPT_EXPANSIONS.length; i++) {
  for (const term of CONCEPT_EXPANSIONS[i]) {
    CONCEPT_MAP.set(term, `concept_${i}`);
  }
}

const VEC_DIM = 192;

function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .split(/[^a-z0-9가-힣_.-]+/i)
    .filter((t) => t.length >= 2);
}

function fnv1a(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

// Fast, zero-dependency 192-dim L2-normalized semantic vector (Word + Char 3-gram + Bilingual Concept Hashing)
function computeSemanticVector(text) {
  const vec = new Float32Array(VEC_DIM);
  const tokens = tokenize(text);

  const addFeature = (feat, weight = 1) => {
    const h = fnv1a(feat);
    const idx = h % VEC_DIM;
    const sign = ((h >>> 8) & 1) === 0 ? 1 : -1;
    vec[idx] += sign * weight;
  };

  for (const tok of tokens) {
    addFeature(`w:${tok}`, 1.6);
    const concept = CONCEPT_MAP.get(tok);
    if (concept) addFeature(`c:${concept}`, 2.4);
    // Subword character 3-grams capture morphological & Korean stem similarity
    if (tok.length >= 3) {
      const lim = Math.min(tok.length - 2, 12);
      for (let i = 0; i < lim; i++) {
        addFeature(`g:${tok.slice(i, i + 3)}`, 0.55);
      }
    }
  }

  let norm = 0;
  for (let i = 0; i < VEC_DIM; i++) norm += vec[i] * vec[i];
  norm = Math.sqrt(norm);
  if (norm > 0) {
    for (let i = 0; i < VEC_DIM; i++) {
      vec[i] = Math.round((vec[i] / norm) * 1000) / 1000;
    }
  }
  return Array.from(vec);
}

function dotProduct(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return 0;
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

function chunkTextWithLines(text, chunkSize = 1100, overlap = 180) {
  const normalized = String(text || '').replace(/\r\n/g, '\n').trim();
  if (!normalized) return [];
  const lines = normalized.split('\n');
  const chunks = [];
  let lineIdx = 0;
  let chunkIndex = 0;

  while (lineIdx < lines.length && chunks.length < 180) {
    const startLine = lineIdx + 1;
    let buf = '';
    let cur = lineIdx;
    while (cur < lines.length && (buf.length < chunkSize || cur === lineIdx)) {
      buf += (buf ? '\n' : '') + lines[cur];
      cur++;
    }
    const endLine = cur;
    const textChunk = buf.trim().slice(0, chunkSize + 300);
    if (textChunk.length >= 20) {
      chunks.push({
        chunkIndex: chunkIndex++,
        startLine,
        endLine,
        text: textChunk,
        vec: computeSemanticVector(textChunk),
      });
    }
    if (cur >= lines.length) break;
    // Step back a couple of lines for overlap
    let backChars = 0;
    let nextIdx = cur;
    while (nextIdx > lineIdx + 1 && backChars < overlap) {
      nextIdx--;
      backChars += lines[nextIdx].length + 1;
    }
    lineIdx = Math.max(lineIdx + 1, nextIdx);
  }
  return chunks;
}

class KnowledgeVault {
  constructor() {
    this.index = this._loadIndex();
    this.indexing = false;
  }

  _loadIndex() {
    try {
      if (fs.existsSync(VAULT_INDEX_PATH)) {
        const data = JSON.parse(fs.readFileSync(VAULT_INDEX_PATH, 'utf8'));
        if (data && Array.isArray(data.chunks)) return data;
      }
    } catch {}
    return { version: 2, updatedAt: null, files: {}, chunks: [] };
  }

  getFolders() {
    const s = loadSettings();
    return Array.isArray(s.vaultFolders) ? s.vaultFolders : [];
  }

  async setFolders(folders) {
    const unique = [];
    const seen = new Set();
    for (const raw of Array.isArray(folders) ? folders : []) {
      const p = String(raw || '').trim();
      if (!p) continue;
      const resolved = path.resolve(p);
      const key = resolved.toLowerCase();
      if (!seen.has(key) && fs.existsSync(resolved)) {
        seen.add(key);
        unique.push(resolved);
      }
    }
    await saveSettings({ vaultFolders: unique });
    return unique;
  }

  getStatus() {
    const folders = this.getFolders();
    return {
      folders,
      indexing: this.indexing,
      fileCount: Object.keys(this.index.files || {}).length,
      chunkCount: (this.index.chunks || []).length,
      hybridRagVersion: 2,
      updatedAt: this.index.updatedAt,
    };
  }

  async reindex(foldersOverride) {
    if (this.indexing) return this.getStatus();
    this.indexing = true;
    try {
      const folders = foldersOverride ? foldersOverride : this.getFolders();
      const prevFiles = this.index.files || {};
      const prevChunksByFile = new Map();
      for (const ch of this.index.chunks || []) {
        if (!prevChunksByFile.has(ch.fullPath)) prevChunksByFile.set(ch.fullPath, []);
        prevChunksByFile.get(ch.fullPath).push(ch);
      }

      const nextFiles = {};
      const nextChunks = [];
      let totalFilesIndexed = 0;

      const walk = async (rootDir, currentDir, depth = 0) => {
        if (depth > 8 || totalFilesIndexed >= 800) return;
        let entries = [];
        try {
          entries = await fsp.readdir(currentDir, { withFileTypes: true });
        } catch {
          return;
        }
        for (const e of entries) {
          if (totalFilesIndexed >= 800) break;
          if (e.name.startsWith('.') && e.name !== '.agents' && e.name !== '.claude') continue;
          const full = path.join(currentDir, e.name);
          if (e.isDirectory()) {
            if (!SKIP_DIRS.has(e.name)) {
              await walk(rootDir, full, depth + 1);
            }
          } else if (e.isFile()) {
            const ext = path.extname(e.name).toLowerCase();
            if (!INDEXABLE_EXTS.has(ext)) continue;
            let st;
            try {
              st = await fsp.stat(full);
            } catch {
              continue;
            }
            if (st.size === 0 || st.size > 15 * 1024 * 1024) continue;
            totalFilesIndexed++;

            const cached = prevFiles[full];
            const cachedChunks = prevChunksByFile.get(full);
            if (
              cached &&
              cached.mtimeMs === st.mtimeMs &&
              cached.size === st.size &&
              cached.version === 2 && cached.sha256 &&
              cachedChunks &&
              cachedChunks.length > 0 &&
              Array.isArray(cachedChunks[0].vec)
            ) {
              nextFiles[full] = cached;
              nextChunks.push(...cachedChunks);
              continue;
            }

            let extracted = '', sha256;
            try {
              const buf = await fsp.readFile(full);
              sha256=createHash('sha256').update(buf).digest('hex');
              if (ext === '.pdf' || ext === '.docx') {
                extracted = await parseDocumentBuffer(buf, e.name, '');
              } else {
                if (buf.subarray(0, 1024).includes(0)) continue;
                extracted = buf.toString('utf8');
              }
            } catch {
              continue;
            }

            const rel = path.relative(rootDir, full).replace(/\\/g, '/');
            const rootName = path.basename(rootDir) || rootDir;
            const parts = chunkTextWithLines(extracted);
            nextFiles[full] = {
              rootDir,
              rootName,
              relativePath: rel,
              size: st.size,
              mtimeMs: st.mtimeMs,
              sha256,
              chunkCount: parts.length,
              version: 2,
            };
            for (const p of parts) {
              nextChunks.push({
                fullPath: full,
                rootName,
                relativePath: rel,
                filename: e.name,
                chunkIndex: p.chunkIndex,
                startLine: p.startLine,
                endLine: p.endLine,
                text: p.text,
                vec: p.vec,
              });
            }
          }
        }
      };

      for (const folder of folders) {
        if (fs.existsSync(folder)) {
          await walk(folder, folder);
        }
      }

      this.index = {
        version: 2,
        updatedAt: new Date().toISOString(),
        files: nextFiles,
        chunks: nextChunks,
      };
      await writeJsonAtomic(VAULT_INDEX_PATH, this.index);
      return this.getStatus();
    } finally {
      this.indexing = false;
    }
  }

  // Hybrid Search: BM25 Lexical Ranking + Semantic Vector Cosine Similarity fused via Reciprocal Rank Fusion (RRF)
  search(query, limit = 8) {
    const q = String(query || '').trim();
    if (!q) return [];
    const chunks = this.index.chunks || [];
    if (chunks.length === 0) return [];

    const qLower = q.toLowerCase();
    const terms = [...new Set(tokenize(q))];
    const qVec = computeSemanticVector(q);
    const N = chunks.length;

    // 1. BM25 lexical scores
    const df = new Map();
    for (const t of terms) df.set(t, 0);
    for (const ch of chunks) {
      const hay = `${ch.filename} ${ch.relativePath} ${ch.text}`.toLowerCase();
      for (const t of terms) {
        if (hay.includes(t)) df.set(t, df.get(t) + 1);
      }
    }

    const bm25Ranked = [];
    const vecRanked = [];

    for (let i = 0; i < chunks.length; i++) {
      const ch = chunks[i];
      const hay = ch.text.toLowerCase();
      const titleHay = `${ch.filename} ${ch.relativePath}`.toLowerCase();
      let bm25 = 0;

      if (hay.includes(qLower)) bm25 += 12;
      if (titleHay.includes(qLower)) bm25 += 10;

      for (const t of terms) {
        const docFreq = df.get(t) || 0;
        if (docFreq === 0) continue;
        const idf = Math.log(1 + (N - docFreq + 0.5) / (docFreq + 0.5));
        const inTitle = titleHay.includes(t) ? 2.5 : 0;
        let tf = 0;
        let pos = 0;
        while ((pos = hay.indexOf(t, pos)) !== -1 && tf < 8) {
          tf++;
          pos += t.length;
        }
        if (tf > 0 || inTitle > 0) {
          bm25 += idf * ((tf * 2.2) / (tf + 1.2) + inTitle);
        }
      }
      if (bm25 > 0.1) bm25Ranked.push({ idx: i, score: bm25 });

      const chVec = Array.isArray(ch.vec) ? ch.vec : computeSemanticVector(ch.text);
      const cos = dotProduct(qVec, chVec);
      if (cos > 0.08) vecRanked.push({ idx: i, score: cos });
    }

    bm25Ranked.sort((a, b) => b.score - a.score);
    vecRanked.sort((a, b) => b.score - a.score);

    // 2. Reciprocal Rank Fusion (RRF, k = 40)
    const RRF_K = 40;
    const fused = new Map();
    bm25Ranked.slice(0, 60).forEach((item, rank) => {
      const cur = fused.get(item.idx) || { rrf: 0, bm25: 0, semantic: 0 };
      cur.rrf += 1.15 / (RRF_K + rank + 1);
      cur.bm25 = item.score;
      fused.set(item.idx, cur);
    });
    vecRanked.slice(0, 60).forEach((item, rank) => {
      const cur = fused.get(item.idx) || { rrf: 0, bm25: 0, semantic: 0 };
      cur.rrf += 1.0 / (RRF_K + rank + 1);
      cur.semantic = item.score;
      fused.set(item.idx, cur);
    });

    const out = [];
    const folders=this.getFolders().map(f=>path.resolve(f));
    for (const [idx, scores] of fused.entries()) {
      const ch = chunks[idx];
      if (!folders.some(f=>inside(f,ch.fullPath))) continue;
      out.push({
        sourceId:sourceId(idx,ch),
        score: Math.round(scores.rrf * 1000) / 10,
        bm25Score: Math.round(scores.bm25 * 100) / 100,
        semanticScore: Math.round(scores.semantic * 100) / 100,
        matchType: scores.bm25 > 0 && scores.semantic > 0.12 ? 'hybrid' : scores.bm25 > 0 ? 'keyword' : 'semantic',
        rootName: ch.rootName,
        filename: ch.filename,
        relativePath: ch.relativePath,
        fullPath: ch.fullPath,
        chunkIndex: ch.chunkIndex,
        startLine: ch.startLine || 1,
        endLine: ch.endLine || 1,
        excerpt: ch.text.slice(0, 1200),
      });
    }

    out.sort((a, b) => b.score - a.score);
    return out.slice(0, Math.min(20, Math.max(1, Number(limit) || 8)));
  }

  async checkedPath(fullPath) {
    const file=path.resolve(String(fullPath||''));
    for (const folder of this.getFolders()) {
      if(!inside(path.resolve(folder),file)) continue;
      const [base,actual]=await Promise.all([fsp.realpath(folder),fsp.realpath(file)]);
      if(inside(base,actual))return actual;
    }
    throw new Error('Requested file is outside configured Knowledge Vault folders.');
  }

  async readIndexed(source) {
    const index=Number(String(source).split('-')[0]);
    const ch=this.index.chunks[index];
    if(!ch||sourceId(index,ch)!==source)throw new Error('Unknown or outdated source_id. Search again.');
    const stored=this.index.files[ch.fullPath];
    const file=await this.checkedPath(ch.fullPath);
    const stats=await fsp.stat(file);
    if(!stored||!stats.isFile()||stored.size!==stats.size||stored.mtimeMs!==stats.mtimeMs)
      throw new Error('Source changed after indexing. Refresh the knowledge vault before citing it.');
    if (stored.sha256) {
      const hash=createHash('sha256');
      for await(const chunk of fs.createReadStream(file))hash.update(chunk);
      if(hash.digest('hex')!==stored.sha256){
        stored.mtimeMs=-1;
        throw new Error('Indexed source hash mismatch. Refresh the knowledge vault.');
      }
    }
    return {sourceId:source,document:ch.rootName+'/'+ch.relativePath,from:ch.startLine,to:ch.endLine,
      indexedAt:this.index.updatedAt,checkedBy:stored.sha256?'sha256':'size+mtime',text:ch.text};
  }

  async readSourceContext(fullPath, startLine = 1, endLine = 60) {
    const resolved = await this.checkedPath(fullPath);
    const ext = path.extname(resolved).toLowerCase();
    const buf = await fsp.readFile(resolved);
    const raw = ext === '.pdf' || ext === '.docx' ? await parseDocumentBuffer(buf, path.basename(resolved), '') : buf.toString('utf8');
    const lines = raw.replace(/\r\n/g, '\n').split('\n');
    const from = Math.max(1, Number(startLine) - 5);
    const to = Math.min(lines.length, Math.max(from + 20, Number(endLine) + 5));
    return {
      fullPath: resolved,
      filename: path.basename(resolved),
      startLine: from,
      endLine: to,
      totalLines: lines.length,
      content: lines.slice(from - 1, to).join('\n'),
    };
  }
}

export const knowledgeVault = new KnowledgeVault();
