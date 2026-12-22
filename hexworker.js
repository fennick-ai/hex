importScripts('engine.js');
let cache = {};
onmessage = (e) => {
  const d = e.data;
  const g = cache[d.N] || (cache[d.N] = new Hex(d.N));
  const board = d.board ? Int8Array.from(d.board) : null;
  if (d.type === 'search') {
    const r = g.search(board, d.turn, d.iters, { ms: d.ms });
    postMessage({ id: d.id, type: 'search', r });
  } else if (d.type === 'open') {
    // choose an opening that leaves the first player slightly worse than even: tempting but swappable
    const N = d.N, cands = [];
    const tries = 8;
    for (let i = 0; i < tries; i++) {
      const r = 1 + ((Math.random() * Math.min(3, N - 2)) | 0), c = 1 + ((Math.random() * (N - 2)) | 0);
      const cell = r * N + c; if (!cands.includes(cell)) cands.push(cell);
    }
    let best = cands[0], bd = 9;
    for (const cell of cands) {
      const b = new Int8Array(N * N); b[cell] = 1;
      const s = g.search(b, 2, 1500);
      const redWR = 1 - s.winrate;
      const dist = Math.abs(redWR - 0.47);
      if (dist < bd) { bd = dist; best = cell; }
    }
    postMessage({ id: d.id, type: 'open', cell: best });
  }
};
