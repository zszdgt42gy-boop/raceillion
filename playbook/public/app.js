import { odds, american, cents, dateOf, tally, month, series, change } from './rules.js';
import { sides, hue, inkOn } from './teams.js';
import { FACES } from './room.js';
import { connect, post } from './connection.js';

const $ = i => document.getElementById(i);
const el = (t, text, c, ...kids) => { const e = document.createElement(t); if (text != null) e.textContent = text; if (c) e.className = c; e.append(...kids); return e; };
const btn = (text, c, fn) => { const b = el('button', text, c); b.type = 'button'; b.addEventListener('click', fn); return b; };
const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const plus = n => (n > 0 ? '+' : '') + money(n), tone = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const when = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const rec = r => r.w + '-' + r.l + (r.p ? '-' + r.p : ''), NAME = { win: 'Win', loss: 'Loss', push: 'Push' }, DONE = { win: 'Won ', loss: 'Lost ', push: 'Push' };
const score = (r, n) => DONE[r] + (r === 'push' ? '' : money(Math.abs(n))), day = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric' });
const dl = (c, rows) => { const d = el('dl', null, c); for (const [a, b, t] of rows) d.append(el('div', null, null, el('dt', a), el('dd', b, t))); return d; };
const say = (id, t) => { $(id).textContent = t; };

let S = null, conn = null, tab = 'bets', ask = 0, sel = { ym: '2027-01', day: null, member: null }, editing = null, mkt = null, list = [], tailing = null, fresh = null, menu = null, byhand = false, bump = null, facing = null, shown = null;
const waiting = new Map(), now = () => conn?.now?.() ?? Date.now();
const send = d => new Promise((ok, no) => { const q = ++ask; if (!conn?.send({ ...d, q })) return no(new Error('You are offline. It will reconnect by itself.')); waiting.set(q, [ok, no]); setTimeout(() => { if (waiting.delete(q)) no(new Error('No answer. Check that it posted before you try again.')); }, 20000); });
// Runs an action from a button and shows what went wrong next to it.
const run = async (id, d, done) => { say(id, ''); try { const x = await send(d); done?.(x); } catch (e) { say(id, e.message); } };
const host = () => S?.me.host, mine = n => S.tails.find(t => t.n === n && t.by === S.me.id);
const betsOf = id => id === 'host' ? S.picks : S.tails.filter(t => t.by === id).map(t => ({ ...S.picks[t.n - 1], amt: t.amt, odds: t.odds }));

// ---- live events
function got(ev) {
  if (ev.e === 'ok' || ev.e === 'err') { const w = waiting.get(ev.q); waiting.delete(ev.q); return ev.e === 'ok' ? w?.[0](ev.extra) : w?.[1](new Error(ev.err)); }
  if (ev.e === 'out') { S = null; conn?.close(); return gate(); }
  if (ev.e === 'state') { const first = !S; S = ev; if (first) { $('gate').hidden = true; $('app').hidden = false; show(['bets', 'abdullah', 'members', 'rules', 'manage'].includes(location.hash.slice(1)) ? location.hash.slice(1) : 'bets'); requestAnimationFrame(bottom); return; } }
  if (!S) return;
  const near = innerHeight + scrollY > document.documentElement.scrollHeight - 160;
  if (ev.e === 'msg') { S.msgs.push(ev.m); fresh = 'm' + ev.m.id; }
  if (ev.e === 'react') { S.faces[ev.on] = ev.f; bump = 'f' + ev.on; }
  if (ev.e === 'gone') S.msgs = S.msgs.filter(m => m.id !== ev.id);
  if (ev.e === 'pick') { if (!S.picks[ev.k.n - 1]) fresh = 'p' + ev.k.n; else if (S.picks[ev.k.n - 1].result !== ev.k.result) bump = 'g' + ev.k.n; S.picks[ev.k.n - 1] = ev.k; }
  if (ev.e === 'tail') { if (ev.count > (S.counts[ev.n] || 0)) bump = 't' + ev.n; S.counts[ev.n] = ev.count; if (ev.by) { S.tails = S.tails.filter(t => !(t.n === ev.n && t.by === ev.by)); if (ev.tail) S.tails.push(ev.tail); } }
  if (ev.e === 'set') S.set = ev.set;
  if (fresh && tab !== 'bets') document.querySelector('[data-tab=bets]').classList.add('new');
  render(); if (tab === 'bets' && fresh && near) bottom(); fresh = bump = null;
}
const bottom = () => tab === 'bets' && scrollTo(0, document.documentElement.scrollHeight);
function live(on) { $('live').textContent = on ? '' : 'Reconnecting'; if (!on) { for (const [, no] of waiting.values()) no(new Error('The connection dropped. Check that it posted before you try again.')); waiting.clear(); } }

// ---- pages
function show(t) {
  if (t === 'manage' && !host()) t = 'bets';
  tab = t; for (const s of ['bets', 'abdullah', 'members', 'rules', 'manage']) $(s).hidden = s !== t;
  for (const b of document.querySelectorAll('[data-tab]')) b.dataset.tab === t ? b.setAttribute('aria-current', 'page') : b.removeAttribute('aria-current');
  sel.day = null; if (t === 'members') sel.member = null;
  if (t === 'bets') document.querySelector('[data-tab=bets]').classList.remove('new');
  render(); t === 'bets' ? bottom() : scrollTo(0, 0);
}
function render() {
  topline();
  document.querySelector('[data-tab=manage]').hidden = !host(); $('composer').hidden = !host() || tab !== 'bets'; document.querySelector('[data-tab=abdullah]').textContent = host() ? 'My PnL' : "Abdullah's PnL";
  ({ bets: feed, abdullah, members, rules: () => { $('whoami').textContent = S.me.name; $('leave').hidden = host(); }, manage })[tab]();
}
function betCard(k) {
  const t = mine(k.n), started = new Date(k.start) <= now(), c = S.counts[k.n] || 0, d = change(k.result, k.amt, k.odds);
  const card = el('div', null, 'bet ' + (k.result || 'open') + (bump === 'g' + k.n ? ' graded' : '')), err = el('p', null, 'msg'), b = el('div', null, 'btns menu'), foot = el('div', null, 'foot');
  if (!k.result) {
    const m = el('div', null, 'match', ...sides(k.game, k.mkt?.slug).map(s => { const e = el('span', s.name); e.style.background = s.c; e.style.color = inkOn(s.c); return e; })), c = el('b', started ? 'Live' : left(k.start)); if (!started) c.dataset.start = k.start;
    card.append(m, el('p', null, 'clock', el('span', started ? 'Started ' + when(k.start) : 'Starts ' + when(k.start)), c));
  }
  card.append(el('div', null, 'head', el('h3', k.pick), ...(k.result ? [el('span', k.result === 'push' ? 'Push' : plus(d))] : [])), ...(k.result ? [el('p', NAME[k.result] + ', ' + k.game + ', ' + day(k.start), 'dim')] : []));
  card.append(k.result ? el('p', money(k.amt) + ' at ' + odds(k.odds).t + (k.by === 'auto' ? '' : ', graded by Abdullah'), 'dim') : dl('stats', [['Odds', price(k.odds)], ['Amount', money(k.amt)], ['Limit', odds(k.worst).t]]));
  if (k.priced) card.append(el('p', 'Polymarket price at ' + when(k.priced), 'dim'));
  if (k.note && !k.result) card.append(el('p', k.note));
  // Only what is out of the ordinary gets a line of its own.
  const notes = [!k.result && k.check ? 'Polymarket had no clear winner, so Abdullah will grade it' : !k.result && started && 'Waiting for the result', k.posted > k.start && 'Posted after the start',
    k.edited && 'Changed ' + when(k.edited) + '. First posted as ' + k.was.pick + ', ' + odds(k.was.odds).t + ', ' + money(k.was.amt), k.reset && 'Earlier tails were removed because the bet changed', k.wasResult && 'Result corrected from ' + NAME[k.wasResult].toLowerCase()].filter(Boolean);
  if (notes.length) card.append(el('p', notes.join('. ') + '.', 'dim'));
  if (t) card.append(el('p', 'You: ' + money(t.amt) + ' at ' + odds(t.odds).t + (k.result ? ', ' + score(k.result, change(k.result, t.amt, t.odds)).trim().toLowerCase() : '')));
  const grade = r => async e => { e.target.disabled = true; try { await send({ a: 'grade', n: k.n, r }); menu = null; render(); } catch (x) { err.textContent = x.message; e.target.disabled = false; } };
  if (!host() && !k.result && !started) foot.append(btn(t ? 'Change' : 'Tail', t ? '' : 'main', () => openTail(k)));
  if (c) foot.append(tailers(k, c));
  if (host()) {
    if (started && !k.result) card.append(el('div', null, 'btns menu', ...['win', 'loss', 'push'].map(r => btn(NAME[r], '', grade(r)))));
    foot.append(btn(menu === k.n ? 'Close' : 'More', 'more', () => { menu = menu === k.n ? null : k.n; render(); }));
    if (menu === k.n) {
      b.append(btn('Copy for the group chat', '', async e => { try { await navigator.clipboard.writeText(share(k)); e.target.textContent = 'Copied'; } catch { err.textContent = 'Copying is blocked here.'; } }));
      if (k.result) for (const r of ['win', 'loss', 'push']) r !== k.result && b.append(btn('Correct to ' + NAME[r].toLowerCase(), '', grade(r)));
      if (!k.result && !started) b.append(btn('Change bet', '', () => openBet(k)), btn('Void', '', grade('push')));
    }
  }
  if (foot.children.length) card.append(foot); if (b.children.length) card.append(b); card.append(err);
  return card;
}
// 49¢ (+104). American odds stay as they are.
const price = v => { const o = odds(v); return o.t.endsWith('¢') ? o.t + ' (' + american(o.p) + ')' : o.t; };
const face = name => { const a = el('span', [...name.replace(/^Sample/, '')][0].toUpperCase(), 'face'); a.style.background = name === 'Abdullah' ? 'var(--gold)' : hue(name); if (name === 'Abdullah') a.style.color = '#111'; a.title = name; a.setAttribute('aria-hidden', 'true'); return a; };
// Who tailed: faces when members can see each other, and always the number.
function tailers(k, c) {
  const names = S.tails.filter(t => t.n === k.n).map(t => S.people.find(p => p.id === t.by)?.name).filter(Boolean), box = el('div', null, 'tailers' + (bump === 't' + k.n ? ' pop' : ''));
  if (c) box.append(el('span', null, 'faces', ...names.slice(0, 5).map(face)), el('span', c + ' tailed')); return box;
}
function reactions(on, m) {
  const f = S.faces[on] || { c: {} }, row = el('div', null, 'reacts' + (bump === 'f' + on ? ' pop' : '')), open = facing === on;
  const err = el('span', null, 'msg'), go = x => async () => { facing = null; try { await send({ a: 'react', on, face: x }); } catch (e) { err.textContent = e.message; } };
  for (const x of FACES) if (open || f.c[x]) { const b = btn(x + (f.c[x] ? ' ' + f.c[x] : ''), f.mine === x ? 'on' : '', go(x)); b.setAttribute('aria-label', 'React ' + x + (f.c[x] ? ', ' + f.c[x] : '')); b.setAttribute('aria-pressed', f.mine === x); row.append(b); }
  if (!open) row.append(btn('React', 'quiet', () => { facing = on; render(); }));
  if (m && host()) row.append(btn('Delete', 'quiet', () => run('saymsg', { a: 'unsay', id: m.id })));
  row.append(err); return row;
}
// Time left until a game starts. The page updates it every second.
const left = t => { const s = Math.max(0, Math.floor((new Date(t) - now()) / 1000)), p = n => String(n).padStart(2, '0'), d = Math.floor(s / 86400), h = Math.floor(s / 3600) % 24; return d ? d + 'd ' + h + 'h ' + p(Math.floor(s / 60) % 60) + 'm' : h + ':' + p(Math.floor(s / 60) % 60) + ':' + p(s % 60); };
function topline() {
  const T = tally(S.picks), to = T.pnl, from = shown ?? to; shown = to; $('rec').textContent = rec(T); const put = v => { $('pnl').textContent = plus(cents(v)); };
  if (from === to || matchMedia('(prefers-reduced-motion:reduce)').matches) return put(to);
  const t0 = performance.now(), step = t => { const x = Math.min(1, (t - t0) / 700); if (shown !== to) return; put(x < 1 ? from + (to - from) * (1 - (1 - x) ** 3) : to); if (x < 1) requestAnimationFrame(step); }; requestAnimationFrame(step);
}
// The running total after each settled bet, from a starting amount.
function chart(bets, from) {
  const done = bets.filter(b => b.result).sort((a, b) => a.start < b.start ? -1 : 1); if (!done.length) return null;
  let v = from; const pts = [{ v }, ...done.map(b => ({ b, v: v = cents(v + change(b.result, b.amt, b.odds)) }))], vs = pts.map(p => p.v), lo = Math.min(...vs), hi = Math.max(...vs), W = 640, H = 150;
  const X = i => 8 + i * (W - 16) / (pts.length - 1), Y = n => 10 + (hi - n) / (hi - lo || 1) * (H - 20), ns = 'http://www.w3.org/2000/svg';
  const mk = (t, a) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const svg = mk('svg', { viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'none', role: 'img', 'aria-label': `Running total from ${money(from)} to ${money(v)} over ${done.length} bets. Each bet is listed below.` });
  svg.append(mk('path', { d: `M0 ${Y(from)}H${W}`, class: 'base' }), mk('path', { d: 'M' + pts.map((p, i) => X(i) + ' ' + Y(p.v)).join('L'), class: 'line' }));
  const plot = el('div', null, 'plot', svg), dot = el('i'), note = el('p', null, 'note'); plot.append(dot);
  const at = i => { const p = pts[i]; dot.style.left = X(i) / W * 100 + '%'; dot.style.top = Y(p.v) / H * 100 + '%'; note.replaceChildren(el('span', p.b ? p.b.pick : 'Start'), el('b', p.b ? plus(change(p.b.result, p.b.amt, p.b.odds)) + ', ' + (from ? 'total ' : 'PnL ') + money(p.v) : money(p.v))); };
  const move = e => { const r = plot.getBoundingClientRect(); at(Math.max(0, Math.min(pts.length - 1, Math.round((e.clientX - r.left) / r.width * (pts.length - 1))))); };
  plot.addEventListener('pointermove', move); plot.addEventListener('pointerdown', move); plot.addEventListener('pointerleave', () => at(pts.length - 1)); at(pts.length - 1);
  return el('div', null, 'chart', plot, note);
}
const share = k => k.result ? [NAME[k.result].toUpperCase() + ': ' + k.pick, plus(change(k.result, k.amt, k.odds)), 'Record: ' + rec(tally(S.picks)), location.origin].join('\n')
  : [k.pick, k.game, 'Odds: ' + price(k.odds), 'Skip if worse than: ' + odds(k.worst).t, 'Amount: ' + money(k.amt), 'Starts: ' + when(k.start), 'Tail it: ' + location.origin].join('\n');
function feed() {
  const items = [...S.msgs.map(m => ({ t: m.t, m })), ...S.picks.map(k => ({ t: k.posted, k }))].sort((a, b) => a.t < b.t ? -1 : 1);
  if (!items.length) return $('feed').replaceChildren(el('p', host() ? 'No bets yet. Tap New bet to post the first one.' : 'No bets yet. They show up here when Abdullah posts.', 'dim'));
  $('feed').replaceChildren(...items.map(({ t, m, k }) => {
    const box = el('article', null, 'said' + (fresh === (m ? 'm' + m.id : 'p' + k.n) ? ' fresh' : ''), el('div', null, 'who', face('Abdullah'), el('b', 'Abdullah'), el('span', when(t), 'when')));
    box.append(m ? el('p', m.text, 'text') : betCard(k));
    box.append(reactions(m ? 'm' + m.id : 'p' + k.n, m));
    return box;
  }));
}
// A person's month: totals, the calendar, and the bets behind the chosen day.
function calendar(id, redraw) {
  const bets = betsOf(id), T = tally(bets), m = month(T.days, sel.ym), [y, mo] = sel.ym.split('-').map(Number), first = new Date(Date.UTC(y, mo - 1, 1)), today = dateOf(now());
  const step = n => { const d = new Date(Date.UTC(y, mo - 1 + n, 1)); sel.ym = d.toISOString().slice(0, 7); sel.day = null; redraw(); };
  const prev = btn('‹', '', () => step(-1)), next = btn('›', '', () => step(1)); prev.setAttribute('aria-label', 'Month before'); next.setAttribute('aria-label', 'Next month');
  prev.disabled = sel.ym <= '2027-01'; next.disabled = sel.ym >= '2027-12';
  const grid = el('div', null, 'cal'); for (const d of ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']) grid.append(el('span', d));
  for (let i = 0; i < first.getUTCDay(); i++) grid.append(el('span'));
  for (let d = 1; d <= new Date(Date.UTC(y, mo, 0)).getUTCDate(); d++) {
    const key = sel.ym + '-' + String(d).padStart(2, '0'), v = T.days[key], done = v && v.n > v.open;
    const b = btn(null, [v && 'has', done && v.pnl > 0 && 'up', done && v.pnl < 0 && 'down', key === today && 'today', key === sel.day && 'sel'].filter(Boolean).join(' '), () => { sel.day = sel.day === key ? null : key; redraw(); });
    const short = v && Math.abs(v.pnl) >= 1000 ? (v.pnl > 0 ? '+' : '-') + '$' + (Math.abs(v.pnl) / 1000).toFixed(1) + 'k' : v && (v.pnl > 0 ? '+' : v.pnl < 0 ? '-' : '') + '$' + Math.round(Math.abs(v.pnl));
    b.append(el('span', d)); if (done) b.append(el('b', short)); else if (v) b.append(el('b', 'Open'));
    b.disabled = !v; b.setAttribute('aria-label', key + (v ? ': ' + (done ? plus(v.pnl) + ', ' : '') + v.n + ' bets, ' + v.open + ' open' : ': no bets')); grid.append(b);
  }
  const out = [el('div', null, 'calhead', el('h2', first.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })), prev, next),
    dl('stats cals', [['Month PnL', plus(m.pnl), tone(m.pnl)], ['Bet days', m.bets], ['Win days', m.up], ['Loss days', m.down]]), grid];
  const rows = bets.filter(b => sel.day ? dateOf(b.start) === sel.day : dateOf(b.start).startsWith(sel.ym)).reverse();
  if (rows.length) out.push(el('h2', sel.day ? new Date(sel.day + 'T12:00Z').toLocaleString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : 'Bets'), lines(rows));
  return out;
}
const lines = rows => { const u = el('ul', null, 'lines'); for (const b of rows) { const c = change(b.result, b.amt, b.odds); u.append(el('li', null, null, el('b', b.pick), el('span', b.result ? plus(c) : 'Open', 'n ' + tone(c)), el('span', day(b.start) + ', ' + money(b.amt) + ' at ' + odds(b.odds).t, 'dim'))); } return u; };
const hero = (label, T, sub = rec(T) + ' record' + (T.open ? ', ' + T.open + ' open' : '')) => el('div', null, 'hero ' + tone(T.pnl), el('p', label), el('p', plus(T.pnl), 'big'), el('p', sub));
function abdullah() {
  const T = tally(S.picks), s = series(S.picks), h = hero(host() ? 'My PnL' : "Abdullah's PnL", T), g = chart(S.picks, 100); if (g) h.append(g);
  $('abdullah').replaceChildren(h, el('p', null, 'ends dim', el('span', money(s.total) + ' of $5k'), el('span', s.out ? money(s.out) + ' withdrawn' : s.risk ? money(s.risk) + ' on open bets' : '')), ...calendar('host', abdullah));
}
const withChart = (h, g) => { if (g) h.append(g); return h; };
function members() {
  const box = $('members'), p = sel.member && S.people.find(p => p.id === sel.member);
  const people = S.people.map(p => ({ ...p, T: tally(betsOf(p.id)) })).sort((a, b) => b.T.pnl - a.T.pnl || a.name.localeCompare(b.name));
  if (p) return box.replaceChildren(btn('‹ All members', 'link back', () => { sel.member = null; sel.day = null; members(); }), withChart(hero(p.name + ', self-reported', tally(betsOf(p.id))), chart(betsOf(p.id), 0)), ...calendar(p.id, members));
  const u = el('ul', null, 'board');
  for (const { id, name, T } of people) { const b = btn(null, id === S.me.id ? 'me' : '', () => { sel.member = id; sel.day = null; members(); scrollTo(0, 0); }); b.append(face(name), el('b', name + (id === S.me.id ? ' (you)' : '')), el('span', T.w + T.l + T.p + T.open ? rec(T) : 'No tails', 'dim'), el('b', plus(T.pnl), tone(T.pnl))); u.append(el('li', null, null, b)); }
  const all = people.reduce((s, p) => cents(s + p.T.pnl), 0), up = people.filter(p => p.T.pnl > 0).length, down = people.filter(p => p.T.pnl < 0).length;
  box.replaceChildren(
    ...(people.length ? [hero('Everyone together, self-reported', { pnl: all }, up + ' up, ' + down + ' down'), u, ...(S.set.open || host() ? [] : [el('p', 'Only you can see your numbers right now.', 'dim')])] : [el('p', 'Nobody has joined yet.')]));
}
function manage() {
  $('invite').value = location.origin + location.pathname + '#join-' + S.set.invite; $('openset').checked = S.set.open;
  $('people').replaceChildren(...(S.people.length ? S.people.map(p => el('li', null, null, face(p.name), el('b', p.name), sure('Remove', 'Remove for good?', () => run('manmsg', { a: 'kick', id: p.id })))) : [el('li', 'Nobody has joined yet.')]));
}
// A button that needs a second tap.
function sure(text, again, fn) { const b = btn(text, '', () => { if (b.textContent === again) return fn(); b.textContent = again; setTimeout(() => { b.textContent = text; }, 4000); }); return b; }

// ---- posting a bet
const local = t => { const d = new Date(t); return new Date(d - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16); };
const F = ['pick', 'game', 'odds', 'worst', 'amt', 'note'];
const SPORTS = [['nba', 'NBA'], ['nfl', 'NFL'], ['nhl', 'NHL'], ['cfb', 'College football'], ['cbb', 'College basketball'], ['soccer', 'Soccer']];
$('sports').append(...SPORTS.map(([id, t]) => btn(t, '', () => run('betmsg', { a: 'games', sport: id }, g => {
  $('f-find').hidden = true; $('found').replaceChildren(...(g.length ? g.map(x => { const b = btn(null, '', () => pull(x.slug)); b.append(el('span', x.title), el('b', when(x.start))); return b; }) : [el('p', 'No games in the next 3 days.')]));
}))));
const pull = from => run('betmsg', { a: 'bets', from }, x => { list = x; $('f-find').hidden = false; $('f-find').value = ''; found(); $('f-find').focus(); });
const found = () => {
  const words = $('f-find').value.toLowerCase().split(/\s+/).filter(Boolean), hits = list.bets.filter(b => words.every(w => b.text.toLowerCase().includes(w)));
  $('found').replaceChildren(...hits.slice(0, 60).map(c => { const b = btn(null, '', () => choose(c)); b.append(el('span', c.text), el('b', odds(c.price)?.t || '')); return b; }), ...(hits.length > 60 ? [el('p', 'Search to see ' + (hits.length - 60) + ' more.', 'dim')] : hits.length ? [] : [el('p', 'Nothing matches.')]));
};
function choose(c) {
  mkt = { slug: c.slug, side: c.side, name: c.name }; 
  $('f-pick').value = c.text; $('f-game').value = list.title; $('f-start').value = local(list.start); quote = null; autoLimit = true; linked(); refresh();
}
// The form has two steps: find the bet, then fill in the amount.
function linked() { const full = !!mkt || byhand; $('f-odds').placeholder = mkt ? 'Getting price' : '-110 or 0.55'; $('finder').hidden = full; $('fields').hidden = $('betpost').hidden = !full; $('byhand').hidden = full; $('linked').hidden = !full; $('linked').firstElementChild.textContent = mkt ? 'Grades itself if you keep this bet and line.' : 'You grade this one.'; $('unlink').textContent = mkt ? 'Pick another' : 'Find it on Polymarket'; hint(); }
// The live Polymarket price: read every 3 seconds while the form is open, and never kept once a read fails.
let quote = null, autoLimit = true, reading = 0;
const following = () => $('betbox').open && mkt && !(editing?.priced && editing.mkt.slug === mkt.slug && editing.mkt.side === mkt.side);
function priced(q) {
  const moved = quote && q && quote.price !== q.price; quote = q; $('f-odds').value = q ? price(q.price) : ''; $('f-odds').placeholder = 'Getting price';
  if (q && autoLimit) $('f-worst').value = String(+Math.min(.99, Math.max(+q.price, +q.price + .03)).toFixed(4));
  if (moved) { $('f-odds').classList.remove('moved'); void $('f-odds').offsetWidth; $('f-odds').classList.add('moved'); } hint();
}
async function refresh() {
  if (!following() || document.hidden) return; const id = ++reading, m = mkt;
  try { const q = await send({ a: 'price', mkt: m, amt: num('f-amt') }); if (id === reading && m === mkt) { priced(q); if ($('betmsg').dataset.price) say('betmsg', ''); delete $('betmsg').dataset.price; } }
  catch (e) { if (id === reading && m === mkt) { priced(null); $('f-odds').placeholder = 'No price'; say('betmsg', e.message.replace(', so nothing was posted', '') ); $('betmsg').dataset.price = 1; } }
}
setInterval(refresh, 3000);
let second = false;
function hint() {
  const s = series(S.picks.filter(k => k.n !== editing?.n)), d = $('f-start').value && dateOf($('f-start').value), other = d && S.picks.some(k => k.n !== editing?.n && dateOf(k.start) === d);
  $('amthint').textContent = '25% of your ' + money(s.bank) + ' bankroll is ' + money(cents(s.bank * .25)) + '.' + (s.risk ? ' ' + money(s.risk) + ' is on open bets.' : '') + (other ? ' You already have a bet that day.' : '');
  const live = following(), a = num('f-amt'); $('f-odds').readOnly = !!mkt; $('betpost').disabled = !!live && !quote;
  if (live && quote && a > 0) {
    const avg = quote.avg, fee = quote.rate * a * (1 - (avg || +quote.price));
    $('amthint').textContent += (avg === null ? ' There is not enough for sale to fill this amount.' : avg - quote.price > 5e-5 ? ' This amount would pay about ' + odds(avg.toFixed(4)).t + ' on average.' : '') + (fee >= .005 ? ' Polymarket\'s fee is about ' + money(cents(fee)) + '.' : '');
  }
  second = !!other; $('betpost').textContent = editing ? 'Save changes' : second ? 'Post a second bet' : 'Post bet';
}
function openBet(k = null) {
  editing = k; mkt = k?.mkt || null; byhand = !!k && !mkt; list = []; say('betmsg', ''); $('found').replaceChildren(); $('f-find').hidden = true; $('f-link').value = '';
  for (const f of F) $('f-' + f).value = k ? k[f] : ''; if (!k) $('f-amt').value = Math.min(cents(series(S.picks).bank * .25), Math.max(0, series(S.picks).free));
  if (k?.priced) $('f-odds').value = price(k.odds); quote = null; autoLimit = !k; delete $('betmsg').dataset.price; $('f-odds').placeholder = '-110 or 0.55'; $('f-start').value = k ? local(k.start) : ''; $('bettitle').textContent = k ? 'Change bet ' + k.n : 'New bet'; $('betbox').showModal(); linked(); refresh();
}
$('newbet').addEventListener('click', () => openBet());
$('f-link').addEventListener('change', e => e.target.value.trim() && pull(e.target.value));
$('f-find').addEventListener('input', found); $('f-start').addEventListener('change', hint); $('f-amt').addEventListener('input', hint); $('f-worst').addEventListener('input', () => { autoLimit = false; });
$('unlink').addEventListener('click', () => { if (mkt) $('f-odds').value = ''; mkt = null; byhand = false; linked(); });
$('byhand').addEventListener('click', () => { byhand = true; linked(); $('f-pick').focus(); });
$('betform').addEventListener('keydown', e => { if (e.key === 'Enter' && ['f-link', 'f-find'].includes(e.target.id)) { e.preventDefault(); if (e.target.id === 'f-link' && e.target.value.trim()) pull(e.target.value); } });
const num = id => parseFloat($(id).value.replace(/[$,\s]/g, ''));
$('betform').addEventListener('submit', async e => {
  e.preventDefault(); if ($('fields').hidden) return; const start = new Date($('f-start').value); if (isNaN(start)) return say('betmsg', 'Add the start time.');
  const live = following(), was = quote?.price; if (live && !quote) return;
  $('betpost').disabled = true; reading++;
  await run('betmsg', { a: editing ? 'fix' : 'pick', n: editing?.n, ...Object.fromEntries(F.map(f => [f, $('f-' + f).value])), ...(live ? { odds: was } : mkt ? { odds: editing.odds } : {}), amt: num('f-amt'), start: start.toISOString(), mkt }, x => {
    if (!x?.moved) return $('betbox').close();
    priced(x.moved); say('betmsg', 'The price moved from ' + odds(was).t + ' to ' + odds(x.moved.price).t + '. Post again to use ' + odds(x.moved.price).t + '.');
  }); hint(); $('betpost').disabled = !!following() && !quote;
});
$('say').addEventListener('submit', e => { e.preventDefault(); run('saymsg', { a: 'msg', text: $('saytext').value }, () => { $('saytext').value = ''; }); });

// ---- tailing
function openTail(k) {
  const t = mine(k.n), bank = 100 + tally(betsOf(S.me.id)).pnl; tailing = k; say('tailmsg', '');
  $('tailwhat').textContent = k.pick; $('t-amt').value = t ? t.amt : Math.max(1, Math.min(k.amt, cents(bank * .25))); $('t-odds').value = t ? t.odds : k.odds; $('untail').hidden = !t; pay(); $('tailbox').showModal();
}
function pay() { const a = num('t-amt'), o = odds($('t-odds').value); $('tailpay').textContent = a > 0 && o ? 'Wins ' + money(cents(a * o.p)) + ', or loses ' + money(a) + '.' + (o.p < odds(tailing.worst).p - 1e-9 ? ' These odds are past the limit, so skip it.' : '') : ''; }
$('tailform').addEventListener('input', pay);
$('tailform').addEventListener('submit', e => { e.preventDefault(); run('tailmsg', { a: 'tail', n: tailing.n, amt: num('t-amt'), odds: $('t-odds').value }, () => $('tailbox').close()); });
$('untail').addEventListener('click', () => run('tailmsg', { a: 'untail', n: tailing.n }, () => $('tailbox').close()));
for (const b of document.querySelectorAll('[data-close]')) b.addEventListener('click', () => b.closest('dialog').close());

// ---- account and members
document.querySelector('#tabs').addEventListener('click', e => e.target.dataset.tab && show(e.target.dataset.tab));
$('copyinvite').addEventListener('click', async () => { try { await navigator.clipboard.writeText($('invite').value); say('manmsg', 'Copied.'); } catch { $('invite').select(); say('manmsg', 'Copy the selected link.'); } });
$('newinvite').replaceWith(sure('Make a new link', 'Stop the old link?', () => run('manmsg', { a: 'invite' }, () => say('manmsg', 'New link made. The old one no longer works.'))));
$('openset').addEventListener('change', e => run('manmsg', { a: 'open', on: e.target.checked }));
$('signout').addEventListener('click', async () => { await post('/api/out', {}); location.reload(); });
$('leave').replaceWith(Object.assign(sure('Delete my account', 'Delete my tails and PnL too?', async () => { const r = await post('/api/leave', {}); r.err ? say('accmsg', r.err) : location.reload(); }), { id: 'leave' }));

const invite = () => /^#join-([A-Z2-9]{10})$/.exec(location.hash)?.[1];
function gate(which) { $('app').hidden = true; $('gate').hidden = false; $('gateload').hidden = true; $('code').hidden = true; which ||= invite() ? 'join' : 'signin'; $('join').hidden = which !== 'join'; $('signin').hidden = which !== 'signin'; }
document.querySelector('[data-show]').addEventListener('click', () => gate('signin'));
const enter = () => { conn = connect({ got, live }); };
$('join').addEventListener('submit', async e => { e.preventDefault(); say('gatemsg', ''); const r = await post('/api/join', { invite: invite(), name: $('j-name').value, age: $('j-age').checked }); if (r.err) return say('gatemsg', r.err); $('join').hidden = true; $('code').hidden = false; $('mycode').textContent = r.code; });
$('codeok').addEventListener('click', () => { history.replaceState(null, '', location.pathname); enter(); });
$('signin').addEventListener('submit', async e => { e.preventDefault(); say('gatemsg', ''); const r = await post('/api/signin', { code: $('s-code').value }); if (r.err) return say('gatemsg', r.err); $('s-code').value = ''; history.replaceState(null, '', location.pathname); enter(); });
setInterval(() => S && tab === 'bets' && !document.querySelector('dialog[open]') && !document.hidden && S.picks.some(k => !k.result) && render(), 60000);
setInterval(() => { for (const e of document.querySelectorAll('[data-start]')) { e.textContent = left(e.dataset.start); if (new Date(e.dataset.start) <= now()) return render(); } }, 1000);
enter();
