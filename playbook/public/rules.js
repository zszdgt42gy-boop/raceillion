// The betting math, shared by the server, the page and the tests.
export const TZ = 'America/New_York';
export const cents = n => Math.round(n * 100) / 100;

// Odds: American (-110, +120) or a contract price (0.55 or 55). Returns {t: text, p: profit per $1}, or null.
export function odds(v) {
  const s = String(v ?? '').trim().replace(/[¢$\s]/g, '').replace('−', '-');
  if (!/^[+-]?\d{0,5}\.?\d{1,4}$/.test(s)) return null;
  const n = +s;
  if (/^[+-]/.test(s) || n >= 100) return Math.abs(n) >= 100 ? { t: (n > 0 ? '+' : '') + n, p: n > 0 ? n / 100 : 100 / -n } : null;
  if (n > 0 && n < 1) return { t: +(n * 100).toFixed(2) + '¢', p: 1 / n - 1 };
  if (n > 1) return { t: n + '¢', p: 100 / n - 1 };
  return null;
}

// A contract price as American odds, for people who read those.
export const american = p => p >= 1 ? '+' + Math.round(p * 100) : '-' + Math.round(100 / p);

// Reads an order book's asks [{price, size}]. price is the cheapest one, as Polymarket writes it: what its Buy button shows.
// avg is what a market order for amt dollars would pay per share, or null when there is not enough for sale.
export function fill(asks, amt) {
  const list = [...(asks || [])].filter(a => +a.price > 0 && +a.size > 0).sort((a, b) => a.price - b.price); if (!list.length) return null;
  let left = amt > 0 ? amt : 0, shares = 0;
  for (const a of list) { const spend = Math.min(left, a.price * a.size); shares += spend / a.price; left -= spend; if (left < 1e-9) break; }
  return { price: String(list[0].price), avg: shares && left < 1e-9 ? amt / shares : shares ? null : +list[0].price };
}

// The calendar date of a moment in Eastern time, as '2027-01-05'.
export const dateOf = time => new Intl.DateTimeFormat('en-CA', { timeZone: TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(time));

export const change = (result, amt, price) => result === 'win' ? cents(amt * odds(price).p) : result === 'loss' ? -amt : 0;

// Totals for a list of bets [{result, amt, odds, start}]. Open bets count only as open.
export function tally(bets) {
  const r = { w: 0, l: 0, p: 0, open: 0, risk: 0, pnl: 0, days: {} };
  for (const b of bets) {
    const d = r.days[dateOf(b.start)] ||= { pnl: 0, n: 0, open: 0 };
    d.n++;
    if (!b.result) { r.open++; d.open++; r.risk = cents(r.risk + b.amt); continue; }
    r[{ win: 'w', loss: 'l', push: 'p' }[b.result]]++;
    const c = change(b.result, b.amt, b.odds);
    r.pnl = cents(r.pnl + c); d.pnl = cents(d.pnl + c);
  }
  return r;
}

export function month(days, ym) {
  const m = { pnl: 0, bets: 0, up: 0, down: 0 };
  for (const [d, v] of Object.entries(days)) if (d.startsWith(ym) && v.n > v.open) {
    m.bets++; m.pnl = cents(m.pnl + v.pnl); if (v.pnl > 0) m.up++; if (v.pnl < 0) m.down++;
  }
  return m;
}

// The series: starts at $100 and takes the $100 out the first time the bankroll reaches $200.
export function series(picks) {
  let bank = 100, out = 0, outAt = null;
  for (const k of picks.filter(k => k.result).sort((a, b) => a.graded < b.graded ? -1 : 1)) {
    bank = cents(bank + change(k.result, k.amt, k.odds));
    if (!out && bank >= 200) { out = 100; outAt = k.n; bank = cents(bank - 100); }
  }
  const risk = picks.reduce((s, k) => k.result ? s : cents(s + k.amt), 0);
  return { bank, out, outAt, risk, free: cents(bank - risk), total: cents(bank + out) };
}

// What a settled Polymarket market says about one side: 'win', 'loss', 'split', or null while it is open.
export function settled(market, mkt) {
  if (market?.closed !== true) return null;
  try {
    const names = JSON.parse(market.outcomes), prices = JSON.parse(market.outcomePrices).map(Number);
    if (names[mkt.side] !== mkt.name) return 'split';
    return prices[mkt.side] === 1 ? 'win' : prices[mkt.side] === 0 && prices.includes(1) ? 'loss' : 'split';
  } catch { return null; }
}
