// Ember particles: glowing sparks that rise off cards when they run warm or hot.
// One canvas over the whole page; each card asks for a spawn rate every frame.

const canvas = document.createElement("canvas");
canvas.className = "embers";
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

// Pre-rendered glow sprite: bright yellow core fading to transparent orange.
const SPRITE = 32;
const sprite = document.createElement("canvas");
sprite.width = sprite.height = SPRITE;
{
  const g = sprite.getContext("2d");
  const grad = g.createRadialGradient(SPRITE / 2, SPRITE / 2, 0, SPRITE / 2, SPRITE / 2, SPRITE / 2);
  grad.addColorStop(0, "rgba(255, 244, 200, 1)");
  grad.addColorStop(0.18, "rgba(255, 190, 80, 0.95)");
  grad.addColorStop(0.45, "rgba(255, 110, 30, 0.35)");
  grad.addColorStop(1, "rgba(255, 60, 10, 0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE, SPRITE);
}

const MAX = 220;
let scale = 1;
// Matches the widget's ?scale so sparks grow and travel with the cards.
export function setScale(s) { scale = s; }
const particles = [];
const carry = new WeakMap(); // fractional spawns left over per card

function spawn(rect, amp) {
  if (particles.length >= MAX) return;
  particles.push({
    x: rect.left + Math.random() * rect.width,
    y: rect.top + rect.height * (0.35 + Math.random() * 0.65),
    vx: (Math.random() - 0.5) * 10 * scale,
    vy: -(18 + Math.random() * 38) * Math.min(amp, 1.6) * scale,
    size: (3 + Math.random() * 6) * scale,
    life: 0,
    ttl: 1.1 + Math.random() * 1.6,
    sway: Math.random() * Math.PI * 2,
    flicker: 6 + Math.random() * 10,
  });
}

// rate: sparks per second for this card. Called once per frame per card.
export function emit(card, rate, dt, amp) {
  if (rate <= 0) return;
  let n = (carry.get(card) ?? 0) + rate * dt;
  if (n >= 1) {
    const rect = card.getBoundingClientRect();
    while (n >= 1) { spawn(rect, amp); n -= 1; }
  }
  carry.set(card, n);
}

export function step(dt, t) {
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  ctx.clearRect(0, 0, innerWidth, innerHeight);
  ctx.globalCompositeOperation = "lighter";

  for (let i = particles.length - 1; i >= 0; i--) {
    const p = particles[i];
    p.life += dt;
    if (p.life >= p.ttl) { particles.splice(i, 1); continue; }
    p.vy *= 1 - 0.25 * dt;                        // slow as they rise
    p.x += (p.vx + Math.sin(t * 2.2 + p.sway) * 9 * scale) * dt;
    p.y += p.vy * dt;

    const k = p.life / p.ttl;
    const fade = Math.min(1, p.life * 6) * (1 - k) ** 1.4; // quick fade-in, long fade-out
    const flick = 0.75 + 0.25 * Math.sin(t * p.flicker + p.sway);
    const s = p.size * (1 - k * 0.5);
    ctx.globalAlpha = fade * flick;
    ctx.drawImage(sprite, p.x - s, p.y - s, s * 2, s * 2);
  }
  ctx.globalAlpha = 1;
}
