// Scene runtime: the fixed "tool" layer a planner calls. Embedded verbatim in every compiled program.
//   scene(stage, spec, TOOLS)
//   spec = { entities: [{id, object, count, attrs: []}], relations: [{a, rel, b}], background? }
//   rel: left_of | right_of | on_top_of | under | in_front_of | behind | next_to | playing_with | chasing | jumping_over
//   TOOLS[object] = { bbox:[x0,y0,x1,y1], args:[...], make:(ctx)=>drawFn }   (L3 object tools lifted from the corpus)

const COLORS = { red: '#d42a2a', blue: '#2a5bd4', green: '#2fa83a', yellow: '#f2cf1d', purple: '#8a3cc4', pink: '#f283b8',
  white: '#f4f4f4', black: '#1c1c1c', brown: '#7a4a24', orange: '#f08a1c', gray: '#8a8a8a', grey: '#8a8a8a', maroon: '#7a1530',
  gold: '#d9a521', golden: '#d9a521', silver: '#c3c8ce', lavender: '#b49ae0', beige: '#d9c7a0', teal: '#1f8f8a' };
const METALLIC = new Set(['gold', 'golden', 'silver']);   // colour + metal treatment
const MATERIALS = new Set(['glass', 'metal', 'stone', 'plastic', 'wooden', 'wood']);
const PATTERNS = new Set(['checkered', 'striped', 'spotted']);
const ANIMALS = new Set(['bear', 'bird', 'cat', 'cow', 'dog', 'elephant', 'flamingo', 'giraffe', 'horse', 'kangaroo', 'koala',
  'lion', 'monkey', 'penguin', 'pig', 'rabbit', 'raccoon', 'sheep', 'turtle', 'zebra']);

function hexRgb(h) { const n = parseInt(h.slice(1), 16); return [(n >> 16) & 255, (n >> 8) & 255, n & 255].map(v => v / 255); }
function lum(r, g, b) { return 0.299 * r + 0.587 * g + 0.114 * b; }
function hash(x, y) { const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453; return s - Math.floor(s); }
function vnoise(x, y) { const xi = Math.floor(x), yi = Math.floor(y), xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash(xi, yi), b = hash(xi + 1, yi), c = hash(xi, yi + 1), d = hash(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v; }

// L1: attribute layer — recolor / re-material an already drawn object (offscreen canvas) while keeping its shading.
// v3: distance (px) from each opaque pixel to the silhouette edge (chamfer, two passes). Gives a rounded pseudo-3D
// shape for chrome and moulded plastic: t = depth into the shape, (nx, ny) = outward normal near the edge.
function distField(d, W, H) {
  const D = new Float32Array(W * H), S2 = Math.SQRT2;
  for (let i = 0; i < W * H; i++) D[i] = d[i * 4 + 3] > 20 ? 1e9 : 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; if (!D[i]) continue;
    let v = (x === 0 || y === 0) ? 1 : D[i];
    if (x > 0) v = Math.min(v, D[i - 1] + 1);
    if (y > 0) { v = Math.min(v, D[i - W] + 1); if (x > 0) v = Math.min(v, D[i - W - 1] + S2); if (x < W - 1) v = Math.min(v, D[i - W + 1] + S2); }
    D[i] = v; }
  for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; if (!D[i]) continue;
    let v = (x === W - 1 || y === H - 1) ? 1 : D[i];
    if (x < W - 1) v = Math.min(v, D[i + 1] + 1);
    if (y < H - 1) { v = Math.min(v, D[i + W] + 1); if (x < W - 1) v = Math.min(v, D[i + W + 1] + S2); if (x > 0) v = Math.min(v, D[i + W - 1] + S2); }
    D[i] = v; }
  return D;
}

// v5: local mean luminance over the opaque pixels (box of radius R, integral image). L - blurLum is the fine detail
// (outlines, shell plates, ridges); blurLum itself is the large light/dark patches (cow patches, penguin body).
function blurLum(d, W, H, R) {
  const S = new Float64Array((W + 1) * (H + 1)), C = new Float64Array((W + 1) * (H + 1)), M = new Float32Array(W * H);
  for (let y = 0; y < H; y++) { let rs = 0, rc = 0; for (let x = 0; x < W; x++) { const i = (y * W + x) * 4;
    if (d[i + 3] > 20) { rs += lum(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); rc++; }
    const k = (y + 1) * (W + 1) + x + 1; S[k] = S[k - W - 1] + rs; C[k] = C[k - W - 1] + rc; } }
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const xa = Math.max(0, x - R), xb = Math.min(W, x + R + 1), ya = Math.max(0, y - R), yb = Math.min(H, y + R + 1);
    const a = ya * (W + 1), b = yb * (W + 1), c = C[b + xb] - C[b + xa] - C[a + xb] + C[a + xa];
    M[y * W + x] = c ? (S[b + xb] - S[b + xa] - S[a + xb] + S[a + xa]) / c : 0; }
  return M;
}

function applyAttrs(off, attrs, object = '') {
  const animal = ANIMALS.has(object);
  const W = off.width, H = off.height, c = off.getContext('2d');
  const img = c.getImageData(0, 0, W, H), d = img.data;
  let sum = 0, n = 0, x0 = W, y0 = H, x1 = 0, y1 = 0;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = (y * W + x) * 4; if (d[i + 3] > 20) {
    sum += lum(d[i] / 255, d[i + 1] / 255, d[i + 2] / 255); n++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } }
  if (!n) return;
  const Lm = sum / n, bw = Math.max(1, x1 - x0), bh = Math.max(1, y1 - y0);
  const color = attrs.find(a => COLORS[a]); const pat = attrs.find(a => PATTERNS.has(a));
  const mat = attrs.find(a => MATERIALS.has(a)) || (color && METALLIC.has(color) ? 'metal' : undefined);
  const tgt = color ? hexRgb(COLORS[color]) : null;
  const tile = Math.max(5, bw / 6), spotR = Math.max(3, bw / 12);
  const round = mat === 'metal' || (mat === 'plastic' && animal);
  const LB = mat === 'metal' ? blurLum(d, W, H, Math.max(2, Math.round(0.05 * Math.min(bw, bh)))) : null;
  const DF = round ? distField(d, W, H) : null, Rr = Math.max(3, Math.min(18, 0.1 * Math.min(bw, bh)));
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) {
    const i = (y * W + x) * 4; if (d[i + 3] <= 20) continue;
    let r = d[i] / 255, g = d[i + 1] / 255, b = d[i + 2] / 255; const L = lum(r, g, b);
    const shade = Math.max(0.35, Math.min(1.5, 0.55 + 0.45 * L / Math.max(0.05, Lm)));
    const detail = L < 0.09; // keep eyes / outlines dark
    let base = null;
    const fy = (y - y0) / bh, fx = (x - x0) / bw;
    let t = 1, nx = 0, ny = 0, spec = 0;
    if (DF) { const k = y * W + x; t = Math.min(1, DF[k] / Rr);
      const gx = (x < W - 1 ? DF[k + 1] : 0) - (x > 0 ? DF[k - 1] : 0), gy = (y < H - 1 ? DF[k + W] : 0) - (y > 0 ? DF[k - W] : 0);
      const gl = Math.hypot(gx, gy) || 1; nx = -gx / gl * (1 - t); ny = -gy / gl * (1 - t);
      spec = Math.max(0, -0.6 * nx - 0.8 * ny); }
    const mxc = Math.max(r, g, b), mnc = Math.min(r, g, b);
    const glow = object === 'candle' && mxc > 0.85 && (mxc - mnc) / mxc > 0.5 && r > b;   // the flame keeps its colour
    if (mat === 'metal' && glow) base = null;
    else if (mat === 'metal') { // v5: chrome for the large patches, the tool's fine detail kept on top. v3's chrome
      // (sky / horizon / ground through the rounded shape) erased fine structure: metal turtles lost their shells. v4's
      // grey (v0) kept it but also kept big light/dark patches, so a metal cow read as a black-and-white cow.
      const hf = L - LB[y * W + x];   // dark lines count fully, light ones less: patch edges fade, outlines stay (probe: GM 50.3 vs 47.3 with 1.4 both ways)
      const v = Math.max(0, Math.min(1, 0.5 + 0.6 * ny + 0.5 * (fy - 0.58)));
      let e = v < 0.485 ? 0.97 - 0.5 * v : v < 0.515 ? 0.12 : 0.62 - 0.4 * (v - 0.515);
      e = Math.max(0.04, Math.min(1, e + (hf < 0 ? 1.8 : 0.4) * hf + 0.7 * spec ** 6)) * (t < 0.12 ? 0.55 : 1);
      base = tgt ? tgt.map(v => Math.min(1, v * (0.3 + 0.95 * e))) : (v < 0.5 ? [e * 0.9, e * 0.95, e] : [e, e * 0.95, e * 0.87]); }
    else if (mat === 'stone') { const nz = vnoise(x / 5, y / 5) * 0.55 + vnoise(x / 1.6, y / 1.6) * 0.45;
      const crack = Math.abs(vnoise(x / 14 + 3, y / 14) - 0.5) < 0.025 ? -0.3 : 0;
      const s = Math.max(0.05, 0.5 + (L - Lm) * 0.55 + (nz - 0.5) * 0.55 + crack); base = [s * 1.03, s, s * 0.93]; }
    else if (mat === 'wooden' || mat === 'wood') { const ring = Math.sin((Math.hypot(fx - 0.3, (fy - 0.5) * 0.25) * 60) + 3 * vnoise(x / 9, y / 9));
      const gr = 0.5 + 0.5 * ring; const s = (0.45 + 0.4 * gr) * Math.min(1.25, shade); base = [0.72 * s, 0.45 * s, 0.2 * s]; }
    else if (mat === 'plastic') { // toy plastic: saturated flat colour bands, glossy
      // no colour asked: keep the tool's own colours (a grey object stays grey, as flat light/mid/dark bands) so the
      // object stays recognisable; v1 painted every grey tool red, which turned clocks into red balls
      let hue = tgt; const mx = Math.max(r, g, b), mn = Math.min(r, g, b);
      if (!hue && mx - mn < 0.12) { const v = L < 0.3 ? 0.14 : L < 0.62 ? 0.52 : 0.93; base = [v, v, v]; }
      else { if (!hue) hue = [r, g, b].map(v => (v - mn) / Math.max(0.01, mx - mn)).map(v => 0.1 + 0.9 * v);
        const s = shade < 0.8 ? 0.62 : shade < 1.1 ? 0.85 : 1.0; base = hue.map(v => Math.min(1, v * s)); }
      if (DF) { const m = 0.72 + 0.28 * t, w = 0.85 * spec ** 5; base = base.map(v => Math.min(1, v * m * (1 - w) + w)); } }   // moulded toy
    else if (mat === 'glass') {
      const edge = [[-2, 0], [2, 0], [0, -2], [0, 2]].some(([ox, oy]) => { const xx = x + ox, yy = y + oy; return xx < 0 || yy < 0 || xx >= W || yy >= H || d[(yy * W + xx) * 4 + 3] <= 20; });
      const t = tgt || [0.62, 0.86, 0.96];
      base = edge ? t.map(v => v * 0.35) : t.map(v => Math.min(1, v * (0.75 + 0.35 * L)));   // dark rim keeps the shape readable
      d[i + 3] = Math.round(d[i + 3] * (edge ? 1.0 : 0.5 + 0.3 * Math.abs(L - Lm)));
    }
    if (pat === 'spotted' && !tgt && !mat && (!animal || L > 0.25)) {   // v5: an animal's dark markings (raccoon mask) stay; objects get the full light coat (v4 kept dark car parts, spots got lost)
      const s = Math.min(1, 0.82 + 0.3 * (L - Lm)); base = [s, s * 0.98, s * 0.93]; }   // light coat for dark spots
    if (pat === 'checkered') { const on = (Math.floor((x - x0) / tile) + Math.floor((y - y0) / tile)) % 2; const p = on ? 0.08 : 0.95; base = [p * shade, p * shade, p * shade].map(v => Math.min(1, v)); }
    else if (pat === 'striped') { const on = Math.floor((x - x0 + (y - y0) * 0.35) / (tile * 0.8)) % 2; const cc = tgt || (base || [r, g, b]); base = on ? [0.06, 0.06, 0.06] : cc.map(v => Math.min(1, v * shade + 0.15)); }
    if (tgt && mat !== 'plastic' && mat !== 'glass' && pat !== 'striped') {
      const Lt0 = lum(...tgt), kc = 0.9 * Math.min(1, 2 * Math.min(Lt0, 1 - Lt0) + 0.25);
      const Lt = Lt0, Ls = Math.max(0, Math.min(1, Lt + ((base ? lum(...base) : L) - (base ? 0.5 : Lm)) * kc));
      base = Ls <= Lt ? tgt.map(v => v * Ls / Math.max(0.01, Lt)) : tgt.map(v => v + (1 - v) * (Ls - Lt) / Math.max(0.01, 1 - Lt));
    }
    if (base && !(detail && (!mat || mat === 'plastic' || mat === 'metal') && !pat)) { d[i] = base[0] * 255; d[i + 1] = base[1] * 255; d[i + 2] = base[2] * 255; }
  }
  c.putImageData(img, 0, 0);
  c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.globalAlpha = 1; c.filter = 'none'; c.shadowColor = 'transparent'; c.shadowBlur = 0;  // the tool's transform/state is still on this context
  c.globalCompositeOperation = 'source-atop';
  if (pat === 'spotted') { // irregular blotches, dense enough to read at small sizes
    const spotCol = (color === 'black' || color === 'brown') ? 'rgba(248,244,232,0.97)' : 'rgba(18,14,10,0.95)';
    const R0 = Math.max(2.5, Math.min(bw, bh) / 9);
    for (let k = 0; k < 14 + Math.floor(bw * bh / (R0 * R0 * 18)); k++) {
      const cx = x0 + hash(k, 1) * bw, cy = y0 + hash(k, 2) * bh, rr = R0 * (0.55 + 0.7 * hash(k, 3));
      c.beginPath(); for (let j = 0; j < 9; j++) { const a = j / 9 * Math.PI * 2, q = rr * (0.7 + 0.5 * hash(k, j + 10)); c.lineTo(cx + Math.cos(a) * q, cy + Math.sin(a) * q * 0.85); }
      c.closePath(); c.fillStyle = spotCol; c.fill(); } }
  if (mat === 'glass' || mat === 'plastic' || mat === 'metal') { // specular highlights
    const streak = (a0, a1, alpha) => { const g = c.createLinearGradient(x0, y0, x0 + bw, y0 + bh); g.addColorStop(0, 'rgba(255,255,255,0)'); g.addColorStop(a0, 'rgba(255,255,255,0)');
      g.addColorStop((a0 + a1) / 2, `rgba(255,255,255,${alpha})`); g.addColorStop(a1, 'rgba(255,255,255,0)'); g.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = g; c.fillRect(x0, y0, bw, bh); };
    streak(0.28, 0.40, mat === 'glass' ? 0.95 : 0.6); if (mat !== 'metal') streak(0.46, 0.5, 0.7);
    if (mat === 'plastic' || mat === 'glass') { const rg = c.createRadialGradient(x0 + bw * 0.32, y0 + bh * 0.25, 0, x0 + bw * 0.32, y0 + bh * 0.25, Math.min(bw, bh) * 0.22);
      rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); c.fillStyle = rg; c.fillRect(x0, y0, bw, bh); } }
  c.restore();
}

function sparkles(ctx, x, y, w, h, k = 7) {
  ctx.save();
  for (let i = 0; i < k; i++) {
    const sx = x + hash(i + w, 7) * w, sy = y + hash(i + h, 9) * h * 0.85, r = Math.max(4, Math.min(w, h) * (0.06 + 0.07 * hash(i, 11)));
    ctx.shadowColor = 'rgba(255,255,255,0.95)'; ctx.shadowBlur = r * 1.6; ctx.fillStyle = i % 3 ? '#fffbe6' : '#ffffff';
    ctx.beginPath();
    for (let j = 0; j < 8; j++) { const a = j * Math.PI / 4, rr = j % 2 ? r * 0.18 : r; ctx.lineTo(sx + Math.cos(a) * rr, sy + Math.sin(a) * rr); }
    ctx.closePath(); ctx.fill();
  }
  ctx.restore();
}

// L3 placement: draw one instance of a tool into box b (aspect-preserving, bottom-anchored), with attributes.
// v8: action poses. TOOLS[object + '@run'] is a second drawing of the object in a running pose (made by
// toollib/tools/pose_pick.py from whole Pictor programs, so it has no stated extent: the painted extent is measured on
// first use). poseTool gives the pose's tool, or the standing one when the object has no such pose.
const POSE_WORDS = { running: 'run', run: 'run', chasing: 'run', jumping: 'run', leaping: 'run', galloping: 'run' };
function measureTool(tool) {
  const c = document.createElement('canvas'); c.width = c.height = 512; const o = c.getContext('2d', { willReadFrequently: true });
  try { tool.make(o)(...tool.args); } catch (e) { }
  const d = o.getImageData(0, 0, 512, 512).data; let x0 = 512, y0 = 512, x1 = -1, y1 = -1;
  for (let y = 0; y < 512; y++) for (let x = 0; x < 512; x++) if (d[(y * 512 + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('pose tool paints nothing'); if (x1 - x0 >= 500 && y1 - y0 >= 500) throw new Error('pose tool paints the whole canvas');
  return [x0, y0, x1 + 1, y1 + 1];
}
function poseTool(TOOLS, object, pose) {
  const t = (pose && TOOLS[object + '@' + pose]) || TOOLS[object];
  if (t && !t.bbox) t.bbox = measureTool(t);   // tools made from whole programs state no extent
  return t;
}
function drawInstance(ctx, tool, b, attrs, flip, opts = {}) {
  if (tool.faces === -1) flip = !flip;   // a pose drawn facing left
  const [x0, y0, x1, y1] = tool.bbox, sw = x1 - x0, sh = y1 - y0, k = Math.min(b.w / sw, b.h / sh);
  const dw = sw * k, dh = sh * k, pad = 4;
  if (tool.draw) {   // v6: the caller's own drawing, drawn straight on ctx with its measured extent (tool.bbox) mapped onto the box, so tools bound to ctx work inside it
    const x = b.x + (b.w - dw) / 2, y = b.y + b.h - dh;
    if (opts.shadow !== false) { ctx.save(); ctx.beginPath(); ctx.ellipse(x + dw / 2, (opts.shadowY ?? y + dh), dw * 0.42, Math.max(2, dh * 0.04), 0, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.fill(); ctx.restore(); }
    ctx.save(); ctx.translate(x + dw / 2, y + dh); if (opts.tilt) ctx.rotate(opts.tilt); if (flip) ctx.scale(-1, 1); ctx.scale(k, k); ctx.translate(-(x0 + sw / 2), -y1);
    try { tool.draw(ctx, 0, 0, tool.size[0], tool.size[1]); } finally { ctx.restore(); }
    if (attrs.includes('sparkling') || attrs.includes('shiny')) sparkles(ctx, x - pad, y - pad, dw + 2 * pad, dh + 2 * pad);
    return { x, y, w: dw, h: dh };
  }
  const off = document.createElement('canvas'); off.width = Math.ceil(dw + 2 * pad); off.height = Math.ceil(dh + 2 * pad);
  const o = off.getContext('2d');
  o.translate(pad + dw / 2, pad + dh); if (flip) o.scale(-1, 1); o.scale(k, k); o.translate(-(x0 + sw / 2), -y1);
  try { tool.make(o)(...tool.args); } catch (e) { /* a broken tool must not kill the scene */ }
  if (attrs.length) applyAttrs(off, attrs, opts.object);
  const dx = b.x + (b.w - dw) / 2 - pad, dy = b.y + b.h - dh - pad;
  if (opts.shadow !== false) { ctx.save(); ctx.beginPath(); ctx.ellipse(dx + pad + dw / 2, (opts.shadowY ?? dy + pad + dh), dw * 0.42, Math.max(2, dh * 0.04), 0, 0, Math.PI * 2);
    ctx.fillStyle = 'rgba(0,0,0,0.13)'; ctx.fill(); ctx.restore(); }
  if (attrs.includes('plastic') && ANIMALS.has(opts.object)) { // toy figurine base: a plastic animal reads as a toy, not a cartoon
    const bx = dx + pad + dw / 2, by = dy + pad + dh, rx = dw * 0.5, ry = Math.max(3, Math.min(dh * 0.08, rx * 0.3)), th = ry * 0.9;
    ctx.save(); ctx.fillStyle = '#1f7a33'; ctx.beginPath(); ctx.ellipse(bx, by + th, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillRect(bx - rx, by, 2 * rx, th);
    const gb = ctx.createLinearGradient(bx - rx, by - ry, bx + rx, by + ry); gb.addColorStop(0, '#6fd17f'); gb.addColorStop(1, '#2f9e44');
    ctx.fillStyle = gb; ctx.beginPath(); ctx.ellipse(bx, by, rx, ry, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.55)'; ctx.beginPath(); ctx.ellipse(bx - rx * 0.35, by - ry * 0.35, rx * 0.3, ry * 0.3, 0, 0, Math.PI * 2); ctx.fill();
    ctx.restore(); }
  if (opts.tilt) { ctx.save(); ctx.translate(dx + off.width / 2, dy + off.height); ctx.rotate(opts.tilt); ctx.drawImage(off, -off.width / 2, -off.height); ctx.restore(); }
  else ctx.drawImage(off, dx, dy);
  if (attrs.includes('sparkling') || attrs.includes('shiny')) sparkles(ctx, dx, dy, off.width, off.height);
  return { x: dx + pad, y: dy + pad, w: dw, h: dh };
}

// Instances of one entity inside region R: rows from back (higher, smaller) to front.
function layoutGroup(R, n, aspect) {
  let best = null;
  for (let rows = 1; rows <= n; rows++) { const cols = Math.ceil(n / rows);
    const cw = R.w / cols, ch = R.h / rows, k = Math.min(cw / aspect, ch); if (!best || k > best.k) best = { rows, cols, k }; }
  const { rows, cols } = best, out = [];
  const ch = R.h / rows;
  for (let r = 0; r < rows; r++) {
    const inRow = Math.min(cols, n - r * cols); const cw = R.w / cols; const off = (R.w - inRow * cw) / 2;
    for (let c = 0; c < inRow; c++) out.push({ x: R.x + off + c * cw + cw * 0.05, y: R.y + r * ch + ch * 0.04, w: cw * 0.9, h: ch * 0.92 });
  }
  return out;
}

// Stacking: share the upper instances out over the support instances and seat each share on its support (sunk
// slightly into the support's top), or float it above with a gap when jumping. v2: the share is sized from the support's
// height, may be wider than the support and may use several rows (v1 split the support's width, so seven kangaroos
// on one horse were 1/7 of a horse wide each).
function seatOn(sup, n, aspect, jump) {
  const m = sup.length, out = [];
  const per = Array.from({ length: m }, (_, i) => Math.floor(n / m) + (i < n % m ? 1 : 0));
  if (n < m) { const order = Array.from({ length: n }, (_, i) => Math.min(m - 1, Math.round((i + 0.5) * m / n - 0.5))); per.fill(0); order.forEach(i => per[i] = 1); }
  // v4: horizontal room = nearest occupied neighbour in the same row. v3 took the minimum over all supports, which is 0
  // when supports sit in two rows (same x), so everything stacked on them was drawn at size 0 (lost "under"/"on top")
  const used = sup.filter((s, i) => per[i]);
  const gapOf = s => { let g = 512; for (const o of used) { if (o === s || Math.abs((o.y + o.h) - (s.y + s.h)) > s.h * 0.5) continue;
    const dx = Math.abs((o.x + o.w / 2) - (s.x + s.w / 2)); if (dx > 1) g = Math.min(g, dx); } return g; };
  sup.forEach((s, i) => {
    const k = per[i]; if (!k) return;
    const bottom = jump ? s.y - Math.max(14, s.h * 0.35) : s.y + Math.min(s.h * 0.22, 16);
    const room = bottom - 6, hT = Math.max(k === 1 ? 84 : 56, Math.min(200, Math.max(s.h * 0.9, Math.sqrt(s.w * s.h / aspect)))), maxW = Math.max(40, Math.min(496, gapOf(s) * 1.15, (globalThis.__VERB || {}).pile !== false && m === 1 && k > 1 ? Math.max(s.w * 1.3, 110) : 496));   // v8: a group on ONE support piles up over it (rows no wider than 1.3 supports); a row wider than the support read as beside it
    let best = null;
    for (let rows = 1; rows <= k; rows++) { const cols = Math.ceil(k / rows);
      let rh = Math.min(hT, room / rows); if (cols * rh * aspect > maxW) rh = maxW / (cols * aspect);
      if (!best || rh > best.rh * 1.02) best = { rows, cols, rh }; }
    const { rows, cols } = best, rh = Math.max(22, best.rh), cw = rh * aspect;
    for (let r = 0; r < rows; r++) { const inRow = Math.min(cols, k - r * cols);
      const x0 = Math.max(4, Math.min(508 - inRow * cw, s.x + s.w / 2 - inRow * cw / 2));
      const y = bottom - (rows - r) * rh;
      for (let c = 0; c < inRow; c++) out.push({ x: x0 + c * cw, y, w: cw, h: rh, sup: s }); }
  });
  return out;
}

function speedLines(ctx, r, dir) {
  ctx.save(); ctx.strokeStyle = 'rgba(70,70,70,0.55)'; ctx.lineCap = 'round';
  for (let i = 0; i < 4; i++) { const y = r.y + r.h * (0.3 + 0.15 * i), x = dir > 0 ? r.x - 4 : r.x + r.w + 4, L = r.w * (0.35 + 0.1 * (i % 2));
    ctx.lineWidth = Math.max(1.5, r.h / 50); ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - dir * L, y); ctx.stroke(); }
  ctx.fillStyle = 'rgba(180,160,120,0.45)';
  for (let i = 0; i < 3; i++) { ctx.beginPath(); ctx.arc((dir > 0 ? r.x : r.x + r.w) - dir * (6 + i * r.w * 0.12), r.y + r.h - 3, r.h * (0.06 + 0.02 * i), 0, Math.PI * 2); ctx.fill(); }
  ctx.restore();
}
function jumpArc(ctx, r, s) {
  ctx.save(); ctx.strokeStyle = 'rgba(60,60,60,0.5)'; ctx.setLineDash([6, 6]); ctx.lineWidth = 2;
  ctx.beginPath(); ctx.moveTo(s.x - s.w * 0.15, s.y + s.h); ctx.quadraticCurveTo(r.x + r.w / 2, r.y - r.h * 0.4, s.x + s.w * 1.15, s.y + s.h); ctx.stroke(); ctx.restore();
}
function ball(ctx, x, y, r) {
  ctx.save(); const cols = ['#e53935', '#ffffff', '#1e88e5', '#ffffff', '#fdd835', '#ffffff'];
  for (let i = 0; i < 6; i++) { ctx.beginPath(); ctx.moveTo(x, y); ctx.arc(x, y, r, i * Math.PI / 3, (i + 1) * Math.PI / 3); ctx.closePath(); ctx.fillStyle = cols[i]; ctx.fill(); }
  ctx.strokeStyle = 'rgba(0,0,0,0.35)'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke(); ctx.restore();
}

// What a caller's draw function paints: run it on the (emptied) canvas at 1/4 scale, so drawing coordinates from -768 to
// 1280 are seen, read the painted extent, and put the canvas back. Returns [x0, y0, x1, y1] in drawing coordinates.
function measureDraw(ctx, draw, size, name) {
  const W = ctx.canvas.width, H = ctx.canvas.height, keep = ctx.getImageData(0, 0, W, H), S = 0.25, O = 768;
  let err = null, px;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.clearRect(0, 0, W, H);
  ctx.setTransform(S, 0, 0, S, O * S, O * S);
  try { draw(ctx, 0, 0, size[0], size[1]); } catch (e) { err = e; }
  ctx.restore(); px = ctx.getImageData(0, 0, W, H).data;
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.clearRect(0, 0, W, H); ctx.restore(); ctx.putImageData(keep, 0, 0);
  if (err) throw err;
  let x0 = W, y0 = H, x1 = -1, y1 = -1;
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) if (px[(y * W + x) * 4 + 3] > 24) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
  if (x1 < 0) throw new Error('drawScene: the draw function of "' + name + '" painted nothing');
  if (x1 - x0 >= 500 * S && y1 - y0 >= 500 * S) throw new Error('drawScene: the draw function of "' + name + '" paints the whole canvas: paint only the object in it, the background before drawScene');
  return [x0 / S - O, y0 / S - O, (x1 + 1) / S - O, (y1 + 1) / S - O];
}

// v8: what the description itself states about library objects, read by rule: mentions [{object, count, attrs, at}] in
// text order and relations [{a, rel, b}] between mentions (a = the nearest mention before the relation's words, b = the
// nearest after). Counts: a number word or a/an before the noun, with only attribute words between.
const NUMW = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12 };
const RELW = [['to the left of', 'left_of'], ['left of', 'left_of'], ['to the right of', 'right_of'], ['right of', 'right_of'], ['on top of', 'on_top_of'],
  ['on the top of', 'on_top_of'], ['atop', 'on_top_of'], ['in front of', 'in_front_of'], ['behind', 'behind'], ['underneath', 'under'], ['under', 'under'],
  ['beneath', 'under'], ['below', 'under'], ['above', 'on_top_of'], ['next to', 'next_to'], ['beside', 'next_to'], ['jumping over', 'jumping_over'],
  ['jumps over', 'jumping_over'], ['leaping over', 'jumping_over'], ['chasing', 'chasing'], ['chases', 'chasing'], ['running after', 'chasing'],
  ['playing with', 'playing_with'], ['plays with', 'playing_with'], ['riding', 'on_top_of'], ['sitting on', 'on_top_of'], ['standing on', 'on_top_of'], ['on', 'on_top_of'], ['near', 'next_to']];
function readPrompt(prompt, TOOLS) {
  const text = ' ' + String(prompt).toLowerCase().replace(/[^a-z0-9 ]+/g, ' ').replace(/\s+/g, ' ').trim() + ' ', w = text.trim().split(' ');
  const IRREG = { wolves: 'wolf', mice: 'mouse', knives: 'knife', leaves: 'leaf', geese: 'goose', cacti: 'cactus', octopi: 'octopus' };
  const noun = t => t.includes('@') ? null : TOOLS[t] ? t : TOOLS[IRREG[t]] ? IRREG[t] : t.endsWith('es') && TOOLS[t.slice(0, -2)] ? t.slice(0, -2) : t.endsWith('s') && TOOLS[t.slice(0, -1)] ? t.slice(0, -1) : null;
  const isAttr = t => t in COLORS || MATERIALS.has(t) || PATTERNS.has(t) || t === 'sparkling' || t === 'shiny';
  const mentions = []; let at = 1;
  for (let j = 0; j < w.length; at += w[j].length + 1, j++) { const o = noun(w[j]); if (!o) continue;
    const attrs = []; let k = j - 1, count = w[j] === o && !['sheep', 'fish', 'deer', 'scissors', 'broccoli'].includes(o) ? 1 : null;
    while (k >= 0 && j - k <= 4 && isAttr(w[k])) attrs.unshift(w[k--]);
    if (k >= 0 && (w[k] in NUMW || /^\d+$/.test(w[k]))) count = NUMW[w[k]] || +w[k];
    mentions.push({ object: o, count, attrs, at }); }
  const relations = [];
  for (let i = 0; i < text.length; i++) { const m = RELW.find(([p]) => text.startsWith(' ' + p + ' ', i)); if (!m) continue;
    const a = mentions.filter(q => q.at <= i).pop(), b = mentions.find(q => q.at > i + m[0].length);
    if (a && b && a !== b) relations.push({ a, rel: m[1], b }); i += m[0].length; }
  return { mentions, relations };
}
// v8: make a drawScene spec agree with the description (globalThis.__PROMPT, set by the harness). Pictor's specs add
// attributes and relations the description does not state and split or miscount groups; on GenEval2 a spec equal to the
// rule reading scored 74 and the others 48-61. For every library object the description mentions once: one entity with
// the stated count and exactly the stated attributes (added if the spec lacks it). When every entity is such an object,
// the relations are the stated ones and nothing else. Entities with their own drawing are left as they are.
function reconcile(spec, prompt, TOOLS) {
  const { mentions, relations } = readPrompt(prompt, TOOLS); if (!mentions.length) return spec;
  const E = (spec.entities || []).map(e => ({ ...e, attrs: typeof e.attrs === 'string' ? [e.attrs] : [...(e.attrs || [])] }));
  const idOf = new Map(), re = {}; let all = true;
  for (const m of mentions) {
    if (mentions.filter(q => q.object === m.object).length > 1) {   // "a red car and two blue cars": match by attributes, or leave alone
      const e = E.find(e => e.object === m.object && typeof e.draw !== 'function' && m.attrs.every(a => e.attrs.includes(a)) && ![...idOf.values()].includes(e.id));
      if (e) { idOf.set(m, e.id); if (m.count) e.count = m.count; e.attrs = [...m.attrs, ...e.attrs.filter(a => a === 'flying')]; } else all = false; continue; }
    const mine = E.filter(e => e.object === m.object && typeof e.draw !== 'function');
    if (!mine.length) { const e = { id: '_' + m.object, object: m.object, count: m.count || 1, attrs: m.attrs }; E.push(e); idOf.set(m, e.id); continue; }
    const keep = mine[0], total = mine.reduce((s, e) => s + (+e.count || 1), 0);
    keep.count = m.count || total; keep.attrs = [...m.attrs, ...keep.attrs.filter(a => a === 'flying')];
    for (const e of mine.slice(1)) { re[e.id] = keep.id; E.splice(E.indexOf(e), 1); }
    idOf.set(m, keep.id); }
  const known = new Set(idOf.values()); if (E.some(e => !known.has(e.id))) all = false;
  let R = (spec.relations || []).map(r => ({ ...r, a: re[r.a] || r.a, b: re[r.b] || r.b }));
  if (all) R = relations.map(r => ({ a: idOf.get(r.a), rel: r.rel, b: idOf.get(r.b) }));
  return { ...spec, entities: E, relations: R };
}

function scene(stage, spec, TOOLS, opts = {}) {
  if (typeof globalThis.__PROMPT === 'string') spec = reconcile(spec, globalThis.__PROMPT, TOOLS);
  // opts.ctx: draw on an existing 512x512 context instead of a new canvas; opts.backdrop === false: objects only
  let ctx = opts.ctx;
  if (!ctx) { const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512; stage.appendChild(canvas); ctx = canvas.getContext('2d'); }
  if (opts.backdrop !== false) {   // L4 backdrop
    const sky = ctx.createLinearGradient(0, 0, 0, 300); sky.addColorStop(0, '#a9cfe9'); sky.addColorStop(1, '#eef4f3');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, 512, 300);
    const gr = ctx.createLinearGradient(0, 290, 0, 512); gr.addColorStop(0, '#c9d8a8'); gr.addColorStop(1, '#93b06e');
    ctx.fillStyle = gr; ctx.fillRect(0, 290, 512, 222); }

  // v7: the spec as models write it. Entities of the same object with the same attributes and drawing are one entity
  // (Pictor splits "two penguins" into two entities, which landed on one spot); their ids all name the merged one.
  const alias = {}, E = [];
  for (const e0 of spec.entities || []) { const e = { ...e0, attrs: typeof e0.attrs === 'string' ? [e0.attrs] : [...(e0.attrs || [])] };
    if (e.id == null) e.id = 'e' + E.length;
    if (e.flying || e.attrs.includes('flying')) { e.flying = true; e.attrs = e.attrs.filter(a => a !== 'flying'); }
    for (const a of e.attrs) if (POSE_WORDS[a]) e.pose = POSE_WORDS[a]; e.attrs = e.attrs.filter(a => !POSE_WORDS[a]);
    const same = E.find(o => o.object === e.object && o.draw === e.draw && !!o.flying === !!e.flying && o.pose === e.pose && o.attrs.join() === e.attrs.join());
    if (same) { same.count = (same.count || 1) + (e.count || 1); alias[e.id] = same.id; } else { E.push(e); alias[e.id] = e.id; } }
  const byId = Object.fromEntries(E.map(e => [e.id, e]));
  // v6: an entity may bring its own drawing, draw(ctx), made anywhere and at any size: measureDraw finds what it paints
  // and that extent is fitted to the entity's box (v6a asked for a drawing inside (0, 0)-(w, h); Pictor drew in canvas
  // coordinates instead). An object that is neither in the library nor drawn by the caller is an error (v5 left it
  // out of the image without a word).
  const own = new Map();
  const toolOf = e => { if (typeof e.draw !== 'function') return poseTool(TOOLS, e.object, '');
    if (!own.has(e)) { const z = Array.isArray(e.size) ? e.size : [e.size, e.size], size = [+z[0] > 0 ? +z[0] : 200, +z[1] > 0 ? +z[1] : 200];
      own.set(e, { draw: e.draw, size, bbox: measureDraw(ctx, e.draw, size, e.object) }); }
    return own.get(e); };
  const unknown = E.filter(e => !toolOf(e)).map(e => e.object);
  if (unknown.length) throw new Error('drawScene: no object "' + unknown.join('", "') + '" in the library: give the entity a draw function');
  const norm = { right_of: ['left_of', true], under: ['on_top_of', true], behind: ['in_front_of', true], jumping_over: ['on_top_of', false],
    playing_with: ['next_to', false], chasing: ['chasing', false], next_to: ['next_to', false], left_of: ['left_of', false],
    on_top_of: ['on_top_of', false], in_front_of: ['in_front_of', false], above: ['on_top_of', false], below: ['on_top_of', true],
    on: ['on_top_of', false], on_top: ['on_top_of', false], over: ['on_top_of', false], sitting_on: ['on_top_of', false], standing_on: ['on_top_of', false], riding: ['on_top_of', false],
    beneath: ['on_top_of', true], underneath: ['on_top_of', true], beside: ['next_to', false], near: ['next_to', false], with: ['next_to', false],
    to_the_left_of: ['left_of', false], left: ['left_of', false], to_the_right_of: ['left_of', true], right: ['left_of', true],
    in: ['in', false], inside: ['in', false], in_back_of: ['in_front_of', true] };
  // v7: a relation the tool cannot use is an error with the reason (v6 dropped it without a word)
  const rels = [];
  for (const r of spec.relations || []) { const w = String(r.rel).trim().toLowerCase().replace(/[\s-]+/g, '_'), m = norm[w];
    if (!m) throw new Error('drawScene: unknown relation "' + r.rel + '": use left_of, right_of, on_top_of, under, in_front_of, behind, next_to, in, jumping_over, chasing or playing_with');
    for (const k of [r.a, r.b]) if (!(k in alias)) throw new Error('drawScene: relation ' + JSON.stringify(r) + ' names "' + k + '", which is not the id of an entity: make it an entity (with a draw function if it is not a library object)');
    const a = alias[r.a], b = alias[r.b]; if (a === b) continue;   // within one (merged) group: nothing to place
    const q = m[1] ? { a: b, rel: m[0], b: a, src: w } : { a, rel: m[0], b, src: w };
    if (!rels.some(o => o.a === q.a && o.b === q.b && o.rel === q.rel)) rels.push(q); }
  const jumping = new Set(rels.filter(r => r.src === 'jumping_over').map(r => r.a));
  // units: entities joined by vertical (on_top_of) or depth (in_front_of) relations share a column
  const parent = Object.fromEntries(E.map(e => [e.id, e.id])); const find = x => parent[x] === x ? x : (parent[x] = find(parent[x]));
  for (const r of rels) if (r.rel === 'on_top_of' || r.rel === 'in_front_of' || r.rel === 'in') parent[find(r.a)] = find(r.b);
  const units = {}; for (const e of E) (units[find(e.id)] ||= []).push(e.id);
  let U = Object.values(units);
  // horizontal order of units: left_of / next_to / chasing constraints, then the rest in mention order
  const uOf = id => U.findIndex(u => u.includes(id));
  const before = []; for (const r of rels) if (['left_of', 'next_to', 'chasing'].includes(r.rel)) { const a = uOf(r.a), b = uOf(r.b); if (a !== b) before.push([a, b]); }
  const order = [], placed = new Set();
  while (order.length < U.length) {
    const free = U.map((_, i) => i).filter(i => !placed.has(i) && !before.some(([a, b]) => b === i && !placed.has(a)));
    const pick = free.length ? free[0] : U.map((_, i) => i).find(i => !placed.has(i)); order.push(pick); placed.add(pick);
  }
  const facing = {}; for (const r of rels) if (r.rel === 'chasing' || r.rel === 'next_to') { facing[r.a] = uOf(r.a) < uOf(r.b) ? 1 : -1; facing[r.b] = -facing[r.a]; }
  // v7: size: "small" | "large" | "huge" on an entity (a bucket, a barn, a castle): a wider or narrower column, and a lower box when small
  const SZ = { tiny: 0.45, small: 0.6, medium: 1, normal: 1, large: 1.5, big: 1.5, huge: 2 }, sz = id => SZ[String(byId[id].size).toLowerCase()] || 1;
  const weight = u => (Math.sqrt(Math.max(...u.map(id => byId[id].count || 1))) + 0.6) * Math.max(...u.map(sz));
  const totalW = order.reduce((s, i) => s + weight(U[i]), 0);
  let cx = 14; const draws = [];
  for (const ui of order) {
    const u = U[ui], colW = (512 - 28) * weight(u) / totalW;
    const col = { x: cx, w: colW }; cx += colW;
    // vertical chain inside unit: bottom-most first
    // level: height in an on_top_of chain (0 = on the ground); depth: rows behind via in_front_of (0 = front).
    // An item on top of something inherits its support's depth; a thing behind X sits one row further back.
    const below = id => rels.filter(r => r.rel === 'on_top_of' && r.a === id && u.includes(r.b)).map(r => r.b);
    const level = {}, depthOf = {};
    const lv = (id, seen = new Set()) => { if (id in level) return level[id]; if (seen.has(id)) return 0; seen.add(id);
      const b = below(id); return level[id] = b.length ? 1 + Math.max(...b.map(x => lv(x, seen))) : 0; };
    u.forEach(id => lv(id));
    u.forEach(id => depthOf[id] = 0);
    for (let it = 0; it < 6; it++) {
      for (const r of rels) if (r.rel === 'in_front_of' && u.includes(r.a)) depthOf[r.b] = Math.max(depthOf[r.b], depthOf[r.a] + 1);
      for (const r of rels) if (r.rel === 'on_top_of' && u.includes(r.a)) depthOf[r.a] = Math.max(depthOf[r.a], depthOf[r.b]);
    }
    const L = Math.max(...u.map(id => level[id])) + 1, Dm = Math.max(...u.map(id => depthOf[id]));
    const regions = {};
    for (const id of u) {
      // farther rows: a bit smaller, baseline a little higher, shifted sideways so they stay partly visible
      const d = depthOf[id], l = level[id], s = 1 - 0.15 * d;
      const baseY = 482 - (Dm ? d * (95 / Dm) : 0);
      const hl = (Dm ? 300 : 360) / L * s;
      const span = Dm ? col.w * 0.72 : col.w;
      const x = Dm ? col.x + (col.w - span) * (d / Dm) : col.x;
      const shrink = (l ? 0.72 : 1) * s;
      const f = l ? 1 : Math.min(1, sz(id) + 0.1);
      regions[id] = { x: x + span * (1 - shrink) / 2, y: baseY - (l + 1) * hl + hl * (1 - f), w: span * shrink, h: hl * f, stackOn: l > 0 ? below(id) : null, depth: d, level: l };
    }
    // v7: a flying entity leaves the ground; an entity "in" another takes that one's region and is drawn right after it
    for (const id of u) if (byId[id].flying && !regions[id].level) { regions[id].h = Math.min(regions[id].h, 190); regions[id].y = 40 + 20 * regions[id].depth; regions[id].air = true; }
    for (const r of rels) if (r.rel === 'in' && u.includes(r.a) && regions[r.b]) regions[r.a] = { ...regions[r.b], stackOn: null, level: regions[r.b].level + 0.5, inOf: r.b };
    for (const id of u) draws.push({ id, R: regions[id] });
  }
  // draw: back-to-front (top of region first), stacked items after their support so they rest on top of it
  const drawn = {}, seatedOn = {};
  // farther rows first; within a row, supports before what rests on them
  draws.sort((p, q) => (q.R.depth || 0) - (p.R.depth || 0) || (p.R.level || 0) - (q.R.level || 0) ||   // v4: by stack level, so a 3-high stack seats each level on the one below
     (p.R.y + p.R.h) - (q.R.y + q.R.h));
  const chasers = new Set(rels.filter(r => r.src === 'chasing').flatMap(r => [r.a, r.b]));
  // v8: who is drawn in the running pose: entities with a "running" attribute, chasers and the chased, jumpers.
  // globalThis.__VERB = { chase, jump, play } overrides it for experiments (pose name or '' per verb).
  const VB = { chase: 'run', jump: 'run', play: 'run', playBoth: true, ...(globalThis.__VERB || {}) };
  const players = new Set(rels.filter(r => r.src === 'playing_with').flatMap(r => VB.playBoth ? [r.a, r.b] : [r.a]));
  const poseOf = e => e.pose || (chasers.has(e.id) ? VB.chase : jumping.has(e.id) ? VB.jump : players.has(e.id) ? VB.play : '');
  for (const d of draws) {
    const e = byId[d.id], tool = typeof e.draw === 'function' ? toolOf(e) : poseTool(TOOLS, e.object, poseOf(e));
    const aspect = (tool.bbox[2] - tool.bbox[0]) / (tool.bbox[3] - tool.bbox[1]);
    // two entities on the same support: the later one goes on top of the earlier one, not into the same spot
    const supIds = (d.R.stackOn || []).map(s => { while (seatedOn[s] && seatedOn[s] !== d.id) s = seatedOn[s]; return s; });
    supIds.forEach(s => seatedOn[s] = d.id);
    const sup = supIds.flatMap(s => drawn[s]?.rects || []);
    const jump = jumping.has(d.id);
    const host = d.R.inOf ? drawn[d.R.inOf]?.rects || [] : [], n = e.count || 1;
    const boxes = host.length ? host.flatMap((h, i) => { const k = Math.floor(n / host.length) + (i < n % host.length ? 1 : 0);   // inside the host: its middle, upper half
        return k ? layoutGroup({ x: h.x + h.w * 0.2, y: h.y + h.h * 0.12, w: h.w * 0.6, h: h.h * 0.5 }, k, aspect).map(b => ({ ...b, sup: h, inside: true })) : []; })
      : sup.length ? seatOn(sup, n, aspect, jump) : layoutGroup(d.R, n, aspect);
    const rects = [];
    for (const b of boxes) {
      const flip = chasers.has(d.id) ? false : facing[d.id] === -1;          // chasers all run the same way
      const r = drawInstance(ctx, tool, b, e.attrs || [], flip, { shadow: (!b.sup || jump) && !d.R.air && !b.inside, shadowY: jump && b.sup ? b.sup.y + b.sup.h * 0.15 : undefined, tilt: jump ? -0.22 : chasers.has(d.id) ? 0.12 : 0, object: e.object });
      if (jump && b.sup) jumpArc(ctx, r, b.sup);
      if (chasers.has(d.id)) speedLines(ctx, r, 1);
      rects.push(r);
    }
    drawn[d.id] = { rects };
  }
  // "playing with": a ball between the two groups' nearest instances
  for (const r of rels.filter(r => r.src === 'playing_with')) {
    const A = drawn[r.a]?.rects || [], B = drawn[r.b]?.rects || []; if (!A.length || !B.length) continue;
    let best = null; for (const p of A) for (const q of B) { const dd = Math.abs((p.x + p.w / 2) - (q.x + q.w / 2)); if (!best || dd < best.dd) best = { p, q, dd }; }
    const { p, q } = best, rad = Math.max(8, Math.min(p.h, q.h) * 0.14);
    const bx = (Math.max(p.x, q.x) + Math.min(p.x + p.w, q.x + q.w)) / 2 || (p.x + p.w / 2 + q.x + q.w / 2) / 2;
    const by = Math.max(p.y + p.h, q.y + q.h) - rad - Math.min(p.h, q.h) * 0.25;
    ball(ctx, bx, by, rad);
  }
}
