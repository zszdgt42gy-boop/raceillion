import { DurableObject } from 'cloudflare:workers';
import { Room, fail } from '../public/room.js';
import { settled } from '../public/rules.js';
import { games, bets, market, quote } from './markets.js';

const json = (data, status = 200, headers = {}) => Response.json(data, { status, headers: { 'cache-control': 'no-store', ...headers } });
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; // 32 characters, so a byte maps evenly
const code = n => [...crypto.getRandomValues(new Uint8Array(n))].map(b => LETTERS[b % 32]).join('');
const hash = async s => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map(b => b.toString(16).padStart(2, '0')).join('');
const cookie = (token, age) => `playbook=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${age}`;
const DAYS = 90 * 86400;

export default {
  fetch(req, env) {
    const url = new URL(req.url);
    if (!url.pathname.startsWith('/api/')) return env.ASSETS.fetch(req);
    // Only this site's own page may call the API.
    if (req.headers.get('origin') !== url.origin && (req.method !== 'GET' || req.headers.has('upgrade'))) return json({ err: 'Open the site to do that.' }, 403);
    return env.PLAYBOOK.get(env.PLAYBOOK.idFromName('main')).fetch(req);
  },
};

export class Playbook extends DurableObject {
  constructor(ctx, env) {
    super(ctx, env);
    this.tries = new Map();
    this.room = new Room((k, v) => { v === undefined ? ctx.storage.delete(k) : ctx.storage.put(k, v); });
    ctx.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong'));
    ctx.blockConcurrencyWhile(async () => {
      this.room.load(await ctx.storage.list());
      if (!this.room.set.invite) { this.room.set.invite = code(10); await ctx.storage.put('set', this.room.set); }
    });
  }
  // Wrong codes and passwords are counted per address in memory only, never stored.
  limited(ip, max = 10) {
    const now = Date.now(), t = (this.tries.get(ip) || []).filter(x => x > now - 6e5);
    if (this.tries.size > 5000) this.tries.clear();
    this.tries.set(ip, t); return t.length >= max;
  }
  miss(ip) { this.tries.get(ip)?.push(Date.now()); }
  async who(req) {
    const token = /(?:^|;\s*)playbook=([A-Z2-9]{40})/.exec(req.headers.get('cookie') || '')?.[1];
    if (!token) return null;
    const key = 'session:' + await hash(token), s = await this.ctx.storage.get(key);
    if (!s || s.until < Date.now()) { if (s) this.ctx.storage.delete(key); return null; }
    if (s.who === 'host' ? s.pw !== await hash('host:' + (this.env.HOST_PASSWORD || '')) : !this.room.members.has(s.who)) return null;
    return { who: s.who, key };
  }
  async session(who, extra = {}) {
    const token = code(40);
    await this.ctx.storage.put('session:' + await hash(token), { who, until: Date.now() + DAYS * 1000, ...extra });
    return cookie(token, DAYS);
  }
  async endSessions(who) {
    for (const [k, s] of await this.ctx.storage.list({ prefix: 'session:' })) if (s.who === who) this.ctx.storage.delete(k);
    for (const ws of this.ctx.getWebSockets(who)) { ws.send('{"e":"out"}'); ws.close(4001, 'signed out'); }
  }
  send(events, except) {
    for (const ws of this.ctx.getWebSockets()) {
      if (ws === except) continue;
      const { who } = ws.deserializeAttachment();
      for (const e of events) {
        const ev = typeof e === 'function' ? e(who) : e;
        try { if (ev) ws.send(JSON.stringify(ev)); } catch {}
      }
    }
  }
  // When to look for this bet's result: from 100 minutes after the start, often at first, then hourly for a week.
  due(k, now) {
    if (!k.mkt || k.result || k.check) return Infinity;
    const age = now - new Date(k.start);
    return age < 6e6 ? new Date(k.start).getTime() + 6e6 : age < 432e5 ? now + 6e5 : age < 6048e5 ? now + 36e5 : Infinity;
  }
  async plan() {
    const now = Date.now(), next = Math.min(...this.room.picks.map(k => this.due(k, now)));
    if (next < Infinity) await this.ctx.storage.setAlarm(next); else await this.ctx.storage.deleteAlarm();
  }
  async alarm() {
    const now = Date.now();
    for (const { n, mkt } of this.room.picks.filter(k => k.mkt && !k.result && !k.check && now - new Date(k.start) >= 6e6)) {
      try {
        const r = settled(await market(mkt.slug), mkt), k = this.room.picks[n - 1];
        if (!r || k.result || k.mkt?.slug !== mkt.slug) continue; // Abdullah may have graded it while this waited
        this.send([this.room.store(r === 'split' ? { ...k, check: true } : this.room.graded(k, r, new Date().toISOString(), 'auto'))]);
      } catch (e) { console.error('result check', n, e); }
    }
    await this.plan();
  }

  async fetch(req) {
    const path = new URL(req.url).pathname, ip = req.headers.get('cf-connecting-ip') || 'local', me = await this.who(req);
    try {
      if (path === '/api/live') {
        if (req.headers.get('upgrade') !== 'websocket') return json({ err: 'Open the site to do that.' }, 426);
        const [client, server] = Object.values(new WebSocketPair());
        if (!me) { server.accept(); server.send('{"e":"out"}'); server.close(4001, 'signed out'); return new Response(null, { status: 101, webSocket: client }); }
        this.ctx.acceptWebSocket(server, [me.who]);
        server.serializeAttachment({ who: me.who });
        server.send(JSON.stringify(this.room.view(me.who)));
        return new Response(null, { status: 101, webSocket: client });
      }
      if (req.method !== 'POST') return json({ err: 'Not found.' }, 404);
      const raw = await req.text();
      if (raw.length > 2000) return json({ err: 'That is too long.' }, 413);
      const d = JSON.parse(raw || '{}');
      if (path === '/api/out') {
        if (me) await this.ctx.storage.delete(me.key);
        return json({ ok: 1 }, 200, { 'set-cookie': cookie('', 0) });
      }
      if (path === '/api/leave' && me && me.who !== 'host') {
        await this.remove(me.who);
        return json({ ok: 1 }, 200, { 'set-cookie': cookie('', 0) });
      }
      if (this.limited(ip)) return json({ err: 'Too many tries. Wait 10 minutes.' }, 429);
      if (path === '/api/join') {
        const signin = code(12), id = code(16), key = await hash('code:' + signin);
        if (d.invite !== this.room.set.invite) this.miss(ip);
        this.room.add(id, d);
        await this.ctx.storage.put('code:' + key, id);
        this.send([w => this.room.view(w)]);
        return json({ code: signin.match(/.{4}/g).join('-') }, 200, { 'set-cookie': await this.session(id) });
      }
      if (path === '/api/signin') {
        const typed = String(d.code || '');
        const pw = this.env.HOST_PASSWORD || '';
        if (pw.length >= 10 && await hash(typed) === await hash(pw)) return json({ ok: 1 }, 200, { 'set-cookie': await this.session('host', { pw: await hash('host:' + pw) }) });
        const id = await this.ctx.storage.get('code:' + await hash('code:' + typed.toUpperCase().replace(/[^A-Z2-9]/g, '')));
        if (id && this.room.members.has(id)) return json({ ok: 1 }, 200, { 'set-cookie': await this.session(id) });
        this.miss(ip);
        return json({ err: 'That code did not work.' }, 401);
      }
      return json({ err: 'Not found.' }, 404);
    } catch (e) {
      if (!e.say && !(e instanceof SyntaxError)) console.error(e);
      return json({ err: e.say ? e.message : 'That did not work. Try again.' }, 400);
    }
  }
  async remove(id) {
    this.room.drop(id);
    for (const [k, v] of await this.ctx.storage.list({ prefix: 'code:' })) if (v === id) this.ctx.storage.delete(k);
    await this.endSessions(id);
    this.send([w => this.room.view(w)]);
  }
  async webSocketMessage(ws, raw) {
    let d = {};
    try {
      if (typeof raw !== 'string' || raw.length > 5000) return;
      d = JSON.parse(raw);
      const { who } = ws.deserializeAttachment();
      let extra;
      if (['kick', 'games', 'bets', 'price'].includes(d.a) && who !== 'host') fail('Only Abdullah can do that.');
      if (d.a === 'kick') await this.remove(String(d.id));
      else if (d.a === 'games') extra = await games(d.sport);
      else if (d.a === 'bets') extra = await bets(d.from);
      else if (d.a === 'price') extra = await quote(d.mkt || {}, d.amt);
      else {
        if (d.a === 'pick' || d.a === 'fix') {
          delete d.priced;
          if (d.mkt && who === 'host') {
            // The price is read again here, so a bet never goes up at an old one. If it moved, Abdullah sees the new one first.
            const kept = this.room.kept(d), now = kept ? null : await quote(d.mkt, d.amt);
            if (now && +now.price !== +d.odds) return ws.send(JSON.stringify({ e: 'ok', q: d.q, extra: { moved: now } }));
            Object.assign(d, kept || { odds: now.price, priced: now.at });
          }
        }
        this.send(this.room.act(who, d.a === 'invite' ? { a: 'invite', code: code(10) } : d)); if (['pick', 'fix', 'grade'].includes(d.a)) await this.plan();
      }
      ws.send(JSON.stringify({ e: 'ok', q: d.q, extra }));
    } catch (e) {
      if (!e.say) console.error(e);
      ws.send(JSON.stringify({ e: 'err', q: d?.q, err: e.say ? e.message : 'That did not work. Try again.' }));
    }
  }
}
