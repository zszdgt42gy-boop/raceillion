import { odds, cents, dateOf, tally, month, series, change } from './rules.js';
import { connect, post } from './connection.js';

const $ = i => document.getElementById(i);
const el = (t, text, c, ...kids) => { const e = document.createElement(t); if (text != null) e.textContent = text; if (c) e.className = c; e.append(...kids); return e; };
const btn = (text, c, fn) => { const b = el('button', text, c); b.type = 'button'; b.addEventListener('click', fn); return b; };
const money = n => (n < 0 ? '-' : '') + '$' + Math.abs(n).toLocaleString('en-US', { minimumFractionDigits: n % 1 ? 2 : 0, maximumFractionDigits: 2 });
const plus = n => (n > 0 ? '+' : '') + money(n), tone = n => n > 0 ? 'pos' : n < 0 ? 'neg' : '';
const when = t => new Date(t).toLocaleString('en-US', { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' });
const rec = r => r.w + '-' + r.l + (r.p ? '-' + r.p : ''), NAME = { win: 'Win', loss: 'Loss', push: 'Push' };
const dl = (c, rows) => { const d = el('dl', null, c); for (const [a, b, t] of rows) d.append(el('div', null, null, el('dt', a), el('dd', b, t))); return d; };
const say = (id, t) => { $(id).textContent = t; };

let S = null, conn = null, tab = 'bets', ask = 0, sel = { ym: '2027-01', day: null, member: null }, editing = null, mkt = null, list = [], tailing = null, fresh = null;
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
  if (ev.e === 'gone') S.msgs = S.msgs.filter(m => m.id !== ev.id);
  if (ev.e === 'pick') { if (!S.picks[ev.k.n - 1]) fresh = 'p' + ev.k.n; S.picks[ev.k.n - 1] = ev.k; }
  if (ev.e === 'tail') { S.counts[ev.n] = ev.count; if (ev.by) { S.tails = S.tails.filter(t => !(t.n === ev.n && t.by === ev.by)); if (ev.tail) S.tails.push(ev.tail); } }
  if (ev.e === 'set') S.set = ev.set;
  if (fresh && tab !== 'bets') document.querySelector('[data-tab=bets]').classList.add('new');
  render(); if (tab === 'bets' && fresh && near) bottom(); fresh = null;
}
const bottom = () => tab === 'bets' && scrollTo(0, document.documentElement.scrollHeight);
function live(on) { $('live').textContent = on ? 'Live' : 'Reconnecting'; $('live').classList.toggle('on', on); if (!on) { for (const [, no] of waiting.values()) no(new Error('The connection dropped. Check that it posted before you try again.')); waiting.clear(); } }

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
  document.querySelector('[data-tab=manage]').hidden = !host(); $('composer').hidden = !host(); document.querySelector('[data-tab=abdullah]').textContent = host() ? 'My PnL' : "Abdullah's PnL";
  ({ bets: feed, abdullah, members, rules: () => { $('whoami').textContent = S.me.name; $('leave').hidden = host(); }, manage })[tab]();
}
function betCard(k) {
  const t = mine(k.n), started = new Date(k.start) <= now(), c = S.counts[k.n] || 0, d = change(k.result, k.amt, k.odds), late = k.posted > k.start;
  const card = el('div', null, 'card bet ' + (k.result || ''), el('h3', k.pick), el('p', k.game, 'game'), dl('facts', [['Odds', odds(k.odds).t], ['Amount', money(k.amt)], ['Skip if worse than', odds(k.worst).t]]));
  if (k.note) card.append(el('p', k.note));
  if (k.result) card.append(el('p', NAME[k.result] + ' ' + plus(d), 'stamp ' + k.result));
  const notes = [k.result ? 'Played ' + when(k.start) : (started ? 'Started ' : 'Starts ') + when(k.start) + (started ? ', waiting for the result' : ''),
    k.result ? k.by === 'auto' ? 'Graded from Polymarket' : 'Graded by Abdullah' : k.check ? 'Polymarket had no clear winner, so Abdullah will grade it' : k.mkt ? 'Grades itself' : 'Abdullah grades it',
    late && 'Posted after the start', k.edited && 'Changed ' + when(k.edited) + '. First posted as ' + k.was.pick + ', ' + odds(k.was.odds).t + ', ' + money(k.was.amt), k.reset && 'Earlier tails were removed because the bet changed', k.wasResult && 'Result corrected from ' + NAME[k.wasResult].toLowerCase()].filter(Boolean);
  card.append(el('p', notes.join('. ') + '.', 'dim'));
  if (t) card.append(el('p', 'You tailed ' + money(t.amt) + ' at ' + odds(t.odds).t + (k.result ? ': ' + plus(change(k.result, t.amt, t.odds)) : ''), 'mine'));
  const b = el('div', null, 'btns'), err = el('p', null, 'msg');
  const grade = r => async e => { e.target.disabled = true; try { await send({ a: 'grade', n: k.n, r }); } catch (x) { err.textContent = x.message; e.target.disabled = false; } };
  if (!host() && !k.result && !started) b.append(btn(t ? 'Change my tail' : 'Tail' + (c ? ' (' + c + ')' : ''), t ? '' : 'main', () => openTail(k)));
  if (host()) {
    if (started || k.result) for (const r of ['win', 'loss', 'push']) if (r !== k.result) b.append(btn(k.result ? 'Correct to ' + NAME[r].toLowerCase() : NAME[r], '', grade(r)));
    if (!k.result && !started) b.append(btn('Change bet', '', () => openBet(k)), btn('Void', '', grade('push')));
    b.append(btn('Copy for the group chat', '', async e => { try { await navigator.clipboard.writeText(share(k)); e.target.textContent = 'Copied'; } catch { err.textContent = 'Copying is blocked here.'; } }));
  }
  if (c && (host() || t || k.result || started)) card.append(el('p', c + (c === 1 ? ' person' : ' people') + ' tailed', 'dim'));
  if (b.children.length) card.append(b); card.append(err);
  return card;
}
const share = k => k.result ? [NAME[k.result].toUpperCase() + ': ' + k.pick, plus(change(k.result, k.amt, k.odds)), 'Record: ' + rec(tally(S.picks)), location.origin].join('\n')
  : [k.pick, k.game, 'Odds: ' + odds(k.odds).t, 'Skip if worse than: ' + odds(k.worst).t, 'Amount: ' + money(k.amt), 'Starts: ' + when(k.start), 'Tail it: ' + location.origin].join('\n');
function feed() {
  const items = [...S.msgs.map(m => ({ t: m.t, m })), ...S.picks.map(k => ({ t: k.posted, k }))].sort((a, b) => a.t < b.t ? -1 : 1);
  if (!items.length) return $('feed').replaceChildren(el('div', null, 'card', el('h3', 'No bets yet'), el('p', host() ? 'Tap New bet to post the first one.' : 'The first one shows up here the moment Abdullah posts it.')));
  $('feed').replaceChildren(...items.map(({ t, m, k }) => {
    const box = el('article', null, 'said' + (fresh === (m ? 'm' + m.id : 'p' + k.n) ? ' fresh' : ''), el('div', null, 'by', el('b', 'Abdullah'), el('span', (k ? 'Bet ' + k.n + ', ' : '') + when(t))));
    box.append(m ? el('p', m.text) : betCard(k));
    if (m && host()) box.append(btn('Delete', 'link', () => run('saymsg', { a: 'unsay', id: m.id })));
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
    b.append(el('span', d)); if (done) b.append(el('b', short)); if (v) b.append(el('small', v.open ? v.open + ' open' : v.n + (v.n === 1 ? ' bet' : ' bets')));
    b.disabled = !v; b.setAttribute('aria-label', key + (v ? ': ' + (done ? plus(v.pnl) + ', ' : '') + v.n + ' bets, ' + v.open + ' open' : ': no bets')); grid.append(b);
  }
  const out = [el('div', null, 'calhead', prev, el('h2', first.toLocaleString('en-US', { month: 'long', year: 'numeric', timeZone: 'UTC' })), next),
    dl('stats', [['Month PnL', plus(m.pnl), tone(m.pnl)], ['Betting days', m.bets], ['Winning days', m.up, m.up ? 'pos' : ''], ['Losing days', m.down, m.down ? 'neg' : '']]), grid];
  const rows = bets.filter(b => sel.day ? dateOf(b.start) === sel.day : dateOf(b.start).startsWith(sel.ym)).reverse();
  if (rows.length) out.push(el('h2', sel.day ? new Date(sel.day + 'T12:00Z').toLocaleString('en-US', { month: 'long', day: 'numeric', timeZone: 'UTC' }) : 'Bets this month'), lines(rows));
  return out;
}
const lines = rows => { const u = el('ul', null, 'lines'); for (const b of rows) { const c = change(b.result, b.amt, b.odds); u.append(el('li', null, null, el('b', b.pick), el('span', b.result ? plus(c) : 'Open', 'n ' + tone(c)), el('span', b.game + ', ' + money(b.amt) + ' at ' + odds(b.odds).t, 'dim'), el('span', b.result ? NAME[b.result] : '', 'dim n'))); } return u; };
const hero = (label, T) => el('div', null, 'hero', el('p', label, 'dim'), el('p', plus(T.pnl), 'big ' + tone(T.pnl)), el('p', rec(T) + (T.open ? ', ' + T.open + ' open' : ''), 'dim'));
function abdullah() {
  const T = tally(S.picks), s = series(S.picks), at = v => Math.max(0, Math.min(100, Math.log(v / 25) / Math.log(200) * 100)), x = (e, v) => { e.style.left = at(v) + '%'; return e; };
  const climb = el('div', null, null, el('i', null, 't')); climb.id = 'climb'; const f = el('i', null, 'f'); f.style.width = at(s.total) + '%'; climb.append(f);
  for (const [v, t] of [[100, '$100'], [200, '$200'], [500, '$500'], [1000, '$1k'], [2000, '$2k'], [5000, '$5k']]) climb.append(x(el('i', null, 'm' + (s.total >= v ? ' hit' : '')), v), x(el('span', t, 'l' + (v === 5000 ? ' end' : '')), v));
  const n = el('span', money(s.total), 'now'); n.style.left = 'clamp(28px,' + at(s.total) + '%,calc(100% - 34px))'; climb.append(n);
  $('abdullah').replaceChildren(hero("Abdullah's PnL", T), climb, dl('stats', [['Bankroll now', money(s.bank)], ['Withdrawn', money(s.out)], ['On open bets', money(s.risk)], ['Total, from $100', money(s.total)]]), ...calendar('host', abdullah));
}
function members() {
  const box = $('members'), p = sel.member && S.people.find(p => p.id === sel.member);
  const people = S.people.map(p => ({ ...p, T: tally(betsOf(p.id)) })).sort((a, b) => b.T.pnl - a.T.pnl || a.name.localeCompare(b.name));
  if (p) return box.replaceChildren(btn('All members', '', () => { sel.member = null; sel.day = null; members(); }), hero(p.name + "'s PnL, self-reported", tally(betsOf(p.id))), ...calendar(p.id, members));
  const u = el('ul', null, 'board');
  for (const { id, name, T } of people) { const b = btn(null, id === S.me.id ? 'me' : '', () => { sel.member = id; sel.day = null; members(); scrollTo(0, 0); }); b.append(el('b', name + (id === S.me.id ? ' (you)' : '')), el('span', T.w + T.l + T.p + T.open ? rec(T) : 'No tails', 'dim'), el('b', plus(T.pnl), tone(T.pnl))); u.append(el('li', null, null, b)); }
  const all = people.reduce((s, p) => cents(s + p.T.pnl), 0), up = people.filter(p => p.T.pnl > 0).length, down = people.filter(p => p.T.pnl < 0).length;
  box.replaceChildren(el('h2', "Members' PnL"), el('p', S.set.open || host() ? 'Members enter their own amounts and odds, so these numbers are self-reported.' : 'Only you can see your numbers right now.', 'dim'),
    ...(people.length ? [dl('stats', [['Everyone together', plus(all), tone(all)], ['Members', people.length], ['Up', up, up ? 'pos' : ''], ['Down', down, down ? 'neg' : '']]), u] : [el('p', 'Nobody has joined yet.')]));
}
function manage() {
  $('invite').value = location.origin + location.pathname + '#join-' + S.set.invite; $('openset').checked = S.set.open;
  $('people').replaceChildren(...(S.people.length ? S.people.map(p => el('li', null, null, el('b', p.name), sure('Remove', 'Remove for good?', () => run('manmsg', { a: 'kick', id: p.id })))) : [el('li', 'Nobody has joined yet.')]));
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
  mkt = { slug: c.slug, side: c.side, name: c.name }; const cents3 = v => String(Math.min(.99, Math.round(v * 1000) / 1000));
  $('f-pick').value = c.text; $('f-game').value = list.title; $('f-odds').value = cents3(c.price); $('f-worst').value = cents3(c.price + .03); $('f-start').value = local(list.start); linked();
}
function linked() { $('finder').hidden = !!mkt; $('linked').hidden = !mkt; $('linked').firstElementChild.textContent = 'This grades itself when Polymarket settles it. Keep the bet and line the same.'; hint(); }
let second = false;
function hint() {
  const s = series(S.picks.filter(k => k.n !== editing?.n)), d = $('f-start').value && dateOf($('f-start').value), other = d && S.picks.some(k => k.n !== editing?.n && dateOf(k.start) === d);
  $('amthint').textContent = 'Your bankroll is ' + money(s.bank) + ', so 25% is ' + money(cents(s.bank * .25)) + '.' + (s.risk ? ' ' + money(s.risk) + ' is on open bets.' : '') + (other ? ' You already have a bet that day, and the rule is one a day.' : '');
  second = !!other; $('betpost').textContent = editing ? 'Save changes' : second ? 'Post a second bet' : 'Post bet';
}
function openBet(k = null) {
  editing = k; mkt = k?.mkt || null; list = []; say('betmsg', ''); $('found').replaceChildren(); $('f-find').hidden = true; $('f-link').value = '';
  for (const f of F) $('f-' + f).value = k ? k[f] : ''; if (!k) $('f-amt').value = Math.min(cents(series(S.picks).bank * .25), Math.max(0, series(S.picks).free));
  $('f-start').value = k ? local(k.start) : ''; $('bettitle').textContent = k ? 'Change bet ' + k.n : 'New bet'; linked(); $('betbox').showModal();
}
$('newbet').addEventListener('click', () => openBet());
$('f-link').addEventListener('change', e => e.target.value.trim() && pull(e.target.value));
$('f-find').addEventListener('input', found); $('f-start').addEventListener('change', hint);
$('unlink').addEventListener('click', () => { mkt = null; linked(); });
$('betform').addEventListener('keydown', e => { if (e.key === 'Enter' && ['f-link', 'f-find'].includes(e.target.id)) { e.preventDefault(); if (e.target.id === 'f-link' && e.target.value.trim()) pull(e.target.value); } });
const num = id => parseFloat($(id).value.replace(/[$,\s]/g, ''));
$('betform').addEventListener('submit', async e => {
  e.preventDefault(); const start = new Date($('f-start').value); if (isNaN(start)) return say('betmsg', 'Add the start time.');
  $('betpost').disabled = true; await run('betmsg', { a: editing ? 'fix' : 'pick', n: editing?.n, ...Object.fromEntries(F.map(f => [f, $('f-' + f).value])), amt: num('f-amt'), start: start.toISOString(), mkt }, () => $('betbox').close()); $('betpost').disabled = false;
});
$('say').addEventListener('submit', e => { e.preventDefault(); run('saymsg', { a: 'msg', text: $('saytext').value }, () => { $('saytext').value = ''; }); });

// ---- tailing
function openTail(k) {
  const t = mine(k.n), bank = 100 + tally(betsOf(S.me.id)).pnl; tailing = k; say('tailmsg', '');
  $('tailwhat').textContent = k.pick; $('t-amt').value = t ? t.amt : Math.max(1, Math.min(k.amt, cents(bank * .25))); $('t-odds').value = t ? t.odds : k.odds; $('untail').hidden = !t; pay(); $('tailbox').showModal();
}
function pay() { const a = num('t-amt'), o = odds($('t-odds').value); $('tailpay').textContent = a > 0 && o ? 'A win pays ' + money(cents(a * o.p)) + ' profit. A loss costs ' + money(a) + '.' + (o.p < odds(tailing.worst).p - 1e-9 ? ' These odds are worse than the limit, so the rule is to skip it.' : '') : ''; }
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
enter();
