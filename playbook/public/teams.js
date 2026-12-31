// Colors for the two sides of a game. Team names and colors only, no logos.
const T = {
  nba: 'Hawks c8102e,Celtics 007a33,Nets 3d3d42,Hornets 1d7f92,Bulls ce1141,Cavaliers 860038,Mavericks 0053bc,Nuggets 1d4f91,Pistons c8102e,Warriors 1d428a,Rockets ce1141,Pacers 1c4587,Clippers c8102e,Lakers 552583,Grizzlies 5d76a9,Heat 98002e,Bucks 00471b,Timberwolves 236192,Pelicans 85714d,Knicks f58426,Thunder 007ac1,Magic 0077c0,76ers 006bb6,Suns e56020,Trail_Blazers e03a3e,Kings 5a2d81,Spurs 6b7278,Raptors ce1141,Jazz 5b2b82,Wizards e31837',
  nfl: 'Cardinals 97233f,Falcons a71930,Ravens 3a2a86,Bills 00338d,Panthers 0085ca,Bears c83803,Bengals fb4f14,Browns 8a3b12,Cowboys 1b4a8f,Broncos fb4f14,Lions 0076b6,Packers 28594b,Texans a71930,Colts 013f8b,Jaguars 006778,Chiefs e31837,Raiders 6b7075,Chargers 0080c6,Rams 003ea8,Dolphins 008e97,Vikings 4f2683,Patriots 1f3d70,Saints 9f8958,Giants 0b3fa0,Jets 125740,Eagles 00616b,Steelers ffb612,49ers aa0000,Seahawks 2f6b1e,Buccaneers d50a0a,Titans 4b92db,Commanders 773141',
  nhl: 'Ducks f47a38,Bruins fcb514,Sabres 003f9e,Flames d2001c,Hurricanes ce1126,Blackhawks cf0a2c,Avalanche 6f263d,Blue_Jackets 1f4d94,Stars 006847,Red_Wings ce1126,Oilers ff4c00,Panthers c8102e,Kings 6b7075,Wild 154734,Canadiens af1e2d,Predators ffb81c,Devils ce1126,Islanders 00539b,Rangers 0038a8,Senators c52032,Flyers f74902,Penguins fcb514,Sharks 006d75,Kraken 3f7f93,Blues 002f87,Lightning 1c4a9c,Maple_Leafs 0a3d91,Mammoth 3f7fa6,Canucks 00843d,Golden_Knights b4975a,Capitals c8102e,Jets 1f5597',
};
const MAP = Object.fromEntries(Object.entries(T).map(([l, s]) => [l, s.split(',').map(x => { const [n, c] = x.split(' '); return [n.replace('_', ' ').toLowerCase(), '#' + c]; })]));
const REST = ['#1f6fb5', '#b8452e', '#6a4bb0', '#17806d', '#a8651a', '#a63a72', '#4b5fc4', '#557a22'];
export const hue = s => REST[[...s.toLowerCase()].reduce((h, c) => (h * 31 + c.codePointAt()) >>> 0, 7) % REST.length];
const find = (name, league) => { const n = name.toLowerCase(); for (const l of MAP[league] ? [league] : Object.keys(MAP)) for (const [t, c] of MAP[l]) if (n === t || n.endsWith(' ' + t)) return c; };
export const inkOn = c => { const [r, g, b] = [1, 3, 5].map(i => (parseInt(c.slice(i, i + 2), 16) / 255) ** 2.2); return .2126 * r + .7152 * g + .0722 * b > .3 ? '#111' : '#fff'; };
// 'Heat vs. Thunder' gives two sides; anything else gives one.
export function sides(game, slug = '') {
  const m = /^(.{2,}?)\s+(?:vs?\.?|@|at)\s+(.{2,})$/i.exec(game.trim()), names = m ? [m[1], m[2]] : [game], league = slug.split('-')[0];
  const out = names.map(name => ({ name, c: find(name, league) || hue(name) }));
  if (out[1] && out[0].c === out[1].c && !find(names[1], league)) out[1].c = REST[(REST.indexOf(out[1].c) + 3) % REST.length];
  return out;
}
