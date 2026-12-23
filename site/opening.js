// The home page's opening: a small side street at night, in 3D. The shop sign
// and the subtitle line start in Japanese and turn into Hebrew - what the app
// does, in a few seconds.
//
// Plain WebGL2, no library and nothing from another site: every shape is
// built here in code, every texture is painted here on a canvas. The scene,
// the figure and the lines are our own (no show, no brand).
//
// The page (scripts/site_shows.py) works without this file: it shows a still
// picture of the same street with the Hebrew line on it. This file replaces
// the picture only once a first frame is ready.

// ---------------------------------------------------------------- small math
const mul = (a, b) => {
  const o = new Float32Array(16);
  for (let c = 0; c < 4; c++)
    for (let r = 0; r < 4; r++)
      o[c * 4 + r] = a[r] * b[c * 4] + a[4 + r] * b[c * 4 + 1] + a[8 + r] * b[c * 4 + 2] + a[12 + r] * b[c * 4 + 3];
  return o;
};
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a) || 1; return [a[0] / l, a[1] / l, a[2] / l]; };
const lookAt = (e, t) => {
  const z = norm(sub(e, t)), x = norm(cross([0, 1, 0], z)), y = cross(z, x);
  const d = (v) => -(v[0] * e[0] + v[1] * e[1] + v[2] * e[2]);
  return new Float32Array([x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, d(x), d(y), d(z), 1]);
};
// sx, sy move the picture's centre (in half-screens), to leave room for the words.
const perspective = (tanY, aspect, near, far, sx = 0, sy = 0) => new Float32Array([
  1 / (tanY * aspect), 0, 0, 0, 0, 1 / tanY, 0, 0,
  -sx, -sy, -(far + near) / (far - near), -1, 0, 0, (-2 * far * near) / (far - near), 0,
]);
const IDENTITY = new Float32Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]);
const place = (x, y, z, ax = 0, ay = 0, az = 0, s = 1) => {
  const [cx, nx, cy, ny, cz, nz] = [Math.cos(ax), Math.sin(ax), Math.cos(ay), Math.sin(ay), Math.cos(az), Math.sin(az)];
  return new Float32Array([
    s * cy * cz, s * (nx * ny * cz + cx * nz), s * (nx * nz - cx * ny * cz), 0,
    -s * cy * nz, s * (cx * cz - nx * ny * nz), s * (cx * ny * nz + nx * cz), 0,
    s * ny, -s * nx * cy, s * cx * cy, 0, x, y, z, 1,
  ]);
};
const clamp = (v) => Math.min(1, Math.max(0, v));
const smooth = (v) => { v = clamp(v); return v * v * (3 - 2 * v); };
// Seeded, so the street (and the still picture made from it) never changes.
let seed = 7;
const rnd = (a = 1, b) => {
  seed = (seed * 16807) % 2147483647;
  const v = seed / 2147483647;
  return b === undefined ? v * a : a + v * (b - a);
};

// ---------------------------------------------------------------- shapes
// What a vertex is made of, besides place, normal and color:
const PLAIN = 0, PAINTED = 1, CLOTH = 2, SWAY = 3, WINDOW = 4;
const STRIDE = 44; // bytes: place 12, normal 12, color + glow 4, extra 16

class Shapes {
  constructor() { this.data = []; this.index = []; this.count = 0; this.at(); }
  at(...where) { this.m = where.length ? place(...where) : IDENTITY; return this; }
  // glow: how much of its own light; kind + weight: how it moves (see the shader).
  paint(hex, glow = 0, kind = PLAIN, weight = 0) {
    this.c = [(hex >> 16) & 255, (hex >> 8) & 255, hex & 255, glow * 255]; this.kind = kind; this.w = weight; return this;
  }
  vertex(p, n, u = 0, v = 0, weight = this.w) {
    const m = this.m, [x, y, z] = p, [a, b, c] = n;
    const q = norm([m[0] * a + m[4] * b + m[8] * c, m[1] * a + m[5] * b + m[9] * c, m[2] * a + m[6] * b + m[10] * c]);
    this.data.push([m[0] * x + m[4] * y + m[8] * z + m[12], m[1] * x + m[5] * y + m[9] * z + m[13], m[2] * x + m[6] * y + m[10] * z + m[14],
      q[0], q[1], q[2], this.c, u, v, this.kind, weight]);
    return this.count++;
  }
  face(a, b, c, d, uv = [0, 0, 1, 1], weights) {
    const n = cross(sub(b, a), sub(d, a)), w = weights || [this.w, this.w, this.w, this.w];
    const [u0, v0, u1, v1] = uv, i = this.count;
    this.vertex(a, n, u0, v1, w[0]); this.vertex(b, n, u1, v1, w[1]);
    this.vertex(c, n, u1, v0, w[2]); this.vertex(d, n, u0, v0, w[3]);
    this.index.push(i, i + 1, i + 2, i, i + 2, i + 3);
    return this;
  }
  // A box from its middle; cut: how much narrower and shallower the top is.
  box(x, y, z, w, h, d, cut = 0) {
    const X = w / 2, Y = h / 2, Z = d / 2, a = X - cut, b = Z - cut;
    const p = (i, j, k) => [x + (j > 0 ? a : X) * i, y + Y * j, z + (j > 0 ? b : Z) * k];
    this.face(p(-1, -1, 1), p(1, -1, 1), p(1, 1, 1), p(-1, 1, 1));
    this.face(p(1, -1, -1), p(-1, -1, -1), p(-1, 1, -1), p(1, 1, -1));
    this.face(p(1, -1, 1), p(1, -1, -1), p(1, 1, -1), p(1, 1, 1));
    this.face(p(-1, -1, -1), p(-1, -1, 1), p(-1, 1, 1), p(-1, 1, -1));
    this.face(p(-1, 1, 1), p(1, 1, 1), p(1, 1, -1), p(-1, 1, -1));
    return this.face(p(-1, -1, -1), p(1, -1, -1), p(1, -1, 1), p(-1, -1, 1));
  }
  // A tube between two points.
  rod(a, b, r, sides = 6, r2 = r) {
    const z = norm(sub(b, a)), x = norm(cross(Math.abs(z[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0], z)), y = cross(z, x), s = this.count;
    for (let i = 0; i <= sides; i++) {
      const t = (i / sides) * Math.PI * 2, c = Math.cos(t), q = Math.sin(t);
      const n = [0, 1, 2].map((k) => x[k] * c + y[k] * q);
      this.vertex([0, 1, 2].map((k) => a[k] + n[k] * r), n); this.vertex([0, 1, 2].map((k) => b[k] + n[k] * r2), n);
      if (i < sides) { const j = s + i * 2; this.index.push(j, j + 2, j + 3, j, j + 3, j + 1); }
    }
    return this;
  }
  // A profile of [radius, height] points turned around the upright axis.
  turn(x, y, z, profile, sides = 14, { weight, squash = 1, ribs = 0 } = {}) {
    const s = this.count, rows = profile.length;
    profile.forEach(([r, h], k) => {
      const p = profile[Math.max(0, k - 1)], q = profile[Math.min(rows - 1, k + 1)];
      const nr = q[1] - p[1], ny = p[0] - q[0];
      for (let i = 0; i <= sides; i++) {
        const t = (i / sides) * Math.PI * 2, c = Math.cos(t), d = Math.sin(t);
        const rr = r * (1 - ribs * (i % 2));
        this.vertex([x + c * rr, y + h, z + d * rr * squash], [c * nr, ny, d * nr], i / sides, k / (rows - 1),
          weight ? weight(h) : this.w);
        if (i < sides && k < rows - 1) { const j = s + k * (sides + 1) + i; this.index.push(j, j + sides + 1, j + sides + 2, j, j + sides + 2, j + 1); }
      }
    });
    return this;
  }
  ball(x, y, z, r, sy = 1, sz = 1, n = 8) {
    return this.turn(x, y, z, Array.from({ length: n + 1 }, (_, i) => {
      const a = -Math.PI / 2 + (i / n) * Math.PI; return [Math.cos(a) * r, Math.sin(a) * r * sy];
    }), n * 2, { squash: sz });
  }
  bytes() {
    const buffer = new ArrayBuffer(this.count * STRIDE), f = new Float32Array(buffer), b = new Uint8Array(buffer);
    this.data.forEach((v, i) => {
      const o = i * 11; for (let k = 0; k < 6; k++) f[o + k] = v[k];
      b.set(v[6], i * STRIDE + 24); for (let k = 0; k < 4; k++) f[o + 7 + k] = v[7 + k];
    });
    return buffer;
  }
}

// ---------------------------------------------------------------- painted textures
const ATLAS_W = 1024, ATLAS_H = 1536;
const area = (x, y, w, h) => [x / ATLAS_W, y / ATLAS_H, (x + w) / ATLAS_W, (y + h) / ATLAS_H];
const JAPANESE = "ラーメン", HEBREW = "ראמן";
const INK = "#b3261a";

function paintAtlas(g, fonts) {
  const rect = (c, x, y, w, h) => { g.fillStyle = c; g.fillRect(x, y, w, h); };
  g.textAlign = "center"; g.textBaseline = "alphabetic";
  // One letter, centred by its own ink so that every face sits level.
  const letter = (ch, font, x, y, w, h, color) => {
    g.font = font; g.fillStyle = color;
    const m = g.measureText(ch);
    g.fillText(ch, x + w / 2, y + h / 2 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2);
  };
  const face = (x, y) => {
    const light = g.createRadialGradient(x + 128, y + 128, 20, x + 128, y + 128, 190);
    light.addColorStop(0, "#ffedc2"); light.addColorStop(1, "#eebd74");
    rect(light, x, y, 256, 256); g.strokeStyle = "#d9a765"; g.lineWidth = 6; g.strokeRect(x + 10, y + 10, 236, 236);
  };
  for (let i = 0; i < 4; i++) {
    face(i * 256, 0); face(i * 256, 256);
    if (JAPANESE[i] === "ー") { // the long-vowel bar is a stroke, not centred ink
      letter("ー", `176px ${fonts.sign}`, i * 256, 0, 256, 256, INK);
    } else letter(JAPANESE[i], `176px ${fonts.sign}`, i * 256, 0, 256, 256, INK);
    // Right to left: the first Hebrew letter is on the rightmost tile. All on
    // one baseline, since final nun goes below it.
    g.font = `228px ${fonts.signHebrew}`; g.fillStyle = INK; g.fillText(HEBREW[3 - i], i * 256 + 128, 256 + 194);
  }
  // The bowl: the shop's mark, instead of any more writing.
  const bowl = (cx, cy, s, color, steam) => {
    g.fillStyle = g.strokeStyle = color; g.lineCap = "round"; g.lineWidth = 9 * s;
    g.beginPath(); g.moveTo(cx - 62 * s, cy); g.lineTo(cx + 62 * s, cy);
    g.bezierCurveTo(cx + 58 * s, cy + 44 * s, cx + 30 * s, cy + 58 * s, cx + 26 * s, cy + 62 * s);
    g.lineTo(cx - 26 * s, cy + 62 * s); g.bezierCurveTo(cx - 30 * s, cy + 58 * s, cx - 58 * s, cy + 44 * s, cx - 62 * s, cy); g.fill();
    g.beginPath(); g.moveTo(cx + 10 * s, cy - 6 * s); g.lineTo(cx + 74 * s, cy - 54 * s);
    g.moveTo(cx + 28 * s, cy - 6 * s); g.lineTo(cx + 84 * s, cy - 40 * s); g.stroke();
    if (steam) for (const dx of [-38, -10]) {
      g.beginPath(); g.moveTo(cx + dx * s, cy - 18 * s);
      g.bezierCurveTo(cx + (dx - 18) * s, cy - 36 * s, cx + (dx + 18) * s, cy - 48 * s, cx + dx * s, cy - 68 * s); g.stroke();
    }
  };
  // The standing sign's two faces (256 x 512 each).
  for (const x of [0, 256]) {
    const light = g.createLinearGradient(0, 512, 0, 1024);
    light.addColorStop(0, "#ffeac0"); light.addColorStop(1, "#f6c678"); rect(light, x, 512, 256, 512);
    rect(INK, x + 14, 526, 228, 10); rect(INK, x + 14, 1000, 228, 10);
  }
  [..."営業中"].forEach((ch, i) => letter(ch, `132px ${fonts.sign}`, 0, 548 + i * 148, 256, 148, INK));
  bowl(384, 700, 1.25, INK, true);
  g.font = `112px ${fonts.signHebrew}`; g.fillStyle = INK; g.direction = "rtl"; g.fillText("פתוח", 384, 932); g.direction = "ltr";
  // A vending machine: rows of plain cans and bottles.
  rect("#dff6f2", 512, 512, 256, 512);
  const cans = ["#e4572e", "#2f9e8f", "#f2c14e", "#f7f7f2", "#3a7ca5", "#7fb069", "#d1495b"];
  for (let r = 0; r < 3; r++) {
    rect("#bfe3dd", 524, 606 + r * 96, 232, 12);
    for (let i = 0; i < 7; i++) {
      const x = 532 + i * 32, tall = (i + r) % 3 === 0 ? 70 : 54;
      g.fillStyle = cans[(i * 3 + r * 2) % 7]; g.beginPath(); g.roundRect(x, 606 + r * 96 - tall, 23, tall, 6); g.fill();
      rect("rgba(255,255,255,.55)", x + 4, 612 + r * 96 - tall, 4, tall - 14);
      rect(i % 3 ? "#2f9e8f" : "#e4572e", x + 4, 624 + r * 96, 15, 8);
    }
  }
  rect("#123a40", 512, 852, 256, 172); rect("#0b2227", 540, 930, 200, 62); rect("#e9f7f4", 700, 872, 34, 40); rect("#f2c14e", 706, 878, 22, 7);
  // The shop's curtain mark, light on dark (used as a mask of its own color).
  rect("#0f4a4d", 768, 512, 256, 256); bowl(896, 640, 1.15, "#f6ead2", true);
  // A poster with a wave and a sun, no words.
  rect("#f1e3c4", 768, 768, 256, 256); g.fillStyle = "#d8432b"; g.beginPath(); g.arc(912, 868, 48, 0, 7); g.fill();
  for (let i = 0; i < 4; i++) {
    g.strokeStyle = ["#1c6e72", "#2f9e8f", "#1c6e72", "#134e52"][i]; g.lineWidth = 16; g.beginPath();
    for (let x = 776; x <= 1016; x += 8) g.lineTo(x, 926 + i * 24 + Math.sin((x + i * 40) / 26) * 9); g.stroke();
  }
  // Inside the shop, seen through its front: warm light, shelves, a cook, two
  // people at the bar.
  const inside = g.createRadialGradient(470, 1210, 40, 512, 1290, 620);
  inside.addColorStop(0, "#fff0bd"); inside.addColorStop(0.45, "#ffc766"); inside.addColorStop(1, "#c2601f");
  rect(inside, 0, 1024, 1024, 512);
  for (let r = 0; r < 2; r++) {
    rect("#8a4316", 40, 1112 + r * 78, 944, 9);
    for (let i = 0; i < 21; i++) {
      const h = 24 + ((i * 7 + r * 5) % 4) * 8;
      g.fillStyle = ["#a5501c", "#7c3a14", "#c9782d", "#5f2d12"][(i * 5 + r) % 4];
      g.beginPath(); g.roundRect(56 + i * 44, 1112 + r * 78 - h, 26, h, 7); g.fill();
    }
  }
  const person = (x, y, s, c) => {
    g.fillStyle = c; g.beginPath(); g.arc(x, y, 30 * s, 0, 7); g.fill();
    g.beginPath(); g.roundRect(x - 52 * s, y + 34 * s, 104 * s, 200 * s, 36 * s); g.fill();
  };
  person(404, 1246, 1.12, "#6d3212"); rect("#f8ead0", 366, 1196, 76, 26); // the cook, in a headband
  rect("#5b2a10", 0, 1404, 1024, 16); rect("#7a3b17", 0, 1420, 1024, 116);
  person(180, 1300, 1.2, "#43200d"); person(640, 1306, 1.15, "#43200d"); person(820, 1296, 1.2, "#4c250f");
  for (const x of [270, 520, 730]) { g.fillStyle = "#ffe3a0"; g.beginPath(); g.arc(x, 1070, 20, 0, 7); g.fill(); rect("#5f2d12", x - 2, 1024, 4, 30); }
}

// ---------------------------------------------------------------- the street
const SIGN = { x: 0, y: 3.62, z: 0.62, size: 0.9, gap: 0.965 };
const STAND = { x: 2.18, y: 0.78, z: 1.35, turn: -0.34 };

// Stops for breath at every "yield" (see createStreet).
function* buildStreet(s) {
  const WOOD = 0x5a3a26, DARK = 0x2b1d17, PLASTER = 0x35565a, TILE = 0x2a4a52, METAL = 0x6f7f84;

  // --- the shop: a warm front, a tiled canopy, a dark upper floor
  s.at().paint(PLASTER).box(0, 3.9, -2.3, 5.2, 2.9, 4.4);
  s.paint(DARK).box(0, 1.35, -2.4, 5.2, 2.7, 4.2);
  s.paint(0xffc477, 0.95, PAINTED).face([-2.3, 0.62, -0.28], [2.3, 0.62, -0.28], [2.3, 2.45, -0.28], [-2.3, 2.45, -0.28], area(0, 1024, 1024, 512));
  s.paint(WOOD).box(0, 0.33, -0.16, 4.8, 0.62, 0.3);
  for (let i = 0; i < 24; i++) s.paint(i % 2 ? 0x6b452c : 0x4f3322).box(-2.3 + i * 0.2, 0.34, 0.01, 0.17, 0.56, 0.05);
  s.paint(0x7b5233).box(0, 0.67, -0.04, 4.9, 0.09, 0.5);
  for (const x of [-2.45, -0.72, 0.98, 2.45]) s.paint(WOOD).box(x, 1.35, -0.02, 0.17, 2.7, 0.2);
  s.paint(WOOD).box(0, 2.5, -0.02, 5.1, 0.16, 0.22).box(0, 1.98, -0.12, 4.8, 0.05, 0.06);
  for (let x = -2.3; x < 2.3; x += 0.288) if (x < -0.75 || x > 1) s.paint(0x4a2f1f).box(x, 1.6, -0.12, 0.035, 1.8, 0.05);
  s.paint(0x4a2f1f).box(-1.58, 1.34, -0.12, 1.6, 0.035, 0.05).box(1.7, 1.34, -0.12, 1.4, 0.035, 0.05);
  // the door's curtain, in three moving strips
  for (let i = 0; i < 3; i++) {
    const x0 = -0.6 + i * 0.5, w = 0.47, rows = 6, [u0, v0, u1, v1] = i === 1 ? area(768, 512, 256, 256) : area(770, 514, 20, 20);
    s.paint(0x0f4a4d, 0.2, CLOTH);
    for (let r = 0; r < rows; r++) {
      const a = r / rows, b = (r + 1) / rows, y = (k) => 2.42 - k * 0.92, v = (k) => v0 + (v1 - v0) * k;
      s.face([x0, y(b), 0.12], [x0 + w, y(b), 0.12], [x0 + w, y(a), 0.12], [x0, y(a), 0.12], [u0, v(a), u1, v(b)], [b, b, a, a].map((k) => k * k * (1 + i * 0.13)));
    }
  }
  s.paint(0x8a5a36).rod([-0.75, 2.43, 0.12], [1.02, 2.43, 0.12], 0.025);
  yield;
  // canopy: a slope of round tiles
  const slope = (cx, y0, z0, w, run, rise, color) => {
    s.paint(color).face([cx - w / 2, y0, z0 + run], [cx + w / 2, y0, z0 + run], [cx + w / 2, y0 + rise, z0], [cx - w / 2, y0 + rise, z0]);
    s.paint(0x3a2517).box(cx, y0 - 0.06, z0 + run - 0.04, w, 0.1, 0.08);
    s.paint(0x241812).face([cx - w / 2, y0 - 0.1, z0], [cx + w / 2, y0 - 0.1, z0], [cx + w / 2, y0 - 0.1, z0 + run], [cx - w / 2, y0 - 0.1, z0 + run]);
    const n = Math.round(w / 0.21);
    for (let i = 0; i <= n; i++) {
      const x = cx - w / 2 + (i / n) * w;
      s.paint(i % 3 ? color : 0x32565e).rod([x, y0 + 0.03, z0 + run + 0.03], [x, y0 + rise + 0.03, z0], 0.058, 6);
      s.paint(0x4d7279).ball(x, y0 + 0.03, z0 + run + 0.03, 0.06, 1, 0.5, 4);
    }
    for (let k = 1; k < 5; k++) { const f = k / 5; s.paint(0x203a41).box(cx, y0 + rise * f + 0.016, z0 + run * (1 - f), w, 0.02, 0.03); }
  };
  slope(0, 2.68, -0.1, 5.7, 1.05, 0.36, TILE);
  slope(0, 5.32, -0.35, 6, 0.95, 0.42, TILE);
  s.paint(TILE).box(0, 5.8, -2.4, 6, 0.16, 4.2);
  // the big sign's frame (its four faces turn, so they are drawn apart)
  s.paint(0x3b2517).box(0, SIGN.y, 0.3, 4.3, 1.24, 0.12).box(0, SIGN.y + 0.62, 0.52, 4.3, 0.1, 0.5).box(0, SIGN.y - 0.62, 0.52, 4.3, 0.1, 0.5);
  s.box(-2.11, SIGN.y, 0.52, 0.1, 1.3, 0.5).box(2.11, SIGN.y, 0.52, 0.1, 1.3, 0.5);
  s.paint(0xc8913f).box(0, SIGN.y + 0.62, 0.785, 4.34, 0.05, 0.03).box(0, SIGN.y - 0.62, 0.785, 4.34, 0.05, 0.03);
  for (const x of [-1.45, 0, 1.45]) {
    s.paint(0x1f2a2d).rod([x, SIGN.y + 0.66, 0.5], [x, SIGN.y + 0.92, 0.7], 0.018).rod([x, SIGN.y + 0.92, 0.7], [x, SIGN.y + 0.9, 1.08], 0.018);
    s.paint(0x23383d).turn(x, SIGN.y + 0.76, 1.1, [[0.12, 0], [0.09, 0.08], [0.03, 0.15]], 10);
    s.paint(0xffe2a8, 1).ball(x, SIGN.y + 0.77, 1.1, 0.055, 0.7, 1, 4);
  }
  yield;
  // upper floor: a lit window behind a rail, a closed one, an air conditioner
  const upstairs = (x, lit) => {
    s.paint(0x3b2517).box(x, 4.72, -0.06, 1.24, 0.92, 0.1);
    s.paint(lit ? 0xffb765 : 0x18363d, lit ? 0.42 : 0, WINDOW).box(x, 4.72, -0.01, 1.08, 0.76, 0.06);
    s.paint(0x3b2517).box(x, 4.72, 0.03, 0.04, 0.78, 0.04).box(x, 4.72, 0.03, 1.1, 0.03, 0.04);
  };
  upstairs(-1.5, true); upstairs(1.5, false);
  s.paint(0x9fb0ae).box(0.05, 4.62, 0.14, 0.86, 0.6, 0.34);
  s.at(-0.1, 4.62, 0.315, Math.PI / 2);
  for (let i = 0; i < 4; i++) s.paint(i % 2 ? 0x8b9b9a : 0x44565a).turn(0, 0, 0, [[0.25 - i * 0.06, 0.004 + i * 0.004], [0, 0.004 + i * 0.004]], 20);
  s.at();
  yield;
  // paper lanterns under the canopy
  [-2.1, -1.35, 1.62].forEach((x, i) => {
    const z = 0.72, r = 0.21, prof = Array.from({ length: 15 }, (_, k) => {
      const a = (k / 14) * Math.PI; return [r * (0.42 + 0.58 * Math.sin(a)) * (k % 2 ? 1 : 0.955), 1.86 + (k / 14) * 0.54];
    });
    const w = (h) => (2.6 - h) * (0.8 + i * 0.25);
    s.paint(0xe8472b, 0.72, SWAY).turn(x, 0, z, prof, 16, { weight: w });
    s.paint(0x241510, 0, SWAY).turn(x, 0, z, [[0.0, 1.83], [0.1, 1.83], [0.1, 1.88]], 10, { weight: w }).turn(x, 0, z, [[0.1, 2.38], [0.1, 2.43], [0, 2.43]], 10, { weight: w });
    s.w = 0.1; s.rod([x, 2.42, z], [x, 2.6, z], 0.008, 4);
  });

  yield;
  // --- beside the shop
  s.at(-3.32, 0, -0.35, 0, 0.1).paint(0xd9e7e4).box(0, 0.98, 0, 1.02, 1.9, 0.72).paint(0x1d5f63).box(0, 1.96, 0, 1.06, 0.1, 0.76).paint(0x1a2b2e).box(0, 0.04, 0, 0.94, 0.1, 0.62);
  s.paint(0xffffff, 0.8, PAINTED).face([-0.44, 0.16, 0.364], [0.44, 0.16, 0.364], [0.44, 1.86, 0.364], [-0.44, 1.86, 0.364], area(512, 512, 256, 512));
  const crate = (x, y, z, turn, color) => {
    s.at(x, y, z, 0, turn).paint(color);
    for (let k = 0; k < 3; k++) s.box(0, 0.05 + k * 0.11, 0.19, 0.52, 0.075, 0.03).box(0, 0.05 + k * 0.11, -0.19, 0.52, 0.075, 0.03).box(0.26, 0.05 + k * 0.11, 0, 0.03, 0.075, 0.38).box(-0.26, 0.05 + k * 0.11, 0, 0.03, 0.075, 0.38);
    for (const a of [-0.25, 0.25]) for (const b of [-0.18, 0.18]) s.box(a, 0.16, b, 0.04, 0.33, 0.04);
    s.paint(0x1d1410).box(0, 0.05, 0, 0.5, 0.02, 0.36);
  };
  crate(-2.2, 0, 0.62, 0.12, 0xd98d2b); crate(-2.24, 0.34, 0.6, -0.08, 0x2f8f83); crate(-1.62, 0, 0.66, -0.2, 0x2f8f83);
  s.at();
  const plant = (x, z, k, pot) => {
    s.paint(pot).turn(x, 0, z, [[0.1 * k, 0], [0.15 * k, 0.24 * k], [0.165 * k, 0.24 * k], [0.165 * k, 0.29 * k], [0.12 * k, 0.29 * k]], 10);
    for (let i = 0; i < 26; i++) {
      const a = rnd(6.28), l = rnd(0.24, 0.5) * k, lean = rnd(0.25, 0.95), y0 = 0.27 * k, y1 = y0 + l * Math.cos(lean) * 1.25;
      const cx = Math.cos(a), cz = Math.sin(a), e = [x + cx * l * Math.sin(lean), y1, z + cz * l * Math.sin(lean)], q = 0.05 * k;
      const mid = [x + cx * l * 0.45 * Math.sin(lean), y0 + (y1 - y0) * 0.62, z + cz * l * 0.45 * Math.sin(lean)];
      s.paint([0x3f8f5f, 0x2f7551, 0x5fae6a, 0x24604a][i % 4]);
      s.face([x, y0, z], [mid[0] - cz * q, mid[1], mid[2] + cx * q], e, [mid[0] + cz * q, mid[1], mid[2] - cx * q]);
    }
  };
  plant(2.5, 0.42, 1.25, 0x9a4b2c); plant(2.95, 0.3, 0.95, 0x37595f); plant(-0.95, 0.46, 0.9, 0x37595f); plant(-2.72, 0.34, 1.1, 0x9a4b2c);
  for (let i = 0; i < 6; i++) s.paint(i % 2 ? 0x4f3322 : 0x5f3f2a).box(2.7 + i * 0.16, 0.98, -0.12, 0.145, 1.96, 0.06);
  s.paint(0x3a2517).box(3.1, 1.98, -0.12, 1.02, 0.07, 0.16);
  s.paint(0xffffff, 0.1, PAINTED).face([2.76, 1.12, -0.08], [3.24, 1.12, -0.08], [3.24, 1.72, -0.08], [2.76, 1.72, -0.08], area(768, 768, 256, 256));
  // the standing sign's feet
  s.at(STAND.x, 0, STAND.z, 0, STAND.turn).paint(0x25343a).box(0, 0.05, 0, 0.78, 0.07, 0.42).box(-0.37, 0.75, 0, 0.05, 1.42, 0.07).box(0.37, 0.75, 0, 0.05, 1.42, 0.07).box(0, 1.47, 0, 0.79, 0.06, 0.09).at();

  yield;
  // --- the pole, its lamp and the wires
  const pole = (x, z, h, k = 1) => {
    s.paint(0x59605e).rod([x, 0, z], [x, h, z], 0.13 * k, 10, 0.095 * k);
    for (const y of [h - 0.35, h - 0.95]) {
      s.paint(0x3b4a4e).box(x, y, z, 1.7 * k, 0.09, 0.09);
      for (const d of [-0.72, -0.4, 0.4, 0.72]) s.paint(0xcfd9d6).turn(x + d * k, y + 0.04, z, [[0.035, 0], [0.05, 0.05], [0.03, 0.09], [0.045, 0.13], [0, 0.15]], 6);
    }
  };
  pole(3.62, 0.95, 7); pole(6.1, -7.5, 7, 0.9); pole(7.6, -16, 7, 0.9); pole(-6.2, 1.8, 7);
  s.paint(0x7a8886).turn(3.98, 4.75, 0.95, [[0, 0], [0.24, 0], [0.26, 0.06], [0.26, 0.7], [0.2, 0.78], [0, 0.8]], 14);
  s.paint(METAL).rod([3.62, 4.3, 0.95], [3.0, 4.55, 1.35], 0.03); s.paint(0x24343a).box(2.86, 4.55, 1.44, 0.44, 0.09, 0.22);
  s.paint(0xffe9c2, 1).box(2.86, 4.49, 1.44, 0.38, 0.04, 0.17);
  s.paint(0xf2c14e).box(3.62, 1.5, 1.085, 0.23, 0.12, 0.01).box(3.62, 1.1, 1.085, 0.23, 0.12, 0.01); s.paint(0x1b2426).box(3.62, 1.3, 1.085, 0.23, 0.12, 0.01);
  const wire = (a, b, sag) => {
    s.paint(0x0c1a1f); let p = a;
    for (let i = 1; i <= 14; i++) {
      const t = i / 14, q = [0, 1, 2].map((k) => a[k] + (b[k] - a[k]) * t); q[1] -= Math.sin(t * Math.PI) * sag; s.rod(p, q, 0.012, 3); p = q;
    }
  };
  for (const d of [-0.72, -0.4, 0.4, 0.72]) for (const y of [6.82, 6.22]) {
    wire([3.62 + d, y, 0.95], [-6.2 + d, y, 1.8], 0.55 + rnd(0.25)); wire([3.62 + d, y, 0.95], [6.1 + d * 0.9, y, -7.5], 0.4 + rnd(0.2)); wire([6.1 + d * 0.9, y, -7.5], [7.6 + d * 0.9, y, -16], 0.4);
  }
  wire([3.62, 5.3, 0.95], [1.6, 5.2, -0.2], 0.2); wire([3.62, 5.1, 0.95], [2.5, 5.0, -0.2], 0.15);

  yield;
  // --- the rest of the street, simpler the farther it is
  const house = (x, z, w, h, d, color, lit) => {
    s.paint(color).box(x, h / 2, z, w, h, d).paint(0x1a3138).box(x, h + 0.06, z, w + 0.24, 0.14, d + 0.24);
    if (rnd() > 0.5) s.paint(0x29454b).box(x + rnd(-0.3, 0.3) * w, h + 0.5, z, 0.7, 0.8, 0.7);
    const side = x > 0 ? -1 : 1, sx = x + (side * w) / 2;
    for (let y = 1.1; y < h - 0.5; y += 1.35) {
      for (let k = -d / 2 + 0.7; k < d / 2 - 0.3; k += 1.25) {
        const on = rnd() < lit; s.paint(on ? [0xffb35c, 0xff9a45, 0x8fd8cc][Math.floor(rnd(3))] : 0x10272f, on ? 0.5 : 0, WINDOW).box(sx, y, z + k, 0.06, 0.62, 0.56);
        s.paint(0x1c3239).box(sx + side * 0.03, y - 0.42, z + k, 0.12, 0.06, 0.8);
      }
      for (let k = -w / 2 + 0.6; k < w / 2 - 0.3; k += 1.15) {
        const on = rnd() < lit; s.paint(on ? 0xffa850 : 0x10272f, on ? 0.5 : 0, WINDOW).box(x + k, y, z + d / 2, 0.54, 0.62, 0.06);
      }
    }
  };
  house(8.3, -3.6, 4, 3.9, 5, 0x2d5158, 0.5); house(9.2, -9.8, 4.4, 5.2, 6, 0x274a55, 0.45); house(10.6, -17.5, 5, 6.6, 7, 0x234552, 0.45); house(12.5, -27, 6, 9, 9, 0x20414f, 0.4);
  house(1.4, -9.5, 5, 5.9, 5, 0x2a4e58, 0.45); house(1.9, -17, 5.5, 7.2, 7, 0x244856, 0.45); house(1.6, -27, 6, 8.6, 9, 0x20414f, 0.4);
  house(-5.6, -3.2, 3.4, 5.2, 4.4, 0x2f545a, 0.4); house(-9.6, -4.2, 4.2, 7.4, 6, 0x2a4e58, 0.4); house(-6.8, -11, 6, 9, 6, 0x264b57, 0.35); house(-14, -12, 7, 11, 7, 0x224653, 0.35);
  // plain glowing boards down the street (colors only, no writing)
  [[5.75, 3.2, -4.4, 0xff8a4c], [5.75, 2.1, -2.6, 0x7fe0d0], [6.7, 4.1, -8.6, 0xffd06b], [6.75, 2.6, -11.4, 0xf0563c], [7.8, 4.6, -16, 0x7fe0d0], [4.4, 3.4, -9.0, 0xffb45c], [5.2, 4.4, -15.5, 0xf0563c]]
    .forEach(([x, y, z, c]) => { s.paint(0x16282d).box(x, y, z, 0.62, 1.62, 0.2); s.paint(c, 0.9).box(x, y, z + 0.02, 0.5, 1.5, 0.2); });
  s.paint(0x3a4e52).box(-1.4, 0.05, 0.52, 8.6, 0.1, 1.16).paint(0x56686a).box(-1.4, 0.055, 1.12, 8.6, 0.11, 0.1);
  s.paint(0x3a4e52).box(7.4, 0.05, -10, 1.8, 0.1, 24);

  yield;
  // --- someone with an umbrella, looking up at the sign, and a cat
  figure(s, -0.62, 2.5); cat(s, 0.3, 2.75);
}

function figure(s, x, z) {
  s.at(x, 0, z, 0, 0.22);
  for (const d of [-0.085, 0.085]) {
    s.paint(0x1d2a30).rod([d, 0.16, d * 0.3], [d, 0.62, 0], 0.052, 8); s.paint(0xe9e2d0).rod([d, 0.05, d * 0.3], [d, 0.2, d * 0.3], 0.07, 8, 0.066);
    s.paint(0xe9e2d0).ball(d, 0.05, d * 0.3 - 0.05, 0.075, 0.65, 1.5, 6);
  }
  // coat, scarf, hair
  s.paint(0x2f7f79).turn(0, 0, 0, [[0.27, 0.5], [0.255, 0.56], [0.2, 0.85], [0.165, 1.05], [0.185, 1.22], [0.17, 1.33], [0.08, 1.4]], 18, { squash: 0.78 });
  s.paint(0x26695f).box(0, 0.93, 0.148, 0.3, 0.05, 0.02);
  s.paint(0x2f7f79).rod([-0.19, 1.28, 0], [-0.25, 0.86, 0.02], 0.055, 8, 0.05); s.paint(0xf0c9a4).ball(-0.25, 0.82, 0.02, 0.05);
  s.paint(0x2f7f79).rod([0.18, 1.28, 0], [0.27, 1.08, -0.12], 0.055, 8, 0.05).rod([0.27, 1.08, -0.12], [0.19, 1.24, -0.23], 0.05, 8, 0.045); s.paint(0xf0c9a4).ball(0.18, 1.27, -0.24, 0.05);
  s.paint(0xe2583a).turn(0, 1.34, 0, [[0.1, 0], [0.135, 0.03], [0.135, 0.09], [0.09, 0.12]], 14); s.paint(0xe2583a).box(0.07, 1.2, 0.15, 0.09, 0.34, 0.035);
  s.paint(0xf0c9a4).ball(0, 1.58, -0.02, 0.135, 1.1, 1, 8);
  s.paint(0x1c1512).ball(0, 1.62, 0.012, 0.165, 1.02, 1, 10).turn(0, 1.41, 0.03, [[0.135, 0], [0.172, 0.05], [0.168, 0.2]], 14);
  // umbrella: eight panels, held a little back over the shoulder
  s.at(x + 0.13, 1.16, z - 0.22, 0.16, 0.22, -0.13);
  s.paint(0x3a2a1c).rod([0, 0, 0], [0, 1.04, 0], 0.012, 6);
  const R = 0.72, top = 1.0, n = 8, rows = 6;
  for (let i = 0; i < n; i++) {
    const a0 = (i / n) * 6.2832, a1 = ((i + 1) / n) * 6.2832;
    const p = (r, f) => {
      const a = a0 + (a1 - a0) * f, k = 1 - 0.075 * Math.sin(f * Math.PI) * r * r, q = R * r * k;
      return [Math.cos(a) * q, top - 0.36 * r * r + 0.03 * Math.sin(f * Math.PI) * r, Math.sin(a) * q];
    };
    s.paint(i % 2 ? 0xffb224 : 0xff9f1c, 0.2);
    for (let r = 0; r < rows; r++) for (let f = 0; f < 3; f++) s.face(p(r / rows, f / 3), p((r + 1) / rows, f / 3), p((r + 1) / rows, (f + 1) / 3), p(r / rows, (f + 1) / 3));
    s.paint(0x7a4d16); for (let r = 1; r < rows; r++) s.rod(p(r / rows, 0), p((r + 1) / rows, 0), 0.007, 3);
  }
  s.paint(0x3a2a1c).rod([0, 1, 0], [0, 1.09, 0], 0.014, 6, 0.006); s.at();
}

function cat(s, x, z) {
  s.at(x, 0, z, 0, -0.35).paint(0x171c1f);
  s.turn(0, 0, 0, [[0.09, 0], [0.13, 0.05], [0.115, 0.17], [0.075, 0.28], [0.05, 0.33]], 12, { squash: 1.15 }).ball(0, 0.38, -0.02, 0.082, 0.9, 0.95, 7);
  for (const d of [-1, 1]) s.face([d * 0.075, 0.41, -0.02], [d * 0.02, 0.45, -0.02], [d * 0.058, 0.52, -0.015], [d * 0.058, 0.52, -0.015]);
  let p = [0.08, 0.04, 0.1]; // the tail, curled around
  for (let i = 1; i <= 8; i++) { const a = i * 0.36, q = [0.08 + Math.sin(a) * 0.13, 0.035 + i * 0.004, 0.1 + 0.09 * (1 - Math.cos(a)) * 0.6]; s.rod(p, q, 0.026, 6, 0.024); p = q; }
  s.paint(0xe2583a).turn(0, 0.315, 0, [[0.056, 0], [0.062, 0.015], [0.056, 0.03]], 10).at();
}

// One face of the big sign, and the standing sign: Japanese in front, Hebrew
// behind it and upside down, so that half a turn over the top shows it upright.
function turningBoard(w, h, d, front, back, edge, overTop) {
  const s = new Shapes(), X = w / 2, Y = h / 2, Z = d / 2;
  s.at().paint(edge).box(0, 0, 0, w, h, d * 0.96).paint(0xffffff, 0.34, PAINTED);
  s.face([-X, -Y, Z], [X, -Y, Z], [X, Y, Z], [-X, Y, Z], front);
  if (overTop) s.face([-X, Y, -Z], [X, Y, -Z], [X, -Y, -Z], [-X, -Y, -Z], back);
  else s.face([X, -Y, -Z], [-X, -Y, -Z], [-X, Y, -Z], [X, Y, -Z], back);
  return s;
}

// ---------------------------------------------------------------- shaders
const LIGHTS = [ // place, reach, color: the shop, lanterns, sign, lamp, machine, down the street
  [0.1, 1.55, 0.35, 3.4, 5.2, 2.75, 1.05], [-1.7, 2.0, 1.15, 1.5, 2.6, 0.55, 0.22], [0, 3.55, 1.6, 2.6, 2.7, 1.75, 0.85],
  [2.86, 4.3, 1.5, 3.4, 3.1, 2.3, 1.35], [-3.3, 1.2, 0.75, 1.9, 0.75, 1.75, 1.6], [6, 2.8, -6, 4.4, 2.2, 1.2, 0.55],
];
const HEAD = `#version 300 es
precision highp float; precision highp int;`;
const COMMON = `
uniform vec3 uEye; uniform float uTime, uGlow; uniform vec4 uLP[6]; uniform vec3 uLC[6];
uniform mat4 uShadowVP; uniform highp sampler2DShadow uShadow;
const vec3 HAZE = vec3(.035,.105,.125);
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float shade(vec3 p){ vec4 s=uShadowVP*vec4(p,1.); if(s.w<=0.) return 1.; vec3 q=s.xyz/s.w*.5+.5;
  if(any(lessThan(q,vec3(0)))||any(greaterThan(q,vec3(1)))) return 1.;
  float r=0.; for(int i=0;i<4;i++) r+=texture(uShadow,vec3(q.xy+vec2(float(i&1)-.5,float(i>>1)-.5)*.0022,q.z-.0012)); return r*.25; }
vec3 lit(vec3 p, vec3 n, float gloss){
  vec3 v=normalize(uEye-p), sum=mix(vec3(.012,.026,.03),vec3(.045,.105,.125),n.y*.5+.5);
  sum+=vec3(.05,.13,.16)*pow(clamp(dot(n,normalize(vec3(.62,.55,-.35))),0.,1.),1.);
  for(int i=0;i<6;i++){ vec3 d=uLP[i].xyz-p; float r=length(d), a=1./(1.+pow(r/uLP[i].w,2.)*3.); d/=r;
    float k=clamp(dot(n,d)*.82+.18,0.,1.); k=mix(k,smoothstep(.12,.3,k)*.45+smoothstep(.5,.72,k)*.55,.55); // painted: two soft steps
    if(i==0) k*=mix(.16,1.,shade(p)); if(i==2) k*=uGlow;
    sum+=uLC[i]*a*k*.34; sum+=uLC[i]*a*gloss*pow(max(dot(n,normalize(d+v)),0.),48.); }
  return sum; }
vec3 film(vec3 c){ c*=1.12; return pow(clamp((c*(2.51*c+.03))/(c*(2.43*c+.59)+.14),0.,1.),vec3(1./2.2)); }`;

const STREET_VS = `${HEAD}
layout(location=0) in vec3 aP; layout(location=1) in vec3 aN; layout(location=2) in vec4 aC; layout(location=3) in vec4 aX;
uniform mat4 uVP, uModel; uniform float uTime; out vec3 vP, vN; out vec4 vC; out vec3 vX;
void main(){ vec3 p=aP;
  if(aX.z>1.5&&aX.z<2.5){ p.z+=sin(uTime*1.5+p.x*3.1+p.y*2.)*.075*aX.w+.05*aX.w; p.x+=sin(uTime*.9+p.x*2.)*.02*aX.w; }
  if(aX.z>2.5&&aX.z<3.5){ float a=sin(uTime*1.15+floor(p.x*1.4)*1.7)*.055*aX.w; p.x+=a; p.z+=a*.4; }
  vec4 w=uModel*vec4(p,1.); vP=w.xyz; vN=mat3(uModel)*aN; vC=aC; vX=aX.xyz; gl_Position=uVP*w; }`;
const STREET_FS = `${HEAD} ${COMMON}
in vec3 vP, vN; in vec4 vC; in vec3 vX; uniform sampler2D uAtlas; uniform float uFlash; out vec4 o;
void main(){ vec3 c=vC.rgb; float glow=vC.a;
  if(vX.z>.5&&vX.z<2.5) c=texture(uAtlas,vX.xy).rgb;
  if(vX.z>3.5){ float bar=step(.04,abs(vX.x-.5))*step(.03,abs(vX.y-.45)); glow*=bar*mix(1.25,.6,vX.y); c*=mix(.35,1.,bar); }
  c=pow(c,vec3(2.2)); vec3 n=normalize(vN); if(dot(n,uEye-vP)<0.) n=-n;
  c*=.88+.24*noise(vP.xy*5.+vP.z*4.); // a little brushwork
  float low=mix(.55,1.,smoothstep(0.,.5,vP.y)); // darker where things meet the ground
  vec3 l=c*lit(vP,n,.05)*low+c*glow*(1.15+uFlash*1.3);
  float f=1.-exp(-max(distance(uEye,vP)-9.,0.)*.043); l=mix(l,HAZE*(1.+.8*smoothstep(6.,0.,vP.y)),f*(1.-glow*.45));
  o=vec4(film(l),glow*(.55+uFlash*.45)*(1.-f*.4)); }`;
const GROUND_VS = `${HEAD}
uniform mat4 uVP; out vec3 vP; void main(){ vec2 q=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; vP=vec3(q.x*34.,0.,q.y*30.-14.); gl_Position=uVP*vec4(vP,1.); }`;
const GROUND_FS = `${HEAD} ${COMMON}
in vec3 vP; uniform sampler2D uMirror; uniform vec2 uSize; out vec4 o;
void main(){ vec2 g=vP.xz; float wet=smoothstep(.36,.62,noise(g*.62+3.)*.65+noise(g*1.7)*.35);
  vec2 bump=vec2(noise(g*vec2(5.,9.)+uTime*.25),noise(g*vec2(4.,11.)+7.-uTime*.22))-.5; vec2 ring=vec2(0);
  for(int i=0;i<2;i++){ vec2 h=g*(1.1+float(i)*.6)+float(i)*3.7, c=floor(h); float ph=fract(uTime*.75+hash(c)*7.); // rain rings
    vec2 d=fract(h)-.5-(vec2(hash(c+2.),hash(c+5.))-.5)*.5; float r=length(d); ring+=d/max(r,.01)*sin((r-ph*.38)*70.)*smoothstep(.05,0.,abs(r-ph*.38))*(1.-ph); }
  vec2 uv=gl_FragCoord.xy/uSize+bump*vec2(.45,1.)*mix(.022,.0055,wet)+ring*wet*.006; vec3 m=vec3(0); float b=mix(.03,.006,wet);
  for(int i=0;i<6;i++) m+=texture(uMirror,uv+vec2(0.,(float(i)-2.5)*b)).rgb; m=pow(m/6.,vec3(2.2));
  vec3 v=normalize(uEye-vP); float fr=.16+.84*pow(1.-max(v.y,0.),2.5);
  vec3 c=vec3(.062,.078,.082)*(.7+.6*noise(g*14.))*mix(1.,.5,wet); vec3 n=normalize(vec3(bump.x*.35,1.,bump.y*.35));
  vec3 l=c*lit(vP,n,0.)*1.5+m*fr*mix(.9,2.1,wet);
  float f=1.-exp(-max(distance(uEye,vP)-9.,0.)*.043); o=vec4(film(mix(l,HAZE*1.8,f)),0.); }`;
const SCREEN_VS = `${HEAD}
out vec2 vU; void main(){ vU=vec2(gl_VertexID&1,gl_VertexID>>1)*2.; gl_Position=vec4(vU*2.-1.,.99999,1.); }`;
const SKY_FS = `${HEAD}
in vec2 vU; uniform vec3 uX,uY,uZ; uniform float uFlip,uTime; out vec4 o;
float hash(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
  return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float a=.5,s=0.; for(int i=0;i<5;i++){ s+=a*noise(p); p=p*2.03+17.; a*=.5; } return s; }
void main(){ vec2 q=vU*2.-1.; vec3 d=normalize(uZ+uX*q.x+uY*q.y); d.y*=uFlip; float h=max(d.y,0.);
  vec3 c=mix(vec3(.24,.42,.42),vec3(.055,.2,.25),smoothstep(0.,.22,h)); c=mix(c,vec3(.018,.066,.1),smoothstep(.12,.62,h));
  vec3 M=normalize(vec3(.25,.315,-1.)); float m=distance(d,M), disc=smoothstep(.066,.063,m); vec2 k=(d.xy-M.xy)*34.;
  c+=vec3(.1,.2,.2)*exp(-m*5.);
  c+=step(.9975,hash(floor(d.xy/max(-d.z,.1)*190.)))*vec3(.5,.65,.65)*smoothstep(.2,.5,h)*(1.-disc);
  c=mix(c,vec3(.97,.92,.76)-vec3(.13,.12,.08)*smoothstep(.42,.66,noise(k*.8+4.)*.7+noise(k*2.1)*.3),disc);
  vec2 u=vec2(d.x*2.6-uTime*.006,d.y*7.)/(.35+h); float w=smoothstep(.5,.78,fbm(u)); // flat-bottomed night clouds
  c=mix(c,mix(vec3(.05,.15,.19),vec3(.34,.5,.48),exp(-m*3.)),w*.8);
  o=vec4(c,disc*.35*(1.-w)); }`;
const RAIN_VS = `${HEAD}
uniform mat4 uVP; uniform float uTime; out float vA; float h(float n){ return fract(sin(n*91.7)*43758.5); }
void main(){ float i=float(gl_InstanceID), k=float(gl_VertexID&1), e=float(gl_VertexID>>1); float s=8.+h(i+.3)*3.;
  vec3 p=vec3(h(i)*13.-6.,fract(h(i+.7)-uTime*s/9.)*9.,h(i+.9)*8.-1.6); p.y+=k*.34; p.x+=k*.03+(e-.5)*.011; vA=k*.5+.1; gl_Position=uVP*vec4(p,1.); }`;
const RAIN_FS = `${HEAD} in float vA; out vec4 o; void main(){ o=vec4(.72,.88,.86,vA*.34); }`;
const STEAM_VS = `${HEAD}
uniform mat4 uVP; uniform vec3 uRight; uniform float uTime; out vec2 vQ; out float vA;
void main(){ float i=float(gl_InstanceID); vQ=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.; float t=fract(uTime*.09+i/9.);
  vec3 p=vec3(-2.62+sin(i*2.+uTime*.35)*.16*t+t*.55,2.35+t*2.2,.55); float s=.16+t*.62; p+=uRight*vQ.x*s; p.y+=vQ.y*s; vA=sin(t*3.1416); gl_Position=uVP*vec4(p,1.); }`;
const STEAM_FS = `${HEAD} in vec2 vQ; in float vA; out vec4 o; void main(){ float r=1.-length(vQ); o=vec4(.95,.86,.7,max(r,0.)*max(r,0.)*vA*.2); }`;
const BLUR_FS = `${HEAD} in vec2 vU; uniform sampler2D uT; uniform vec2 uStep; uniform float uFirst; out vec4 o;
void main(){ vec3 c=vec3(0); float s=0.; for(int i=-5;i<=5;i++){ float w=exp(-float(i*i)*.09); vec4 t=texture(uT,vU+uStep*float(i)); c+=(uFirst>.5?t.rgb*t.a:t.rgb)*w; s+=w; } o=vec4(c/s,1.); }`;
const FINAL_FS = `${HEAD} in vec2 vU; uniform sampler2D uT,uB; uniform float uTime; out vec4 o;
void main(){ vec3 c=texture(uT,vU).rgb, b=texture(uB,vU).rgb; c=1.-(1.-c)*(1.-min(b*1.5,1.)); vec2 q=vU-.5; c*=1.-dot(q,q)*.55;
  c=mix(c,c*c*(3.-2.*c),.28); c+=(fract(sin(dot(gl_FragCoord.xy,vec2(12.98,78.23))+uTime)*43758.5)-.5)*.018; o=vec4(c,1.); }`;

// ---------------------------------------------------------------- drawing
// pause: called between heavy steps, so that the page stays quick to the touch.
export async function createStreet(gl, atlas, pause = async () => {}) {
  const pending = [];
  const program = (vs, fs) => {
    const p = gl.createProgram();
    pending.push(p);
    for (const [type, code] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, code); gl.compileShader(s); gl.attachShader(p, s);
      p[type] = s;
    }
    gl.linkProgram(p);
    return { p, u: {} };
  };
  const linked = ({ p, u }) => {
    if (!gl.getProgramParameter(p, gl.LINK_STATUS))
      throw new Error([gl.getProgramInfoLog(p), gl.getShaderInfoLog(p[gl.VERTEX_SHADER]), gl.getShaderInfoLog(p[gl.FRAGMENT_SHADER])].join("\n"));
    for (let i = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS); i--;) { const n = gl.getActiveUniform(p, i).name; u[n.replace("[0]", "")] = gl.getUniformLocation(p, n); }
  };
  const mesh = (shapes) => {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, shapes.bytes(), gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint32Array(shapes.index), gl.STATIC_DRAW);
    [[3, gl.FLOAT, false, 0], [3, gl.FLOAT, false, 12], [4, gl.UNSIGNED_BYTE, true, 24], [4, gl.FLOAT, false, 28]].forEach(([n, t, k, o], i) => {
      gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, t, k, STRIDE, o);
    });
    gl.bindVertexArray(null);
    return { vao, n: shapes.index.length };
  };
  const texture = (w, h, filter = gl.LINEAR) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.RGBA8, w, h);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, filter);
    for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE);
    return t;
  };
  const target = (w, h, { depth, samples } = {}) => {
    const f = gl.createFramebuffer(), all = [], o = { f, w, h };
    const store = (format, at) => {
      const r = gl.createRenderbuffer(); all.push(() => gl.deleteRenderbuffer(r)); gl.bindRenderbuffer(gl.RENDERBUFFER, r);
      gl.renderbufferStorageMultisample(gl.RENDERBUFFER, samples || 0, format, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, r);
    };
    if (!samples) o.t = texture(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, f);
    if (samples) store(gl.RGBA8, gl.COLOR_ATTACHMENT0); else gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, o.t, 0);
    if (depth) store(gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT);
    o.free = () => { all.forEach((x) => x()); gl.deleteFramebuffer(f); if (o.t) gl.deleteTexture(o.t); };
    return o;
  };

  const street = program(STREET_VS, STREET_FS), ground = program(GROUND_VS, GROUND_FS), sky = program(SCREEN_VS, SKY_FS), rain = program(RAIN_VS, RAIN_FS),
    steam = program(STEAM_VS, STEAM_FS), blur = program(SCREEN_VS, BLUR_FS), final = program(SCREEN_VS, FINAL_FS),
    depthOnly = program(STREET_VS, `${HEAD} void main(){}`);
  const parallel = gl.getExtension("KHR_parallel_shader_compile");
  seed = 7;
  const shapes = new Shapes();
  for (const _ of buildStreet(shapes)) await pause();
  const all = mesh(shapes), empty = gl.createVertexArray(); await pause();
  while (parallel && !pending.every((p) => gl.getProgramParameter(p, parallel.COMPLETION_STATUS_KHR))) await pause();
  [street, ground, sky, rain, steam, blur, final, depthOnly].forEach(linked); await pause();
  const tiles = [0, 1, 2, 3].map((i) => mesh(turningBoard(SIGN.size, 1.06, 0.2, area(i * 256, 0, 256, 256), area(i * 256, 256, 256, 256), 0x7a4a24, true)));
  const stand = mesh(turningBoard(0.66, 1.3, 0.1, area(0, 512, 256, 512), area(256, 512, 256, 512), 0x25343a, false));

  const paint = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, paint);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, atlas);
  gl.generateMipmap(gl.TEXTURE_2D); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
  const sharp = gl.getExtension("EXT_texture_filter_anisotropic");
  if (sharp) gl.texParameterf(gl.TEXTURE_2D, sharp.TEXTURE_MAX_ANISOTROPY_EXT, 4);

  // The shop's light through the door throws the figure's shadow at us. Nothing
  // in it moves, so it is drawn once.
  const SH = 1024, shadowMap = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, shadowMap);
  gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SH, SH);
  for (const [k, v] of [[gl.TEXTURE_COMPARE_MODE, gl.COMPARE_REF_TO_TEXTURE], [gl.TEXTURE_COMPARE_FUNC, gl.LEQUAL], [gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]]) gl.texParameteri(gl.TEXTURE_2D, k, v);
  const shadowVP = mul(perspective(1.7, 1, 0.35, 24), lookAt([0.1, 2.15, 0.3], [0.35, 0.3, 3.4]));
  const shadowBuffer = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, shadowBuffer);
  gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shadowMap, 0); gl.drawBuffers([gl.NONE]); gl.readBuffer(gl.NONE);
  gl.viewport(0, 0, SH, SH); gl.clear(gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
  gl.useProgram(depthOnly.p); gl.uniformMatrix4fv(depthOnly.u.uVP, false, shadowVP); gl.uniformMatrix4fv(depthOnly.u.uModel, false, IDENTITY); gl.uniform1f(depthOnly.u.uTime, 0);
  gl.bindVertexArray(all.vao); gl.drawElements(gl.TRIANGLES, all.n, gl.UNSIGNED_INT, 0);

  let W = 0, H = 0, buffers = [];
  const samples = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
  function resize(w, h) {
    if (w === W && h === H) return;
    W = w; H = h; buffers.forEach((b) => b.free());
    const q = [Math.max(1, w >> 2), Math.max(1, h >> 2)];
    buffers = [target(w, h, { depth: true, samples }), target(w, h), target(Math.max(1, w >> 1), Math.max(1, h >> 1), { depth: true }), target(...q), target(...q)];
  }
  const bind = (unit, t) => { gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, t); };
  const shared = ({ u }, eye, time, glow) => {
    gl.uniform3fv(u.uEye, eye); gl.uniform1f(u.uTime, time); gl.uniform1f(u.uGlow, glow);
    gl.uniform4fv(u.uLP, LIGHTS.flatMap((l) => l.slice(0, 4))); gl.uniform3fv(u.uLC, LIGHTS.flatMap((l) => l.slice(4)));
    gl.uniformMatrix4fv(u.uShadowVP, false, shadowVP); gl.uniform1i(u.uShadow, 2); bind(2, shadowMap);
  };

  // view: { shift: [x, y] in half-screens, room: how much of the width the sign may use, sway: [x, y] -1..1 }
  // turn: 0 = Japanese, 1 = Hebrew
  function draw(time, turn, view = {}) {
    const { shift = [0, 0], room = 1, sway = [0, 0], push = 0 } = view, aspect = W / H;
    const eye = [2.35 + sway[0] * 0.75, 1.62 + sway[1] * 0.22, 9.6 - push * 0.45], aim = [0.12, 2.3, 0];
    const tanY = Math.max(0.33, 0.315 / (aspect * room));
    const V = lookAt(eye, aim), P = perspective(tanY, aspect, 0.4, 90, ...shift), VP = mul(P, V);
    const mirrored = mul(VP, new Float32Array([1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]));
    // the sign's faces go over one after another, from the right, as Hebrew is read
    const over = (i) => { const k = clamp(turn * 1.9 - (3 - i) * 0.3), e = smooth(k); return Math.PI * (e + Math.sin(k * Math.PI * 2) * 0.03 * (k > 0.5 ? 1 : 0)); };
    const flash = (i) => Math.sin(over(i)) ** 2;
    const glow = 1 + Math.sin(clamp(turn) * Math.PI) * 0.35;
    const models = tiles.map((t, i) => [t, place((i - 1.5) * SIGN.gap, SIGN.y, SIGN.z, -over(i)), flash(i)]);
    const sideways = smooth(clamp(turn * 1.6 - 0.45));
    models.push([stand, place(STAND.x, STAND.y, STAND.z, 0, STAND.turn + Math.PI * sideways), Math.sin(sideways * Math.PI)]);

    gl.enable(gl.DEPTH_TEST); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(true);
    const everything = (vp, flip) => {
      gl.useProgram(street.p); shared(street, eye, time, glow); gl.uniformMatrix4fv(street.u.uVP, false, vp); gl.uniform1i(street.u.uAtlas, 0); bind(0, paint);
      gl.uniformMatrix4fv(street.u.uModel, false, IDENTITY); gl.uniform1f(street.u.uFlash, 0);
      gl.bindVertexArray(all.vao); gl.drawElements(gl.TRIANGLES, all.n, gl.UNSIGNED_INT, 0);
      for (const [m, model, f] of models) {
        gl.uniformMatrix4fv(street.u.uModel, false, model); gl.uniform1f(street.u.uFlash, f);
        gl.bindVertexArray(m.vao); gl.drawElements(gl.TRIANGLES, m.n, gl.UNSIGNED_INT, 0);
      }
      gl.useProgram(sky.p); gl.bindVertexArray(empty); gl.depthFunc(gl.LEQUAL);
      const side = [V[0], V[4], V[8]], up = [V[1], V[5], V[9]], back = [V[2], V[6], V[10]], tx = tanY * aspect;
      gl.uniform3fv(sky.u.uX, side.map((v) => v * tx)); gl.uniform3fv(sky.u.uY, up.map((v) => v * tanY));
      gl.uniform3fv(sky.u.uZ, back.map((v, i) => -v - side[i] * tx * shift[0] - up[i] * tanY * shift[1]));
      gl.uniform1f(sky.u.uFlip, flip); gl.uniform1f(sky.u.uTime, time); gl.drawArrays(gl.TRIANGLES, 0, 3); gl.depthFunc(gl.LESS);
    };
    const [ms, sharpOne, mirror, a, b] = buffers;
    gl.bindFramebuffer(gl.FRAMEBUFFER, mirror.f); gl.viewport(0, 0, mirror.w, mirror.h); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    everything(mirrored, -1);

    gl.bindFramebuffer(gl.FRAMEBUFFER, ms.f); gl.viewport(0, 0, W, H); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.useProgram(ground.p); shared(ground, eye, time, glow); gl.uniformMatrix4fv(ground.u.uVP, false, VP); gl.uniform2f(ground.u.uSize, W, H);
    gl.uniform1i(ground.u.uMirror, 1); bind(1, mirror.t); gl.bindVertexArray(empty); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
    everything(VP, 1);
    gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ONE); gl.depthMask(false);
    gl.useProgram(steam.p); gl.uniformMatrix4fv(steam.u.uVP, false, VP); gl.uniform1f(steam.u.uTime, time + 40); gl.uniform3f(steam.u.uRight, V[0], V[4], V[8]);
    gl.bindVertexArray(empty); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 9);
    gl.useProgram(rain.p); gl.uniformMatrix4fv(rain.u.uVP, false, VP); gl.uniform1f(rain.u.uTime, time); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, 260);
    gl.disable(gl.BLEND); gl.depthMask(true); gl.disable(gl.DEPTH_TEST);

    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, ms.f); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, sharpOne.f);
    gl.blitFramebuffer(0, 0, W, H, 0, 0, W, H, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.useProgram(blur.p); gl.uniform1i(blur.u.uT, 0);
    const pass = (from, to, x, y, first) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to.f); gl.viewport(0, 0, to.w, to.h); bind(0, from.t);
      gl.uniform2f(blur.u.uStep, x / to.w, y / to.h); gl.uniform1f(blur.u.uFirst, first); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    pass(sharpOne, a, 1, 0, 1); pass(a, b, 0, 1, 0); pass(b, a, 3, 0, 0); pass(a, b, 0, 3, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H);
    gl.useProgram(final.p); gl.uniform1i(final.u.uT, 0); bind(0, sharpOne.t); gl.uniform1i(final.u.uB, 1); bind(1, b.t); gl.uniform1f(final.u.uTime, time % 10);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }
  return { resize, draw, triangles: all.n / 3 };
}

// Where the shop sits: on a wide page on the left, with the words on the right;
// on a phone in the middle, under the words.
const isWide = (w) => w > 900;
export const viewFor = (w, wide) => (wide ? { shift: [-0.43, 0.09], room: 0.5 } : { shift: [0, 0.07], room: 0.95 });
export { paintAtlas, ATLAS_W, ATLAS_H };

// ---------------------------------------------------------------- on the page
// One round, in seconds: back to Japanese, a moment to read it, over to Hebrew,
// a long look at the Hebrew.
const BACK = 1.1, READ = 2, OVER = 1.9, STAY = 8.5, ROUND = BACK + READ + OVER + STAY;
export const turnAt = (t) => {
  t %= ROUND;
  return t < BACK ? 1 - t / BACK : t < BACK + READ ? 0 : clamp((t - BACK - READ) / OVER);
};

async function start(root) {
  const canvas = root.querySelector("canvas"), button = root.querySelector(".opening-pause");
  // The still picture is the whole opening for whoever asked for less motion
  // or less data, and wherever there is no real graphics chip behind WebGL.
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || navigator.connection?.saveData) return;
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, depth: false, powerPreference: "low-power", failIfMajorPerformanceCaveat: true });
  if (!gl) return;
  const rest = () => new Promise((go) => setTimeout(go, 0));
  const site = new URL(".", import.meta.url), fonts = { sign: "ATSignJa", signHebrew: "ATSignHe", line: "ATLineJa" };
  await Promise.all([["ATSignJa", "sign-ja"], ["ATSignHe", "sign-he"], ["ATLineJa", "line-ja"]].map(async ([name, file]) => {
    try { document.fonts.add(await new FontFace(name, `url(${new URL(`${file}.woff2`, site)})`).load()); } catch { /* the device's own font */ }
  }));
  const atlas = document.createElement("canvas"); atlas.width = ATLAS_W; atlas.height = ATLAS_H;
  paintAtlas(atlas.getContext("2d"), { sign: "ATSignJa, sans-serif", signHebrew: "ATSignHe, Rubik, sans-serif" });
  await rest();
  const street = await createStreet(gl, atlas, rest);

  let quality = 1, still = false, onScreen = true, gone = false, clock = 0, last = 0, slow = 0, counted = 0, waiting = 0;
  const pointer = [0, 0], sway = [0, 0];
  function size() {
    const box = canvas.getBoundingClientRect(); // sharp on a small screen, never over 1.4 million dots
    const k = quality * Math.min(devicePixelRatio || 1, 2, Math.sqrt(1.4e6 / Math.max(1, box.width * box.height)));
    const w = Math.max(2, Math.round(box.width * k)), h = Math.max(2, Math.round(box.height * k));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    street.resize(w, h);
  }
  function show() {
    const turn = turnAt(clock);
    root.classList.toggle("is-hebrew", turn > 0.45);
    sway[0] += (pointer[0] + Math.sin(clock * 0.21) * 0.5 - sway[0]) * 0.05; sway[1] += (pointer[1] + Math.sin(clock * 0.17) * 0.3 - sway[1]) * 0.05;
    street.draw(clock, turn, { ...viewFor(canvas.width, isWide(innerWidth)), sway, push: smooth(turn) });
  }
  function leave() { gone = true; root.classList.remove("is-live", "is-hebrew"); }
  function frame(now) {
    waiting = 0;
    if (gone || still || !onScreen || document.hidden) { last = 0; return; }
    waiting = requestAnimationFrame(frame);
    const turn = turnAt(clock), moving = turn > 0 && turn < 1, step = now - last;
    if (last && !moving && step < 30) return; // 30 pictures a second are plenty for rain
    if (last && step < 250) {
      clock += step / 1000; slow += step; counted++;
      if (counted === 14) { // too slow: fewer pixels, and in the end the still picture
        const each = slow / counted; slow = counted = 0;
        if (each > 48) { if (quality < 0.4 || each > 110) return leave(); quality *= 0.7; size(); }
      }
    }
    last = now; show();
  }
  const go = () => { if (!waiting) waiting = requestAnimationFrame(frame); };

  size(); show();
  root.classList.add("is-live"); button.hidden = false;
  canvas.addEventListener("webglcontextlost", leave);
  new ResizeObserver(() => { if (gone) return; size(); show(); }).observe(canvas);
  new IntersectionObserver(([e]) => { onScreen = e.isIntersecting; if (onScreen) go(); }).observe(canvas);
  document.addEventListener("visibilitychange", go);
  root.addEventListener("pointermove", (e) => {
    if (e.pointerType !== "mouse") return;
    const b = root.getBoundingClientRect(); pointer[0] = ((e.clientX - b.left) / b.width - 0.5) * 1.6; pointer[1] = (0.5 - (e.clientY - b.top) / b.height) * 1.2;
  }, { passive: true });
  // WCAG 2.2.2: whatever moves for over five seconds can be stopped.
  button.addEventListener("click", () => {
    still = !still; button.setAttribute("aria-pressed", String(still));
    button.setAttribute("aria-label", still ? "הפעלת האנימציה" : "עצירת האנימציה");
    button.firstElementChild.className = still ? "fa-solid fa-play" : "fa-solid fa-pause"; root.classList.toggle("is-paused", still); go();
  });
  go();
}

// After everything else on the page, never in its way.
if (typeof document !== "undefined") {
  const root = document.getElementById("opening");
  const later = () => (window.requestIdleCallback || ((f) => setTimeout(f, 200)))(() => start(root).catch(() => root.classList.remove("is-live")), { timeout: 2500 });
  if (root) { if (document.readyState === "complete") later(); else addEventListener("load", later, { once: true }); }
}
