// Polymarket's public market data: no account or key. Used to fill in a bet and to read its final result.
import { fail } from '../public/room.js';
import { fill } from '../public/rules.js';

const API = 'https://gamma-api.polymarket.com', BOOK = 'https://clob.polymarket.com';
export const SPORTS = { nba: 'nba', nfl: 'nfl', nhl: 'nhl', cfb: 'cfb', cbb: 'ncaa-basketball', soccer: 'soccer' };

async function get(path) {
  const r = await fetch(API + path, { headers: { accept: 'application/json' }, signal: AbortSignal.timeout(12000) });
  if (r.status === 404) return null;
  if (!r.ok) fail('Polymarket did not answer. Try again, or type the bet in yourself.');
  return r.json();
}
export const market = slug => get('/markets/slug/' + encodeURIComponent(slug));

// What one side costs to buy right now. This reads the order book, because a market's listed prices are midpoints,
// and /price?side=BUY returned the highest bid when checked against polymarket.com on 31 December 2026.
const known = new Map();
export async function quote({ slug, side, name }, amt) {
  const no = 'Polymarket\'s price is not available right now, so nothing was posted.';
  if (!/^[a-z0-9-]{3,200}$/.test(slug) || ![0, 1].includes(side)) fail('Choose the bet from the list again.');
  try {
    let m = known.get(slug);
    if (!m || m.until < Date.now()) {
      const x = await market(slug); if (!x || x.closed || x.acceptingOrders === false) fail('Polymarket has closed this bet.');
      m = { ids: JSON.parse(x.clobTokenIds), names: JSON.parse(x.outcomes), rate: x.feesEnabled ? x.feeSchedule?.rate || 0 : 0, until: Date.now() + 6e4 };
      if (known.size > 200) known.clear(); known.set(slug, m);
    }
    if (m.names[side] !== name) fail('Choose the bet from the list again.');
    const r = await fetch(BOOK + '/book?token_id=' + m.ids[side], { headers: { accept: 'application/json' }, cache: 'no-store', signal: AbortSignal.timeout(6000) });
    if (!r.ok) fail(no);
    const f = fill((await r.json()).asks, +amt); if (!f) fail('Nobody is selling this side on Polymarket right now.');
    return { ...f, rate: m.rate, at: new Date().toISOString() };
  } catch (e) { if (e.say) throw e; console.error('price', e); fail(no); }
}

export async function games(sport) {
  if (!Object.hasOwn(SPORTS, sport)) fail('Choose a sport.');
  const now = new Date(), end = new Date(now.getTime() + 3 * 864e5);
  const list = await get(`/events?limit=100&closed=false&order=startTime&ascending=true&tag_slug=${SPORTS[sport]}&start_time_min=${now.toISOString()}&start_time_max=${end.toISOString()}`) || [];
  // A game's own event ends in its date; exact margins, first scorers and the like are separate events.
  return list.filter(e => /-\d{4}-\d\d-\d\d$/.test(e.slug) && new Date(e.startTime) < end).slice(0, 60).map(e => ({ slug: e.slug, title: e.title, start: e.startTime }));
}

const signed = n => (n > 0 ? '+' : '') + n;
// One market as two choices in plain words, or null when it cannot be read.
export function choices(m) {
  try {
    const names = JSON.parse(m.outcomes), prices = m.bestAsk > 0 && m.bestBid > 0 ? [m.bestAsk, +(1 - m.bestBid).toFixed(4)] : JSON.parse(m.outcomePrices).map(Number), type = m.sportsMarketType || '', q = m.question;
    if (names.length !== 2 || m.closed) return null;
    const ou = /^(.*?):?\s*O\/U\s*([\d.]+)$/.exec(q);
    const text = i => /moneyline/.test(type) && names[0] !== 'Yes' ? names[i] + (type === 'moneyline' ? ' to win' : ' ' + type.replace(/_?moneyline/, '').replace(/_/g, ' ') + ' winner')
      : /spreads?$/.test(type) && m.line != null ? names[i] + ' ' + signed(i ? -m.line : m.line) + (type === 'spreads' ? '' : ' (' + type.replace(/_?spreads?/, '').replace(/_/g, ' ') + ')')
      : ou ? ou[1] + (i ? ' under ' : ' over ') + ou[2]
      : names[0] === 'Yes' ? q + (i ? ' No' : ' Yes') : q + ': ' + names[i];
    return names.map((name, side) => ({ slug: m.slug, side, name, text: text(side).trim(), price: prices[side] })).filter(c => c.price > .01 && c.price < .99);
  } catch { return null; }
}
export async function bets(from) {
  const slug = String(from || '').trim().split(/[?#]/)[0].split('/').filter(Boolean).at(-1)?.toLowerCase() || '';
  if (!/^[a-z0-9-]{3,200}$/.test(slug)) fail('Paste the link to the game or bet on Polymarket.');
  const [event, props] = await Promise.all([get('/events/slug/' + slug), get('/events/slug/' + slug + '-player-props')]);
  let list = [...(event?.markets || []), ...(props?.markets || [])], title = event?.title, start = event?.startTime;
  if (!event) { const m = await market(slug); if (!m) fail('That link was not found. Paste the link to the game or bet.'); list = [m]; title = m.events?.[0]?.title || m.question; start = m.gameStartTime; }
  if (/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d\+00$/.test(start || '')) start = start.replace(' ', 'T').replace('+00', 'Z');
  const order = ['moneyline', 'spreads', 'totals'], rank = m => { const i = order.indexOf(m.sportsMarketType); return i < 0 ? 9 : i; };
  return { title, start, bets: list.sort((a, b) => rank(a) - rank(b)).flatMap(m => choices(m) || []) };
}
