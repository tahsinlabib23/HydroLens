/*
 * A homestead on the high bank: tin houses on a low earthen plinth, a thatched kitchen, washing on the line, a bamboo fence,
 * mango and jackfruit trees behind. One picture, 26 × 13 metres, standing far enough away to be seen flat.
 */
export function makeHomestead({ Shape, V, R, rnd, reseed, mix, vary, curve, picture, sheet }) {
  reseed(11);
  const s = new Shape();
  const face = (a, b, c, d, colour, n) => s.quad(a, b, c, d, colour, 0, n);

  /** A wall or roof of corrugated tin between four corners, sheet by sheet, with rust running down from the laps. */
  function tin(a, b, c, d, base, rust, n) {
    const across = Math.ceil(a.distanceTo(b) / 0.055);
    const down = 14;
    const sheets = [];
    for (let i = 0; i < 40; i++) sheets.push([R(0.86, 1.1), rnd() < rust ? R(0.35, 1) : R(0, 0.25)]);
    for (let i = 0; i < across; i++) {
      const [tone, rusty] = sheets[Math.floor(i / 15)];
      const streak = rnd();
      for (let j = 0; j < down; j++) {
        const at = (u, v) => a.clone().lerp(b, u).lerp(d.clone().lerp(c, u), v);
        const u0 = i / across;
        const u1 = (i + 1) / across;
        const v0 = j / down;
        const v1 = (j + 1) / down;
        const lap = Math.abs(v0 - 0.5) < 0.04 ? 0.8 : 1;
        const worn = Math.min(1, rusty * (0.25 + v0 * 0.9) * (streak > 0.6 ? 1.3 : 0.55));
        const light = (i % 2 ? 1.13 : 0.8) * tone * lap;
        const colour = mix(base, [0.3, 0.15, 0.075], worn).map((x) => x * light);
        face(at(u0, v0), at(u1, v0), at(u1, v1), at(u0, v1), colour, n);
      }
    }
  }
  function box(x0, x1, y0, y1, z0, z1, colour) {
    const p = (x, y, z) => V(x, y, z);
    face(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1), colour, V(0, 0, 1));
    face(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0), colour, V(-1, 0, 0));
    face(p(x1, y0, z1), p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), colour, V(1, 0, 0));
    face(p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0), p(x0, y1, z0), colour, V(0, 1, 0));
    face(p(x0, y0, z0), p(x1, y0, z0), p(x1, y1, z0), p(x0, y1, z0), colour, V(0, 0, -1));
  }
  /** Earthen plinth, rounded and stained by the rain. */
  function plinth(x0, x1, z0, z1, h) {
    for (let i = 0; i < 90; i++) {
      const u = i / 90;
      const x = x0 + (x1 - x0) * u;
      const w = (x1 - x0) / 90;
      for (let j = 0; j < 8; j++) {
        const y = (j / 8) * h;
        const c = vary(mix([0.21, 0.165, 0.115], [0.37, 0.3, 0.215], j / 8), 0.07);
        const out = (k) => 0.16 * (1 - k / 8);
        face(V(x, y, z1 + out(j)), V(x + w, y, z1 + out(j)), V(x + w, y + h / 8, z1 + out(j + 1)), V(x, y + h / 8, z1 + out(j + 1)), c, V(0, 0.2, 1).normalize());
      }
    }
    box(x0, x1, 0, h, z0, z1, [0.38, 0.31, 0.225]);
  }
  function house({ x, z, w, depth, wall, eave, ridge, wallTin, roofTin, rust, turn = 0, base = 0.6, porch = true }) {
    const start = s.pos.length;
    plinth(-w / 2 - 0.45, w / 2 + 0.45, -depth / 2 - 0.3, depth / 2 + (porch ? 1.5 : 0.35), base);
    const y0 = base;
    const y1 = base + wall;
    const f = depth / 2;
    tin(V(-w / 2, y1, f), V(w / 2, y1, f), V(w / 2, y0, f), V(-w / 2, y0, f), wallTin, 0.25, V(0, 0, 1));
    for (const e of [-1, 1]) {
      tin(V((e * w) / 2, y1, -f), V((e * w) / 2, y1, f), V((e * w) / 2, y0, f), V((e * w) / 2, y0, -f), wallTin, 0.25, V(e, 0, 0));
      s.tri(V((e * w) / 2, y1, -f), V((e * w) / 2, y1, f), V((e * w) / 2, ridge + base, 0), wallTin.map((c) => c * 0.85), 0, V(e, 0, 0));
    }
    // door, windows with shutters, frames
    const wood = [0.13, 0.085, 0.05];
    box(-0.45, 0.45, y0, y0 + 1.75, f - 0.02, f + 0.03, wood);
    box(-0.36, 0.36, y0 + 0.02, y0 + 1.66, f, f + 0.045, [0.025, 0.022, 0.02]);
    for (const wx of [-w * 0.32, w * 0.32]) {
      box(wx - 0.42, wx + 0.42, y0 + 0.75, y0 + 1.55, f - 0.02, f + 0.03, wood);
      box(wx - 0.34, wx + 0.34, y0 + 0.82, y0 + 1.48, f, f + 0.045, [0.03, 0.028, 0.025]);
      for (let k = 0; k < 5; k++) box(wx - 0.3 + k * 0.15, wx - 0.285 + k * 0.15, y0 + 0.82, y0 + 1.48, f + 0.04, f + 0.06, [0.2, 0.16, 0.1]);
    }
    // main roof, front and back slope, with a wide overhang
    const o = 0.55;
    const top = ridge + base;
    const slope = (top - y1) / f;
    const front = f + eave;
    tin(V(-w / 2 - o, top, 0), V(w / 2 + o, top, 0), V(w / 2 + o, top - slope * front, front), V(-w / 2 - o, top - slope * front, front), roofTin, rust, V(0, 1, slope).normalize());
    tin(V(-w / 2 - o, top, 0), V(w / 2 + o, top, 0), V(w / 2 + o, top - slope * front, -front), V(-w / 2 - o, top - slope * front, -front), roofTin, rust, V(0, 1, -slope).normalize());
    s.tube([V(-w / 2 - o, top + 0.02, 0), V(w / 2 + o, top + 0.02, 0)], 0.07, 0.07, [0.3, 0.3, 0.3], 8);
    if (porch) {
      const py = top - slope * front - 0.05;
      tin(V(-w / 2 - 0.35, py, front - 0.15), V(w / 2 + 0.35, py, front - 0.15), V(w / 2 + 0.35, py - 0.42, front + 1.25), V(-w / 2 - 0.35, py - 0.42, front + 1.25), roofTin.map((c) => c * 0.92), rust + 0.15, V(0, 1, 0.3).normalize());
      const posts = Math.round(w / 1.7);
      for (let i = 0; i <= posts; i++) {
        const px = -w / 2 - 0.1 + ((w + 0.2) * i) / posts;
        s.tube([V(px, 0.1, front + 1.1), V(px, py - 0.4, front + 1.1)], 0.05, 0.045, [0.2, 0.15, 0.09], 7);
      }
    }
    // turn the finished house a little and put it in its place
    const c = Math.cos(turn);
    const q = Math.sin(turn);
    for (let i = start; i < s.pos.length; i += 3) {
      const [px, , pz] = s.pos.slice(i, i + 3);
      s.pos[i] = px * c + pz * q + x;
      s.pos[i + 2] = -px * q + pz * c + z;
      const [nx, , nz] = s.nor.slice(i, i + 3);
      s.nor[i] = nx * c + nz * q;
      s.nor[i + 2] = -nx * q + nz * c;
    }
  }
  const straws = (n, at, length, down) => {
    for (let i = 0; i < n; i++) {
      const [p, out] = at(rnd(), rnd());
      s.ribbon(curve(p, out.clone().add(V(R(-0.25, 0.25), down, R(-0.25, 0.25))), R(0.6, 1.2) * length, 0.3, 3), 0.018, vary(mix([0.3, 0.23, 0.12], [0.6, 0.48, 0.27], rnd()), 0.15), 0.2, 0.3);
    }
  };
  function thatchedKitchen(x, z) {
    plinth(x - 1.7, x + 1.7, z - 1.2, z + 1.2, 0.35);
    // jute-stick walls
    for (let i = 0; i < 150; i++) {
      const px = x - 1.4 + (2.8 * i) / 150;
      if (Math.abs(px - x - 0.5) < 0.35) continue;
      s.tube([V(px, 0.35, z + 0.9), V(px + R(-0.02, 0.02), 1.85, z + 0.9)], 0.011, 0.01, vary([0.5, 0.42, 0.3], 0.25), 4);
    }
    box(x - 1.4, x + 1.4, 0.35, 1.85, z - 0.9, z + 0.8, [0.05, 0.04, 0.03]);
    for (const h of [0.75, 1.35]) s.tube([V(x - 1.45, h, z + 0.93), V(x + 1.45, h, z + 0.93)], 0.022, 0.022, [0.33, 0.27, 0.15], 6);
    for (const side of [1, -1]) face(V(x - 2, 2.9, z), V(x + 2, 2.9, z), V(x + 2.1, 1.62, z + side * 1.65), V(x - 2.1, 1.62, z + side * 1.65), [0.25, 0.19, 0.1], V(0, 0.8, side * 0.6));
    straws(7500, (u, v) => [V(x - 2.05 + 4.1 * u, 2.95 - v * 1.3, z + 0.02 + v * 1.68), V(0, 0.1, 0.8)], 0.42, -0.5);
  }
  function washing(x0, x1, z, h) {
    for (const x of [x0, x1]) s.tube([V(x, 0, z), V(x + 0.04, h + 0.15, z)], 0.03, 0.025, [0.33, 0.27, 0.15], 6);
    const rope = (t) => V(x0 + (x1 - x0) * t, h - Math.sin(t * Math.PI) * 0.16, z);
    s.ribbon(Array.from({ length: 13 }, (_, i) => rope(i / 12)), 0.015, [0.3, 0.27, 0.2], 0, 0);
    const cloth = (t0, t1, drop, colour, border) => {
      const n = 22;
      for (let i = 0; i < n; i++)
        for (let j = 0; j < 8; j++) {
          const at = (a, b) => rope(t0 + ((t1 - t0) * a) / n).add(V(0, (-b / 8) * drop, Math.sin(a * 1.1) * 0.05 * (b / 8) + (b / 8) * 0.05));
          s.quad(at(i, j), at(i + 1, j), at(i + 1, j + 1), at(i, j + 1), (j === 7 && border) || vary(colour, 0.05), 0.7);
        }
    };
    cloth(0.06, 0.42, 1.12, [0.5, 0.05, 0.05], [0.6, 0.42, 0.08]);
    cloth(0.48, 0.63, 0.8, [0.65, 0.63, 0.58]);
    cloth(0.67, 0.93, 1.05, [0.06, 0.24, 0.24], [0.5, 0.45, 0.3]);
  }
  function crown(x, z, y, r, tone, trunk) {
    s.tube(curve(V(x, 0, z), V(0.05, 1, 0), y, -0.05, 6), trunk, trunk * 0.7, () => vary([0.17, 0.13, 0.095], 0.2), 8);
    for (let b = 0; b < 46; b++) {
      const d = V(R(-1, 1), R(-0.62, 1), R(-1, 1)).normalize().multiplyScalar(R(0.35, 0.95));
      const e = V(x + d.x * r, y + r * 0.35 + d.y * r * 0.95, z + d.z * r * 0.8);
      const size = r * R(0.24, 0.36);
      for (let i = 0; i < 620; i++) {
        const q = V(R(-1, 1), R(-0.8, 1), R(-1, 1));
        if (q.lengthSq() > 1) continue;
        const c = vary(mix(tone.map((v) => v * 0.55), tone.map((v) => v * 1.6), Math.pow(rnd(), 1.8)), 0.2);
        s.leaf(e.clone().addScaledVector(q, size), V(q.x + R(-0.7, 0.7), q.y + R(-0.9, 0.3), q.z + R(-0.7, 0.7)), R(0.14, 0.26), R(0.07, 0.11), c, { droop: 0.2, through: 0.35 });
      }
    }
  }
  // behind the houses
  crown(-8.6, -5, 3.5, 3.3, [0.13, 0.22, 0.05], 0.24);
  crown(-2.4, -6, 5.1, 3.9, [0.1, 0.185, 0.045], 0.3);
  crown(5.4, -6.4, 3.9, 3.4, [0.15, 0.24, 0.055], 0.22);
  crown(10, -5.4, 2.4, 2.6, [0.12, 0.215, 0.05], 0.18);
  house({ x: -4.1, z: -1.4, w: 6.8, depth: 3.6, wall: 2.15, eave: 0.35, ridge: 3.75, wallTin: [0.17, 0.3, 0.31], roofTin: [0.3, 0.315, 0.315], rust: 0.45, turn: 0.2 });
  house({ x: 4.3, z: -2.4, w: 5.2, depth: 3.2, wall: 2, eave: 0.35, ridge: 3.45, wallTin: [0.4, 0.41, 0.39], roofTin: [0.27, 0.27, 0.27], rust: 0.85, turn: -0.32, base: 0.55 });
  thatchedKitchen(9, 0.4);
  washing(0.2, 3.6, 2.4, 1.75);
  // bamboo fence on the left
  for (let i = 0; i < 46; i++) {
    const x = -12.4 + i * 0.105;
    s.tube([V(x, 0, 0.3), V(x + R(-0.03, 0.03), R(1.05, 1.3), 0.3)], 0.022, 0.02, vary([0.36, 0.29, 0.16], 0.25), 5);
  }
  for (const y of [0.4, 0.9]) s.tube([V(-12.5, y, 0.34), V(-7.6, y, 0.34)], 0.02, 0.02, [0.34, 0.27, 0.14], 5);
  // trodden yard, so that nothing seems to float
  for (let i = 0; i < 700; i++) {
    const x = R(-12.8, 12.8);
    s.ribbon(curve(V(x, 0, R(2.5, 4.5)), V(R(-0.6, 0.6), 1, 0), R(0.1, 0.34), 1.5, 4), 0.02, vary([0.25, 0.31, 0.1], 0.25), 0.4, 0.6);
  }
  return sheet(1024, 512, 1024, [picture(s, 26, 13, 1024, { cellHeight: 512 })]);
}
