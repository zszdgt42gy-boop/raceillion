import { sides } from '../public/teams.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import { Room } from '../public/room.js';
import { odds, tally, series, settled, month, fill, american } from '../public/rules.js';
import { choices } from '../src/markets.js';

const at = s => new Date(s).getTime();
function setup() {
  const db = new Map(), r = new Room((k, v) => v === undefined ? db.delete(k) : db.set(k, structuredClone(v)), () => r.t);
  r.t = at('2027-01-01T15:00:00Z'); r.set.invite = 'INV';
  r.add('a', { invite: 'INV', name: 'Sam', age: true }); r.add('b', { invite: 'INV', name: 'Lee', age: true });
  return { r, db };
}
const bet = (o = {}) => ({ a: 'pick', pick: 'Heat +2.5', game: 'Heat vs. Thunder', odds: '-110', worst: '-125', amt: 25, start: '2027-01-02T00:00:00Z', ...o });
const says = (f, re) => assert.throws(f, e => e.say && re.test(e.message));

test('odds in both styles', () => {
  assert.equal(odds('-110').t, '-110'); assert.equal(odds('0.55').t, '55¢'); assert.equal(odds('54.5').t, '54.5¢'); assert.equal(odds('120').t, '+120');
  for (const x of ['', 'abc', '-50', '0', '1', '1e9']) assert.equal(odds(x), null);
});
test('joining needs the invite, legal age and a free name', () => {
  const { r } = setup(), j = o => () => r.add('x', { invite: 'INV', name: 'New', age: true, ...o });
  says(j({ invite: 'no' }), /invite/); says(j({ age: 'yes' }), /age/); says(j({ name: 's.a.m' }), /already/); says(j({ name: 'Abdu11ah'.replace('11', 'll') }), /host/); says(j({ name: '<b>' }), /letters/);
});
test('only the host posts, edits and grades', () => {
  const { r } = setup();
  for (const d of [bet(), { a: 'msg', text: 'hi' }, { a: 'open', on: false }, { a: 'invite', code: 'x' }]) says(() => r.act('a', d), /Only Abdullah/);
  r.act('host', bet()); says(() => r.act('a', { a: 'grade', n: 1, r: 'win' }), /Only Abdullah/); says(() => r.act('gone', { a: 'tail', n: 1 }), /Sign in/);
});
test('a bet cannot be bigger than the free bankroll', () => {
  const { r } = setup(); r.act('host', bet({ amt: 80 })); says(() => r.act('host', bet({ amt: 30 })), /\$20\.00 free/);
});
test('tails close at the start, and each member keeps their own numbers', () => {
  const { r } = setup(); r.act('host', bet());
  r.act('a', { a: 'tail', n: 1, amt: 10, odds: '+100' }); r.act('b', { a: 'tail', n: 1, amt: 50, odds: '-120' });
  says(() => r.act('host', { a: 'grade', n: 1, r: 'win' }), /not started/);
  r.t = at('2027-01-02T00:00:00Z');
  says(() => r.act('a', { a: 'tail', n: 1, amt: 99, odds: '+100' }), /closed/); says(() => r.act('a', { a: 'untail', n: 1 }), /locked/); says(() => r.act('host', { ...bet(), a: 'fix', n: 1 }), /locked/);
  const pnl = id => tally([...r.tails.values()].filter(t => t.by === id).map(t => ({ ...t, result: r.picks[0].result, start: r.picks[0].start }))).pnl;
  r.act('host', { a: 'grade', n: 1, r: 'win' }); assert.equal(pnl('a'), 10); assert.equal(pnl('b'), 41.67); assert.equal(series(r.picks).bank, 122.73);
  r.act('host', { a: 'grade', n: 1, r: 'loss' }); assert.equal(pnl('a'), -10); assert.equal(pnl('b'), -50); assert.equal(series(r.picks).bank, 75);
  assert.equal(r.picks[0].wasResult, 'win'); assert.ok(r.picks[0].regraded);
});
test('changing the bet clears its tails, changing the amount does not', () => {
  const { r, db } = setup(); r.act('host', bet()); r.act('a', { a: 'tail', n: 1, amt: 10, odds: '-110' });
  r.act('host', { ...bet({ amt: 20 }), a: 'fix', n: 1 }); assert.equal(r.tails.size, 1);
  r.act('host', { ...bet({ pick: 'Thunder -2.5' }), a: 'fix', n: 1 }); assert.equal(r.tails.size, 0); assert.equal(r.picks[0].was.pick, 'Heat +2.5'); assert.ok(!db.has('tail:1:a'));
});
test('the visibility setting hides other members', () => {
  const { r } = setup(); r.act('host', bet()); r.act('a', { a: 'tail', n: 1, amt: 10, odds: '-110' });
  assert.equal(r.view('b').tails.length, 1); assert.equal(r.view('b').set.invite, undefined);
  r.act('host', { a: 'open', on: false }); const v = r.view('b'); assert.equal(v.tails.length, 0); assert.deepEqual(v.people.map(p => p.id), ['b']); assert.equal(v.counts[1], 1);
  const ev = r.act('a', { a: 'untail', n: 1 })[0]; assert.equal(ev('b').by, null); assert.equal(ev('a').by, 'a');
});
test('leaving removes the member and their tails, and a restart loads the same state', () => {
  const { r, db } = setup(); r.act('host', bet()); r.act('a', { a: 'tail', n: 1, amt: 10, odds: '-110' }); r.act('b', { a: 'tail', n: 1, amt: 5, odds: '-110' }); r.act('host', { a: 'msg', text: 'hi' }); r.save('set', r.set);
  r.drop('a'); const again = new Room(); again.load(db); assert.deepEqual(again.view('host'), r.view('host')); assert.equal(again.tails.size, 1);
});
test('the $100 comes out once at $200, and days use Eastern time', () => {
  const p = (n, amt, result, start) => ({ n, amt, odds: '+100', result, start, graded: start });
  const picks = [p(1, 50, 'win', '2027-01-02T01:00:00Z'), p(2, 50, 'win', '2027-01-02T03:00:00Z'), p(3, 20, 'loss', '2027-01-03T18:00:00Z'), { ...p(4, 10, undefined, '2027-01-04T18:00:00Z') }];
  const s = series(picks); assert.deepEqual([s.bank, s.out, s.outAt, s.risk, s.free, s.total], [80, 100, 2, 10, 70, 180]);
  const t = tally(picks); assert.deepEqual(t.days['2027-01-01'], { pnl: 100, n: 2, open: 0 }); assert.deepEqual(month(t.days, '2027-01'), { pnl: 80, bets: 2, up: 1, down: 1 });
});
test('reactions: one each, counted without names, gone with the post or the person', () => {
  const { r, db } = setup(); r.act('host', bet()); r.act('host', { a: 'msg', text: 'hi' });
  r.act('a', { a: 'react', on: 'p1', face: '🔥' }); r.act('a', { a: 'react', on: 'p1', face: '💰' }); r.act('b', { a: 'react', on: 'p1', face: '💰' }); r.act('b', { a: 'react', on: 'm1', face: '🔥' });
  assert.deepEqual(r.view('a').faces.p1, { c: { '💰': 2 }, mine: '💰' }); assert.ok(!JSON.stringify(r.view('host').faces).includes('"b"'));
  r.act('a', { a: 'react', on: 'p1', face: '💰' }); assert.deepEqual(r.view('a').faces.p1, { c: { '💰': 1 } });
  assert.throws(() => r.act('a', { a: 'react', on: 'p1', face: '<b>' })); assert.throws(() => r.act('a', { a: 'react', on: 'p9', face: '🔥' }));
  r.act('host', { a: 'unsay', id: 1 }); assert.equal(r.view('a').faces.m1, undefined);
  r.drop('b'); assert.deepEqual(r.view('a').faces, {}); assert.ok(![...db.keys()].some(k => k.startsWith('react:')));
});
test('the buy price is the cheapest ask, and a bigger order can pay more', () => {
  const asks = [{ price: '0.51', size: '100' }, { price: '0.5', size: '10' }, { price: '0.49', size: '20' }];
  assert.deepEqual(fill(asks, 5), { price: '0.49', avg: .49 }); assert.ok(Math.abs(fill(asks, 14.8).avg - 14.8 / 30) < 1e-9);
  assert.equal(fill(asks, 1e4).avg, null); assert.equal(fill([], 5), null); assert.equal(fill(asks, NaN).price, '0.49');
  assert.equal(odds('0.4975').t, '49.75¢'); assert.equal(american(odds('0.49').p), '+104'); assert.equal(american(odds('0.82').p), '-456');
});
test('a posted price is kept when only the amount changes', () => {
  const { r } = setup(), mkt = { slug: 'nba-x', side: 0, name: 'Heat' }; r.act('host', bet({ odds: '0.49', worst: '0.52', mkt, priced: '2027-01-01T12:00:00.000Z' }));
  assert.equal(r.picks[0].priced, '2027-01-01T12:00:00.000Z'); assert.equal(r.kept({ a: 'fix', n: 1, mkt }).odds, '0.49'); assert.equal(r.kept({ a: 'fix', n: 1, mkt: { ...mkt, side: 1 } }), null); assert.equal(r.kept({ a: 'pick', mkt }), null);
  r.act('host', { a: 'msg', text: 'x' }); r.act('host', bet({ pick: 'typed', priced: 'x', amt: 1 })); assert.equal(r.picks[1].priced, undefined);
});
test('team colors', () => {
  assert.deepEqual(sides('Heat vs. Thunder', 'nba-mia-okc').map(s => s.c), ['#98002e', '#007ac1']);
  assert.notEqual(sides('Jets vs. Kings', 'nhl-x')[0].c, sides('Jets vs. Dolphins', 'nfl-x')[0].c);
  assert.equal(sides('Portland Trail Blazers @ Boston Celtics')[0].c, '#e03a3e'); assert.equal(sides('Some final').length, 1);
});
test('reading a settled market', () => {
  const m = (closed, prices) => ({ closed, outcomes: '["Lakers","Pelicans"]', outcomePrices: JSON.stringify(prices) }), side = { side: 1, name: 'Pelicans' };
  assert.equal(settled(m(false, ['0.99', '0.01']), side), null); assert.equal(settled(m(true, ['0', '1']), side), 'win'); assert.equal(settled(m(true, ['1', '0']), side), 'loss');
  assert.equal(settled(m(true, ['0.5', '0.5']), side), 'split'); assert.equal(settled(m(true, ['0', '1']), { side: 1, name: 'Lakers' }), 'split'); assert.equal(settled(null, side), null);
});
test('markets in plain words', () => {
  const c = (sportsMarketType, question, outcomes, line) => choices({ slug: 'x', sportsMarketType, question, outcomes: JSON.stringify(outcomes), line, outcomePrices: '["0.4","0.6"]' }).map(x => x.text);
  assert.deepEqual(c('spreads', 'Spread: Lakers (-11.5)', ['Lakers', 'Pelicans'], -11.5), ['Lakers -11.5', 'Pelicans +11.5']);
  assert.deepEqual(c('totals', 'Lakers vs. Pelicans: O/U 228.5', ['Over', 'Under'], 228.5), ['Lakers vs. Pelicans over 228.5', 'Lakers vs. Pelicans under 228.5']);
  assert.deepEqual(c('points', 'Austin Reaves: Points O/U 9.5', ['Yes', 'No'], 9.5), ['Austin Reaves: Points over 9.5', 'Austin Reaves: Points under 9.5']);
  assert.deepEqual(c('moneyline', 'Lakers vs. Pelicans', ['Lakers', 'Pelicans']), ['Lakers to win', 'Pelicans to win']);
});
