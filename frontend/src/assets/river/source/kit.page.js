/*
 * The workshop for the ready-made pictures of the opening scene: builds shapes from many small coloured faces and
 * photographs them under a cloudy sky (light from 70 directions, each with its own shadows). Runs in a browser page.
 */
export function makeKit(THREE) {
  let seed = 1;
  const reseed = (n) => (seed = n * 7919 + 13);
  const rnd = () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
  const R = (a, b) => a + (b - a) * rnd();
  const V = (x, y, z) => new THREE.Vector3(x, y, z);
  const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);
  const vary = (c, k) => {
    const f = 1 + R(-k, k);
    return [c[0] * f * (1 + R(-k, k) * 0.35), c[1] * f, c[2] * f * (1 + R(-k, k) * 0.35)];
  };

  class Shape {
    pos = [];
    nor = [];
    col = []; // rgb + how much light passes through
    tri(a, b, c, colour, through = 0, n = null) {
      const normal = n || new THREE.Vector3().crossVectors(b.clone().sub(a), c.clone().sub(a)).normalize();
      for (const p of [a, b, c]) {
        this.pos.push(p.x, p.y, p.z);
        this.nor.push(normal.x, normal.y, normal.z);
        this.col.push(...colour, through);
      }
    }
    quad(a, b, c, d, colour, through, n) {
      this.tri(a, b, c, colour, through, n);
      this.tri(a, c, d, colour, through, n);
    }
    /** A leaf: a folded diamond from `at`, pointing along `dir`, bending down by `droop`. */
    leaf(at, dir, length, width, colour, { through = 0.5, droop = 0.2, side = null, widest = 0.4 } = {}) {
      const d = dir.clone().normalize();
      const s = (side || V(R(-1, 1), R(-0.3, 0.3), R(-1, 1))).clone().cross(d).normalize().multiplyScalar(width / 2);
      const mid = at.clone().addScaledVector(d, length * widest);
      const tip = at.clone().addScaledVector(d, length).add(V(0, -droop * length, 0));
      const sag = V(0, -width * 0.12, 0);
      const l = mid.clone().add(s).add(sag);
      const r = mid.clone().sub(s).add(sag);
      this.tri(at, l, tip, colour, through);
      this.tri(at, tip, r, colour, through);
    }
    /** A thin ribbon through points, always `width` wide across the view and rounded in its shading. */
    ribbon(points, width, colour, through = 0.3, taper = 1) {
      for (let i = 0; i < points.length - 1; i++) {
        const a = points[i];
        const b = points[i + 1];
        const w = (k) => (width / 2) * (taper ? Math.pow(1 - (k / (points.length - 1)) * 0.92, taper) : 1);
        const t = b.clone().sub(a);
        const s = V(-t.y, t.x, 0).normalize();
        const s1 = s.clone().multiplyScalar(w(i));
        const s2 = s.clone().multiplyScalar(w(i + 1));
        const c = typeof colour === 'function' ? colour(i / (points.length - 1)) : colour;
        const n = V(s.x * R(-0.7, 0.7), 0.35, 1).normalize();
        this.quad(a.clone().add(s1), a.clone().sub(s1), b.clone().sub(s2), b.clone().add(s2), c, through, n);
      }
    }
    tube(points, r0, r1, colour, sides = 8) {
      const rings = points.map((p, i) => {
        const t = points[Math.min(i + 1, points.length - 1)].clone().sub(points[Math.max(i - 1, 0)]).normalize();
        const u = V(0, 0, 1).cross(t).normalize();
        if (u.lengthSq() < 0.1) u.set(1, 0, 0);
        const w = t.clone().cross(u);
        const r = r0 + ((r1 - r0) * i) / (points.length - 1);
        return Array.from({ length: sides + 1 }, (_, k) => {
          const a = (k / sides) * Math.PI * 2;
          const n = u.clone().multiplyScalar(Math.cos(a)).addScaledVector(w, Math.sin(a));
          return { p: p.clone().addScaledVector(n, r), n };
        });
      });
      for (let i = 0; i < rings.length - 1; i++)
        for (let k = 0; k < sides; k++) {
          const c = typeof colour === 'function' ? colour(i / (rings.length - 1), k) : colour;
          this.quad(rings[i][k].p, rings[i + 1][k].p, rings[i + 1][k + 1].p, rings[i][k + 1].p, c, 0, rings[i][k].n);
        }
    }
    ball(centre, rx, ry, rz, colour, detail = 14) {
      const at = (i, j) => {
        const a = (i / detail) * Math.PI;
        const b = (j / detail) * Math.PI * 2;
        const n = V(Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b));
        return { p: centre.clone().add(V(n.x * rx, n.y * ry, n.z * rz)), n: V(n.x / rx, n.y / ry, n.z / rz).normalize() };
      };
      for (let i = 0; i < detail; i++)
        for (let j = 0; j < detail; j++) {
          const a = at(i, j);
          this.quad(a.p, at(i, j + 1).p, at(i + 1, j + 1).p, at(i + 1, j).p, colour, 0.15, a.n);
        }
    }
    geometry() {
      const g = new THREE.BufferGeometry();
      g.setAttribute('position', new THREE.Float32BufferAttribute(this.pos, 3));
      g.setAttribute('normal', new THREE.Float32BufferAttribute(this.nor, 3));
      g.setAttribute('tint', new THREE.Float32BufferAttribute(this.col, 4));
      return g;
    }
  }
  const curve = (from, dir, length, bend, n) => {
    const out = [from.clone()];
    const d = dir.clone().normalize();
    const p = from.clone();
    for (let i = 0; i < n; i++) {
      d.add(V(0, (-bend * (i + 1)) / (n * n) * 2, 0)).normalize();
      p.addScaledVector(d, length / n);
      out.push(p.clone());
    }
    return out;
  };

  const SIZE = 2048;
  const renderer = new THREE.WebGLRenderer({ antialias: false, preserveDrawingBuffer: true });
  const shadowRT = new THREE.WebGLRenderTarget(1536, 1536, { type: THREE.FloatType, minFilter: THREE.NearestFilter, magFilter: THREE.NearestFilter });
  const pictureRT = new THREE.WebGLRenderTarget(SIZE, SIZE, { type: THREE.HalfFloatType });
  const dirs = [];
  for (let i = 0; i < 70; i++) {
    const y = 0.06 + 0.94 * ((i + 0.5) / 70);
    const a = i * 2.39996;
    const r = Math.sqrt(1 - y * y);
    dirs.push(V(r * Math.cos(a), y, r * Math.sin(a)));
  }
  // The brightest part of the cloudy sky lies ahead and to the left, as in the scene
  const key = V(-0.45, 0.75, -0.35).normalize();
  const weights = dirs.map((d) => 0.55 + 2.2 * Math.pow(Math.max(0, d.dot(key)), 3) + (d.z > 0 ? 0.35 : 0));
  const total = weights.reduce((a, b) => a + b, 0);

  const depthMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'varying float z;void main(){vec4 p=projectionMatrix*modelViewMatrix*vec4(position,1.);z=p.z*.5+.5;gl_Position=p;}',
    fragmentShader: 'varying float z;void main(){gl_FragColor=vec4(z,0.,0.,1.);}',
  });
  const solidMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    vertexShader: 'void main(){gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: 'void main(){gl_FragColor=vec4(0.,0.,0.,1.);}',
  });
  const lightMat = new THREE.ShaderMaterial({
    side: THREE.DoubleSide,
    blending: THREE.CustomBlending,
    blendEquation: THREE.AddEquation,
    blendSrc: THREE.OneFactor,
    blendDst: THREE.OneFactor,
    blendSrcAlpha: THREE.ZeroFactor,
    blendDstAlpha: THREE.OneFactor,
    transparent: true,
    depthFunc: THREE.LessEqualDepth,
    depthWrite: false,
    uniforms: { map: { value: shadowRT.texture }, toLight: { value: new THREE.Matrix4() }, dir: { value: V(0, 1, 0) }, power: { value: 1 } },
    vertexShader:
      'attribute vec4 tint;varying vec4 t;varying vec3 n;varying vec4 s;uniform mat4 toLight;void main(){t=tint;n=normal;s=toLight*vec4(position,1.);gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader: `varying vec4 t;varying vec3 n;varying vec4 s;uniform sampler2D map;uniform vec3 dir;uniform float power;
      void main(){
        vec3 N=normalize(n);float side=N.z<0.?-1.:1.;float d=dot(N*side,dir);
        float direct=max(d,0.),through=max(-d,0.)*t.a;
        vec3 q=s.xyz*.5+.5;float lit=0.;
        for(int i=-1;i<=1;i++)for(int j=-1;j<=1;j++)lit+=step(q.z-.0035,texture2D(map,q.xy+vec2(i,j)/1536.).r);
        lit/=9.;
        vec3 c=t.rgb*direct+t.rgb*vec3(1.25,1.2,.6)*through;
        gl_FragColor=vec4(c*power*lit,0.);
      }`,
  });
  const scene = new THREE.Scene();

  /** A shape, `w` × `h` metres, as a picture `cell` pixels wide (and high, unless `cellHeight` is given). */
  function picture(shape, w, h, cell, { gain = 1, cellHeight = cell } = {}) {
    const g = shape.geometry();
    const mesh = new THREE.Mesh(g, depthMat);
    mesh.frustumCulled = false;
    scene.add(mesh);
    const cam = new THREE.OrthographicCamera(-w / 2, w / 2, h, 0, -40, 40);
    cam.rotation.x = -0.05;
    cam.updateMatrixWorld();
    const reach = Math.max(w, h) * 0.75;
    const light = new THREE.OrthographicCamera(-reach, reach, reach, -reach, -reach * 2, reach * 2);
    renderer.autoClear = false;
    renderer.setRenderTarget(pictureRT);
    renderer.setClearColor(0x000000, 0);
    renderer.clear();
    mesh.material = solidMat;
    renderer.render(scene, cam);
    dirs.forEach((d, i) => {
      light.position.copy(d).add(V(0, h / 2, 0));
      light.up.set(Math.abs(d.y) > 0.98 ? 1 : 0, Math.abs(d.y) > 0.98 ? 0 : 1, 0);
      light.lookAt(0, h / 2, 0);
      light.updateMatrixWorld();
      light.updateProjectionMatrix();
      renderer.setRenderTarget(shadowRT);
      renderer.setClearColor(0xffffff, 1);
      renderer.clear();
      mesh.material = depthMat;
      renderer.render(scene, light);
      renderer.setRenderTarget(pictureRT);
      mesh.material = lightMat;
      lightMat.uniforms.toLight.value.multiplyMatrices(light.projectionMatrix, light.matrixWorldInverse);
      lightMat.uniforms.dir.value.copy(d);
      lightMat.uniforms.power.value = (weights[i] / total) * 3.1 * gain;
      renderer.render(scene, cam);
    });
    const raw = new Uint16Array(SIZE * SIZE * 4);
    renderer.readRenderTargetPixels(pictureRT, 0, 0, SIZE, SIZE, raw);
    const big = document.createElement('canvas');
    big.width = big.height = SIZE;
    const image = new ImageData(SIZE, SIZE);
    const srgb = (v) => 255 * (v <= 0.0031308 ? v * 12.92 : 1.055 * Math.pow(Math.min(1, v), 1 / 2.4) - 0.055);
    for (let y = 0; y < SIZE; y++)
      for (let x = 0; x < SIZE; x++) {
        const from = ((SIZE - 1 - y) * SIZE + x) * 4;
        const to = (y * SIZE + x) * 4;
        for (let k = 0; k < 3; k++) image.data[to + k] = srgb(THREE.DataUtils.fromHalfFloat(raw[from + k]));
        image.data[to + 3] = raw[from + 3] ? 255 : 0;
      }
    big.getContext('2d').putImageData(image, 0, 0);
    scene.remove(mesh);
    g.dispose();
    let from = big;
    while (from.width > cell || from.height > cellHeight) {
      const to = document.createElement('canvas');
      to.width = Math.max(cell, from.width / 2);
      to.height = Math.max(cellHeight, from.height / 2);
      const c = to.getContext('2d');
      c.imageSmoothingQuality = 'high';
      c.drawImage(from, 0, 0, to.width, to.height);
      from = to;
    }
    return from;
  }
  const sheet = (w, h, cell, pictures) => {
    const c = document.createElement('canvas');
    c.width = w;
    c.height = h;
    pictures.forEach((p, i) => c.getContext('2d').drawImage(p, (i % (w / cell)) * cell, Math.floor(i / (w / cell)) * cell));
    return c.toDataURL('image/png');
  };
  return { THREE, Shape, V, R, rnd, reseed, mix, vary, curve, picture, sheet, dispose: () => renderer.dispose() };
}
