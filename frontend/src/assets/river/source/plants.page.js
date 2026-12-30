/* The plants, the egrets and the straw stack; sizes in metres. Every plant is built from thousands of real leaves. */
export function makePlants({ THREE, Shape, V, R, rnd, reseed, mix, vary, curve, picture, sheet }) {
  function bamboo() {
    const s = new Shape();
    for (let i = 0; i < 58; i++) {
      const a = R(0, 6.28);
      const lean = Math.pow(rnd(), 0.8) * 0.42;
      const h = R(6.6, 10.6) * (1 - lean * 0.25);
      const base = V(Math.cos(a) * R(0, 1), 0, Math.sin(a) * R(0, 1));
      const stem = curve(base, V(Math.cos(a) * lean, 1, Math.sin(a) * lean), h * 1.08, 0.55 + lean * 1.1, 16);
      const green = vary(rnd() < 0.3 ? [0.33, 0.33, 0.12] : [0.17, 0.27, 0.09], 0.2);
      s.tube(stem, 0.05, 0.012, green, 5);
      for (let j = 3; j < stem.length; j++) {
        const many = j < 6 ? 2 : 5;
        for (let b = 0; b < many; b++) {
          const at = stem[j].clone().lerp(stem[j - 1], rnd());
          const twig = curve(at, V(R(-1, 1), R(-0.1, 0.8), R(-1, 1)), R(0.5, 1.3) * (j > 13 ? 0.6 : 1), 0.9, 5);
          s.ribbon(twig, 0.012, green, 0.1);
          for (let l = 0; l < 13; l++) {
            const p = twig[1 + Math.floor(rnd() * 5)].clone();
            const c = vary(mix([0.13, 0.25, 0.05], [0.33, 0.42, 0.11], Math.pow(rnd(), 1.6)), 0.2);
            s.leaf(p, V(R(-1, 1), R(-0.9, 0.35), R(-1, 1)), R(0.2, 0.36), R(0.03, 0.05), c, { droop: 0.3 });
          }
        }
      }
    }
    return s;
  }
  function bananas() {
    const s = new Shape();
    const stems = [[-1.35, 0.3, 2.3], [0.1, -0.3, 3], [1.25, 0.35, 2.5], [0.65, 0.9, 1.5], [-0.5, 0.9, 1.2], [2, -0.4, 1.7]];
    for (const [x, z, h] of stems) {
      const top = V(x + R(-0.2, 0.2), h, z);
      s.tube(curve(V(x, 0, z), top.clone().sub(V(x, 0, z)), h, 0, 12), 0.115, 0.065, (t, k) => vary(mix([0.25, 0.2, 0.1], [0.3, 0.38, 0.14], t), k % 2 ? 0.25 : 0.1), 9);
      const leaves = 10;
      for (let i = 0; i < leaves; i++) {
        const a = i * 2.4 + R(-0.3, 0.3);
        const old = i / leaves;
        const L = R(1.9, 2.5) * (0.6 + h * 0.15);
        const rib = curve(top, V(Math.cos(a), 2.6 - old * 2.5, Math.sin(a)), L, 1.5 + old * 1.2, 34);
        const dry = old > 0.9 && rnd() < 0.6;
        const base = dry ? [0.32, 0.22, 0.1] : vary(mix([0.24, 0.38, 0.08], [0.1, 0.23, 0.05], old), 0.1);
        s.ribbon(rib, 0.05, mix(base, [0.6, 0.65, 0.3], 0.5), 0.2);
        for (const side of [-1, 1]) {
          let hang = R(0.1, 0.4);
          for (let k = 3; k < rib.length - 1; k++) {
            const t = k / (rib.length - 1);
            const w = 0.36 * Math.pow(Math.sin(Math.PI * Math.min(1, t * 1.02)), 0.55) * (0.6 + h * 0.15);
            const along = rib[k + 1].clone().sub(rib[k]);
            const out = along.clone().normalize().cross(V(0, 1, 0)).normalize().multiplyScalar(side);
            if (rnd() < 0.24) hang = R(0.05, 0.9) * (0.4 + old);
            const edge = out.clone().multiplyScalar(Math.cos(hang)).add(V(0, 0.12 - Math.sin(hang), 0)).addScaledVector(along.clone().normalize(), 0.3).multiplyScalar(w);
            const c = vary(base, 0.045);
            s.quad(rib[k], rib[k + 1], rib[k + 1].clone().add(edge), rib[k].clone().add(edge), c, 0.65);
          }
        }
      }
    }
    return s;
  }
  function broadleaf() {
    const s = new Shape();
    const bark = () => vary([0.17, 0.13, 0.095], 0.25);
    const ends = [];
    const grow = (from, dir, len, r, level) => {
      const line = curve(from, dir, len, -0.1, 5);
      s.tube(line, r, r * 0.62, bark, 7);
      const end = line[line.length - 1];
      if (level >= 3) return ends.push(end);
      if (level >= 2) ends.push(line[3], line[2]);
      const n = level === 0 ? 6 : 4;
      for (let i = 0; i < n; i++) {
        const a = (i / n) * 6.28 + R(-0.5, 0.5);
        const spread = level === 0 ? R(0.25, 1.25) : R(0.45, 1.1);
        grow(end, dir.clone().normalize().add(V(Math.cos(a) * spread, R(-0.1, 0.45), Math.sin(a) * spread)), len * R(0.58, 1.04), r * 0.58, level + 1);
      }
    };
    grow(V(0, 0, 0), V(0.08, 1, 0), 1.7, 0.27, 0);
    for (const e of ends) {
      const size = R(0.7, 1.15);
      for (let i = 0; i < 230; i++) {
        const d = V(R(-1, 1), R(-0.75, 1), R(-1, 1));
        if (d.lengthSq() > 1) continue;
        const p = e.clone().addScaledVector(d, size);
        const c = vary(mix([0.075, 0.15, 0.035], [0.25, 0.34, 0.08], Math.pow(rnd(), 1.9) * (0.6 + 0.4 * d.y)), 0.2);
        s.leaf(p, V(d.x + R(-0.7, 0.7), d.y + R(-0.9, 0.3), d.z + R(-0.7, 0.7)), R(0.14, 0.25), R(0.06, 0.1), c, { droop: 0.25, through: 0.35 });
      }
    }
    return s;
  }
  function palms() {
    const s = new Shape();
    const palm = (x, z, h, lean, frond, count, thick) => {
      const trunk = curve(V(x, 0, z), V(lean, 1, 0), h, -0.12, 18);
      s.tube(trunk, thick, thick * 0.66, (t) => vary(Math.round(t * 70) % 2 ? [0.27, 0.24, 0.2] : [0.36, 0.33, 0.28], 0.1), 8);
      const top = trunk[trunk.length - 1];
      for (let i = 0; i < count; i++) {
        const a = i * 2.4 + R(-0.2, 0.2);
        const old = i / count;
        const rib = curve(top, V(Math.cos(a), 1.7 - old * 2.4, Math.sin(a)), frond * R(0.85, 1.05), 1.7 + old * 0.5, 30);
        const base = old > 0.9 ? [0.33, 0.24, 0.11] : mix([0.27, 0.38, 0.09], [0.1, 0.2, 0.05], old);
        s.ribbon(rib, 0.05, mix(base, [0.5, 0.5, 0.25], 0.4), 0.1);
        for (let k = 3; k < rib.length; k++)
          for (const side of [-1, 1])
            for (let q = 0; q < 2; q++) {
              const t = k / rib.length;
              const along = rib[k].clone().sub(rib[k - 1]).normalize();
              const out = along.clone().cross(V(0, 1, 0)).normalize().multiplyScalar(side);
              const L = frond * 0.27 * Math.sin(Math.PI * Math.min(0.97, 0.16 + t * 0.84));
              s.leaf(rib[k].clone().lerp(rib[k - 1], q / 2), out.addScaledVector(along, 0.7).add(V(0, R(-0.35, 0.1), 0)), L * 1.15, 0.034, vary(base, 0.18), { droop: 0.75 + old * 0.35, side: V(0, 1, 0), through: 0.4 });
            }
      }
      for (let i = 0; i < 7; i++) s.ball(top.clone().add(V(R(-0.25, 0.25), R(-0.4, -0.1), R(-0.25, 0.25))), 0.12, 0.14, 0.12, vary([0.3, 0.33, 0.1], 0.3), 7);
    };
    palm(0.4, 0, 8.4, -0.1, 3.3, 24, 0.13); // coconut
    palm(-1.5, 0.5, 7.2, -0.05, 1.8, 11, 0.055); // betel nut
    palm(1.9, -0.4, 6.2, 0.05, 1.7, 11, 0.05);
    palm(-0.6, -0.5, 5.2, -0.02, 1.6, 10, 0.05);
    return s;
  }
  function kash(n, plumes) {
    reseed(100 + n);
    const s = new Shape();
    const blades = [];
    for (let i = 0; i < 230; i++) {
      const a = R(0, 6.28);
      const lean = R(0.05, 0.62);
      const base = V(Math.cos(a) * R(0, 0.42), 0, Math.sin(a) * R(0, 0.3));
      const L = R(1, 1.95);
      blades.push([curve(base, V(Math.cos(a) * lean, 1, Math.sin(a) * lean), L, R(0.5, 2.2), 12), vary(mix([0.13, 0.22, 0.05], [0.42, 0.42, 0.17], Math.pow(rnd(), 1.5)), 0.18), R(0.012, 0.02)]);
    }
    for (const [line, c, w] of blades) s.ribbon(line, w, (t) => mix(mix([0.2, 0.17, 0.08], c, Math.min(1, t * 5)), [0.45, 0.36, 0.17], Math.max(0, t - 0.75) * 2), 0.45, 0.7);
    const stalks = Array.from({ length: 27 }, () => [R(0, 6.28), R(0.03, 0.4), R(1.5, 2.3), R(0.42, 0.62), R(0, 1)]);
    if (plumes)
      for (const [a, lean, h, len, tone] of stalks) {
        const stem = curve(V(Math.cos(a) * 0.2, 0, Math.sin(a) * 0.2), V(Math.cos(a) * lean, 1, Math.sin(a) * lean), h, 0.35, 12);
        s.ribbon(stem, 0.013, [0.42, 0.4, 0.2], 0.2, 0);
        const plume = curve(stem[stem.length - 1], stem[12].clone().sub(stem[11]).add(V(0.13 + lean * Math.cos(a) * 0.3, 0, 0).multiplyScalar(0.3)), len, 1.3, 16);
        const white = mix([0.86, 0.83, 0.77], [0.74, 0.66, 0.58], tone);
        s.ribbon(plume, 0.012, white, 0.4);
        for (let k = 0; k < 620; k++) {
          const t = rnd();
          const f = t * 15.99;
          const p = plume[Math.floor(f)].clone().lerp(plume[Math.floor(f) + 1], f % 1);
          const along = plume[Math.floor(f) + 1].clone().sub(plume[Math.floor(f)]).normalize();
          const reach = 0.03 + 0.05 * Math.sin(Math.PI * Math.pow(t, 0.75));
          const out = V(R(-1, 1), R(-1, 1), R(-1, 1)).normalize().multiplyScalar(0.36).addScaledVector(along, 1).normalize();
          const hair = curve(p, out, reach * R(0.7, 1.5), 0.7, 3);
          s.ribbon(hair, 0.006, vary(white, 0.08), 0.75, 0.5);
        }
      }
    return s;
  }
  function hyacinth(n) {
    reseed(200 + n);
    const s = new Shape();
    for (let i = 0; i < 95; i++) {
      const x = R(-0.62, 0.62);
      const z = R(-0.3, 0.3);
      const base = V(x, 0, z);
      const h = R(0.1, 0.3) * (1 - Math.abs(x) * 0.5);
      const stem = curve(base, V(R(-0.6, 0.6), 1.4, R(-0.6, 0.6)), h, 0.3, 5);
      s.tube(stem, 0.017, 0.007, vary([0.25, 0.38, 0.1], 0.2), 6);
      const face = V(R(-0.8, 0.8), R(0.35, 1), R(0.1, 1)).normalize();
      const u = face.clone().cross(V(0, 1, 0.01)).normalize();
      const w = u.clone().cross(face);
      const r = R(0.045, 0.085);
      const c = vary(rnd() < 0.08 ? [0.4, 0.3, 0.1] : mix([0.1, 0.26, 0.05], [0.28, 0.46, 0.1], rnd()), 0.15);
      const mid = stem[5];
      for (let k = 0; k < 14; k++) {
        const p = (q) => mid.clone().addScaledVector(u, Math.cos((q / 14) * 6.283) * r).addScaledVector(w, Math.sin((q / 14) * 6.283) * r * 0.9).addScaledVector(face, 0.22 * r);
        s.tri(mid, p(k), p(k + 1), c, 0.4);
      }
    }
    for (let i = 0; i < (n ? 5 : 2); i++) {
      const x = R(-0.45, 0.45);
      const stem = curve(V(x, 0, R(-0.1, 0.2)), V(R(-0.15, 0.15), 1, 0), R(0.3, 0.42), 0.05, 5);
      s.tube(stem, 0.007, 0.005, [0.25, 0.36, 0.12], 5);
      for (let k = 0; k < 46; k++) s.leaf(stem[5].clone().add(V(R(-0.035, 0.035), R(-0.12, 0.03), R(-0.03, 0.03))), V(R(-1, 1), R(-0.2, 0.8), R(-0.5, 1)), R(0.03, 0.05), 0.03, vary([0.5, 0.4, 0.72], 0.14), { through: 0.6, droop: 0.05 });
    }
    return s;
  }
  function grass() {
    reseed(300);
    const s = new Shape();
    for (let i = 0; i < 330; i++) {
      const x = R(-0.52, 0.52);
      const a = R(0, 6.28);
      const line = curve(V(x, 0, R(-0.2, 0.2)), V(Math.cos(a) * 0.5 + x * 0.5, 1.2, Math.sin(a) * 0.5), R(0.13, 0.46) * (1.1 - Math.abs(x)), R(0.4, 2), 7);
      const c = vary(mix([0.15, 0.25, 0.06], [0.4, 0.42, 0.16], Math.pow(rnd(), 1.4)), 0.15);
      s.ribbon(line, R(0.007, 0.012), (t) => mix([0.16, 0.13, 0.07], c, Math.min(1, t * 3)), 0.4, 0.7);
    }
    return s;
  }
  function shrub() {
    reseed(320);
    const s = new Shape();
    for (let i = 0; i < 34; i++) {
      const a = R(0, 6.28);
      const x = R(-1, 1);
      const twig = curve(V(x, 0, R(-0.4, 0.4)), V(Math.cos(a) * 0.7, 1.2, Math.sin(a) * 0.7), R(0.6, 1.5) * (1.1 - Math.abs(x) * 0.4), 0.5, 8);
      s.tube(twig, 0.014, 0.005, [0.2, 0.17, 0.09], 5);
      for (let k = 0; k < 115; k++) {
        const p = twig[2 + Math.floor(rnd() * 7)].clone().add(V(R(-0.2, 0.2), R(-0.15, 0.2), R(-0.2, 0.2)));
        s.leaf(p, V(R(-1, 1), R(-0.4, 0.7), R(-1, 1)), R(0.09, 0.19), R(0.05, 0.09), vary(mix([0.09, 0.19, 0.04], [0.29, 0.4, 0.1], Math.pow(rnd(), 1.6)), 0.18), { droop: 0.2 });
      }
    }
    return s;
  }
  function egret(feeding) {
    reseed(400);
    const s = new Shape();
    const white = [0.88, 0.88, 0.85];
    const tilt = feeding ? 0.3 : 0.55;
    // body, wing cover and tail
    const along = (t) => V(Math.cos(tilt) * t, 0.47 + Math.sin(tilt) * t, 0);
    for (let i = 0; i < 12; i++) {
      const t = i / 11;
      s.ball(along(-0.2 + t * 0.36), 0.05, 0.03 + 0.062 * Math.sin(Math.PI * Math.min(0.96, 0.12 + t * 0.8)), 0.06 * Math.sin(Math.PI * (0.1 + t * 0.8)) + 0.012, white, 10);
    }
    for (let i = 0; i < 90; i++) s.leaf(along(R(-0.16, 0.08)).add(V(0, R(-0.02, 0.05), R(0.02, 0.06))), V(-Math.cos(tilt), -Math.sin(tilt) - 0.1, R(0, 0.1)), R(0.1, 0.17), 0.03, vary(white, 0.05), { through: 0.3, side: V(0, 1, 0.4) });
    const neck = feeding
      ? [V(0.15, 0.53, 0), V(0.21, 0.6, 0), V(0.27, 0.59, 0), V(0.3, 0.5, 0), V(0.31, 0.38, 0), V(0.35, 0.29, 0)]
      : [V(0.13, 0.58, 0), V(0.18, 0.63, 0), V(0.16, 0.7, 0), V(0.12, 0.76, 0), V(0.12, 0.83, 0), V(0.17, 0.875, 0)];
    const smooth = new THREE.CatmullRomCurve3(neck).getPoints(24);
    s.tube(smooth, 0.031, 0.017, white, 10);
    const head = neck[5];
    s.ball(head, 0.032, 0.022, 0.02, white, 10);
    const bill = feeding ? V(0.4, -0.9, 0) : V(1, -0.12, 0);
    s.tube(curve(head.clone().addScaledVector(bill.clone().normalize(), 0.02), bill, 0.11, 0, 3), 0.009, 0.002, [0.75, 0.5, 0.08], 7);
    for (const [x, k] of [[0.0, 0.03], [0.045, -0.035]]) {
      s.tube([V(x - 0.01, 0.45, k), V(x - 0.035, 0.24, k), V(x, 0, k)], 0.007, 0.006, [0.05, 0.05, 0.045], 6);
      s.tube([V(x, 0.005, k), V(x + 0.07, 0.002, k)], 0.005, 0.003, [0.05, 0.05, 0.045], 5);
    }
    return s;
  }
  function straw() {
    reseed(500);
    const s = new Shape();
    const r = (t) => (t < 0.5 ? 1.05 + 0.4 * Math.sin((t / 0.5) * 1.57) : 1.45 * Math.pow(Math.cos(((t - 0.5) / 0.5) * 1.5), 0.75));
    for (let i = 0; i < 26; i++) s.ball(V(0, (i / 26) * 3.1, 0), r(i / 26) * 0.95, 0.2, r(i / 26) * 0.95, [0.3, 0.23, 0.11], 18);
    for (let i = 0; i < 15000; i++) {
      const t = rnd();
      const a = R(0, 6.28);
      const p = V(Math.cos(a) * r(t), t * 3.15, Math.sin(a) * r(t));
      const line = curve(p, V(Math.cos(a) * 0.3 + R(-0.5, 0.5), R(-1.2, -0.2), Math.sin(a) * 0.3 + R(-0.4, 0.4)), R(0.15, 0.4), 0.3, 3);
      s.ribbon(line, 0.012, vary(mix([0.4, 0.3, 0.13], [0.68, 0.55, 0.27], rnd()), 0.15), 0.3, 0.3);
    }
    s.tube([V(0, 2.6, 0), V(0.03, 3.65, 0)], 0.035, 0.03, [0.3, 0.24, 0.13], 7);
    return s;
  }

  const from = (n, make) => {
    reseed(n);
    return make();
  };
  return {
    trees: sheet(1024, 1024, 512, [
      picture(from(1, bamboo), 11, 11, 512),
      picture(from(9, broadleaf), 11, 11, 512, { gain: 1.15 }),
      picture(from(3, palms), 11, 11, 512),
      picture(from(4, bananas), 5.6, 5.6, 512),
    ]),
    kash: sheet(1024, 1024, 512, [
      picture(kash(0, false), 2.9, 2.9, 512),
      picture(kash(0, true), 2.9, 2.9, 512),
      picture(kash(1, false), 2.9, 2.9, 512),
      picture(kash(1, true), 2.9, 2.9, 512),
    ]),
    small: sheet(1024, 512, 256, [
      picture(hyacinth(0), 1.4, 1.4, 256),
      picture(hyacinth(1), 1.4, 1.4, 256),
      picture(grass(), 1.3, 1.3, 256),
      picture(shrub(), 2.8, 2.8, 256),
      picture(egret(false), 1, 1, 256),
      picture(egret(true), 1, 1, 256),
      picture(straw(), 3.8, 3.8, 256),
    ]),
  };
}
