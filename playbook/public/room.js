// What people may do on the site. No network or storage here, so the server, the preview and the tests run the same rules.
import { odds, dateOf, series, cents } from './rules.js';

export const fail = text => { throw Object.assign(new Error(text), { say: true }); };
const clean = (v, max) => String(v ?? '').normalize('NFC').replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, c => c === '\n' || c === '\u200d' ? c : '').trim().slice(0, max);
export const FACES = ['🔥', '💰', '😂', '😭', '💀'];
const KEEP = 500; // messages kept; bets are kept for good

export class Room {
  // save(key, value) stores one record; value undefined deletes it.
  constructor(save = () => {}, now = Date.now) {
    this.save = save; this.now = now;
    this.members = new Map(); this.msgs = []; this.picks = []; this.tails = new Map(); this.reacts = new Map(); this.set = { open: true, invite: '' }; this.seq = 0;
  }
  load(entries) {
    for (const [k, v] of entries) {
      if (k.startsWith('member:')) this.members.set(v.id, v);
      else if (k.startsWith('msg:')) { this.msgs.push(v); this.seq = Math.max(this.seq, v.id); }
      else if (k.startsWith('pick:')) this.picks.push(v);
      else if (k.startsWith('tail:')) this.tails.set(k, v);
      else if (k.startsWith('react:')) this.reacts.set(k, v);
      else if (k === 'set') this.set = v;
    }
    this.msgs.sort((a, b) => a.id - b.id); this.picks.sort((a, b) => a.n - b.n);
  }
  checkName(raw) {
    const name = clean(raw, 40).replace(/\s+/g, ' ');
    if (!/^[\p{L}\p{N}][\p{L}\p{M}\p{N} ._'-]{1,23}$/u.test(name)) fail('Use 2 to 24 letters or numbers for your username.');
    const key = name.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
    if (key.includes('abdullah') || ['host', 'admin', 'owner'].includes(key)) fail('That name is kept for the host. Pick another.');
    if ([...this.members.values()].some(m => m.key === key)) fail('Someone already has that username. Pick another.');
    return { name, key };
  }
  add(id, { invite, name, age }) {
    if (!this.set.invite || invite !== this.set.invite) fail('This invite link does not work any more. Ask Abdullah for a new one.');
    if (age !== true) fail('You have to be of legal betting age to join.');
    if (this.members.size >= 500) fail('The site is full right now.');
    const m = { id, ...this.checkName(name), joined: this.now() };
    this.members.set(id, m); this.save('member:' + id, m);
    return m;
  }
  drop(id) {
    this.members.delete(id); this.save('member:' + id);
    for (const [k, t] of this.tails) if (t.by === id) { this.tails.delete(k); this.save(k); }
    this.unreact(r => r.by === id);
  }
  unreact(which) { for (const [k, r] of this.reacts) if (which(r)) { this.reacts.delete(k); this.save(k); } }
  // Reactions on posts, as counts. Only your own is named.
  faces(who) { const f = {}; for (const { on, by, face } of this.reacts.values()) { const x = f[on] ||= { c: {} }; x.c[face] = (x.c[face] || 0) + 1; if (by === who) x.mine = face; } return f; }
  people() { return [...this.members.values()].map(({ id, name }) => ({ id, name })); }
  sees(who, by) { return who === by || this.set.open; }
  counts() { const c = {}; for (const t of this.tails.values()) c[t.n] = (c[t.n] || 0) + 1; return c; }
  // Everything one person may see. who is 'host' or a member id.
  view(who) {
    const host = who === 'host';
    return { e: 'state', me: { id: who, host, name: host ? 'Abdullah' : this.members.get(who)?.name }, msgs: this.msgs, picks: this.picks, counts: this.counts(), faces: this.faces(who),
      tails: [...this.tails.values()].filter(t => this.sees(who, t.by)), people: host || this.set.open ? this.people() : this.people().filter(p => p.id === who),
      set: host ? this.set : { open: this.set.open } };
  }
  checkPick(d) {
    const k = { pick: clean(d.pick, 100), game: clean(d.game, 90), odds: clean(d.odds, 8), worst: clean(d.worst, 8), note: clean(d.note, 300), amt: cents(+d.amt), start: new Date(d.start) };
    if (!k.pick || !k.game) fail('Add the bet and the game.');
    const o = odds(k.odds), w = odds(k.worst);
    if (!o || !w) fail('Odds should look like -110, +120 or 0.55.');
    if (w.p > o.p + 1e-9) fail('The skip limit pays more than your odds. It should be the same or worse.');
    if (!(k.amt > 0)) fail('Add how much you are putting on it.');
    if (isNaN(k.start)) fail('Add the start time.');
    if (dateOf(k.start) < '2027-01-01') fail('The series starts January 1, Eastern time.');
    if (k.start > this.now() + 366 * 864e5) fail('That start time is too far away.');
    k.start = k.start.toISOString();
    if (d.mkt) {
      const m = { slug: String(d.mkt.slug), side: +d.mkt.side, name: clean(d.mkt.name, 80) };
      if (!/^[a-z0-9-]{3,200}$/.test(m.slug) || ![0, 1].includes(m.side) || !m.name) fail('Choose the bet from the list again.');
      k.mkt = m;
    }
    if (d.mkt && d.priced) k.priced = d.priced; // when the server read this price from Polymarket
    return k;
  }
  // Changing the amount or note of a posted bet keeps the price it was posted at.
  kept(d) { const k = d.a === 'fix' && this.picks[d.n - 1]; return k?.priced && k.mkt.slug === d.mkt?.slug && k.mkt.side === +d.mkt.side ? { odds: k.odds, priced: k.priced } : null; }
  afford(k, picks) { const s = series(picks); if (k.amt > s.free) fail('You have $' + s.free.toFixed(2) + ' free in the bankroll.'); }
  store(p) { this.picks[p.n - 1] = p; this.save('pick:' + String(p.n).padStart(5, '0'), p); return { e: 'pick', k: p }; }
  // Runs one action. Returns events; an event can be a function of the person who receives it, and null sends nothing.
  act(who, d) {
    const host = who === 'host', need = () => host || fail('Only Abdullah can do that.');
    if (!host && !this.members.has(who)) fail('Sign in again.');
    const now = this.now(), t = new Date(now).toISOString(), k = this.picks[d.n - 1], pick = () => k || fail('That bet is not there. Reload the page.');
    const started = () => new Date(k.start) <= now;
    switch (d.a) {
      case 'msg': {
        need(); const text = clean(d.text, 1000); if (!text) fail('Type a message first.');
        const m = { id: ++this.seq, t, text };
        this.msgs.push(m); this.save('msg:' + m.id, m);
        while (this.msgs.length > KEEP) { const old = this.msgs.shift().id; this.save('msg:' + old); this.unreact(r => r.on === 'm' + old); }
        return [{ e: 'msg', m }];
      }
      case 'unsay': {
        need(); const i = this.msgs.findIndex(m => m.id === d.id); if (i < 0) fail('That message is already gone.');
        this.msgs.splice(i, 1); this.save('msg:' + d.id); this.unreact(r => r.on === 'm' + d.id); return [{ e: 'gone', id: d.id }];
      }
      case 'pick': {
        need(); const p = this.checkPick(d); this.afford(p, this.picks);
        return [this.store({ n: this.picks.length + 1, posted: t, ...p })];
      }
      case 'fix': {
        need(); pick(); if (k.result || started()) fail('The game has started, so the bet is locked. You can only grade it.');
        const p = this.checkPick(d); if (new Date(p.start) <= now) fail('That start time has already passed.');
        this.afford(p, this.picks.filter(x => x !== k));
        const moved = ['pick', 'game', 'start'].some(f => p[f] !== k[f]) || p.mkt?.slug !== k.mkt?.slug || p.mkt?.side !== k.mkt?.side;
        const next = { n: k.n, posted: k.posted, ...p, edited: t, was: k.was || { pick: k.pick, odds: k.odds, amt: k.amt } }, evs = [];
        // A tail was on the old bet, so a different bet needs a new one.
        if (moved) for (const [key, x] of [...this.tails]) if (x.n === k.n) { this.tails.delete(key); this.save(key); next.reset = t; evs.push(this.tailEvent(x.n, x.by)); }
        else if (k.reset) next.reset = k.reset;
        return [this.store(next), ...evs];
      }
      case 'grade': {
        need(); pick(); if (!['win', 'loss', 'push'].includes(d.r)) fail('Choose win, loss or push.');
        if (d.r !== 'push' && !started()) fail('The game has not started yet.');
        if (k.result === d.r) fail('It is already graded that way.');
        return [this.store(this.graded(k, d.r, t, 'Abdullah'))];
      }
      case 'tail': {
        pick(); if (host) fail('This is your own bet.');
        if (k.result || started()) fail('The game has started, so tailing is closed.');
        const amt = cents(+d.amt), o = clean(d.odds, 8);
        if (!(amt >= .01 && amt <= 1e5)) fail('Add how much you bet.');
        if (!odds(o)) fail('Odds should look like -110, +120 or 0.55.');
        const key = 'tail:' + k.n + ':' + who, x = { n: k.n, by: who, amt, odds: o, t };
        this.tails.set(key, x); this.save(key, x);
        return [this.tailEvent(k.n, who, x)];
      }
      case 'untail': {
        pick(); if (k.result || started()) fail('The game has started, so your bet is locked in.');
        const key = 'tail:' + k.n + ':' + who; if (!this.tails.delete(key)) fail('You are not tailing this one.');
        this.save(key); return [this.tailEvent(k.n, who)];
      }
      case 'react': {
        const on = String(d.on), key = 'react:' + on + ':' + who;
        if (!FACES.includes(d.face) || !(on[0] === 'p' ? this.picks.some(p => 'p' + p.n === on) : this.msgs.some(m => 'm' + m.id === on))) fail('That post is not there. Reload the page.');
        if (this.reacts.get(key)?.face === d.face) { this.reacts.delete(key); this.save(key); } else { const r = { on, by: who, face: d.face }; this.reacts.set(key, r); this.save(key, r); }
        return [w => ({ e: 'react', on, f: this.faces(w)[on] || { c: {} } })];
      }
      case 'open':
        need(); this.set = { ...this.set, open: d.on === true }; this.save('set', this.set); return [w => this.view(w)];
      case 'invite':
        need(); this.set = { ...this.set, invite: d.code }; this.save('set', this.set); return [w => w === 'host' ? { e: 'set', set: this.set } : null];
      default: fail('That did not work. Reload the page.');
    }
  }
  graded(k, r, t, by) {
    const { check, ...rest } = k;
    return { ...rest, result: r, graded: k.graded || t, by, ...(k.result ? { regraded: t, wasResult: k.result } : {}) };
  }
  tailEvent(n, by, tail = null) { return who => ({ e: 'tail', n, by: this.sees(who, by) ? by : null, tail: this.sees(who, by) ? tail : null, count: this.counts()[n] || 0 }); }
}
