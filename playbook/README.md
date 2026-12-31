# Abdullah's Playbook

A members site for Abdullah's bets: a live feed, tailing, a PnL calendar and the members' PnL. It runs on Cloudflare Workers with one Durable Object that holds all data. The old game at the root of this repository is untouched.

- `public/rules.js`: odds, PnL and series math. `public/room.js`: who may do what. Both also run in the tests.
- `src/index.js`: sign-in, live connections and automatic grading. `src/markets.js`: Polymarket's public market data. Prices are the lowest ask in the order book, which is what Polymarket's Buy button shows.
- The site keeps usernames, tails, reactions, bets and messages. `public/teams.js` holds team colors. It keeps no email, phone number or payment details. Sign-in codes and sessions are stored only as hashes.
- `HOST_PASSWORD` (a Worker secret, 10+ characters) signs in the host. Changing it signs the host out everywhere.

Run it here: `npm install`, put `HOST_PASSWORD="something-long"` in `.dev.vars`, then `npm run dev`. Test with `npm test`.

## Moving raceillion.io here

Before (31 December 2026): `raceillion.io` has A records 185.199.108.153, 185.199.109.153, 185.199.110.153 and 185.199.111.153. `www` is a CNAME to `zszdgt42gy-boop.github.io`. Both serve the game from GitHub Pages.

1. In Cloudflare DNS, delete those four A records and the `www` CNAME.
2. In the Worker, open Settings, Domains & Routes, Add, Custom Domain, and add `raceillion.io`, then `www.raceillion.io`.

To undo it, remove the two custom domains and put the records above back. The game is still in GitHub Pages.
