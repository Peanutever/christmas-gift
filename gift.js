'use strict';

const $ = selector => document.querySelector(selector);
const canvas = $('#tree');
const ctx = canvas.getContext('2d');
const card = $('#card');
const content = $('#card-content');
const main = $('main');
const video = $('#camera-preview');
const defaults = { name: '亲爱的', letter: '', photos: [], videoClip: '' };
let gift = { ...defaults, ...JSON.parse($('#gift-data').textContent) };
let opened = false;
let scattered = false;
let spread = 0;
let turn = 0;
let zoom = 1;
let memory = 0;
let cameraStream, detector, cameraFrame;
let cameraAttempt = 0;
let cameraTimer;
let cameraLoading = false;
const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const defaultHint = '拖动转一转，看看树上藏了什么';
const pointers = new Map();
const tau = Math.PI * 2;
let seed = 4517;
const random = () => (seed = (1664525 * seed + 1013904223) >>> 0) / 4294967296;
const jitter = () => random() + random() + random() - 1.5;
const silver = ['#fffaff', '#f0e9f4', '#d4c4de', '#eedcf2'];
const sky = Array.from({ length: 1080 }, () => [random(), random(), random(), random()]);
const snow = Array.from({ length: 230 }, () => [random(), random(), random(), random()]);
const terrain = Array.from({ length: 22 }, (_, ring) => {
  const crest = ring % 3 === 1;
  return Array.from({ length: 230 + ring * 35 + (crest ? 290 : 0) }, () => [
    random() * tau, (ring + .75 + jitter() * (crest ? .31 : .92)) / 22, random(), random()
  ]);
});
const ribbonAngle = height => height * tau * 5.05 + .17 * Math.sin(height * tau * 2.1);
const ribbonRadius = height => .49 * (1 - height) ** .93;
const motes = Array.from({ length: 2850 }, (_, index) => {
  const ribbon = index % 4 !== 0;
  const filament = ribbon && index % 5 < 3;
  const height = random();
  const angle = ribbonAngle(height) + (ribbon ? jitter() * (filament ? .085 : .46) : random() * tau);
  const envelope = ribbonRadius(height);
  const radius = envelope * (ribbon ? 1 + jitter() * (filament ? .07 : .24) : Math.sqrt(random()) * 1.02);
  const depth = Math.cos(angle) * radius;
  const across = Math.sin(angle) * radius;
  const direction = random() * tau;
  const distance = .22 + random() ** .7 * 1.35;
  return {
    across, depth, height: height + jitter() * (filament ? .009 : .059),
    driftX: Math.cos(direction) * distance,
    driftY: Math.sin(direction) * distance * .68,
    hue: silver[index % silver.length],
    radius: .32 + random() ** 2.8 * 1.35,
    opacity: .21 + random() ** 1.1 * .76,
    phase: random() * tau,
    ribbon,
    filament,
    halo: index % 8 === 0
  };
});
const frames = Array.from({ length: 7 }, (_, i) => ({
  angle: i * 2.399,
  height: .17 + i * .111,
  radius: .29 + (i % 2) * .09
}));
let visibleFrames = [];
let memoryHintAt = null;
let memoryReveal = null;
let photoImages = [];
let openingStart = null;
const openingDuration = 5.6;
const embers = Array.from({ length: 285 }, () => [random(), random(), random(), random()]);
const groundSparks = Array.from({ length: 570 }, () => [random(), random(), random(), random()]);
const emberColors = ['#d72844', '#f45459', '#ff9380', '#ffd1aa', '#f04254'];
let lastRender;
let frameAverage = 16.7;
let renderBudget = 1;
let nextBudgetCheck = 0;
let layout;
const backdrop = document.createElement('canvas');
const backdropContext = backdrop.getContext('2d');
const ground = document.createElement('canvas');
const groundContext = ground.getContext('2d');

function syncPhotos() {
  photoImages = gift.photos.map(src => Object.assign(new Image(), { src }));
}
syncPhotos();

function glowSprite(color, strength, core = '#ffffff') {
  const sprite = document.createElement('canvas');
  sprite.width = sprite.height = 80;
  const paint = sprite.getContext('2d');
  const gradient = paint.createRadialGradient(40, 40, 0, 40, 40, 40);
  gradient.addColorStop(0, core);
  gradient.addColorStop(.10, core + strength);
  gradient.addColorStop(.34, color + '50');
  gradient.addColorStop(.65, color + '15');
  gradient.addColorStop(1, color + '00');
  paint.fillStyle = gradient;
  paint.fillRect(0, 0, 80, 80);
  return sprite;
}
const frostGlow = glowSprite('#dcd4ed', 'db');
const lilacGlow = glowSprite('#d8a4f5', '96');
const roseGlow = glowSprite('#ffd4cc', 'bc');
const emberGlow = glowSprite('#eb3749', 'c4', '#ff9a81');

function glow(paint, sprite, x, y, rx, ry = rx) {
  paint.drawImage(sprite, x - rx, y - ry, rx * 2, ry * 2);
}

function paintBackdrop(w, h, center, base, size) {
  const paint = backdropContext;
  paint.fillStyle = '#030204';
  paint.fillRect(0, 0, w, h);
  const skyHaze = paint.createRadialGradient(center, base, 0, center, base, Math.max(w * .53, h * .7));
  skyHaze.addColorStop(0, '#140b18');
  skyHaze.addColorStop(.42, '#070409');
  skyHaze.addColorStop(1, '#030204');
  paint.fillStyle = skyHaze;
  paint.fillRect(0, 0, w, h);

  const skyCount = w < 760 ? 430 : sky.length;
  for (let i = 0; i < skyCount; i++) {
    const [x, y, density, tone] = sky[i];
    paint.globalAlpha = (.17 + density * .73) * (1 - .27 * y);
    const radius = .34 + tone ** 3.6 * 1.46;
    if (i % 13 === 0) glow(paint, frostGlow, x * w, y * h, radius * 5);
    paint.fillStyle = silver[i % silver.length];
    paint.beginPath();
    paint.arc(x * w, y * h, radius, 0, tau);
    paint.fill();
  }
  paint.globalAlpha = 1;
}

function paintGround(w, h, center, base, size) {
  const paint = groundContext;
  paint.globalAlpha = .10;
  glow(paint, lilacGlow, center, base + size * .09, Math.max(w * .54, size * 1.38), h * .24);
  paint.globalAlpha = .12;
  glow(paint, roseGlow, center, base + size * .04, size * .44, size * .17);

  const reach = Math.max(w * .56, size * 1.46);
  const groundY = base + h * .034;
  for (let ring = 0; ring < terrain.length; ring++) {
    const crest = ring % 3 === 1;
    for (const [angle, radius, brightness, grain] of terrain[ring]) {
      const wave = radius + Math.sin(angle * 5 + ring * .16) * .007 + angle * .003;
      const distance = Math.cos(angle) * wave;
      const perspective = 1 / (1 - distance * .29);
      const x = center + Math.sin(angle) * wave * reach * perspective;
      const y = groundY + distance * h * (distance > 0 ? .218 : .074) * perspective;
      if (x < 0 || x > w || y > h) continue;
      paint.fillStyle = crest && grain < .48 ? '#ca9fd2' : silver[(ring + Math.floor(grain * 4)) % 4];
      const shimmer = .62 + .38 * Math.sin(angle * 8 + ring * .77) ** 2;
      paint.globalAlpha = (.10 + brightness ** 2 * (crest ? .91 : .48)) * shimmer * (1 - ring / 52);
      const dot = (.38 + grain ** 3 * 1.04) * perspective;
      paint.fillRect(x, y, dot, dot * .88);
    }
  }
  paint.globalAlpha = 1;
}

function fit() {
  const { width, height } = canvas.getBoundingClientRect();
  if (width < 1 || height < 1) return;
  const narrow = width <= 760;
  const cx = width * .5;
  const base = height * (narrow ? .741 : .635);
  const size = Math.min(width * (narrow ? .80 : .54), height * (narrow ? .332 : .455), 600);
  const ratio = Math.min(devicePixelRatio || 1, 2, Math.sqrt(3400000 / (width * height)));
  canvas.width = backdrop.width = ground.width = Math.round(width * ratio);
  canvas.height = backdrop.height = ground.height = Math.round(height * ratio);
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  backdropContext.setTransform(ratio, 0, 0, ratio, 0, 0);
  groundContext.setTransform(ratio, 0, 0, ratio, 0, 0);
  layout = { width, height, narrow, cx, base, size };
  paintBackdrop(width, height, cx, base, size);
  paintGround(width, height, cx, base, size);
}
new ResizeObserver(fit).observe(canvas);
fit();

function flare(x, y, radius, opacity) {
  ctx.globalAlpha = opacity;
  glow(ctx, frostGlow, x, y, radius * 1.55);
  ctx.fillStyle = '#fffaff';
  ctx.beginPath();
  ctx.moveTo(x, y - radius);
  ctx.quadraticCurveTo(x + radius * .14, y - radius * .14, x + radius * .76, y);
  ctx.quadraticCurveTo(x + radius * .14, y + radius * .14, x, y + radius);
  ctx.quadraticCurveTo(x - radius * .14, y + radius * .14, x - radius * .76, y);
  ctx.quadraticCurveTo(x - radius * .14, y - radius * .14, x, y - radius);
  ctx.fill();
}

function paintCrown(x, y, size, time, burst, light) {
  const radius = Math.max(14, size * .093) * (1 + burst * .27);
  ctx.globalAlpha = .78 * light;
  glow(ctx, frostGlow, x, y, radius * 3.35);
  flare(x, y, radius, (.98 - spread * .20) * light);
  for (let i = 0; i < 9; i++) {
    const a = i * 2.399 + time * .035;
    const orbit = radius * (1.28 + (i % 3) * .46);
    const alpha = .20 + .44 * Math.sin(time * (1.3 + i * .11) + i) ** 2;
    flare(x + Math.cos(a) * orbit, y + Math.sin(a) * orbit * .92, radius * (.11 + (i % 4) * .049), alpha * light);
  }
  ctx.globalAlpha = 1;
}

function paintMemoryPulse(x, y, width, age) {
  const glowLevel = ease(age, 0, .13) * (1 - ease(age, .19, .76));
  ctx.globalAlpha = glowLevel * .70;
  glow(ctx, roseGlow, x, y, width * 1.8);

  const radius = width * (.62 + ease(age, 0, .68) * .91);
  ctx.globalAlpha = glowLevel * .42;
  ctx.strokeStyle = '#f5dfc6';
  ctx.lineWidth = .8;
  ctx.beginPath();
  ctx.ellipse(x, y, radius, radius * 1.11, .11, 0, tau);
  ctx.stroke();
  for (let i = 0; i < 6; i++) {
    const angle = i * 2.399 - .48;
    const distance = width * (.73 + i % 3 * .18);
    const light = ease(age, i * .037, .16 + i * .037) * (1 - ease(age, .31, .78));
    flare(x + Math.cos(angle) * distance, y + Math.sin(angle) * distance,
      Math.max(1.8, width * (i % 2 ? .11 : .075)), light * .86);
  }
}

function paintFrames(cx, base, size, spin, time, hint) {
  visibleFrames = [];
  if (!opened) return;
  const revealAge = memoryReveal ? time - memoryReveal.start : Infinity;
  if (revealAge > .82) memoryReveal = null;
  const count = photoImages.length + Number(Boolean(gift.videoClip)) || 3;
  const positions = frames.slice(0, count).map((frame, index) => {
    const angle = frame.angle + spin;
    const side = index % 2 ? -1 : 1;
    const depth = Math.cos(angle) * frame.radius;
    const radius = frame.radius * (.7 + spread * .60);
    const emphasis = index === 0 ? hint : 0;
    const x = cx + size * (Math.sin(angle) * radius + side * (.24 + spread * .09)) * (1 - .17 * emphasis);
    const y = base - size * (frame.height + .07 * emphasis) + depth * size * .14 + Math.sin(time * 1.3 + index) * 6;
    return { x, y, depth, index, angle, emphasis };
  }).sort((a, b) => a.depth - b.depth);
  for (const { x, y, depth, index, angle, emphasis } of positions) {
    const image = photoImages[index];
    const isClip = Boolean(gift.videoClip) && index === photoImages.length;
    const w = (image || isClip ? Math.max(22, size * .090) : Math.max(14, size * .061)) * (1 + depth * .27 + .34 * emphasis);
    const h = w * 1.22;
    if (memoryReveal?.index === index) paintMemoryPulse(x, y, w, revealAge);
    ctx.globalAlpha = image || isClip ? .84 + Math.max(0, depth) * .16 : .61 + spread * .22;
    glow(ctx, lilacGlow, x, y, w * (1.4 + emphasis * .65));
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(Math.sin(angle) * .21);
    ctx.fillStyle = '#fbf1e3';
    ctx.fillRect(-w / 2, -h / 2, w, h);
    ctx.fillStyle = '#231923';
    ctx.fillRect(-w * .42, -h * .44, w * .84, w * .84);
    if (image?.complete && image.naturalWidth) {
      const source = Math.min(image.naturalWidth, image.naturalHeight);
      ctx.drawImage(image, (image.naturalWidth - source) / 2, (image.naturalHeight - source) / 2,
        source, source, -w * .42, -h * .44, w * .84, w * .84);
    } else if (isClip) {
      ctx.fillStyle = '#f4e3ff';
      ctx.beginPath();
      ctx.moveTo(-w * .13, -w * .19);
      ctx.lineTo(w * .18, -w * .01);
      ctx.lineTo(-w * .13, w * .17);
      ctx.fill();
    } else {
      flare(0, -h * .44 + w * .42, w * .23, .72);
    }
    ctx.restore();
    visibleFrames.push({ x, y, r: Math.max(14, w * .69), index });
  }
  ctx.globalAlpha = 1;
}

function progress(value, start, end) {
  return Math.max(0, Math.min(1, (value - start) / (end - start)));
}

function ease(value, start, end) {
  const t = progress(value, start, end);
  return t * t * (3 - 2 * t);
}

function paintEmber(cx, base, size, time, elapsed) {
  const opacity = 1 - ease(elapsed, .35, 1.32);
  if (opacity <= 0) return;
  const opening = ease(elapsed, 0, 1.36);
  const falling = ease(elapsed, .20, .95);
  const centerY = base - size * .46 * (1 - falling);
  const radius = size * (.097 + opening * .22);
  ctx.globalAlpha = opacity * .45;
  glow(ctx, emberGlow, cx, centerY, radius * 1.85);
  for (const [azimuth, depth, brightness, grain] of embers) {
    const latitude = (depth * 2 - 1) * radius;
    const shell = radius * Math.sqrt(1 - (depth * 2 - 1) ** 2);
    const angle = azimuth * tau + time * (.58 + grain * .55);
    const x = cx + Math.cos(angle) * shell * (.66 + grain * .40);
    const y = centerY + latitude * (.63 + grain * .37) + Math.sin(angle) * shell * .18;
    ctx.globalAlpha = opacity * (.26 + brightness * .72);
    ctx.fillStyle = emberColors[Math.floor(grain * emberColors.length)];
    const dot = .45 + brightness * 1.48;
    ctx.fillRect(x, y, dot, dot);
  }
  ctx.globalAlpha = 1;
}

function paintGroundWave(cx, base, size, width, height, elapsed) {
  const travel = progress(elapsed, .48, 2.38);
  if (travel <= 0 || travel >= 1) return;
  const radius = .035 + .98 * (1 - (1 - travel) ** 2);
  const reach = Math.max(width * .56, size * 1.46);
  const opacity = ease(travel, 0, .12) * (1 - ease(travel, .42, 1));
  const groundY = base + height * .034;
  for (const [angle, depth, brightness, grain] of groundSparks) {
    const ring = Math.max(.018, radius - depth * (.045 + travel * .13));
    const z = Math.cos(angle * tau) * ring;
    const perspective = 1 / (1 - z * .29);
    const x = cx + Math.sin(angle * tau) * ring * reach * perspective;
    const y = groundY + z * height * (z > 0 ? .218 : .074) * perspective;
    ctx.globalAlpha = opacity * (.21 + brightness * .75) * (1 - depth * .55);
    ctx.fillStyle = silver[Math.floor(grain * silver.length)];
    const dot = (.55 + grain ** 3 * 1.8) * perspective;
    ctx.fillRect(x, y, dot, dot);
    if (grain > .965) glow(ctx, frostGlow, x, y, dot * 4);
  }
  ctx.globalAlpha = 1;
}

function render(ms) {
  requestAnimationFrame(render);
  if (!layout) return;
  const dt = ms - (lastRender ?? ms - 16.7);
  lastRender = ms;
  if (cameraStream && layout.narrow) {
    if (dt < 180) frameAverage += (dt - frameAverage) * .055;
    if (ms >= nextBudgetCheck) {
      if (frameAverage > 29) renderBudget = Math.max(.45, renderBudget - .25);
      else if (frameAverage < 22) renderBudget = Math.min(1, renderBudget + .15);
      nextBudgetCheck = ms + 1000;
    }
  }
  const time = reducedMotion ? 0 : ms / 1000;
  const target = Number(scattered);
  spread += (target - spread) * (reducedMotion ? 1 : 1 - Math.exp(-Math.min(dt, 60) / 280));
  const { width, height, narrow, cx, base, size: initialSize } = layout;
  const size = initialSize * zoom;
  const lightFromMusic = reducedMotion ? 0 : musicLight();
  const hintAge = memoryHintAt === null ? 5 : (ms - memoryHintAt) / 1000;
  const memoryHint = reducedMotion ? 0 : ease(hintAge, .25, .95) * (1 - ease(hintAge, 1.6, 2.65));
  const elapsed = openingStart === null ? (opened ? openingDuration : 0) : (ms - openingStart) / 1000;
  if (openingStart !== null && elapsed >= openingDuration) finishOpening();
  const growth = ease(elapsed, 1.45, 3.83);
  const treeEdge = growth * 1.12 - .045;
  const starLight = ease(elapsed, 3.72, 4.25);
  const starPulse = starLight * (1 - ease(elapsed, 4.1, 4.85));
  const spin = turn + time * .21 + .74 - (1 - growth) * tau * .68;
  const skyLight = .27 + .73 * ease(elapsed, .64, 2.75);
  if (skyLight < 1) {
    ctx.fillStyle = '#030204';
    ctx.fillRect(0, 0, width, height);
  }
  ctx.globalAlpha = skyLight;
  ctx.drawImage(backdrop, 0, 0, width, height);
  const groundLight = ease(elapsed, .62, 2.43);
  if (groundLight > 0) {
    const reach = .23 + groundLight * .77;
    const origin = base + height * .034;
    ctx.globalAlpha = groundLight;
    ctx.drawImage(ground, cx * (1 - reach), origin * (1 - reach), width * reach, height * reach);
  }
  paintGroundWave(cx, base, size, width, height, elapsed);
  paintEmber(cx, base, size, time, elapsed);

  const snowCount = Math.round((narrow ? 127 : snow.length) * renderBudget);
  for (let i = 0; i < snowCount; i++) {
    const [startX, startY, speed, depth] = snow[i];
    const x = startX * width + Math.sin(time * .44 + startY * 10) * (5 + depth * 13);
    const y = (startY * height + time * (6 + speed * 16 + depth * 9)) % height;
    const r = .36 + depth ** 2.5 * 2.1;
    const diffuse = i % 8 === 0;
    ctx.globalAlpha = (diffuse ? .26 + depth * .27 : .20 + speed * .47) * skyLight;
    if (diffuse) {
      glow(ctx, frostGlow, x, y, r * (i % 24 ? 3.7 : 6.0));
    } else {
      ctx.fillStyle = silver[i % silver.length];
      ctx.beginPath();
      ctx.arc(x, y, r, 0, tau);
      ctx.fill();
    }
  }

  const baseLight = ease(elapsed, .44, 1.28);
  if (baseLight === 0) {
    ctx.globalAlpha = 1;
    return;
  }
  ctx.globalAlpha = (.155 * (1 - spread * .58) + starPulse * .19) * growth;
  glow(ctx, lilacGlow, cx, base - size * .38, size * .60, size * .79);
  ctx.globalAlpha = .81 * baseLight;
  glow(ctx, roseGlow, cx, base + size * .028, size * .16, size * .115);
  ctx.globalAlpha = (.17 + lightFromMusic * .15) * baseLight;
  glow(ctx, lilacGlow, cx, base + size * .02, size * .8, size * .24);

  const cosine = Math.cos(spin);
  const sine = Math.sin(spin);
  const driftWidth = narrow ? .52 : Math.min(1.75, width * .42 / size);
  const disperse = spread * (2 - spread);
  // A dim, broken core joins the tightly packed sparks on the front of the helix.
  ctx.globalAlpha = .31 * (1 - disperse);
  ctx.strokeStyle = '#f8eefd';
  ctx.lineWidth = Math.max(.7, size * .003);
  ctx.beginPath();
  let connected = false;
  for (let i = 0; i <= 340; i++) {
    const height = i / 340;
    if (height > treeEdge) break;
    const angle = ribbonAngle(height) + spin;
    const radius = ribbonRadius(height);
    const depth = Math.cos(angle) * radius;
    const x = cx + Math.sin(angle) * radius * size;
    const y = base + (-height + depth * .19) * size;
    const bright = depth > -.04 && Math.sin(i * .53 + time) > -.37;
    if (bright && connected) ctx.lineTo(x, y);
    else ctx.moveTo(x, y);
    connected = bright;
  }
  ctx.stroke();

  const count = narrow ? 2220 : motes.length;
  const edgeLight = (1 - ease(growth, .89, 1)) * .75;
  for (let i = 0; i < count; i++) {
    const p = motes[i];
    if (disperse > .4 && !p.filament && p.phase > tau * renderBudget) continue;
    const reveal = progress(treeEdge - p.height, 0, .06);
    if (reveal === 0) continue;
    const across = p.across * cosine + p.depth * sine;
    const depth = p.depth * cosine - p.across * sine;
    const x = cx + size * (across * (1 - .63 * disperse) + p.driftX * disperse * driftWidth);
    const y = base + size * (-p.height * (1 - .75 * disperse) - .40 * disperse + depth * .19 + p.driftY * disperse);
    const twinkle = Math.sin(p.phase + time * (1.7 + p.radius)) ** 2;
    const luminance = .64 + Math.max(-.26, depth * .67) + twinkle * .36;
    ctx.globalAlpha = Math.min(1, p.opacity * luminance * (p.filament ? 1.52 : p.ribbon ? 1.14 : .92)
      + starPulse * .19 + edgeLight * (1 - reveal)) * reveal;
    const radius = p.radius * Math.max(.78, Math.min(1.37, size / 345)) * (1 + depth * .4 + twinkle * .20);
    ctx.fillStyle = p.hue;
    if (p.halo && p.phase < tau * renderBudget) {
      glow(ctx, i % 3 ? frostGlow : lilacGlow, x, y, radius * (4 + twinkle * 1.8));
    }
    if (radius < .7) {
      ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    } else {
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, tau);
      ctx.fill();
    }
  }

  if (growth > 0 && growth < 1) {
    const front = Math.max(0, Math.min(1, treeEdge - .055));
    const angle = ribbonAngle(front) + spin;
    const radius = ribbonRadius(front);
    const x = cx + Math.sin(angle) * radius * size;
    const y = base + (-front + Math.cos(angle) * radius * .19) * size;
    const light = ease(growth, 0, .08) * (1 - ease(growth, .91, 1));
    ctx.globalAlpha = light * .82;
    glow(ctx, frostGlow, x, y, size * .07);
    flare(x, y, size * .014, light);
  }

  for (let i = 0; i < 18; i++) {
    const phase = i * 2.399;
    const radius = size * (.05 + (i / 17) * .71);
    const x = cx + Math.sin(phase + time * .29) * radius;
    const y = base + size * .04 + Math.cos(phase + time * .29) * radius * .22;
    const pulse = Math.sin(time * 1.4 + i * 3.1) ** 4;
    if (pulse > .34) flare(x, y, 2.3 + (i % 4) * .95, pulse * .62 * groundLight);
  }
  ctx.globalAlpha = 1;
  if (starLight > 0) paintCrown(cx, base - size * (1.055 - .045 * spread), size, time, starPulse + lightFromMusic * .55, starLight);
  if (openingStart === null) paintFrames(cx, base, size, spin, time, memoryHint);
}
requestAnimationFrame(render);

const musicButton = $('#music');
const AudioEngine = window.AudioContext || window.webkitAudioContext;
if (!AudioEngine) musicButton.hidden = true;

// Eight bars of melody over a softly arpeggiated accompaniment.
const melody = [
  [0, 76], [2, 79], [3, 81], [5, 79], [7, 76],
  [8, 74], [10, 79], [12, 83], [15, 79],
  [16, 76], [18, 81], [20, 84], [22, 83], [23, 81],
  [24, 79], [26, 76], [28, 77], [30, 72],
  [32, 74], [34, 77], [35, 81], [37, 83], [39, 81],
  [40, 79], [42, 74], [44, 77], [46, 74],
  [48, 76], [50, 79], [52, 84], [54, 81], [55, 79],
  [56, 77], [58, 74], [60, 72],
];
const chords = [
  [48, 55, 59, 64], [47, 55, 62, 67], [45, 52, 59, 64], [41, 53, 60, 64],
  [50, 57, 60, 65], [43, 55, 62, 65], [48, 55, 64, 67], [43, 55, 60, 62],
];
const musicStep = .43;
const musicVolume = .23;
let audioContext, musicGain, musicTimer;
let musicWanted = null;
let musicIndex = 0;
let nextMusicTime = 0;
let musicAudible = false;
const chimeTimes = [];

function soundNote(note, start, level, duration, partials) {
  const frequency = 440 * 2 ** ((note - 69) / 12);
  for (const [ratio, strength, decay] of partials) {
    const oscillator = audioContext.createOscillator();
    const envelope = audioContext.createGain();
    oscillator.frequency.value = frequency * ratio;
    envelope.gain.setValueAtTime(.0001, start);
    envelope.gain.exponentialRampToValueAtTime(level * strength, start + .018);
    envelope.gain.exponentialRampToValueAtTime(.0001, start + duration * decay);
    oscillator.connect(envelope);
    envelope.connect(musicGain);
    oscillator.start(start);
    oscillator.stop(start + duration * decay + .02);
  }
}

const bells = [[1, 1, 1], [2.01, .36, .58], [3.98, .10, .28]];
const accompaniment = [[1, 1, 1], [2, .15, .60]];

function scheduleMusic() {
  if (audioContext.state !== 'running') return;
  const now = audioContext.currentTime;
  nextMusicTime = Math.max(nextMusicTime, now + .02);
  while (nextMusicTime < now + .18) {
    const lead = melody.find(([step]) => step === musicIndex);
    if (lead) {
      soundNote(lead[1], nextMusicTime, .29, 1.55, bells);
      if (musicAudible && !reducedMotion) {
        while (chimeTimes.length && chimeTimes[0] < now - 1) chimeTimes.shift();
        chimeTimes.push(nextMusicTime);
      }
    }
    const chord = chords[Math.floor(musicIndex / 8)];
    if (musicIndex % 2 === 0) {
      const note = chord[Math.floor((musicIndex % 8) / 2)];
      soundNote(note, nextMusicTime, .22, 2.1, accompaniment);
    }
    musicIndex = (musicIndex + 1) % 64;
    nextMusicTime += musicStep;
  }
}

function musicLight() {
  if (!musicAudible) return 0;
  const now = audioContext.currentTime;
  let light = 0;
  for (const start of chimeTimes) {
    const age = now - start;
    if (age >= 0 && age < 1) light += ease(age, 0, .07) * (1 - ease(age, .10, .83));
  }
  return Math.min(1, light);
}

function syncMusic() {
  const active = musicWanted === true && audioContext?.state === 'running';
  musicButton.setAttribute('aria-pressed', String(active));
  musicButton.textContent = active ? '♪ 关闭音乐' : '♪ 开启音乐';
  if (!musicGain) return;
  const clip = card.open && content.querySelector('video');
  musicAudible = active && !document.hidden && !(clip && !clip.paused && !clip.ended);
  if (!musicAudible) chimeTimes.length = 0;
  const now = audioContext.currentTime;
  musicGain.gain.cancelScheduledValues(now);
  musicGain.gain.setTargetAtTime(musicAudible ? musicVolume : 0, now, .05);
}

async function setMusic(enabled) {
  if (!AudioEngine) return;
  musicWanted = enabled;
  if (!enabled) {
    clearInterval(musicTimer);
    musicTimer = undefined;
    syncMusic();
    return;
  }
  try {
    if (!audioContext) {
      audioContext = new AudioEngine();
      musicGain = audioContext.createGain();
      musicGain.gain.value = 0;
      musicGain.connect(audioContext.destination);
      audioContext.addEventListener('statechange', syncMusic);
    }
    await audioContext.resume();
    if (musicWanted && !musicTimer) {
      syncMusic();
      scheduleMusic();
      musicTimer = setInterval(scheduleMusic, 65);
    }
  } catch (error) {
    console.warn('Gift music could not start', error);
  }
  syncMusic();
}

musicButton.onclick = () => setMusic(musicButton.getAttribute('aria-pressed') !== 'true');
document.addEventListener('visibilitychange', syncMusic);

function node(tag, value) {
  const item = document.createElement(tag);
  item.textContent = value;
  return item;
}
let memoryCloseTimer;
function dismissCard() {
  if (!card.open || card.classList.contains('memory-closing')) return;
  if (reducedMotion || !card.classList.contains('memory-visible')) {
    card.close();
    return;
  }
  content.querySelector('video')?.pause();
  card.classList.add('memory-closing');
  card.classList.remove('memory-visible');
  memoryCloseTimer = setTimeout(() => card.close(), 360);
}

card.querySelector('.closer').addEventListener('submit', event => {
  event.preventDefault();
  dismissCard();
});
card.addEventListener('cancel', event => {
  event.preventDefault();
  dismissCard();
});
card.addEventListener('transitionend', event => {
  if (event.target === card && !event.pseudoElement && event.propertyName === 'opacity' &&
      card.classList.contains('memory-closing')) {
    card.close();
  }
});
card.addEventListener('close', () => {
  if (card.open) return;
  clearTimeout(memoryCloseTimer);
  content.querySelector('video')?.pause();
  card.classList.remove('photo-card', 'memory-visible', 'memory-closing');
  card.removeAttribute('aria-labelledby');
  syncMusic();
});
function show(...children) {
  content.querySelector('video')?.pause();
  content.replaceChildren(...children);
  if (!card.open) {
    card.showModal();
    if (card.classList.contains('photo-card')) {
      // Commit the initial opacity as the dialog enters the top layer.
      card.getBoundingClientRect();
      card.classList.add('memory-visible');
    }
  }
  syncMusic();
}
function greet() { $('#name').textContent = gift.name; }
function updateScatterButton(button, value) {
  button.setAttribute('aria-pressed', value);
  button.textContent = value ? '✦ 聚成圣诞树' : '✧ 星光散开';
}
function setScatter(value) {
  scattered = value;
  updateScatterButton($('#scatter'), value);
}
function resetCameraButton(button) {
  button.textContent = '开启隔空手势';
  button.setAttribute('aria-pressed', 'false');
  button.disabled = false;
}
function finishOpening() {
  openingStart = null;
  memoryHintAt = performance.now();
  main.classList.remove('unwrapping');
  if (document.activeElement === $('#skip-opening')) $('#scatter').focus();
}
$('#open').onclick = () => {
  if (musicWanted === null) setMusic(true);
  opened = true;
  main.classList.add('opened');
  $('#cover').hidden = true;
  $('#experience').hidden = false;
  if (reducedMotion) {
    $('#scatter').focus();
  } else {
    openingStart = performance.now();
    main.classList.add('unwrapping');
    $('#skip-opening').focus();
  }
};
$('#skip-opening').onclick = finishOpening;
greet();
$('#scatter').onclick = () => setScatter(!scattered);
$('#letter').onclick = () => show(node('h2','给你的一封信'), node('p',gift.letter));
$('#memory').onclick = function showMemory() {
  if (card.classList.contains('memory-closing')) return;
  memoryHintAt = null;
  const count = gift.photos.length + Number(Boolean(gift.videoClip));
  const heading = node('h2', '树上的一颗星');
  heading.id = 'memory-title';
  card.classList.add('photo-card');
  card.setAttribute('aria-labelledby', heading.id);
  const paper = node('figure', '');
  paper.className = 'memory-paper';
  const caption = node('figcaption', '');
  caption.className = 'memory-caption';
  caption.append(heading);
  if (!count) {
    paper.append(node('p', '我给这颗星留了一个愿望：\n下次下雪的时候，我们一起看。'), caption);
    show(paper);
    return;
  }
  const index = memory++ % count;
  if (!card.open && !reducedMotion) memoryReveal = { index, start: performance.now() / 1000 };
  const isClip = index === gift.photos.length;
  const media = node(isClip ? 'video' : 'img', '');
  const feedback = node('p', '');
  feedback.hidden = true;
  if (isClip) {
    media.controls = true;
    media.playsInline = true;
    media.preload = 'metadata';
    media.setAttribute('aria-label', '藏在树上的视频');
    media.addEventListener('error', () => {
      feedback.textContent = '这段视频无法播放。可试试用 H.264 编码的 MP4。';
      feedback.hidden = false;
    });
    for (const event of ['play', 'pause', 'ended', 'error']) media.addEventListener(event, syncMusic);
    media.src = gift.videoClip;
  } else {
    media.alt = '送给你的一张照片';
    media.src = gift.photos[index];
  }
  const frame = node('div', '');
  frame.className = 'memory-frame';
  frame.append(media);
  const next = node('button', '下一张');
  next.className = 'memory-next';
  next.onclick = showMemory;
  heading.textContent = isClip ? '藏在树上的视频' : '藏在树上的回忆';
  if (count > 1) {
    const position = node('span', `${index + 1} / ${count}`);
    position.setAttribute('aria-label', `第 ${index + 1} 项，共 ${count} 项`);
    caption.append(position);
  }
  paper.append(frame, caption);
  show(paper, feedback, ...(count > 1 ? [next] : []));
};

let tapStart;
canvas.addEventListener('pointerup',event=>{
  if(!tapStart || pointers.size!==1 || Math.hypot(event.clientX-tapStart[0],event.clientY-tapStart[1])>12) return;
  const rect=canvas.getBoundingClientRect();
  const hit=visibleFrames.slice().reverse().find(p=>Math.hypot(event.clientX-rect.left-p.x,event.clientY-rect.top-p.y)<p.r);
  if(hit) { memory=hit.index; $('#memory').click(); }
});
canvas.addEventListener('pointerdown', event => {
  if (!opened || openingStart !== null) return;
  tapStart = pointers.size ? null : [event.clientX,event.clientY];
  canvas.setPointerCapture(event.pointerId);
  pointers.set(event.pointerId,[event.clientX,event.clientY]);
});
function gap() {
  const [a,b] = pointers.values();
  return Math.hypot(a[0]-b[0],a[1]-b[1]);
}
canvas.addEventListener('pointermove', event => {
  const before = pointers.get(event.pointerId);
  if (!before) return;
  const lastGap = pointers.size === 2 ? gap() : 0;
  pointers.set(event.pointerId,[event.clientX,event.clientY]);
  if (pointers.size === 1) turn += (event.clientX - before[0]) * .012;
  if (lastGap > 0) zoom = Math.max(.74,Math.min(1.22,zoom * gap() / lastGap));
});
for (const type of ['pointerup','pointercancel','lostpointercapture']) {
  canvas.addEventListener(type, event => pointers.delete(event.pointerId));
}

function stopCamera(message) {
  cameraAttempt++;
  clearTimeout(cameraTimer);
  cameraLoading = false;
  cancelAnimationFrame(cameraFrame);
  cameraStream?.getTracks().forEach(track => track.stop());
  cameraStream = null;
  video.srcObject = null;
  video.hidden = true;
  frameAverage = 16.7;
  renderBudget = 1;
  nextBudgetCheck = 0;
  detector?.close();
  detector = null;
  resetCameraButton($('#camera'));
  if (message) $('#hint').textContent = message;
}
async function loadGestureModel(attempt) {
  const root = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.3/';
  const { FilesetResolver, HandLandmarker } = await import(new URL('+esm', root).href);
  if (attempt !== cameraAttempt) return null;
  const files = await FilesetResolver.forVisionTasks(new URL('wasm', root).href);
  if (attempt !== cameraAttempt) return null;
  return HandLandmarker.createFromOptions(files, {
    baseOptions: { modelAssetPath: 'https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task' },
    runningMode: 'VIDEO',
    numHands: 1,
  });
}

$('#camera').onclick = async () => {
  if (cameraLoading || cameraStream) {
    stopCamera(defaultHint);
    return;
  }
  if (!navigator.mediaDevices?.getUserMedia) {
    $('#hint').textContent = '当前页面无法开启摄像头，可以继续触屏操作';
    return;
  }
  const attempt = ++cameraAttempt;
  cameraLoading = true;
  $('#camera').textContent = '取消开启手势';
  let stage = 'permission';
  $('#hint').textContent = '正在请求前置摄像头权限';
  try {
    const stream = await navigator.mediaDevices.getUserMedia({video:{facingMode:'user',width:{ideal:480},height:{ideal:360}},audio:false});
    if (attempt !== cameraAttempt) {
      stream.getTracks().forEach(track => track.stop());
      return;
    }
    cameraStream = stream;
    stage = 'video';
    $('#hint').textContent = '相机已授权，正在等待画面';
    video.hidden = false;
    video.muted = true;
    video.playsInline = true;
    video.srcObject = stream;
    cameraTimer = setTimeout(() => stopCamera('已授权，但相机画面未能启动。请重新开启手势。'), 10000);
    await video.play();
    if (attempt !== cameraAttempt) return;
    clearTimeout(cameraTimer);
    stage = 'model';
    $('#hint').textContent = '正在加载手势模型，首次开启可能较慢';
    cameraTimer = setTimeout(() => stopCamera('手势模型下载超时。请换个网络后重试。'), 60000);
    const model = await loadGestureModel(attempt);
    if (attempt !== cameraAttempt) { model?.close(); return; }
    clearTimeout(cameraTimer);
    detector = model;
    cameraLoading = false;
    const frame = document.createElement('canvas');
    const frameContext = frame.getContext('2d');
    $('#camera').textContent = '关闭隔空手势';
    $('#camera').setAttribute('aria-pressed','true');
    $('#hint').textContent = '模型已就绪，正在等待相机画面';
    let handDetected = null;
    let lastFrameAt = performance.now();
    let last = 0, previous = '', frameTime = -1;
    let pinched = false;
    let filteredGap, filteredExtension;
    let candidate = '', candidateSince = 0, lastHandAt = -Infinity;
    const gestureHold = { pinch: 90, release: 90, open: 90, close: 135 };
    const distance = (a,b) => Math.hypot((a.x-b.x) * video.videoWidth, (a.y-b.y) * video.videoHeight);
    const detect = time => {
      if (time - lastFrameAt > 8000) {
        stopCamera('摄像头画面没有更新。请关闭占用相机的应用，再重新开启手势。');
        return;
      }
      if (time - last > (renderBudget < .7 ? 110 : 85) && video.readyState >= 2 && video.videoWidth && video.videoHeight && video.currentTime !== frameTime) {
        last = time;
        lastFrameAt = time;
        frameTime = video.currentTime;
        try {
          // Pass canvas pixels to MediaPipe so its texture upload does not depend on Safari's live video path.
          if (frame.width !== video.videoWidth || frame.height !== video.videoHeight) {
            frame.width = video.videoWidth;
            frame.height = video.videoHeight;
          }
          frameContext.drawImage(video, 0, 0, frame.width, frame.height);
          const p = detector.detectForVideo(frame,time).landmarks[0];
          const palm = p ? Math.max(distance(p[0], p[9]), distance(p[5], p[17]) * .8) : 0;
          if (palm > Math.min(video.videoWidth, video.videoHeight) * .032) {
            lastHandAt = time;
            const extension = [8, 12, 16, 20].reduce((sum, i) => sum + distance(p[0], p[i]), 0) / (4 * palm);
            const gap = distance(p[4], p[8]) / palm;
            filteredGap = filteredGap === undefined ? gap : filteredGap * .28 + gap * .72;
            filteredExtension = filteredExtension === undefined ? extension : filteredExtension * .28 + extension * .72;

            let next = '';
            if (pinched) {
              if (filteredGap > .48) next = 'release';
            } else if (filteredExtension >= 1.5 && filteredGap < .35) {
              next = 'pinch';
            } else if (!card.open) {
              next = filteredExtension < 1.5 ? 'close' : filteredExtension > 1.7 ? 'open' : '';
            }
            if (next !== candidate) {
              candidate = next;
              candidateSince = time;
            }
            if (!next && !pinched && !card.open) previous = '';
            if (next && time - candidateSince >= gestureHold[next]) {
              if (next === 'pinch') {
                pinched = true;
                previous = '';
                if (!card.open) $('#memory').click();
                else if (content.querySelector('#memory-title')) dismissCard();
              } else if (next === 'release') {
                pinched = false;
              } else if (next !== previous) {
                setScatter(next === 'open');
                previous = next;
              }
            }
          } else {
            candidate = '';
            if (time - lastHandAt > 450) {
              filteredGap = filteredExtension = undefined;
              previous = '';
            }
          }
          const detected = time - lastHandAt < 450;
          if (detected !== handDetected) {
            handDetected = detected;
            $('#hint').textContent = detected ? '已识别到手 · 握拳聚合 · 张手散开 · 捏合开关彩蛋' : '把手放到前置摄像头前';
          }
        } catch (error) {
          console.warn('Gesture frame processing failed', error);
          stopCamera('相机画面已启动，但手势识别处理失败。可以继续触屏操作。');
          return;
        }
      }
      cameraFrame = requestAnimationFrame(detect);
    };
    cameraFrame = requestAnimationFrame(detect);
  } catch (error) {
    if (attempt !== cameraAttempt) return;
    console.warn('Gesture startup failed:', stage, error);
    const message = stage === 'model' ? '手势模型加载失败。请检查网络后重试。'
      : stage === 'video' ? '相机已授权，但画面无法播放。请重新开启手势。'
      : error.name === 'NotAllowedError' ? '摄像头未获授权。请在 Safari 网站设置里允许摄像头后重试。'
      : '摄像头无法启动。请确认没被其他应用占用后重试。';
    stopCamera(message);
  }
};
document.addEventListener('visibilitychange', () => {
  if (document.hidden) stopCamera(defaultHint);
});

function field(label,input) {
  const wrapper = node('label',label);
  wrapper.append(input);
  return wrapper;
}
async function compress(file) {
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const size = Math.min(1,1000 / Math.max(image.width,image.height));
    const paper = document.createElement('canvas');
    paper.width = Math.max(1,Math.round(image.width * size));
    paper.height = Math.max(1,Math.round(image.height * size));
    const drawing = paper.getContext('2d');
    drawing.fillStyle = '#f8ecd8';
    drawing.fillRect(0,0,paper.width,paper.height);
    drawing.drawImage(image,0,0,paper.width,paper.height);
    return paper.toDataURL('image/jpeg',.83);
  } finally { URL.revokeObjectURL(url); }
}
function encodeClip(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file.slice(0, file.size, 'video/mp4'));
  });
}
$('#personal')?.addEventListener('click', () => {
  const name = node('input','');
  name.value = gift.name;
  name.maxLength = 20;
  const message = node('textarea','');
  message.value = gift.letter;
  message.maxLength = 1200;
  const photos = node('input','');
  photos.type = 'file';
  photos.accept = 'image/*';
  photos.multiple = true;
  const clip = node('input', '');
  clip.type = 'file';
  clip.accept = '.mp4,video/mp4';
  const status = node('small','最多选 6 张照片和 1 段 MP4（25 MB 以内）。照片和视频会随礼物文件保存。');
  status.setAttribute('role','status');
  const download = node('button','保存并下载礼物');
  download.onclick = async () => {
    if (photos.files.length > 6) { status.textContent = '请选最多 6 张照片。'; return; }
    const selectedClip = clip.files[0];
    if (selectedClip && (!/\.mp4$/i.test(selectedClip.name) || !selectedClip.size || selectedClip.size > 25000000)) {
      status.textContent = '请选择 25 MB 以内的 MP4 视频。';
      return;
    }
    download.disabled = true;
    try {
      const [css,js] = await Promise.all([
        document.querySelector('link[rel=stylesheet]') ? fetch('./gift.css').then(readAsset) : $('#embedded-css').textContent,
        document.querySelector('script[src]') ? fetch('./gift.js').then(readAsset) : $('#embedded-js').textContent
      ]);
      const next = {name:name.value.trim() || defaults.name,letter:message.value.trim() || defaults.letter,
        photos:photos.files.length ? await Promise.all(Array.from(photos.files,compress)) : gift.photos,
        videoClip: selectedClip ? await encodeClip(selectedClip) : gift.videoClip};
      const clone = document.documentElement.cloneNode(true);
      const find = selector => clone.querySelector(selector);
      find('main').classList.remove('opened', 'unwrapping');
      find('#cover').hidden = false;
      find('#experience').hidden = true;
      updateScatterButton(find('#scatter'), false);
      resetCameraButton(find('#camera'));
      find('#hint').textContent = defaultHint;
      find('#personal').remove();
      find('#card').removeAttribute('open');
      find('#card-content').replaceChildren();
      find('#gift-data').textContent = JSON.stringify(next).replaceAll('<','\\u003c');
      find('link[rel=stylesheet], #embedded-css').replaceWith(Object.assign(node('style',css),{id:'embedded-css'}));
      find('script[src], #embedded-js').remove();
      const script = node('script',js);
      script.id = 'embedded-js';
      clone.querySelector('body').append(script);
      const url = URL.createObjectURL(new Blob(['<!doctype html>\n',clone.outerHTML],{type:'text/html;charset=utf-8'}));
      const link = Object.assign(node('a',''),{href:url,download:'把圣诞送给你.html'});
      link.click();
      setTimeout(() => URL.revokeObjectURL(url),30000);
      gift = next;
      syncPhotos();
      greet();
      status.textContent = '礼物已生成，可以把下载的 HTML 文件发给她。';
    } catch { status.textContent = '礼物生成失败。请检查所选照片和视频是否能在浏览器打开。'; }
    finally { download.disabled = false; }
  };
  show(node('h2','写成我的礼物'),field('给她的称呼',name),field('信的内容',message),field('藏进树里的照片',photos),field('藏进树里的视频（MP4）',clip),status,download);
});
async function readAsset(response) {
  if (!response.ok) throw new Error('Missing gift asset');
  return response.text();
}
