// The live line to the server. It reconnects by itself, and every connection starts with the full current state.
export async function post(path, data) {
  try { const r = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) }); return await r.json(); }
  catch { return { err: 'You are offline. Try again.' }; }
}
export function connect({ got, live }) {
  let ws, wait = 1000, over = false, timer, beat, heard;
  const open = () => {
    clearTimeout(timer); if (over) return;
    ws = new WebSocket(location.origin.replace(/^http/, 'ws') + '/api/live');
    const mine = ws; heard = Date.now();
    ws.onmessage = e => { heard = Date.now(); if (e.data === 'pong') return; const ev = JSON.parse(e.data); if (ev.e === 'state') { wait = 1000; live(true); } got(ev); };
    ws.onclose = () => { if (mine !== ws || over) return; live(false); timer = setTimeout(open, wait * (.7 + Math.random() * .6)); wait = Math.min(wait * 2, 30000); };
  };
  const check = () => { if (over || document.hidden) return; if (ws.readyState > 1) return open(); if (Date.now() - heard > 65000) { ws.close(); return open(); } if (ws.readyState === 1) ws.send('ping'); };
  beat = setInterval(check, 25000); document.addEventListener('visibilitychange', check); addEventListener('online', check);
  open();
  return { send: d => ws.readyState === 1 && (ws.send(JSON.stringify(d)), true), close() { over = true; clearInterval(beat); clearTimeout(timer); ws.close(); } };
}
