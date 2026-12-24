globalThis.localStorage ??= { getItem: () => null, setItem() {} };
import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, level, addDays } from '../docs/engine.js';
import { toCSV, fromCSV } from '../docs/store.js';

const G = [{ from: '2026-12-01', pages: 120, printMin: 50, audioPph: 35, walk: 120, lang: 100, kcal: 2000, kcalMin: 1200 }];
const e = (day, kind, amount) => ({ id: day + kind + amount, ts: day + 'T10:00:00Z', day, kind, amount });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);

test('counters grow continuously, and logging lowers them', () => {
  near(compute([], G, new Date(2027, 0, 1, 12)).skills.read.owed, 60);
  near(compute([], G, new Date(2027, 0, 1, 12, 12)).skills.read.owed, 61);
  near(compute([e('2027-01-01', 'print', 10)], G, new Date(2027, 0, 1, 12)).skills.read.owed, 50);
  near(compute([], G, new Date(2027, 0, 3, 12)).skills.read.owed, 300); // debt carries over
});
test('audiobooks pay pages but not the print ring', () => {
  const s = compute([e('2027-01-01', 'audio', 240)], G, new Date(2027, 0, 1, 23));
  near(s.skills.read.today, 140);
  assert.equal(s.skills.read.won, false);
  assert.equal(compute([e('2027-01-01', 'audio', 240), e('2027-01-01', 'print', 50)], G, new Date(2027, 0, 1, 23)).skills.read.won, true);
});
test('meeting the quota earns the boost at midnight, even deep in debt', () => {
  const log = [e('2027-01-10', 'walk', 120)];
  near(compute(log, G, new Date(2027, 0, 10, 23)).skills.walk.xp, 100);
  near(compute(log, G, new Date(2027, 0, 11, 0)).skills.walk.xp, 120);
});
test('calories: only a plausible day within the limit counts', () => {
  const at = n => compute([e('2027-01-01', 'kcal', n)], G, new Date(2027, 0, 2, 1)).skills.kcal.done;
  assert.deepEqual([500, 1200, 2000, 2001].map(at), [0, 1, 1, 0]);
});
test('trial starts on the first entry and resets on 1 January', () => {
  const log = [e('2026-12-26', 'walk', 60)];
  assert.equal(compute(log, G, new Date(2026, 11, 28)).season.start, '2026-12-26');
  const s = compute(log, G, new Date(2027, 0, 1, 0));
  assert.equal(s.season.name, 'Season 1'); near(s.skills.walk.done, 0); near(s.player.xp, 0);
});
test('changing quotas leaves earlier days alone', () => {
  near(compute([], [...G, { ...G[0], from: '2027-01-02', walk: 60 }], new Date(2027, 0, 3)).skills.walk.owed, 180);
});
test('levels: fast then slow; player reaches 100 only when every skill does', () => {
  assert.deepEqual([0, 1 / 365, 12 / 365, 130 / 365, 1].map(level), [0, 1, 10, 50, 100]);
  const all = [], no = [];
  for (let d = '2027-01-01'; d < '2028-01-01'; d = addDays(d, 1)) {
    const base = [e(d, 'print', 120), e(d, 'walk', 240), e(d, 'kcal', 1900)];
    no.push(...base); all.push(...base, e(d, 'arabic', 100));
  }
  const now = new Date(2027, 11, 31, 23);
  assert.equal(compute(all, G, now).player.level, 100);
  assert.equal(compute(no, G, now).player.level <= 99, true);
});
test('print streak', () => {
  const log = ['2027-01-01', '2027-01-02', '2027-01-03'].map(d => e(d, 'print', 50));
  assert.equal(compute(log, G, new Date(2027, 0, 4, 9)).ring.streak, 3);
  assert.equal(compute(log, G, new Date(2027, 0, 5, 9)).ring.streak, 0);
});
test('CSV round trip', () => { const r = [e('2027-01-01', 'print', 10)]; assert.deepEqual(fromCSV(toCSV(r)), r); });
test('both languages pay the same debt, and the split is tracked', () => {
  const s = compute([e('2027-01-01', 'arabic', 45), e('2027-01-01', 'chinese', 55)], G, new Date(2027, 0, 1, 23));
  near(s.skills.lang.today, 100); assert.equal(s.skills.lang.won, true); assert.deepEqual(s.tongues, { arabic: 45, chinese: 55 });
});
test('passive listening counts for its percentage, in debt, XP and split', () => {
  const run = goals => compute([e('2027-01-01', 'arabic_passive', 60), e('2027-01-01', 'chinese', 30)], goals, new Date(2027, 0, 1, 23));
  const s = run([{ ...G[0], passive: 15 }]);
  near(s.skills.lang.today, 39); near(s.skills.lang.xp, 39); near(s.tongues.arabic, 9);
  near(run([{ ...G[0], passive: 50 }]).skills.lang.today, 60);
  near(run(G).skills.lang.today, 39); // goals saved before the setting existed
});
