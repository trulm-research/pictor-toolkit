async function render(stage) {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 512;
  stage.appendChild(canvas);
  const ctx = canvas.getContext("2d");

  const W = 512, H = 512;

  // Sunrise sky
  const sky = ctx.createLinearGradient(0, 0, 0, 320);
  sky.addColorStop(0, "#6f91bd");
  sky.addColorStop(0.38, "#b7b5bf");
  sky.addColorStop(0.68, "#f3b57d");
  sky.addColorStop(1, "#f8d59d");
  ctx.fillStyle = sky;
  ctx.fillRect(0, 0, W, 330);

  // Soft sunrise glow
  const glow = ctx.createRadialGradient(118, 225, 4, 118, 225, 145);
  glow.addColorStop(0, "rgba(255,238,175,.95)");
  glow.addColorStop(.35, "rgba(255,205,137,.5)");
  glow.addColorStop(1, "rgba(255,190,120,0)");
  ctx.fillStyle = glow;
  ctx.fillRect(0, 80, 280, 280);

  // Sun
  ctx.fillStyle = "rgba(255,236,170,.95)";
  ctx.beginPath();
  ctx.arc(113, 220, 22, 0, Math.PI * 2);
  ctx.fill();

  // Wispy clouds
  function cloud(x, y, s, alpha) {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.fillStyle = "#f4e9df";
    ctx.beginPath();
    ctx.ellipse(x, y, 39 * s, 10 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x - 24 * s, y + 1, 20 * s, 8 * s, 0, 0, Math.PI * 2);
    ctx.ellipse(x + 20 * s, y - 3, 26 * s, 12 * s, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }
  cloud(360, 91, .9, .34);
  cloud(235, 137, .55, .2);
  cloud(452, 175, .5, .16);

  // Distant mountain range
  ctx.fillStyle = "#78889b";
  ctx.beginPath();
  ctx.moveTo(0, 280);
  ctx.lineTo(34, 231);
  ctx.lineTo(63, 260);
  ctx.lineTo(106, 190);
  ctx.lineTo(140, 247);
  ctx.lineTo(184, 176);
  ctx.lineTo(224, 244);
  ctx.lineTo(278, 150);
  ctx.lineTo(321, 228);
  ctx.lineTo(357, 183);
  ctx.lineTo(405, 254);
  ctx.lineTo(448, 164);
  ctx.lineTo(512, 235);
  ctx.lineTo(512, 317);
  ctx.lineTo(0, 317);
  ctx.closePath();
  ctx.fill();

  // Mountain sunlit faces
  ctx.fillStyle = "rgba(230,204,184,.52)";
  ctx.beginPath();
  ctx.moveTo(106, 190); ctx.lineTo(126, 231); ctx.lineTo(140, 247); ctx.lineTo(184, 176); ctx.lineTo(166, 226); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(278, 150); ctx.lineTo(306, 217); ctx.lineTo(321, 228); ctx.lineTo(357, 183); ctx.lineTo(338, 211); ctx.closePath(); ctx.fill();
  ctx.beginPath();
  ctx.moveTo(448, 164); ctx.lineTo(472, 215); ctx.lineTo(487, 232); ctx.lineTo(512, 235); ctx.lineTo(512, 257); ctx.lineTo(467, 219); ctx.closePath(); ctx.fill();

  // Dark far foothills
  ctx.fillStyle = "#59705c";
  ctx.beginPath();
  ctx.moveTo(0, 285);
  ctx.quadraticCurveTo(55, 257, 111, 281);
  ctx.quadraticCurveTo(180, 246, 244, 279);
  ctx.quadraticCurveTo(315, 245, 380, 278);
  ctx.quadraticCurveTo(446, 242, 512, 272);
  ctx.lineTo(512, 347);
  ctx.lineTo(0, 347);
  ctx.closePath();
  ctx.fill();

  // Red barn in middle distance
  ctx.fillStyle = "rgba(37,38,29,.18)";
  ctx.beginPath();
  ctx.ellipse(250, 384, 150, 17, 0, 0, Math.PI * 2);
  ctx.fill();

  // barn side wall
  ctx.fillStyle = "#9d342b";
  ctx.beginPath();
  ctx.moveTo(159, 223);
  ctx.lineTo(321, 223);
  ctx.lineTo(350, 246);
  ctx.lineTo(350, 372);
  ctx.lineTo(159, 372);
  ctx.closePath();
  ctx.fill();

  // barn front
  ctx.fillStyle = "#b94434";
  ctx.beginPath();
  ctx.moveTo(135, 248);
  ctx.lineTo(159, 210);
  ctx.lineTo(293, 210);
  ctx.lineTo(321, 248);
  ctx.lineTo(321, 374);
  ctx.lineTo(135, 374);
  ctx.closePath();
  ctx.fill();

  // roof
  ctx.fillStyle = "#633a2e";
  ctx.beginPath();
  ctx.moveTo(119, 248);
  ctx.lineTo(159, 190);
  ctx.lineTo(294, 190);
  ctx.lineTo(337, 248);
  ctx.lineTo(316, 248);
  ctx.lineTo(292, 211);
  ctx.lineTo(160, 211);
  ctx.lineTo(139, 248);
  ctx.closePath();
  ctx.fill();

  // roof highlight and trim
  ctx.strokeStyle = "#d27a52";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(126, 244); ctx.lineTo(160, 197); ctx.lineTo(292, 197); ctx.lineTo(329, 244);
  ctx.stroke();

  // barn doors and windows
  ctx.fillStyle = "#572c26";
  ctx.fillRect(197, 277, 55, 97);
  ctx.strokeStyle = "#d06a4b";
  ctx.lineWidth = 4;
  ctx.strokeRect(197, 277, 55, 97);
  ctx.beginPath();
  ctx.moveTo(224, 277); ctx.lineTo(224, 374);
  ctx.moveTo(197, 320); ctx.lineTo(252, 320);
  ctx.stroke();
  ctx.fillStyle = "#f3c16a";
  ctx.fillRect(157, 264, 18, 18);
  ctx.fillRect(273, 264, 18, 18);
  ctx.fillStyle = "#63392e";
  ctx.fillRect(158, 265, 16, 16);
  ctx.fillRect(274, 265, 16, 16);
  ctx.fillStyle = "#f7d493";
  ctx.fillRect(160, 267, 12, 12);
  ctx.fillRect(276, 267, 12, 12);

  // Field
  const field = ctx.createLinearGradient(0, 310, 0, 512);
  field.addColorStop(0, "#6e874d");
  field.addColorStop(.48, "#78934d");
  field.addColorStop(1, "#405c36");
  ctx.fillStyle = field;
  ctx.fillRect(0, 337, 512, 175);

  // Field furrows
  ctx.save();
  ctx.globalAlpha = .3;
  ctx.strokeStyle = "#9caf62";
  ctx.lineWidth = 3;
  for (let y = 367; y < 512; y += 24) {
    ctx.beginPath();
    ctx.moveTo(0, y);
    ctx.quadraticCurveTo(145, y - 15, 290, y + 2);
    ctx.quadraticCurveTo(408, y + 12, 512, y - 3);
    ctx.stroke();
  }
  ctx.restore();

  // Grass texture
  ctx.strokeStyle = "rgba(31,62,31,.38)";
  ctx.lineWidth = 1;
  for (let i = 0; i < 180; i++) {
    const x = Math.random() * 512;
    const y = 345 + Math.random() * 165;
    const h = 2 + Math.random() * 8;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (Math.random() - .5) * 4, y - h);
    ctx.stroke();
  }

  // Tractor on the right
  drawObject(ctx, "tractor", 384, 286, 102, 102);

  // Cows in the foreground, grazing in front of barn
  drawObject(ctx, "cow", 82, 377, 132, 132, [], true);
  drawObject(ctx, "cow", 263, 392, 126, 126);

  // Foreground darker vignette
  const vignette = ctx.createLinearGradient(0, 425, 0, 512);
  vignette.addColorStop(0, "rgba(25,45,28,0)");
  vignette.addColorStop(1, "rgba(19,38,26,.25)");
  ctx.fillStyle = vignette;
  ctx.fillRect(0, 420, 512, 92);
}