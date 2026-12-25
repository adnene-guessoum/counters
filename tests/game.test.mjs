import test from 'node:test';
import assert from 'node:assert/strict';
import { compute, addDays, BOONS } from '../docs/engine.js';

const G = [{ from: '2026-12-01', pages: 120, printMin: 50, audioPph: 35, walk: 120, lang: 100, kcal: 2000, kcalMin: 1200 }];
let n = 0;
const e = (day, kind, amount, id = 'x' + n++) => ({ id, ts: day + 'T10:00:00Z', day, kind, amount });
const near = (a, b) => assert.ok(Math.abs(a - b) < 1e-6, `${a} != ${b}`);
const full = (from, to, f = 1) => { const r = []; for (let d = from; d <= to; d = addDays(d, 1)) r.push(e(d, 'print', 120 * f), e(d, 'walk', 120 * f), e(d, 'arabic', 100 * f)); return r; };
const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h);
const boon = (week, day, k) => e(day, 'boon', k, 'reward-' + week);

test('boss: weekly, weakness, health, partial first week', () => {
  const s = compute(full('2027-01-04', '2027-01-04'), G, at(2027, 1, 4));
  assert.equal(s.bosses.length, 2);
  assert.equal(s.boss.week, '2027-01-04'); assert.equal(s.boss.weak, 'walk'); near(s.boss.hit, 350); assert.equal(s.boss.daysLeft, 7);
  assert.equal(s.bosses[0].hp, 890);        // 1-3 January: 3 days x 350 x 85%
  assert.equal(s.boss.hp, 1870);            // 7 x 350 x 85%, minus 10% as the first one escaped
});
test('boss: a full week at 86% wins, elites need a full one', () => {
  const s = compute(full('2027-01-01', '2027-01-31', 0.86), G, at(2027, 2, 1));
  assert.deepEqual(s.bosses.slice(0, 5).map(b => b.won), [true, true, true, false, true]); // the fifth is 10% weaker
  assert.equal(s.bosses[3].elite, true);
});
test('trial week stops on 31 December', () => {
  const s = compute([e('2026-12-24', 'walk', 1)], G, at(2026, 12, 29));
  assert.equal(s.boss.week, '2026-12-28');
  assert.equal(s.boss.hp, Math.round(350 * 4 * 0.85 * 0.9 / 10) * 10);
});
test('reward: three fresh boons, stable, gone once claimed, expired after the run', () => {
  const log = full('2027-01-01', '2027-01-10');
  const s = compute(log, G, at(2027, 1, 11));
  assert.equal(s.reward.week, '2026-12-28');
  assert.equal(new Set(s.reward.offer).size, 3);
  assert.deepEqual(compute(log, G, at(2027, 1, 12)).reward.offer, s.reward.offer);
  log.push(boon('2026-12-28', '2027-01-11', 5));
  const t = compute(log, G, at(2027, 1, 11));
  assert.equal(t.reward.week, '2027-01-04'); assert.ok(!t.reward.offer.includes(5)); assert.deepEqual(t.boons, [5]);
  assert.deepEqual(compute(log, G, at(2027, 1, 25)).boons, []);  // run over
  assert.equal(compute(log, G, at(2027, 1, 25)).reward, undefined);
});
test('boons change XP but never debt or yearly progress', () => {
  const log = [...full('2027-01-01', '2027-01-09', 0.9), e('2027-01-09', 'audio', 60)];
  const plain = compute(log, G, at(2027, 1, 10));
  for (const k of Object.keys(BOONS)) {
    const s = compute([...log, boon('2026-12-28', '2027-01-04', +k)], G, at(2027, 1, 10));
    for (const skill of ['read', 'walk', 'lang']) { near(s.skills[skill].owed, plain.skills[skill].owed); near(s.skills[skill].p, plain.skills[skill].p); }
    assert.ok(s.player.xp >= plain.player.xp - 1e-6);
    if (![4, 8].includes(+k)) assert.ok(s.player.xp > plain.player.xp, BOONS[k][0]);
    if (+k === 8) assert.ok(s.boss.hit > plain.boss.hit);
  }
});
test('phoenix pays when old debt is cleared, not when it is forgiven', () => {
  const b = boon('2026-12-28', '2027-01-04', 4), xp = l => compute(l, G, at(2027, 1, 5, 20)).skills.walk.xp;
  near(xp([b, e('2027-01-05', 'walk', 600)]), 600);
  near(xp([b, e('2027-01-05', 'fg_walk', 600)]), 0);
  const paid = e('2027-01-05', 'walk', 600), old = e('2027-01-01', 'walk', 0);
  near(xp([old, b, paid]) , 600);
});
test('forgiveness lowers debt, not progress; duplicates count once; limited to every 30 days', () => {
  const row = e('2027-01-05', 'fg_read', 500, 'reset-a-read');
  const a = compute([], G, at(2027, 1, 5)), b = compute([row, { ...row }], G, at(2027, 1, 5));
  near(a.skills.read.owed - b.skills.read.owed, 500); near(b.skills.read.p, 0); near(b.player.xp, 0);
  assert.equal(b.nextReset, '2027-02-04');
  assert.equal(compute([row], G, at(2027, 2, 4)).nextReset, null);
});
test('worst debt is measured in days, and next level distance is exact', () => {
  assert.equal(compute([e('2027-01-01', 'walk', 60), e('2027-01-01', 'arabic', 60)], G, at(2027, 1, 3)).worst, 'read');
  const s = compute([], G, at(2027, 1, 1)), need = s.skills.read.toNext;
  assert.equal(compute([e('2027-01-01', 'print', need)], G, at(2027, 1, 1)).skills.read.level, 1);
  assert.equal(compute([e('2027-01-01', 'print', need - 1)], G, at(2027, 1, 1)).skills.read.level, 0);
});
test('relic adds 5% from the day it is taken', () => {
  const s = compute([e('2027-01-25', 'relic', 1, 'reward-2027-01-18'), e('2027-01-24', 'walk', 60), e('2027-01-25', 'walk', 60)], G, at(2027, 1, 25));
  near(s.skills.walk.xp, 50 + 52.5);
});
test('half-hearted play never beats a regular week nor completes the game', () => {
  const s = compute(full('2027-01-01', '2027-12-31', 0.5), G, new Date(2027, 11, 31, 23, 59));
  assert.equal(s.bosses.filter(b => b.won).length, 0);
  for (const k of ['read', 'walk', 'lang']) assert.ok(s.skills[k].level <= 63);
  assert.ok(compute(full('2027-01-01', '2027-12-31', 0.76), G, new Date(2027, 11, 31, 23, 59)).bosses.filter(b => b.won).length >= 12);
});
test('absolution from a regular boss uses up its reward and gives no boon', () => {
  const log = [...full('2027-01-01', '2027-01-03'), e('2027-01-06', 'fg_walk', 300, 'reward-2026-12-28')];
  const s = compute(log, G, at(2027, 1, 6));
  assert.equal(s.reward, undefined); assert.deepEqual(s.boons, []); near(s.skills.walk.owed, 0); near(s.skills.walk.done, 360);
});
