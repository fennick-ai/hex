// Hex engine: MCTS + RAVE. Players: 1 = Red (top-bottom), 2 = Blue (left-right). 0 empty.
(function (root) {
  function Hex(N) {
    this.N = N;
    this.nb = [];
    for (let r = 0; r < N; r++) for (let c = 0; c < N; c++) {
      const a = [];
      const add = (rr, cc) => { if (rr >= 0 && rr < N && cc >= 0 && cc < N) a.push(rr * N + cc); };
      add(r, c - 1); add(r, c + 1); add(r - 1, c); add(r - 1, c + 1); add(r + 1, c); add(r + 1, c - 1);
      this.nb.push(Int8Array.from(a));
    }
  }
  // returns array of cells forming winning chain for player p, or null
  Hex.prototype.winPath = function (b, p) {
    const N = this.N, prev = new Int16Array(N * N).fill(-2), q = [];
    for (let i = 0; i < N; i++) {
      const s = p === 1 ? i : i * N; // top row / left col
      if (b[s] === p) { prev[s] = -1; q.push(s); }
    }
    for (let h = 0; h < q.length; h++) {
      const u = q[h], r = (u / N) | 0, c = u % N;
      if (p === 1 ? r === N - 1 : c === N - 1) {
        const path = []; for (let x = u; x >= 0; x = prev[x]) path.push(x); return path;
      }
      const nbs = this.nb[u];
      for (let k = 0; k < nbs.length; k++) { const v = nbs[k]; if (b[v] === p && prev[v] === -2) { prev[v] = u; q.push(v); } }
    }
    return null;
  };
  Hex.prototype.redWins = function (b) { // full-board check, fast
    const N = this.N, seen = new Uint8Array(N * N), st = new Int16Array(N * N); let sp = 0;
    for (let i = 0; i < N; i++) if (b[i] === 1) { seen[i] = 1; st[sp++] = i; }
    while (sp) {
      const u = st[--sp]; if (u >= N * (N - 1)) return true;
      const nbs = this.nb[u];
      for (let k = 0; k < nbs.length; k++) { const v = nbs[k]; if (b[v] === 1 && !seen[v]) { seen[v] = 1; st[sp++] = v; } }
    }
    return false;
  };

  let seed = 12345;
  function rnd() { seed ^= seed << 13; seed ^= seed >>> 17; seed ^= seed << 5; return (seed >>> 0) / 4294967296; }

  // MCTS-RAVE. board: Int8Array, toMove: 1|2. Returns {move, winrate (for toMove), playouts, top:[{move,n,wr}]}
  Hex.prototype.search = function (board, toMove, iters, opts) {
    opts = opts || {};
    const game = this, NN = this.N * this.N, K = opts.rave || 300, C = opts.c || 0.25;
    const empties0 = []; for (let i = 0; i < NN; i++) if (!board[i]) empties0.push(i);
    if (!empties0.length) return null;
    if (empties0.length === 1) return { move: empties0[0], winrate: 0.5, playouts: 0, top: [] };
    function mk(parent, move, mover) {
      return { parent, move, mover, n: 0, w: 0, kids: [], untried: null, amN: null, amW: null };
    }
    const root = mk(null, -1, 3 - toMove);
    const b = new Int8Array(NN), tmp = new Int16Array(NN);
    const t0 = Date.now(), tl = opts.ms || 1e9;
    let done = 0;
    for (; done < iters; done++) {
      if ((done & 63) === 0 && Date.now() - t0 > tl) break;
      b.set(board);
      let node = root, turn = toMove;
      // selection
      for (;;) {
        if (!node.untried) {
          node.untried = []; for (let i = 0; i < NN; i++) if (!b[i]) node.untried.push(i);
          node.amN = new Float32Array(NN); node.amW = new Float32Array(NN);
        }
        if (node.untried.length) break;
        if (!node.kids.length) break; // terminal (board full)
        let best = null, bv = -1e9;
        const ln = Math.log(node.n + 1);
        for (let i = 0; i < node.kids.length; i++) {
          const k = node.kids[i];
          const q = k.w / k.n, an = node.amN[k.move];
          const am = an ? node.amW[k.move] / an : 0.5;
          const bt = Math.sqrt(K / (3 * node.n + K));
          const v = (1 - bt) * q + bt * am + C * Math.sqrt(ln / k.n);
          if (v > bv) { bv = v; best = k; }
        }
        node = best; b[node.move] = turn; turn = 3 - turn;
      }
      // expansion
      if (node.untried.length) {
        const i = (rnd() * node.untried.length) | 0;
        const m = node.untried[i]; node.untried[i] = node.untried[node.untried.length - 1]; node.untried.pop();
        const kid = mk(node, m, turn); node.kids.push(kid);
        b[m] = turn; turn = 3 - turn; node = kid;
      }
      // playout
      let ne = 0; for (let i = 0; i < NN; i++) if (!b[i]) tmp[ne++] = i;
      for (let i = ne - 1; i > 0; i--) { const j = (rnd() * (i + 1)) | 0; const t = tmp[i]; tmp[i] = tmp[j]; tmp[j] = t; }
      const played1 = new Uint8Array(NN), played2 = new Uint8Array(NN), pl = [null, played1, played2];
      let t = turn;
      for (let i = 0; i < ne; i++) { b[tmp[i]] = t; pl[t][tmp[i]] = 1; t = 3 - t; }
      const winner = game.redWins(b) ? 1 : 2;
      // backprop
      let x = node;
      // leaf's own amaf: moves by (turn) player in playout
      for (;;) {
        x.n++; if (x.mover === winner) x.w++;
        if (x.amN) { // x's children are chosen by player 3 - x.mover
          const p = 3 - x.mover, arr = pl[p], w = winner === p ? 1 : 0;
          for (let m = 0; m < NN; m++) if (arr[m]) { x.amN[m]++; x.amW[m] += w; }
        }
        if (!x.parent) break;
        pl[x.mover][x.move] = 1; // moves above are now in played sets
        x = x.parent;
      }
    }
    let best = null;
    for (const k of root.kids) if (!best || k.n > best.n) best = k;
    const top = root.kids.map(k => ({ move: k.move, n: k.n, wr: k.w / k.n })).sort((a, z) => z.n - a.n).slice(0, 5);
    return { move: best.move, winrate: best.w / best.n, playouts: done, top };
  };
  root.Hex = Hex;
  if (typeof module !== 'undefined') module.exports = { Hex };
})(typeof self !== 'undefined' ? self : globalThis);
