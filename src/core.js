// core.js — L0 drawing tools (level 0 of the tool system; see analysis/RESEARCH.md, Track 3).
// core(ctx) returns the tools bound to one 2D canvas context. A program starts with
//   const { fillBox, linGrad, fillPath, ... } = core(ctx);
// Each tool runs a fixed sequence of context operations, the sequence that teacher programs spell out by hand in most
// images (toollib/results/idioms.json). Styles are set on the context and stay set, exactly as the spelled-out
// statements leave them, so a rewritten program draws the same pixels (checked by toollib/tools/verify_rewrite.mjs).
//
// Paints
//   linGrad(x0, y0, x1, y1, o1, c1, o2, c2, ...)          linear gradient with colour stops
//   radGrad(x0, y0, r0, x1, y1, r1, o1, c1, ...)          radial gradient with colour stops
// Shapes (style = colour or gradient; null keeps the context's current style or width)
//   fillBox(style, x, y, w, h)                            filled rectangle
//   fillEll(style, x, y, rx, ry, rot = 0)                 filled ellipse
//   fillCirc(style, x, y, r)                              filled circle
//   line(style, width, x1, y1, x2, y2)                    stroked segment
//   fillPath(style, ...cmds)                              filled path
//   strokePath(style, width, ...cmds)                     stroked path
//   drawPath(fill, stroke, width, ...cmds)                path filled, then stroked
//   path(...cmds)                                         only builds the path (beginPath + cmds); paint it yourself
// Path commands, as in SVG: 'M',x,y  'L',x,y  'H',x  'V',y  'C',x1,y1,x2,y2,x,y  'S',x2,y2,x,y  'Q',x1,y1,x,y  'T',x,y  'Z'
//   (lower case = relative to the current point), plus the canvas shapes:
//   'A',x,y,r,a0,a1 (arc; 'AC' adds the counter-clockwise flag)   'E',x,y,rx,ry,rot,a0,a1 (ellipse; 'EC' adds the flag)
//   'R',x,y,w,h (rect)   'RR',x,y,w,h,radii (roundRect)   'AT',x1,y1,x2,y2,r (arcTo)
// Forgiving forms, all seen when a model writes the calls (out/tooluse_ge2; none changes what a correct call draws):
//   - a path given as one SVG string: fillPath(style, "M0 294 Q94 254 180 289 T355 281 Z")
//   - coordinates after a finished command repeat it ('M' repeats as 'L'); a path that starts with numbers starts with 'M'
//   - only numbers: 3 = circle (x, y, r); 4 = rectangle (x, y, w, h), or a segment (x1, y1, x2, y2) in strokePath
//   - strokePath without a width and drawPath without a stroke or width, when a path command sits in that place
//   - the tools called without `= core(ctx)`: they are also globals (and properties of `core`) that draw on the context
//     of the last core(ctx) call or, with none, on the last 2D context made for a canvas that is on the page
function core(ctx) {
  core.ctx = ctx;
  const TAU = Math.PI * 2;
  const stops = (g, s, i) => { for (; i < s.length; i += 2) g.addColorStop(s[i], s[i + 1]); return g; };
  const N = core.N;
  // Builds the path on the context. kind: 'f' filled, 's' stroked, 0 path(). Returns a Path2D for an SVG string (when painted here).
  const run = (c, i, kind) => {
    ctx.beginPath();
    let op = null, start = typeof c[i] === 'number';
    if (start) {
      let k = i; while (k < c.length && typeof c[k] === 'number') k++;
      if (k === c.length && k - i === 3) { ctx.arc(c[i], c[i + 1], c[i + 2], 0, TAU); return; }
      if (k === c.length && k - i === 4) { if (kind === 's') { ctx.moveTo(c[i], c[i + 1]); ctx.lineTo(c[i + 2], c[i + 3]); } else ctx.rect(c[i], c[i + 1], c[i + 2], c[i + 3]); return; }
    } else if (typeof c[i] === 'string' && c[i].length > 2) {
      const d = Array.prototype.slice.call(c, i).join(' ');
      if (kind) return new Path2D(d);
      c = (d.match(/[a-zA-Z]|-?(?:\d+\.?\d*|\.\d+)(?:e[-+]?\d+)?/g) || []).map(t => isNaN(t) ? t : +t); i = 0;
    }
    let x = 0, y = 0, sx = 0, sy = 0, px = 0, py = 0, prev = '';   // current point, subpath start, last control point, last command
    while (i < c.length) {
      if (typeof c[i] !== 'number') op = c[i++];
      else if (start || op === null || op === 'Z' || op === 'z') op = 'M';
      else if (op === 'M') op = 'L'; else if (op === 'm') op = 'l';
      start = false;
      let U = op, ox = 0, oy = 0;
      if (N[op] === undefined && typeof op === 'string' && core.REL[U = op.toUpperCase()]) { ox = x; oy = y; }
      switch (U) {
        case 'M': ctx.moveTo(x = sx = ox + c[i], y = sy = oy + c[i + 1]); i += 2; break;
        case 'L': ctx.lineTo(x = ox + c[i], y = oy + c[i + 1]); i += 2; break;
        case 'H': ctx.lineTo(x = ox + c[i], y); i += 1; break;
        case 'V': ctx.lineTo(x, y = oy + c[i]); i += 1; break;
        case 'C': { const a = ox + c[i], b = oy + c[i + 1]; ctx.bezierCurveTo(a, b, px = ox + c[i + 2], py = oy + c[i + 3], x = ox + c[i + 4], y = oy + c[i + 5]); i += 6; break; }
        case 'S': { const a = prev === 'C' || prev === 'S' ? 2 * x - px : x, b = prev === 'C' || prev === 'S' ? 2 * y - py : y;
          ctx.bezierCurveTo(a, b, px = ox + c[i], py = oy + c[i + 1], x = ox + c[i + 2], y = oy + c[i + 3]); i += 4; break; }
        case 'Q': ctx.quadraticCurveTo(px = ox + c[i], py = oy + c[i + 1], x = ox + c[i + 2], y = oy + c[i + 3]); i += 4; break;
        case 'T': { const q = prev === 'Q' || prev === 'T'; px = q ? 2 * x - px : x; py = q ? 2 * y - py : y; ctx.quadraticCurveTo(px, py, x = ox + c[i], y = oy + c[i + 1]); i += 2; break; }
        case 'Z': ctx.closePath(); x = sx; y = sy; break;
        case 'A': ctx.arc(c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4]); x = c[i] + c[i + 2] * Math.cos(c[i + 4]); y = c[i + 1] + c[i + 2] * Math.sin(c[i + 4]); i += 5; break;
        case 'AC': ctx.arc(c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5]); x = c[i] + c[i + 2] * Math.cos(c[i + 4]); y = c[i + 1] + c[i + 2] * Math.sin(c[i + 4]); i += 6; break;
        case 'E': ctx.ellipse(c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5], c[i + 6]); x = c[i]; y = c[i + 1]; i += 7; break;
        case 'EC': ctx.ellipse(c[i], c[i + 1], c[i + 2], c[i + 3], c[i + 4], c[i + 5], c[i + 6], c[i + 7]); x = c[i]; y = c[i + 1]; i += 8; break;
        case 'R': ctx.rect(x = sx = c[i], y = sy = c[i + 1], c[i + 2], c[i + 3]); i += 4; break;
        case 'RR': ctx.roundRect(x = sx = c[i], y = sy = c[i + 1], c[i + 2], c[i + 3], c[i + 4]); i += 5; break;
        case 'AT': ctx.arcTo(c[i], c[i + 1], x = c[i + 2], y = c[i + 3], c[i + 4]); i += 5; break;
        default: throw new Error('core: unknown path command ' + op);
      }
      prev = U;
    }
  };
  const fs = s => { if (s != null) ctx.fillStyle = s; };
  const ss = (s, w) => { if (s != null) ctx.strokeStyle = s; if (w != null) ctx.lineWidth = w; };
  const cmd = core.isCmd;
  return {
    linGrad(x0, y0, x1, y1) { return stops(ctx.createLinearGradient(x0, y0, x1, y1), arguments, 4); },
    radGrad(x0, y0, r0, x1, y1, r1) { return stops(ctx.createRadialGradient(x0, y0, r0, x1, y1, r1), arguments, 6); },
    fillBox(style, x, y, w, h) { fs(style); ctx.fillRect(x, y, w, h); },
    fillEll(style, x, y, rx, ry, rot) { fs(style); ctx.beginPath(); ctx.ellipse(x, y, rx, ry, arguments.length < 6 ? 0 : rot, 0, TAU); ctx.fill(); },   // an explicit undefined stays undefined: canvas then skips the ellipse, as it did in the original
    fillCirc(style, x, y, r) { fs(style); ctx.beginPath(); ctx.arc(x, y, r, 0, TAU); ctx.fill(); },
    line(style, width, x1, y1, x2, y2) { ss(style, width); ctx.beginPath(); ctx.moveTo(x1, y1); ctx.lineTo(x2, y2); ctx.stroke(); },
    fillPath(style) { fs(style); const p = run(arguments, 1, 'f'); p ? ctx.fill(p) : ctx.fill(); },
    strokePath(style, width) { const w = !cmd(width); ss(style, w ? width : null); const p = run(arguments, w ? 2 : 1, 's'); p ? ctx.stroke(p) : ctx.stroke(); },
    drawPath(fill, stroke, width) {
      fs(fill);
      if (cmd(stroke) || typeof stroke === 'number') { const p = run(arguments, 1, 'f'); p ? ctx.fill(p) : ctx.fill(); return; }   // drawPath(fill, ...cmds)
      const w = !cmd(width); ss(stroke, w ? width : null);
      const p = run(arguments, w ? 3 : 2, 'f'); if (p) { ctx.fill(p); ctx.stroke(p); } else { ctx.fill(); ctx.stroke(); }
    },
    path() { run(arguments, 0, 0); },
    ...core.more,   // the object and scene tools, when toollib/core/bundle.js is loaded: `const { drawScene } = core(ctx)` also works
  };
}
core.N = { M: 2, L: 2, H: 1, V: 1, C: 6, S: 4, Q: 4, T: 2, Z: 0, A: 5, AC: 6, E: 7, EC: 8, R: 4, RR: 5, AT: 5 };
core.REL = { M: 1, L: 1, H: 1, V: 1, C: 1, S: 1, Q: 1, T: 1, Z: 1 };
core.isCmd = v => typeof v === 'string' && (core.N[v] !== undefined || (v.length === 1 && core.REL[v.toUpperCase()] === 1) || /^\s*[Mm]\s*[-.\d]/.test(v));
core.more = {};
core.NAMES = ['linGrad', 'radGrad', 'fillBox', 'fillEll', 'fillCirc', 'line', 'fillPath', 'strokePath', 'drawPath', 'path'];
(() => {   // the tools as globals and as core.<name>, for programs that never wrote `= core(ctx)`
  if (typeof HTMLCanvasElement === 'undefined') return;
  const get = HTMLCanvasElement.prototype.getContext; let made = [], bound = null, tools = null;
  HTMLCanvasElement.prototype.getContext = function (type) { const c = get.apply(this, arguments); if (type === '2d' && c && !made.includes(c)) { made.push(c); if (made.length > 64) made.shift(); } return c; };
  const current = () => {
    let c = core.ctx && core.ctx.canvas && core.ctx.canvas.isConnected ? core.ctx : null;
    for (let k = made.length - 1; !c && k >= 0; k--) if (made[k].canvas.isConnected) c = made[k];
    c = c || core.ctx || made[made.length - 1];
    if (c !== bound) { const keep = core.ctx; tools = core(c); core.ctx = keep; bound = c; }
    return tools;
  };
  for (const n of core.NAMES) { core[n] = function () { return current()[n].apply(null, arguments); }; if (!(n in globalThis)) globalThis[n] = core[n]; }
})();
// Forgiving: a program that never made its context ("ctx is not defined") gets the one of the last canvas on the page.
if (!('ctx' in globalThis)) Object.defineProperty(globalThis, 'ctx', { configurable: true, get() { const cs = document.querySelectorAll('canvas'); return cs.length ? cs[cs.length - 1].getContext('2d') : undefined; } });
