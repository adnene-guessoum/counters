// Data layer. Monthly CSV files + goals.json in a private GitHub repo, with a local cache and an offline queue.
import { EXAMPLE_GOALS } from './engine.js';

const get = (k, d) => { try { return JSON.parse(localStorage.getItem('counters.' + k)) ?? d; } catch { return d; } };
const put = (k, v) => localStorage.setItem('counters.' + k, JSON.stringify(v));

let conf = get('conf', null);              // {repo, token} or {local: true}
let files = get('files', {});              // {'2026-12.csv': {sha, rows}}
let goals = get('goals', null);            // {sha, data}
let ops = get('ops', []);                  // [{op:'add', row} | {op:'del', row} | {op:'goals', data}]
let lastWrite = 0;

const HEADER = 'id,ts,day,kind,amount';
const KINDS = new Set(['print', 'audio', 'walk', 'arabic', 'chinese', 'arabic_passive', 'chinese_passive', 'kcal', 'boon', 'relic', 'fg_read', 'fg_walk', 'fg_lang']);
const fileOf = row => row.day.slice(0, 7) + '.csv';
export const toCSV = rows => [HEADER, ...rows.map(r => [r.id, r.ts, r.day, r.kind, r.amount].join(','))].join('\n') + '\n';
export const fromCSV = text => text.trim().split(/\r?\n/).slice(1).map(l => {
  const [id, ts, day, kind, amount] = l.split(',');
  return { id, ts, day, kind, amount: Number(amount) };
}).filter(r => KINDS.has(r.kind) && Number.isFinite(r.amount) && /^\d{4}-\d\d-\d\d$/.test(r.day));

const applyOp = (rows, o) => {
  const rest = rows.filter(r => r.id !== o.row.id);
  return o.op === 'add' ? [...rest, o.row] : rest;
};

export const mode = () => !conf ? 'none' : conf.local ? 'local' : 'github';
export const repoName = () => conf?.repo ?? '';
export const pending = () => ops.length;
export const getGoals = () => ops.findLast(o => o.op === 'goals')?.data ?? goals?.data ?? EXAMPLE_GOALS;
export function getLog() {
  let rows = Object.values(files).flatMap(f => f.rows);
  for (const o of ops) if (o.op !== 'goals') rows = applyOp(rows, o);
  return rows.sort((a, b) => a.ts < b.ts ? -1 : 1);
}

function persist() { put('files', files); put('goals', goals); put('ops', ops); }

export function push(newOps) {
  if (mode() === 'local') {
    for (const o of newOps) {
      if (o.op === 'goals') { goals = { data: o.data }; continue; }
      const f = fileOf(o.row);
      files[f] = { rows: applyOp(files[f]?.rows ?? [], o) };
    }
  } else ops.push(...newOps);
  persist();
}

export async function startLocal() {
  conf = { local: true };
  // Optional git-ignored file, so personal goals can be tried locally without being in the code.
  if (['localhost', '127.0.0.1'].includes(location.hostname)) {
    try { const r = await fetch('./local-goals.json'); if (r.ok) goals = { data: await r.json() }; } catch { /* example goals */ }
  }
  put('conf', conf); persist();
}

export class ApiError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

async function api(path, { method = 'GET', body, c = conf } = {}) {
  const r = await fetch(`https://api.github.com/repos/${c.repo}${path}`, {
    method, cache: 'no-store', body: body && JSON.stringify(body),
    headers: { Authorization: `Bearer ${c.token}`, Accept: 'application/vnd.github+json', 'X-GitHub-Api-Version': '2022-11-28' },
  });
  if (!r.ok) throw new ApiError(r.status, (await r.json().catch(() => ({}))).message ?? r.statusText);
  return r.json();
}
const orNull = p => p.catch(e => { if (e.status === 404) return null; throw e; });
const encode = s => btoa(Array.from(new TextEncoder().encode(s), b => String.fromCharCode(b)).join(''));
const decode = s => new TextDecoder().decode(Uint8Array.from(atob(s.replace(/\s/g, '')), c => c.charCodeAt(0)));
const readFile = async path => {
  const f = await orNull(api(`/contents/${path}`));
  return f && { sha: f.sha, text: decode(f.content) };
};

export async function connect(repo, token) {
  const c = { repo: repo.trim().replace(/^https:\/\/github\.com\//, '').replace(/(\.git)?\/?$/, ''), token: token.trim() };
  if (!/^[\w.-]+\/[\w.-]+$/.test(c.repo)) throw new Error('Write the repo as username/repo-name.');
  let info;
  try { info = await api('', { c }); } catch (e) {
    throw new Error(e.status === 401 ? 'GitHub rejected this token.' : e.status === 404 ? 'Repo not found, or the token has no access to it.' : `Could not reach GitHub (${e.message}).`);
  }
  if (!info.private) throw new Error('This repo is public. Use a private one, or everybody can read your entries.');
  const localRows = mode() === 'local' ? getLog() : [];
  if (repoName() !== c.repo) { files = {}; goals = null; ops = []; }
  if (localRows.length && confirm(`Copy the ${localRows.length} entries stored in this browser to GitHub?`))
    ops = localRows.map(row => ({ op: 'add', row }));
  conf = c; put('conf', conf); persist();
}

// Read the current file, apply the change, write it back. Retried if another device wrote in between.
async function update(path, change, message) {
  for (let i = 0; ; i++) {
    const cur = await readFile(path), text = change(cur?.text);
    if (text === cur?.text) return { sha: cur.sha, text };
    try {
      const r = await api(`/contents/${path}`, { method: 'PUT', body: { message, content: encode(text), sha: cur?.sha } });
      lastWrite = Date.now();
      return { sha: r.content.sha, text };
    } catch (e) {
      if (i >= 4 || ![409, 422].includes(e.status)) throw e;
      await new Promise(r => setTimeout(r, 300 * 2 ** i));
    }
  }
}

async function flush() {
  while (ops.length) {
    const first = ops[0];
    if (first.op === 'goals') {
      const r = await update('goals.json', () => JSON.stringify(first.data, null, 2) + '\n', 'Update goals');
      goals = { sha: r.sha, data: first.data };
      ops = ops.filter(o => o !== first);
    } else {
      const name = fileOf(first.row), batch = ops.filter(o => o.op !== 'goals' && fileOf(o.row) === name);
      const what = batch.map(o => `${o.op === 'add' ? '+' : 'undo '}${o.row.amount} ${o.row.kind}`).slice(0, 4).join(', ');
      const r = await update(`log/${name}`, t => toCSV(batch.reduce(applyOp, t ? fromCSV(t) : [])), what);
      files[name] = { sha: r.sha, rows: fromCSV(r.text) };
      ops = ops.filter(o => !batch.includes(o));
    }
    persist();
  }
}

async function pull() {
  if (Date.now() - lastWrite < 10000) return; // GitHub listings can lag just after a write
  const [list, root] = await Promise.all([orNull(api('/contents/log')), orNull(api('/contents/'))]);
  const next = {};
  await Promise.all((list ?? []).filter(f => /^\d{4}-\d\d\.csv$/.test(f.name)).map(async f => {
    const old = files[f.name];
    if (old?.sha === f.sha) { next[f.name] = old; return; }
    const got = await readFile(`log/${f.name}`);
    if (got) next[f.name] = { sha: got.sha, rows: fromCSV(got.text) };
  }));
  const g = (root ?? []).find(f => f.name === 'goals.json');
  if (g && g.sha !== goals?.sha) {
    const got = await readFile('goals.json');
    goals = { sha: got.sha, data: JSON.parse(got.text).sort((a, b) => a.from < b.from ? -1 : 1) };
  }
  files = next;
  persist();
}

let running = null, again = false;
export function sync() {
  if (mode() !== 'github') return Promise.resolve();
  if (running) { again = true; return running; }
  running = (async () => {
    try { do { again = false; await flush(); await pull(); } while (again); }
    finally { running = null; }
  })();
  return running;
}
