import { compute, dayKey, addDays, parseDay, mondayOf, SKILLS, DEBTS, BOONS, RELIC, RESET_DAYS } from './engine.js';
import * as store from './store.js';
import * as fx from './fx.js';

const $ = s => document.querySelector(s);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const fmt = n => Math.round(n).toLocaleString('en');

const UNIT = { print: 'pages', audio: 'min audiobook', walk: 'min walk', arabic: 'min Arabic', chinese: 'min Chinese', arabic_passive: 'min Arabic (passive)', chinese_passive: 'min Chinese (passive)', kcal: 'kcal' };
const PICK = { print: 'Printed pages', audio: 'Audiobook minutes', arabic: 'Arabic', chinese: 'Chinese', arabic_passive: 'Arabic passive', chinese_passive: 'Chinese passive' };
const THING = { read: 'pages', walk: 'min', lang: 'min', kcal: 'good days' };
const plural = (n, w) => `${n} ${w}${n === 1 ? '' : 's'}`;
const UI = {
  read: { title: 'Reading', unit: 'pages owed', kinds: ['print', 'audio'], quick: [['+10', { print: 10 }], ['+25', { print: 25 }], ['🎧 30 min', { audio: 30 }]] },
  walk: { title: 'Walking', unit: 'minutes owed', kinds: ['walk'], quick: [['+15', { walk: 15 }], ['+30', { walk: 30 }], ['30 + 🎧', { walk: 30, audio: 30 }], ['60 + 🎧', { walk: 60, audio: 60 }]] },
  lang: { title: 'Languages', unit: 'minutes owed', kinds: ['arabic', 'chinese', 'arabic_passive', 'chinese_passive'], quick: [['Arabic +30', { arabic: 30 }], ['Chinese +30', { chinese: 30 }]] },
  kcal: { title: 'Calories', unit: 'kcal available', kinds: ['kcal'], quick: [['+100', { kcal: 100 }], ['+300', { kcal: 300 }], ['+600', { kcal: 600 }]] },
};
const RING = 2 * Math.PI * 26;

let log = store.getLog(), goals = store.getGoals();
const view = {};

// ---------- cards ----------
for (const k of SKILLS) {
  const u = UI[k], v = view[k] = {};
  v.card = el('section', { className: `card ${k}` });
  v.badge = el('span', { className: 'badge' });
  v.odo = el('div', { className: 'odo' });
  v.unit = el('span', { className: 'unit', textContent: u.unit });
  const main = el('div', { className: 'main' }, el('div', { className: 'num' }, v.odo, v.unit));
  if (k === 'read') {
    const ring = el('div', { className: 'ring' });
    ring.innerHTML = '<div class="ringbox"><svg viewBox="0 0 62 62"><circle cx="31" cy="31" r="26"/><circle class="v" cx="31" cy="31" r="26"/></svg><b></b></div><span></span>';
    main.append(ring);
    v.ring = ring.querySelector('.v'); v.ringNum = ring.querySelector('b'); v.ringText = ring.querySelector('span');
    v.ring.style.strokeDasharray = RING;
  }
  if (k === 'lang') main.append(v.split = el('div', { className: 'split' }));
  v.tick = el('i'); v.bar = el('i');
  v.todayText = el('span'); v.state = el('span');
  const btns = el('div', { className: 'btns' },
    ...u.quick.map(([label, what]) => el('button', { textContent: label, onclick: () => add(what) })),
    el('button', { textContent: '…', ariaLabel: `Custom amount for ${u.title}`, onclick: () => openLog(k) }));
  v.card.append(
    el('div', { className: 'head' }, el('h2', { textContent: u.title }), v.badge), main,
    el('div', { className: 'bar tick' }, v.tick),
    el('div', { className: 'row' }, v.todayText, v.state),
    el('div', { className: 'bar' }, v.bar), btns);
  $('#cards').append(v.card);
}

function odometer(node, n) {
  const text = String(Math.abs(n)), sign = n < 0 ? '−' : '';
  const shape = sign + text.length;
  if (node.dataset.shape !== shape) {
    node.dataset.shape = shape;
    node.replaceChildren(...(sign ? [el('span', { textContent: sign })] : []),
      ...[...text].map(() => el('span', { className: 'd' }, ...'0123456789'.split('').map(d => el('i', { textContent: d })))));
    node.offsetHeight; // start the roll from 0
  }
  node.setAttribute('role', 'img');
  node.ariaLabel = String(n);
  node.querySelectorAll('.d').forEach((d, i) => { d.style.transform = `translateY(-${text[i]}em)`; });
}
const scale = (node, p) => { node.style.transform = `scaleX(${Math.min(1, Math.max(0, p))})`; };

function render() {
  const s = compute(log, goals, new Date());
  $('#plevel').textContent = s.player.level;
  $('#season').textContent = s.season.name === 'Trial' ? `Trial · ${s.player.rank}` : s.player.rank;
  $('#xp').textContent = `${fmt(s.player.xp)} XP`;
  scale($('#pbar'), s.player.part);

  for (const k of SKILLS) {
    const v = view[k], x = s.skills[k];
    v.badge.textContent = x.level >= 100 ? 'Lv 100 · complete' : `Lv ${x.level} · ${fmt(x.toNext)} ${k === 'kcal' && x.toNext === 1 ? 'good day' : THING[k]} to Lv ${x.level + 1}`;
    if (k === 'kcal') {
      const over = x.today > x.quota;
      odometer(v.odo, Math.floor(x.left));
      v.unit.textContent = over ? 'kcal, over the limit' : x.left < 0 ? 'kcal, eating ahead' : UI.kcal.unit;
      v.odo.style.color = over ? 'var(--hot)' : x.left < 0 ? 'var(--kcal)' : '';
      scale(v.tick, x.left - Math.floor(x.left));
      v.state.textContent = over ? '' : `${fmt(x.quota - x.today)} until midnight`;
    } else {
      const ahead = x.owed <= 0, shown = ahead ? -x.owed : x.owed;
      v.card.classList.toggle('ahead', ahead);
      odometer(v.odo, Math.floor(shown));
      v.unit.textContent = ahead ? UI[k].unit.replace('owed', 'ahead') : UI[k].unit;
      // calm to red over five days of debt
      const heat = Math.min(1, Math.max(0, x.owed / (x.quota || 1) - 1) / 4);
      v.odo.style.color = ahead ? 'var(--c)' : `color-mix(in oklab, var(--hot) ${Math.round(heat * 100)}%, var(--ink))`;
      scale(v.tick, shown - Math.floor(shown));
      const days = -x.owed / (x.quota || 1), shield = days >= 0.1 ? `🛡 ${days.toFixed(1)} days ahead` : '';
      v.state.textContent = x.won ? [shield, `+${x.boost * 100}%${shield ? '' : ' at midnight'}`].filter(Boolean).join(' · ') : shield ? shield : k === 'read' && x.today >= x.quota ? 'Close the ring for the bonus' : '';
      v.state.className = x.won ? 'won' : '';
    }
    v.todayText.textContent = `Today ${fmt(x.today)} / ${fmt(x.quota)}`;
    scale(v.bar, x.quota ? x.today / x.quota : 1);
  }
  const { arabic, chinese } = s.tongues, share = Math.round(100 * arabic / (arabic + chinese || 1));
  view.lang.split.replaceChildren(...arabic + chinese ? [el('span', { textContent: `Arabic ${share}%` }), el('span', { textContent: `Chinese ${100 - share}%` })] : []);
  renderBoss(s);
  const r = s.ring;
  view.read.ring.style.strokeDashoffset = RING * (1 - Math.min(1, r.min ? r.print / r.min : 1));
  view.read.ringNum.textContent = r.print >= r.min ? '✓' : fmt(r.min - r.print);
  view.read.ringText.textContent = r.streak ? `print · ${r.streak} day${r.streak > 1 ? 's' : ''}` : 'print left';
  return s;
}

function renderBoss(s) {
  const b = s.boss, box = $('#boss');
  box.className = s.reward ? 'reward' : b.elite ? 'elite' : '';
  if (s.reward) {
    $('#bossIcon').textContent = '🎁';
    $('#bossName').textContent = s.reward.name;
    $('#bossInfo').textContent = 'Choose reward';
  } else {
    $('#bossIcon').textContent = b.won ? '🏆' : b.icon;
    $('#bossName').textContent = b.name;
    $('#bossInfo').textContent = b.won ? `Beaten · next in ${plural(b.daysLeft, 'day')}` : `${fmt(Math.max(1, b.hp - b.hit))} HP · ${plural(b.daysLeft, 'day')} left`;
  }
  scale($('#bossBar'), s.reward ? 1 : b.won ? 0 : 1 - b.hit / b.hp);
}

// ---------- logging ----------
const reload = () => { log = store.getLog(); goals = store.getGoals(); return render(); };
let undoRows = [], toastTimer;

function toast(text, rows = []) {
  undoRows = rows;
  $('#toast span').textContent = text;
  $('#toast button').hidden = !rows.length;
  $('#toast').classList.add('on');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => $('#toast').classList.remove('on'), 5000);
}
$('#toast button').onclick = () => {
  store.push(undoRows.map(row => ({ op: 'del', row })));
  reload(); toast('Undone'); save();
};

function add(what, day = dayKey(new Date())) {
  const before = compute(log, goals, new Date()), ts = new Date().toISOString();
  const rows = Object.entries(what).map(([kind, amount]) => ({ id: crypto.randomUUID(), ts, day, kind, amount }));
  store.push(rows.map(row => ({ op: 'add', row })));
  const after = reload();
  navigator.vibrate?.(20);
  fx.click();
  for (const k of SKILLS) {
    if (!UI[k].kinds.some(kind => kind in what)) continue;
    const { card } = view[k], gain = after.skills[k].xp - before.skills[k].xp;
    card.classList.remove('hit'); card.offsetWidth; card.classList.add('hit');
    if (gain > 0) float(card, `+${gain < 10 ? gain.toFixed(1) : fmt(gain)} XP`);
  }
  const hit = after.boss.hit - before.boss.hit;
  if (hit >= 1 && !before.boss.won) {
    float($('#boss'), `−${fmt(hit)}`);
    $('#boss').classList.add('shake');
    setTimeout(() => $('#boss').classList.remove('shake'), 400);
  }
  toast(rows.map(r => `${r.amount} ${UNIT[r.kind]}`).join(' + ') + ' logged', rows);

  const cleared = DEBTS.filter(k => before.skills[k].owed > 0 && after.skills[k].owed <= 0);
  if (cleared.length && DEBTS.every(k => after.skills[k].owed <= 0)) fx.celebrate('All three debts paid', 'Debt free', 'var(--gold)', 'Nothing owed. Enjoy the evening.');
  else for (const k of cleared) fx.burst(view[k].card);
  if (after.player.level > before.player.level) fx.celebrate('Player level', after.player.level, 'var(--ink)', after.player.rank !== before.player.rank ? `New rank: ${after.player.rank}` : after.player.rank);
  else {
    const k = SKILLS.find(k => after.skills[k].level > before.skills[k].level);
    if (k) fx.celebrate(`${UI[k].title} level`, after.skills[k].level, `var(--${k})`);
  }
  if (after.boss.won && !before.boss.won) fx.celebrate(`${after.boss.icon} Defeated`, after.boss.name, 'var(--gold)', 'Choose your reward', () => { if (compute(log, goals, new Date()).reward) openBoss(); });
  save();
}

function float(parent, text) {
  const f = el('div', { className: 'float', textContent: text });
  f.onanimationend = () => f.remove();
  parent.append(f);
}

// ---------- boss, boons, forgiveness ----------
const debtText = (s, k) => `${fmt(s.skills[k].owed)} ${UI[k].unit}`;
const forgiveRow = (s, k, id) => ({ id, ts: new Date().toISOString(), day: s.today, kind: 'fg_' + k, amount: Number(s.skills[k].owed.toFixed(2)) });

function claim(row, text) {
  store.push([{ op: 'add', row }]);
  $('#dlgBoss').close(); reload(); fx.chime(); toast(text); save();
}
function openBoss() {
  const s = compute(log, goals, new Date()), dlg = $('#dlgBoss'), b = s.reward ?? s.boss;
  const choice = (title, text, onclick, disabled = false) => el('button', { type: 'button', className: 'choice', onclick, disabled }, el('b', { textContent: title }), el('span', { textContent: text }));
  const id = `reward-${b.week}`, base = { id, ts: new Date().toISOString(), day: s.today };
  dlg.querySelector('h2').textContent = `${b.icon} ${b.name}`;
  dlg.querySelector('p').textContent = s.reward
    ? b.elite ? 'You won the run. Choose one reward.' : 'Defeated. Choose a boon, which starts today and lasts until this run ends, or have a debt forgiven.'
    : b.won ? 'Defeated. A new boss arrives on Monday.'
      : `Fight ${b.stage + 1} of 4 in this run. Every XP from reading, walking or languages is 1 damage, and ${UI[b.weak].title.toLowerCase()} hits 1.5 times as hard. ${fmt(b.hit)} of ${fmt(b.hp)} done. If it escapes, you lose nothing and the next one is weaker.`;
  const absolution = () => choice('Absolution', s.worst ? `Forgive your biggest debt: ${debtText(s, s.worst)}` : 'Forgive your biggest debt (you have none right now)', () => claim(forgiveRow(s, s.worst, id), 'Debt forgiven'), !s.worst);
  $('#choices').replaceChildren(...!s.reward ? [] : b.elite ? [
    absolution(),
    choice('Relic', `+${RELIC * 100}% XP until the season ends`, () => claim({ ...base, kind: 'relic', amount: 1 }, 'Relic gained')),
  ] : b.offer.map(n => choice(...BOONS[n], () => claim({ ...base, kind: 'boon', amount: n }, `${BOONS[n][0]} is with you`))), ...s.reward && !b.elite ? [absolution()] : []);
  $('#boons').replaceChildren(...s.boons.map(n => el('div', { className: 'boon' }, el('b', { textContent: BOONS[n][0] }), el('span', { textContent: BOONS[n][1] }))),
    ...s.relics ? [el('div', { className: 'boon' }, el('b', { textContent: plural(s.relics, 'relic') }), el('span', { textContent: `+${s.relics * RELIC * 100}% XP this season` }))] : []);
  if (!dlg.open) dlg.showModal();
}
$('#boss').onclick = openBoss;

$('#btnReset').onclick = () => {
  const s = compute(log, goals, new Date()), owing = DEBTS.filter(k => s.skills[k].owed > 0);
  if (!owing.length || !confirm(`Clear ${owing.map(k => debtText(s, k)).join(', ')}?\n\nYour progress and levels stay as they are.`)) return;
  const batch = crypto.randomUUID(), rows = owing.map(k => forgiveRow(s, k, `reset-${batch}-${k}`));
  store.push(rows.map(row => ({ op: 'add', row })));
  $('#dlgSettings').close(); reload(); fx.chime(); toast('Fresh start', rows); save();
};

// ---------- morning recap ----------
function recap() {
  if (store.mode() === 'none' || document.querySelector('dialog[open]')) return;
  const today = dayKey(new Date()), last = localStorage.getItem('counters.lastDay');
  if (last === today) return;
  localStorage.setItem('counters.lastDay', today);
  if (!last) return;
  const s = compute(log, goals, new Date()), yesterday = addDays(today, -1), h = s.history[yesterday];
  const line = (a, b) => el('div', {}, el('span', { textContent: a }), el('b', { textContent: b }));
  $('#dlgRecap h2').textContent = h ? 'Yesterday' : `${s.season.name} begins`;
  const lines = h ? [
    line('Goals won', `${h.won.length} of 4${h.won.length === 4 ? ' · perfect day' : ''}`),
    ...h.won.length ? [line('Won', h.won.map(k => UI[k].title).join(', '))] : [],
    line('Bonus XP at midnight', `+${fmt(h.bonus)}`),
    line('Print streak', plural(s.ring.streak, 'day')),
  ] : [line('Debts', 'all back to zero'), line('Level', 'a new climb')];
  const old = mondayOf(today) === today && s.bosses.at(-2);
  if (old) lines.push(line(`${old.icon} ${old.name}`, old.won ? 'defeated' : 'escaped'));
  lines.push(line('This week', `${s.boss.icon} ${s.boss.name}`));
  $('#recap').replaceChildren(...lines);
  $('#dlgRecap').showModal();
}

// ---------- sync ----------
let saveTimer;
const save = () => { clearTimeout(saveTimer); saveTimer = setTimeout(sync, 700); };
async function sync() {
  const bar = $('#status');
  try { await store.sync(); bar.hidden = true; }
  catch (e) {
    const n = store.pending(), kept = n ? ` ${n} change${n > 1 ? 's are' : ' is'} kept on this device and will be retried.` : '';
    bar.textContent = (e.status === 401 ? 'GitHub no longer accepts your token. Tap to enter a new one.'
      : e.status === 403 || e.status === 404 ? `GitHub refused access (${e.message}). Tap to check the repo and token.`
      : navigator.onLine ? `Sync failed (${e.message}).` : 'Offline.') + kept;
    bar.onclick = [401, 403, 404].includes(e.status) ? openSetup : sync;
    bar.hidden = false;
  }
  reload();
  recap();
}

// ---------- dialogs ----------
document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });

function segment(box, options, onpick) {
  box.replaceChildren(...options.map(([value, label], i) => el('button', {
    type: 'button', textContent: label, ariaPressed: String(i === 0),
    onclick: e => { for (const b of box.children) b.ariaPressed = String(b === e.currentTarget); onpick(value); },
  })));
  box.hidden = options.length < 2;
  onpick(options[0][0]);
}
let logKind, logDay;
function openLog(k) {
  const today = dayKey(new Date());
  $('#dlgLog h2').textContent = UI[k].title;
  segment($('#logKind'), UI[k].kinds.map(x => [x, PICK[x] ?? UNIT[x]]), v => { logKind = v; });
  segment($('#logDay'), [[today, 'Today'], [addDays(today, -1), 'Yesterday']], v => { logDay = v; });
  $('#logAmount').value = '';
  $('#dlgLog').returnValue = '';
  $('#dlgLog').showModal();
  $('#logAmount').focus();
}
$('#dlgLog').onclose = () => {
  const n = Number($('#logAmount').value);
  if ($('#dlgLog').returnValue === 'ok' && n > 0) add({ [logKind]: n }, logDay);
};

const label = row => row.kind === 'boon' ? `Boon: ${BOONS[row.amount]?.[0] ?? '?'}` : row.kind === 'relic' ? 'Relic'
  : row.kind.startsWith('fg_') ? `Forgiven: ${fmt(row.amount)} ${THING[row.kind.slice(3)]}` : `${row.amount} ${UNIT[row.kind]}`;

function renderYear() {
  const s = compute(log, goals, new Date()), cells = [];
  for (let day = mondayOf(s.season.start); day < s.season.end; day = addDays(day, 1)) {
    const h = s.history[day], c = el('i', { className: h ? `w${h.won.length}` : '' });
    if (day === s.today) c.classList.add('now');
    if (day < s.season.start) c.style.visibility = 'hidden';
    if (h) c.title = `${day}: ${h.won.length} of 4`;
    cells.push(c);
  }
  $('#year').replaceChildren(...cells);
  const all = Object.values(s.history), perfect = all.filter(h => h.won.length === 4).length;
  $('#yearText').textContent = `${s.season.name}: ${plural(perfect, 'perfect day')} in gold, ${plural(all.reduce((n, h) => n + h.won.length, 0), 'goal')} won in ${plural(all.length, 'day')}.`;
  $('#trophies').replaceChildren(...s.bosses.map(b => el('span', { className: b.won ? 'won' : b.over ? 'lost' : '', textContent: `${b.icon} ${b.name}${b.won ? ' ✓' : b.over ? ' escaped' : ' now'}` })));
}

function renderHistory() {
  renderYear();
  const box = $('#history'), rows = [...log].sort((a, b) => a.day === b.day ? (a.ts < b.ts ? 1 : -1) : a.day < b.day ? 1 : -1).slice(0, 150);
  box.replaceChildren();
  if (!rows.length) box.append(el('p', { textContent: 'Nothing logged yet.' }));
  let day;
  for (const row of rows) {
    if (row.day !== day) box.append(el('div', { className: 'hday', textContent: parseDay(day = row.day).toLocaleDateString('en', { weekday: 'long', day: 'numeric', month: 'long' }) }));
    box.append(el('div', { className: 'hrow' }, el('span', { textContent: label(row) }),
      el('button', { textContent: 'Delete', onclick: () => { store.push([{ op: 'del', row }]); reload(); renderHistory(); save(); } })));
  }
}
$('#btnHistory').onclick = () => { renderHistory(); $('#dlgHistory').showModal(); };
$('#btnExport').onclick = () => {
  const a = el('a', { href: URL.createObjectURL(new Blob([store.toCSV(log)], { type: 'text/csv' })), download: 'counters.csv' });
  a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
};

const FIELDS = [['pages', 'Pages per day'], ['printMin', 'Printed pages minimum'], ['audioPph', 'Pages per audiobook hour'], ['walk', 'Walking minutes'], ['lang', 'Language minutes'], ['passive', 'Passive listening counts for (%)'], ['kcal', 'Calorie limit'], ['kcalMin', 'Calorie minimum for a valid day']];
function goalBlock(g) {
  const block = el('div', { className: 'goal' },
    el('label', { textContent: 'From' }, el('input', { type: 'date', name: 'from', value: g.from, required: true })),
    ...FIELDS.map(([name, label]) => el('label', { textContent: label }, el('input', { type: 'number', inputMode: 'numeric', name, min: 0, value: g[name], required: true }))),
    el('button', { type: 'button', textContent: 'Remove block', onclick: () => { if ($('#goals').children.length > 1) block.remove(); } }));
  return block;
}
$('#btnSettings').onclick = () => {
  $('#goals').replaceChildren(...goals.map(goalBlock));
  const s = compute(log, goals, new Date());
  $('#resetText').textContent = `Sets every debt to zero. Forgiven debt never counts as progress. Possible once every ${RESET_DAYS} days${s.nextReset ? `: next on ${parseDay(s.nextReset).toLocaleDateString('en', { day: 'numeric', month: 'long' })}.` : '.'}`;
  $('#btnReset').disabled = !!s.nextReset || !s.worst;
  $('#btnSound').textContent = fx.soundOn() ? 'Sound is on' : 'Sound is off';
  $('#storage').textContent = store.mode() === 'github' ? `Saved in ${store.repoName()}.` : 'Saved in this browser only.';
  $('#btnConnect').textContent = store.mode() === 'github' ? 'Change repo or token' : 'Connect to GitHub';
  $('#dlgSettings').showModal();
};
$('#btnSound').onclick = e => { fx.toggleSound(); e.currentTarget.textContent = fx.soundOn() ? 'Sound is on' : 'Sound is off'; fx.chime(); };
$('#btnAddGoal').onclick = () => {
  const today = dayKey(new Date()), blocks = [...$('#goals').children];
  const block = goalBlock({ ...compute(log, goals, new Date()).goal, from: today });
  const next = blocks.find(b => b.querySelector('[name=from]').value > today);
  $('#goals').insertBefore(block, next ?? null);
  block.scrollIntoView({ block: 'center' });
};
$('#btnSaveGoals').onclick = () => {
  if ([...$('#goals').querySelectorAll('input')].some(i => !i.reportValidity())) return;
  const byDate = new Map();
  for (const b of $('#goals').children)
    byDate.set(b.querySelector('[name=from]').value, Object.fromEntries([...b.querySelectorAll('input')].map(i => [i.name, i.name === 'from' ? i.value : Number(i.value)])));
  const data = [...byDate.values()].sort((a, b) => a.from < b.from ? -1 : 1);
  store.push([{ op: 'goals', data }]);
  $('#dlgSettings').close(); reload(); toast('Goals saved'); save();
};

function openSetup() {
  $('#dlgSettings').close();
  $('#repo').value = store.repoName();
  $('#token').value = '';
  $('#setupError').textContent = '';
  $('#btnLocal').textContent = store.mode() === 'none' ? 'Try without GitHub' : 'Cancel';
  if (!$('#dlgSetup').open) $('#dlgSetup').showModal();
}
$('#btnConnect').onclick = openSetup;
$('#dlgSetup').oncancel = e => { if (store.mode() === 'none') e.preventDefault(); };
$('#btnLocal').onclick = async () => { if (store.mode() === 'none') await store.startLocal(); $('#dlgSetup').close(); reload(); recap(); };
$('#dlgSetup form').onsubmit = async e => {
  e.preventDefault();
  $('#setupError').textContent = 'Connecting…';
  try { await store.connect($('#repo').value, $('#token').value); $('#dlgSetup').close(); reload(); sync(); }
  catch (err) { $('#setupError').textContent = err.message; }
};

// ---------- start ----------
render();
if (store.mode() === 'none') openSetup(); else sync();
setInterval(render, 1000);
setInterval(() => { if (!document.hidden) sync(); }, 5 * 60 * 1000);
document.addEventListener('visibilitychange', () => { if (!document.hidden) sync(); });
addEventListener('online', sync);
navigator.serviceWorker?.register('./sw.js');
navigator.storage?.persist?.();
