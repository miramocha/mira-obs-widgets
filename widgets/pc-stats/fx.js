// Particle layer: embers (warm/hot), flames (hot/critical) and frost (cool).
// One canvas over the whole page; each card asks for spawn rates every frame.

const canvas = document.createElement("canvas");
canvas.className = "fx";
document.body.append(canvas);
const ctx = canvas.getContext("2d");

let dpr = 1;
function resize() {
  dpr = window.devicePixelRatio || 1;
  canvas.width = Math.round(innerWidth * dpr);
  canvas.height = Math.round(innerHeight * dpr);
}
resize();
addEventListener("resize", resize);

let scale = 1;
// Matches the widget's ?scale so particles grow and travel with the cards.
export function setScale(s) { scale = s; }

// Pre-rendered radial sprites, drawn scaled per particle.
function sprite(stops) {
  const S = 64;
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  const grad = g.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  for (const [at, color] of stops) grad.addColorStop(at, color);
  g.fillStyle = grad;
  g.fillRect(0, 0, S, S);
  return c;
}
const SPRITES = {
  ember: sprite([[0, "rgba(255,244,200,1)"], [0.18, "rgba(255,190,80,0.95)"], [0.45, "rgba(255,110,30,0.35)"], [1, "rgba(255,60,10,0)"]]),
  flame: sprite([[0, "rgba(255,250,220,0.95)"], [0.25, "rgba(255,200,70,0.8)"], [0.55, "rgba(255,110,20,0.35)"], [1, "rgba(220,40,0,0)"]]),
  flameTail: sprite([[0, "rgba(255,90,20,0.6)"], [0.5, "rgba(200,30,10,0.25)"], [1, "rgba(120,10,0,0)"]]),
  frost: sprite([[0, "rgba(255,255,255,1)"], [0.25, "rgba(225,245,255,0.9)"], [0.6, "rgba(160,210,255,0.35)"], [1, "rgba(140,200,255,0)"]]),
};

const MAX = 420;
const particles = [];
const carry = new Map(); // fractional spawns left over, per card and kind

const SPAWN = {
  ember(r) {
    return {
      x: r.left + Math.random() * r.width,
      y: r.top + r.height * (0.35 + Math.random() * 0.65),
      vx: (Math.random() - 0.5) * 10,
      vy: -(18 + Math.random() * 38),
      size: 3 + Math.random() * 6,
      ttl: 1.1 + Math.random() * 1.6,
      sway: 9,
    };
  },
  flame(r) {
    return {
      x: r.left + r.width * (0.04 + Math.random() * 0.92),
      y: r.top + r.height * Math.random() * 0.22,
      vx: (Math.random() - 0.5) * 14,
      vy: -(35 + Math.random() * 45),
      size: 9 + Math.random() * 14,
      ttl: 0.45 + Math.random() * 0.5,
      sway: 14,
    };
  },
  frost(r) {
    return {
      x: r.left + Math.random() * r.width,
      y: r.top + r.height * (Math.random() * 0.5) - 6,
      vx: (Math.random() - 0.5) * 6,
      vy: 7 + Math.random() * 14,
      size: 2 + Math.random() * 3.5,
      ttl: 2.4 + Math.random() * 1.8,
      sway: 6,
    };
  },
};

function spawn(kind, rect, amp) {
  if (particles.length >= MAX) return;
  const p = SPAWN[kind](rect);
  const speed = scale * Math.min(amp, 1.6);
  p.kind = kind;
  p.vx *= scale;
  p.vy *= speed;
  p.size *= scale;
  p.sway *= scale;
  p.life = 0;
  p.phase = Math.random() * Math.PI * 2;
  p.flicker = 6 + Math.random() * 10;
  particles.push(p);
}

// rate: particles per second of this kind for this card. Call once per frame per card and kind.
export function emit(card, kind, rate, dt, amp) {
  const id = card.dataset.fxId ??= String(Math.random());
  const key = id + kind;
  if (rate <= 0) { carry.delete(key); return; }
  let n = (carry.get(key) ?? 0) + rate * dt;
  if (n >= 1) {
    const rect = card.getBoundingClientRect();
    while (n >= 1) { spawn(kind, rect, amp); n -= 1; }
  }
  carry.set(key, n);
}

export function step(dt, t) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    if (p.life >= p.ttl) { particles.splice(i, 1); continue; }
    const k = p.life / p.ttl;

    if (p.kind === "frost") p.vy *= 1 - 0.1 * dt;      // drift down, slowly
    else p.vy *= 1 - (p.kind === "flame" ? 0.6 : 0.25) * dt; // rise and slow
    p.x += (p.vx + Math.sin(t * 2.2 + p.phase) * p.sway) * dt;
    p.y += p.vy * dt;

    let alpha, s;
    if (p.kind === "flame") {
      alpha = Math.min(1, p.life * 14) * (1 - k);
      s = p.size * (1 - k * 0.75);
      ctx.globalCompositeOperation = "lighter";
      ctx.globalAlpha = alpha;
      ctx.drawImage(SPRITES.flame, p.x - s, p.y - s, s * 2, s * 2);
      ctx.globalAlpha = alpha * k * 1.6;
      ctx.drawImage(SPRITES.flameTail, p.x - s, p.y - s, s * 2, s * 2);
      continue;
    }
    if (p.kind === "frost") {
      const twinkle = 0.55 + 0.45 * Math.sin(t * p.flicker + p.phase);
      alpha = Math.min(1, p.life * 3) * (1 - k) * twinkle;
      s = p.size;
      ctx.globalCompositeOperation = "source-over";
    } else {
      const flick = 0.75 + 0.25 * Math.sin(t * p.flicker + p.phase);
      alpha = Math.min(1, p.life * 6) * (1 - k) ** 1.4 * flick;
      s = p.size * (1 - k * 0.5);
      ctx.globalCompositeOperation = "lighter";
    }
    ctx.globalAlpha = alpha;
    ctx.drawImage(SPRITES[p.kind], p.x - s, p.y - s, s * 2, s * 2);
  }
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = "source-over";
}
