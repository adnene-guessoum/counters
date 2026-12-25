// Pure game rules: no DOM, no network. Everything is derived from the log, the goals and the clock.
const pad = n => String(n).padStart(2, '0');
export const dayKey = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const parseDay = k => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
export const addDays = (k, n) => { const d = parseDay(k); d.setDate(d.getDate() + n); return dayKey(d); };

export const FIRST_SEASON = '2027-01-01'; // before this date: trial, starting on the first entry
export const BOOST = 0.2;
export const SKILLS = ['read', 'walk', 'lang', 'kcal'];
export const DEBTS = ['read', 'walk', 'lang'];
export const RESET_DAYS = 30; // a fresh start is possible once per this many days
const EPS = 1e-6;

// Neutral example values. Real goals live in goals.json in the private data repo.
export const EXAMPLE_GOALS = [
  { from: '2026-01-01', pages: 20, printMin: 10, audioPph: 30, walk: 30, lang: 20, passive: 15, kcal: 2200, kcalMin: 1200 },
];

export const goalsFor = (goals, day) => {
  let g = goals[0];
  for (const x of goals) if (x.from <= day) g = x;
  return g;
};

export const level = p => Math.floor(100 * Math.pow(Math.min(1, Math.max(0, p)), 2 / 3) + EPS);
const levelStart = l => Math.pow(l / 100, 1.5);
const levelPart = (p, l) => l >= 100 ? 1 : Math.min(1, Math.max(0, (p - levelStart(l)) / (levelStart(l + 1) - levelStart(l))));

export function seasonOf(log, today) {
  if (today >= FIRST_SEASON) {
    const y = +today.slice(0, 4);
    return { name: `Season ${y - 2026}`, start: `${y}-01-01`, end: `${y + 1}-01-01` };
  }
  const start = log.reduce((m, e) => e.day < m ? e.day : m, today);
  return { name: 'Trial', start, end: addDays(start, 365) };
}

// ---------- bosses and boons ----------
const BOSSES = [
  ['The Sphinx', '🗿', 'read'], ['The Minotaur', '🐂', 'walk'], ['The Hydra', '🐍', 'lang'],
  ['Cerberus', '🐺', 'read'], ['Medusa', '🐉', 'walk'], ['The Chimera', '🦁', 'lang'],
  ['The Cyclops', '👁️', 'read'], ['Scylla', '🦑', 'walk'], ['The Harpies', '🦅', 'lang'],
  ['Grendel', '👹', 'read'], ['Charybdis', '🌀', 'walk'], ['Babel', '🗼', 'lang'],
];
const ELITES = [['Leviathan', '🐋', 'read'], ['Typhon', '🌋', 'walk'], ['Fafnir', '🐲', 'lang']];
const WEAK = 1.5, FULL_DAY = 100 * (DEBTS.length - 1 + WEAK); // damage of a day that meets every quota

// Ids are stored in the log: never renumber them. Boons change XP and damage, never what is owed.
export const BOONS = {
  1: ['Scheherazade', 'Audiobooks earn +50% XP'],
  2: ['Peripatetic', 'Walking earns +25% XP on days with an audiobook'],
  3: ['Second Wind', '80% of a quota is enough to win the day'],
  4: ['Phoenix', '+100 XP when you pay off a debt left from the day before'],
  5: ['Gutenberg', 'Printed pages earn +20% XP'],
  6: ['Rosetta', 'Language study earns +20% XP'],
  7: ['Midas', 'The midnight bonus is doubled'],
  8: ['Achilles', '+30% damage to bosses'],
  9: ['Dionysus', '+25% XP on Saturdays and Sundays'],
};
export const RELIC = 0.05;

export const mondayOf = day => addDays(day, -((parseDay(day).getDay() + 6) % 7));
const weekIndex = (season, day) => Math.round((parseDay(mondayOf(day)) - parseDay(mondayOf(season.start))) / 6048e5);

// Three boons, always the same for a given week, without those already held in this run.
function offer(week, held) {
  let seed = [...week].reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619) >>> 0, 2166136261);
  const pool = Object.keys(BOONS).map(Number).filter(b => !held.includes(b)), out = [];
  while (out.length < 3 && pool.length) {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    out.push(pool.splice((seed >>> 8) % pool.length, 1)[0]);
  }
  return out;
}

const RANKS = ['Novice', 'Apprentice', 'Wanderer', 'Reader', 'Adept', 'Scholar', 'Philosopher', 'Master', 'Sage', 'Luminary', 'Immortal'];
export const rank = lvl => RANKS[Math.floor(lvl / 10)];

const EMPTY = { print: 0, audio: 0, walk: 0, arabic: 0, chinese: 0, arabic_passive: 0, chinese_passive: 0, kcal: 0, fg_read: 0, fg_walk: 0, fg_lang: 0 };
export function groupByDay(log) {
  const by = {}, seen = new Set();
  for (const e of log) {
    if (!(e.kind in EMPTY) || seen.has(e.id)) continue;
    seen.add(e.id);
    (by[e.day] ??= { ...EMPTY })[e.kind] += e.amount;
  }
  return by;
}

export function compute(log, goals, now) {
  const today = dayKey(now), by = groupByDay(log), season = seasonOf(log, today);
  const midnight = parseDay(today), frac = (now - midnight) / (parseDay(addDays(today, 1)) - midnight);
  const s = {}, history = {}, damage = {}, tongues = { arabic: 0, chinese: 0 };
  for (const k of SKILLS) s[k] = { done: 0, forgiven: 0, accrued: 0, full: 0, total: 0, xp: 0, today: 0, quota: 0, won: false };

  // Rewards are log rows with the id "reward-<monday of the boss>".
  const claims = {};
  for (const e of log) if (e.id.startsWith('reward-') && e.day >= season.start) claims[e.id.slice(7)] ??= e;
  const picks = Object.entries(claims).filter(([, e]) => e.kind === 'boon')
    .map(([week, e]) => ({ id: e.amount, from: e.day, run: Math.floor(weekIndex(season, week) / 4) })).filter(b => BOONS[b.id]);
  const relics = Object.values(claims).filter(e => e.kind === 'relic');
  const boonsOn = day => {
    const run = Math.floor(weekIndex(season, day) / 4);
    return picks.filter(b => b.run === run && b.from <= day).map(b => b.id);
  };

  let days = 0;
  for (let day = season.start; day < season.end; day = addDays(day, 1), days++) {
    const g = goalsFor(goals, day), quota = { read: g.pages, walk: g.walk, lang: g.lang };
    for (const k in quota) s[k].total += quota[k];
    if (day > today) continue;
    const d = by[day] ?? EMPTY, isToday = day === today;
    const boons = picks.length ? boonsOn(day) : [], has = b => boons.includes(b);
    const heard = (g.passive ?? 15) / 100; // passive listening is worth a fraction of active study
    const study = { arabic: d.arabic + d.arabic_passive * heard, chinese: d.chinese + d.chinese_passive * heard };
    for (const t in tongues) tongues[t] += study[t];
    const audio = d.audio / 60 * g.audioPph;
    const did = { read: d.print + audio, walk: d.walk, lang: study.arabic + study.chinese };
    const worth = { // what the activity is worth in XP, once boons are applied
      read: d.print * (has(5) ? 1.2 : 1) + audio * (has(1) ? 1.5 : 1),
      walk: d.walk * (has(2) && d.audio > 0 ? 1.25 : 1),
      lang: did.lang * (has(6) ? 1.2 : 1),
    };
    const all = (1 + RELIC * relics.filter(r => r.day <= day).length) * (has(9) && [0, 6].includes(parseDay(day).getDay()) ? 1.25 : 1);
    const h = history[day] = { won: [], bonus: 0 };
    damage[day] = {};
    for (const k in quota) {
      const x = s[k], q = quota[k], wasOwing = x.done + x.forgiven < x.full - EPS;
      x.done += did[k];
      x.forgiven += d['fg_' + k];
      x.full += q;
      x.accrued += q * (isToday ? frac : 1);
      const clear = x.done + x.forgiven >= x.full - EPS;
      // A day is won by meeting its quota, or by owing nothing at midnight.
      const won = (did[k] >= q * (has(3) ? 0.8 : 1) - EPS || clear) && (k !== 'read' || d.print >= g.printMin - EPS);
      const xp = q > 0 ? 100 * worth[k] / q * all : 0;
      damage[day][k] = xp * (has(8) ? 1.3 : 1);
      x.xp += xp;
      if (has(4) && wasOwing && clear && !d['fg_' + k]) x.xp += 100;
      if (won) h.won.push(k);
      if (won && !isToday) { const bonus = BOOST * (has(7) ? 2 : 1) * xp; x.xp += bonus; h.bonus += bonus; } // lands at midnight
      if (isToday) Object.assign(x, { today: did[k], quota: q, won, boost: BOOST * (has(7) ? 2 : 1) });
    }
    const inLimit = d.kcal >= g.kcalMin && d.kcal <= g.kcal;
    if (inLimit) h.won.push('kcal');
    if (isToday) Object.assign(s.kcal, { today: d.kcal, quota: g.kcal, won: inLimit, left: g.kcal * frac - d.kcal });
    else if (inLimit) { s.kcal.done++; s.kcal.xp += 100; }
  }
  s.kcal.total = Math.round(days * 0.9); // perfection not required: 9 days out of 10

  // One boss a week, four weeks a run. After an escape the next one is 10% weaker, but never
  // below 70%: a regular boss always takes about 60% of a full week, so half-hearted weeks don't win.
  const bosses = [], lastDay = season.name === 'Trial' && season.end > FIRST_SEASON ? FIRST_SEASON : season.end;
  let ease = 1;
  for (let week = mondayOf(season.start), i = 0; week <= today; week = addDays(week, 7), i++) {
    const run = Math.floor(i / 4), stage = i % 4, elite = stage === 3;
    const [name, icon, weak] = elite ? ELITES[run % ELITES.length] : BOSSES[(run * 3 + stage) % BOSSES.length];
    let n = 0, hit = 0;
    for (let j = 0, day = week; j < 7; j++, day = addDays(day, 1)) {
      if (day < season.start || day >= lastDay) continue;
      n++;
      for (const k in damage[day]) hit += damage[day][k] * (k === weak ? WEAK : 1);
    }
    const hp = Math.max(10, Math.round(FULL_DAY * n * (elite ? 1 : 0.85) * ease / 10) * 10);
    const over = addDays(week, 7) <= today, won = hit >= hp - EPS;
    if (over) ease = won ? 1 : Math.max(0.7, ease - 0.1);
    bosses.push({ week, name, icon, weak, stage, run, elite, hp, hit, won, over, claimed: week in claims });
  }
  const boss = bosses.at(-1), daysLeft = Math.round((parseDay(addDays(boss.week, 7)) - midnight) / 864e5);
  // A boon can be claimed until its run ends; an elite reward until the season ends.
  const reward = bosses.find(b => b.won && !b.claimed && (b.elite || b.run === boss.run));
  const held = boonsOn(today);

  let xp = 0;
  for (const k of SKILLS) {
    const x = s[k];
    x.owed = x.accrued - x.done - x.forgiven;
    x.p = x.total > 0 ? Math.min(1, x.done / x.total) : 1; // forgiven debt is not progress
    x.level = level(x.p);
    x.part = levelPart(x.p, x.level);
    x.toNext = x.level >= 100 ? 0 : Math.max(1, Math.ceil(levelStart(x.level + 1) * x.total - x.done - EPS));
    xp += x.xp;
  }
  const allMax = SKILLS.every(k => s[k].level >= 100), p = xp / (100 * days * SKILLS.length);
  const lvl = allMax ? 100 : Math.min(99, level(p));

  const g = goalsFor(goals, today), print = by[today]?.print ?? 0;
  const ringOk = day => (by[day]?.print ?? 0) >= goalsFor(goals, day).printMin - EPS;
  let streak = ringOk(today) ? 1 : 0;
  for (let day = addDays(today, -1); by[day] && ringOk(day); day = addDays(day, -1)) streak++;

  const lastReset = log.reduce((m, e) => e.id.startsWith('reset-') && e.day > m ? e.day : m, '');
  const worst = DEBTS.filter(k => s[k].owed > 0 && s[k].quota > 0).sort((a, b) => s[b].owed / s[b].quota - s[a].owed / s[a].quota)[0] ?? null;

  return {
    today, season, skills: s, tongues, history, bosses, worst, relics: relics.length,
    boss: { ...boss, daysLeft }, boons: held,
    reward: reward && { ...reward, offer: reward.elite ? [] : offer(reward.week, picks.filter(b => b.run === reward.run).map(b => b.id)) },
    nextReset: lastReset && addDays(lastReset, RESET_DAYS) > today ? addDays(lastReset, RESET_DAYS) : null,
    player: { xp, level: lvl, part: levelPart(p, lvl), rank: rank(lvl) }, ring: { print, min: g.printMin, streak }, goal: g,
  };
}
