import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { createHash, randomUUID } from 'node:crypto';
import { DATA_DIR } from './config.js';

const file = path.join(DATA_DIR,'custom-tools.sqlite');
const canonical = root => {
  const actual = fs.realpathSync.native(path.resolve(root));
  return createHash('sha256').update(process.platform==='win32' ? actual.toLowerCase() : actual).digest('hex');
};
export const validName = name => typeof name==='string' && /^custom_[a-z][a-z0-9_]{0,44}$/.test(name);

// Read/write only a single workspace. Keep transactions short: sandbox work and
// human approval happen outside SQLite. The revision also detects delete+recreate.
function withDb(root,write,empty,callback) {
  if (!write && !fs.existsSync(file)) return empty;
  const scope = canonical(root);
  if (write) fs.mkdirSync(DATA_DIR,{recursive:true});
  const db = new DatabaseSync(file,{allowExtension:false});
  try {
    db.exec('PRAGMA busy_timeout=1800; PRAGMA trusted_schema=OFF;');
    if (write) {
      db.exec(`CREATE TABLE IF NOT EXISTS tools (
        workspace TEXT NOT NULL, name TEXT NOT NULL, revision TEXT NOT NULL, record TEXT NOT NULL,
        PRIMARY KEY (workspace,name)
      ); BEGIN IMMEDIATE;`);
    }
    const result = callback(db,scope);
    if (write) db.exec('COMMIT');
    return result;
  } finally {
    // SQLite rolls back any transaction left open by a failed callback.
    db.close();
  }
}
function parse(row) {
  if (!row) return null;
  const data = JSON.parse(row.record);
  if (!validName(row.name) || data.name!==row.name || !Array.isArray(data.versions)) {
    throw new Error('Invalid workspace tool record.');
  }
  return {...data,revision:row.revision};
}
function select(db,scope,name) {
  return parse(db.prepare('SELECT name,revision,record FROM tools WHERE workspace=? AND name=?').get(scope,name));
}
export function getRecord(root,name) {
  if (!validName(name)) throw new Error('Only custom_ tools can be managed. Use custom_ followed by a lowercase name.');
  return withDb(root,false,null,(db,scope)=>select(db,scope,name));
}
export function listRecords(root) {
  return withDb(root,false,[],(db,scope)=>db.prepare(
    'SELECT name,revision,record FROM tools WHERE workspace=? ORDER BY name').all(scope).map(parse));
}
export function commitRecord(root,name,expected,proposed) {
  if (!validName(name)) throw new Error('Not a workspace tool.');
  return withDb(root,true,null,(db,scope)=>{
    const current = select(db,scope,name);
    if ((current?.revision??null)!==expected) throw new Error('Tool changed during verification. Inspect the latest version and retry.');
    if (!proposed) {
      db.prepare('DELETE FROM tools WHERE workspace=? AND name=?').run(scope,name);
      return null;
    }
    if (!current && db.prepare('SELECT count(*) AS n FROM tools WHERE workspace=?').get(scope).n>=32) {
      throw new Error('Workspace has 32 tools. Reuse an existing tool or ask which unused tools can be retired.');
    }
    const {revision:unused,...data}=proposed;
    // Invocation counters may have changed while preparing a draft or running tests.
    for(const v of data.versions) {
      const previous=current?.versions.find(old=>old.id===v.id);
      if(previous) v.stats=previous.stats;
    }
    const revision=randomUUID();
    const record=JSON.stringify(data);
    if(Buffer.byteLength(record)>1024*1024)throw new Error('Tool history exceeds 1 MiB. Reduce the size of examples or implementation.');
    db.prepare('INSERT OR REPLACE INTO tools (workspace,name,revision,record) VALUES (?,?,?,?)').run(scope,name,revision,record);
    return {...data,revision};
  });
}
export function recordInvocation(root,name,id,ok,duration,bytes) {
  return withDb(root,true,false,(db,scope)=>{
    const current=select(db,scope,name);
    const v=current?.versions.find(v=>v.id===id);
    if(!v)return false;
    const s=v.stats;
    s.calls++;
    if(ok) s.succeeded++;
    s.failuresInARow=ok?0:s.failuresInARow+1;
    s.elapsedMs+=duration;
    s.samples=[...s.samples.slice(-63),duration];
    s.lastUsed=new Date().toISOString();
    s.outputBytes+=bytes;
    const {revision,...data}=current;
    db.prepare('UPDATE tools SET record=? WHERE workspace=? AND name=?').run(JSON.stringify(data),scope,name);
    return v.number===current.active && v.test?.pass===true;
  });
}
