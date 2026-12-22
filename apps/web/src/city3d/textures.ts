import * as THREE from 'three';
import { mulberry32 } from './layout';

export type FacadeStyle = 'glass' | 'office' | 'stucco' | 'brick' | 'modern' | 'shop';

export interface FacadeTex {
  map: THREE.CanvasTexture;
  emissive: THREE.CanvasTexture;
  /** Metres covered by one texture tile. */
  unitW: number;
  unitH: number;
}

// One tile = 4 bays × 8 floors (16 m × 28 m) at 128 px per bay/floor.
const BAY = 128;
const BAYS = 4;
const FLOORS = 8;
const TW = BAY * BAYS;
const TH = BAY * FLOORS;

const cache = new Map<string, FacadeTex>();

export function facadeTexture(style: FacadeStyle, color: string, seed = 1): FacadeTex {
  const key = `${style}|${color}|${seed}`;
  const hit = cache.get(key);
  if (hit) return hit;

  const shop = style === 'shop';
  const w = TW, h = shop ? BAY + 32 : TH;
  const [cv, ctx] = canvas(w, h);
  const [ev, ectx] = canvas(w, h);
  ectx.fillStyle = '#000';
  ectx.fillRect(0, 0, w, h);
  const rand = mulberry32(hash(key));

  switch (style) {
    case 'glass': drawGlass(ctx, ectx, color, rand); break;
    case 'office': drawOffice(ctx, ectx, color, rand); break;
    case 'stucco': drawStucco(ctx, ectx, color, rand); break;
    case 'brick': drawBrick(ctx, ectx, color, rand); break;
    case 'modern': drawModern(ctx, ectx, color, rand); break;
    case 'shop': drawShop(ctx, ectx, color, rand); break;
  }

  const tex: FacadeTex = {
    map: toTexture(cv, true),
    emissive: toTexture(ev, true),
    unitW: 16,
    unitH: shop ? 4.6 : 28,
  };
  cache.set(key, tex);
  return tex;
}

// ---------------------------------------------------------------- styles

function drawGlass(c: Ctx, e: Ctx, color: string, rand: () => number) {
  // Sky reflection: lighter at the top, deep at the bottom, with diagonal sheen.
  const g = c.createLinearGradient(0, 0, 0, TH);
  g.addColorStop(0, shade(color, 0.45));
  g.addColorStop(0.5, color);
  g.addColorStop(1, shade(color, -0.35));
  c.fillStyle = g;
  c.fillRect(0, 0, TW, TH);
  c.save();
  c.globalAlpha = 0.18;
  c.fillStyle = '#ffffff';
  for (let i = 0; i < 5; i++) {
    const x = rand() * TW;
    c.beginPath();
    c.moveTo(x, 0);
    c.lineTo(x + 60 + rand() * 60, 0);
    c.lineTo(x - 120 + rand() * 40, TH);
    c.lineTo(x - 180, TH);
    c.fill();
  }
  c.restore();
  // Panels with slight tint variation
  for (let f = 0; f < FLOORS; f++) {
    for (let b = 0; b < BAYS * 2; b++) {
      const x = b * (BAY / 2), y = f * BAY;
      c.fillStyle = `rgba(255,255,255,${rand() * 0.08})`;
      c.fillRect(x + 2, y + 2, BAY / 2 - 4, BAY - 4);
      if (rand() < 0.4) litWindow(e, x + 4, y + 10, BAY / 2 - 8, BAY - 24, rand);
    }
  }
  // Mullions and floor lines
  c.strokeStyle = shade(color, 0.6);
  c.lineWidth = 3;
  for (let b = 0; b <= BAYS * 2; b++) line(c, b * (BAY / 2), 0, b * (BAY / 2), TH);
  c.lineWidth = 6;
  c.strokeStyle = shade(color, -0.45);
  for (let f = 0; f <= FLOORS; f++) line(c, 0, f * BAY, TW, f * BAY);
}

function drawOffice(c: Ctx, e: Ctx, color: string, rand: () => number) {
  c.fillStyle = color;
  c.fillRect(0, 0, TW, TH);
  noise(c, TW, TH, rand, 0.05);
  for (let f = 0; f < FLOORS; f++) {
    const y = f * BAY;
    // Ribbon window
    const wy = y + 46, wh = 70;
    const g = c.createLinearGradient(0, wy, 0, wy + wh);
    g.addColorStop(0, '#9fd4f5');
    g.addColorStop(1, '#2f5d93');
    c.fillStyle = g;
    c.fillRect(0, wy, TW, wh);
    c.fillStyle = 'rgba(0,0,0,0.25)';
    c.fillRect(0, wy, TW, 6); // reveal shadow
    c.strokeStyle = shade(color, -0.25);
    c.lineWidth = 4;
    for (let b = 0; b <= BAYS * 2; b++) line(c, b * (BAY / 2), wy, b * (BAY / 2), wy + wh);
    for (let b = 0; b < BAYS * 2; b++) if (rand() < 0.45) litWindow(e, b * (BAY / 2) + 3, wy + 3, BAY / 2 - 6, wh - 6, rand);
    // Spandrel highlight line
    c.fillStyle = shade(color, 0.25);
    c.fillRect(0, y + 40, TW, 4);
  }
}

function drawStucco(c: Ctx, e: Ctx, color: string, rand: () => number) {
  c.fillStyle = color;
  c.fillRect(0, 0, TW, TH);
  noise(c, TW, TH, rand, 0.06);
  const shutter = ['#4f7fa8', '#6aa38a', '#c46b6b', '#8a73b8', '#e0a64a'][Math.floor(rand() * 5)];
  for (let f = 0; f < FLOORS; f++) {
    const y = f * BAY;
    // Cornice line per floor
    c.fillStyle = shade(color, 0.3);
    c.fillRect(0, y + BAY - 10, TW, 6);
    c.fillStyle = shade(color, -0.15);
    c.fillRect(0, y + BAY - 4, TW, 4);
    for (let b = 0; b < BAYS; b++) {
      const wx = b * BAY + 38, wy = y + 18, ww = 52, wh = 86;
      // Shutters
      c.fillStyle = shutter;
      c.fillRect(wx - 16, wy, 14, wh);
      c.fillRect(wx + ww + 2, wy, 14, wh);
      c.fillStyle = 'rgba(0,0,0,0.15)';
      for (let s = 0; s < 6; s++) {
        c.fillRect(wx - 16, wy + 6 + s * 14, 14, 3);
        c.fillRect(wx + ww + 2, wy + 6 + s * 14, 14, 3);
      }
      // Window: white frame, glass, cross bars
      c.fillStyle = '#fbf7f0';
      c.fillRect(wx - 4, wy - 4, ww + 8, wh + 8);
      glass(c, wx, wy, ww, wh);
      c.fillStyle = '#fbf7f0';
      c.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      c.fillRect(wx, wy + wh * 0.4, ww, 4);
      if (rand() < 0.5) litWindow(e, wx, wy, ww, wh, rand, true);
      // Wrought-iron balcony on some floors
      if (f % 2 === 0) {
        c.strokeStyle = '#2b2d3a';
        c.lineWidth = 3;
        line(c, wx - 8, wy + wh - 18, wx + ww + 8, wy + wh - 18);
        for (let k = 0; k <= 8; k++) line(c, wx - 8 + k * ((ww + 16) / 8), wy + wh - 18, wx - 8 + k * ((ww + 16) / 8), wy + wh + 4);
        c.fillStyle = shade(color, -0.2);
        c.fillRect(wx - 12, wy + wh + 4, ww + 24, 6);
      }
    }
  }
}

function drawBrick(c: Ctx, e: Ctx, color: string, rand: () => number) {
  c.fillStyle = shade(color, -0.25);
  c.fillRect(0, 0, TW, TH);
  for (let y = 0; y < TH; y += 12) {
    const off = (y / 12) % 2 ? 12 : 0;
    for (let x = -off; x < TW; x += 24) {
      c.fillStyle = shade(color, (rand() - 0.5) * 0.25);
      c.fillRect(x + 1, y + 1, 22, 10);
    }
  }
  for (let f = 0; f < FLOORS; f++) {
    const y = f * BAY;
    for (let b = 0; b < BAYS; b++) {
      const wx = b * BAY + 34, wy = y + 22, ww = 60, wh = 80;
      // Arched white frame
      c.fillStyle = '#f4efe6';
      c.beginPath();
      c.moveTo(wx - 6, wy + wh + 6);
      c.lineTo(wx - 6, wy + 24);
      c.arc(wx + ww / 2, wy + 24, ww / 2 + 6, Math.PI, 0);
      c.lineTo(wx + ww + 6, wy + wh + 6);
      c.fill();
      c.save();
      c.beginPath();
      c.moveTo(wx, wy + wh);
      c.lineTo(wx, wy + 24);
      c.arc(wx + ww / 2, wy + 24, ww / 2, Math.PI, 0);
      c.lineTo(wx + ww, wy + wh);
      c.clip();
      glass(c, wx, wy - 8, ww, wh + 8);
      c.restore();
      c.fillStyle = '#f4efe6';
      c.fillRect(wx + ww / 2 - 2, wy, 4, wh);
      c.fillRect(wx - 10, wy + wh + 4, ww + 20, 8); // sill
      if (rand() < 0.5) litWindow(e, wx, wy + 4, ww, wh - 4, rand, true);
    }
  }
}

function drawModern(c: Ctx, e: Ctx, color: string, rand: () => number) {
  c.fillStyle = color;
  c.fillRect(0, 0, TW, TH);
  noise(c, TW, TH, rand, 0.04);
  for (let f = 0; f < FLOORS; f++) {
    for (let b = 0; b < BAYS; b++) {
      const x = b * BAY + 16, y = f * BAY + 16, s = BAY - 32;
      c.fillStyle = shade(color, -0.35);
      c.fillRect(x - 6, y - 6, s + 12, s + 12);
      glass(c, x, y, s, s);
      c.fillStyle = 'rgba(0,0,0,0.25)';
      c.fillRect(x, y, s, 8);
      c.fillRect(x, y, 8, s);
      if (rand() < 0.45) litWindow(e, x, y, s, s, rand);
    }
  }
}

function drawShop(c: Ctx, e: Ctx, color: string, rand: () => number) {
  const H = BAY + 32;
  c.fillStyle = shade(color, -0.1);
  c.fillRect(0, 0, TW, H);
  const awnings = ['#ff5c8a', '#4fc3a1', '#ffb347', '#7a6cf0', '#3fa7f5', '#f06292'];
  for (let b = 0; b < BAYS; b++) {
    const x = b * BAY;
    const a = awnings[Math.floor(rand() * awnings.length)];
    // Sign band
    c.fillStyle = shade(a, -0.2);
    c.fillRect(x + 6, 6, BAY - 12, 22);
    c.fillStyle = 'rgba(255,255,255,0.85)';
    for (let k = 0; k < 5; k++) c.fillRect(x + 18 + k * 18, 13, 12, 8);
    e.fillStyle = shade(a, 0.3);
    e.fillRect(x + 6, 6, BAY - 12, 22);
    // Shop window
    glass(c, x + 10, 36, BAY - 20, H - 44);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(x + 10, 36, BAY - 20, 3);
    // Door
    c.fillStyle = shade(color, -0.45);
    c.fillRect(x + BAY / 2 - 14, 56, 28, H - 64);
    // Warm interior at night
    const g = e.createLinearGradient(0, 36, 0, H);
    g.addColorStop(0, '#ffd27a');
    g.addColorStop(1, '#ff9e5e');
    e.fillStyle = g;
    e.fillRect(x + 10, 36, BAY - 20, H - 44);
  }
}

// ---------------------------------------------------------------- helpers

type Ctx = CanvasRenderingContext2D;

function canvas(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const cv = document.createElement('canvas');
  cv.width = w;
  cv.height = h;
  return [cv, cv.getContext('2d')!];
}

function toTexture(cv: HTMLCanvasElement, repeat: boolean) {
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

function glass(c: Ctx, x: number, y: number, w: number, h: number) {
  const g = c.createLinearGradient(x, y, x + w * 0.6, y + h);
  g.addColorStop(0, '#cbeeff');
  g.addColorStop(0.45, '#6fb2e6');
  g.addColorStop(1, '#2c4f86');
  c.fillStyle = g;
  c.fillRect(x, y, w, h);
}

function litWindow(e: Ctx, x: number, y: number, w: number, h: number, rand: () => number, warm = false) {
  const tones = warm ? ['#ffcf6e', '#ffb85c', '#ffe29a'] : ['#ffe7a3', '#fff2cf', '#bfe3ff', '#ffd27a'];
  e.fillStyle = tones[Math.floor(rand() * tones.length)];
  e.globalAlpha = 0.65 + rand() * 0.35;
  e.fillRect(x, y, w, h);
  e.globalAlpha = 1;
}

function noise(c: Ctx, w: number, h: number, rand: () => number, amount: number) {
  for (let i = 0; i < 900; i++) {
    c.fillStyle = rand() < 0.5 ? `rgba(0,0,0,${amount})` : `rgba(255,255,255,${amount})`;
    c.fillRect(rand() * w, rand() * h, 2 + rand() * 6, 2 + rand() * 6);
  }
}

function line(c: Ctx, x0: number, y0: number, x1: number, y1: number) {
  c.beginPath();
  c.moveTo(x0, y0);
  c.lineTo(x1, y1);
  c.stroke();
}

/** Lighten (amt > 0) or darken (amt < 0) a hex colour. */
export function shade(hex: string, amt: number): string {
  const n = parseInt(hex.slice(1), 16);
  let r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
  const t = amt < 0 ? 0 : 255, p = Math.abs(amt);
  r = Math.round((t - r) * p + r);
  g = Math.round((t - g) * p + g);
  b = Math.round((t - b) * p + b);
  return `#${((1 << 24) | (r << 16) | (g << 8) | b).toString(16).slice(1)}`;
}

function hash(s: string) {
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619);
  return h >>> 0;
}

// ---------------------------------------------------------------- signs & misc

const signCache = new Map<string, THREE.CanvasTexture>();

/** Neon / painted sign text. */
export function signTexture(text: string, fg: string, bg: string | null, opts: { w?: number; h?: number; font?: string; glow?: boolean } = {}) {
  const key = `${text}|${fg}|${bg}|${JSON.stringify(opts)}`;
  const hit = signCache.get(key);
  if (hit) return hit;
  const w = opts.w ?? 512, h = opts.h ?? 128;
  const [cv, c] = canvas(w, h);
  if (bg) {
    c.fillStyle = bg;
    roundRect(c, 4, 4, w - 8, h - 8, 18);
    c.fill();
  }
  c.font = opts.font ?? `900 ${Math.round(h * 0.55)}px "Arial Black", "Trebuchet MS", sans-serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  if (opts.glow) {
    c.shadowColor = fg;
    c.shadowBlur = 18;
  }
  c.fillStyle = fg;
  c.fillText(text, w / 2, h / 2 + 2);
  const t = toTexture(cv, false);
  signCache.set(key, t);
  return t;
}

export function stripeTexture(a: string, b: string, stripes = 8) {
  const key = `stripe|${a}|${b}|${stripes}`;
  const hit = signCache.get(key);
  if (hit) return hit;
  const [cv, c] = canvas(256, 64);
  for (let i = 0; i < stripes; i++) {
    c.fillStyle = i % 2 ? b : a;
    c.fillRect((256 / stripes) * i, 0, 256 / stripes, 64);
  }
  const t = toTexture(cv, false);
  signCache.set(key, t);
  return t;
}

function roundRect(c: Ctx, x: number, y: number, w: number, h: number, r: number) {
  c.beginPath();
  c.moveTo(x + r, y);
  c.arcTo(x + w, y, x + w, y + h, r);
  c.arcTo(x + w, y + h, x, y + h, r);
  c.arcTo(x, y + h, x, y, r);
  c.arcTo(x, y, x + w, y, r);
  c.closePath();
}

/** Asphalt / paving / grass ground textures. */
export function groundTexture(kind: 'asphalt' | 'paving' | 'grass' | 'roof', tint = '#888888') {
  const key = `ground|${kind}|${tint}`;
  const hit = signCache.get(key);
  if (hit) return hit;
  const [cv, c] = canvas(256, 256);
  const rand = mulberry32(hash(key));
  if (kind === 'asphalt') {
    c.fillStyle = '#4b4e5e';
    c.fillRect(0, 0, 256, 256);
    noise(c, 256, 256, rand, 0.06);
  } else if (kind === 'paving') {
    c.fillStyle = '#d9d4dc';
    c.fillRect(0, 0, 256, 256);
    c.strokeStyle = '#b9b2bf';
    c.lineWidth = 2;
    for (let i = 0; i <= 256; i += 32) {
      line(c, i, 0, i, 256);
      line(c, 0, i, 256, i);
    }
    noise(c, 256, 256, rand, 0.04);
  } else if (kind === 'grass') {
    c.fillStyle = tint;
    c.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 1400; i++) {
      c.fillStyle = shade(tint, (rand() - 0.5) * 0.3);
      c.fillRect(rand() * 256, rand() * 256, 2, 4);
    }
  } else {
    c.fillStyle = tint;
    c.fillRect(0, 0, 256, 256);
    noise(c, 256, 256, rand, 0.07);
  }
  const t = toTexture(cv, true);
  signCache.set(key, t);
  return t;
}

// ---------------------------------------------------------------- roads, houses, terrain

/**
 * Road surface laid along a ribbon: u runs across the road (0 → 1), v along it
 * (one tile = 16 m). Returns the colour map and an emissive map holding only the
 * neon lane lines so they glow at night.
 */
export function roadTextures(kind: 'hwy' | 'blvd' | 'street' | 'hill') {
  const key = `road|${kind}`;
  const hit = roadCache.get(key);
  if (hit) return hit;
  const W = 256, H = 256;
  const [cv, c] = canvas(W, H);
  const [ev, e] = canvas(W, H);
  const rand = mulberry32(hash(key));
  c.fillStyle = '#5a5470';
  c.fillRect(0, 0, W, H);
  noise(c, W, H, rand, 0.05);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  const both = (fn: (k: Ctx) => void) => {
    fn(c);
    fn(e);
  };
  // White edge lines
  both((k) => {
    k.fillStyle = '#f6f0ff';
    k.fillRect(10, 0, 5, H);
    k.fillRect(W - 15, 0, 5, H);
  });
  // Hot-pink centre line (double on big roads), cyan lane dashes on highways
  both((k) => {
    k.fillStyle = '#ff4fa3';
    if (kind === 'hill' || kind === 'street') {
      for (let y = 0; y < H; y += 64) k.fillRect(W / 2 - 3, y + 8, 6, 36);
    } else {
      k.fillRect(W / 2 - 9, 0, 5, H);
      k.fillRect(W / 2 + 4, 0, 5, H);
    }
    if (kind === 'hwy' || kind === 'blvd') {
      k.fillStyle = '#7fe9ff';
      for (let y = 0; y < H; y += 64) {
        k.fillRect(W * 0.27 - 2, y + 8, 4, 30);
        k.fillRect(W * 0.73 - 2, y + 8, 4, 30);
      }
    }
  });
  const out = { map: toTexture(cv, true), emissive: toTexture(ev, true) };
  roadCache.set(key, out);
  return out;
}
const roadCache = new Map<string, { map: THREE.CanvasTexture; emissive: THREE.CanvasTexture }>();

/** A white house facade (tinted per instance): windows, a door, a lit-window emissive map. */
export function houseTextures() {
  const hit = roadCache.get('house');
  if (hit) return hit;
  const W = 256, H = 128;
  const [cv, c] = canvas(W, H);
  const [ev, e] = canvas(W, H);
  e.fillStyle = '#000';
  e.fillRect(0, 0, W, H);
  c.fillStyle = '#ffffff';
  c.fillRect(0, 0, W, H);
  noise(c, W, H, mulberry32(4), 0.03);
  c.fillStyle = '#e9e4f0';
  c.fillRect(0, H - 10, W, 10);
  const win = (x: number, y: number, w: number, h: number, lit: boolean) => {
    c.fillStyle = '#ffffff';
    c.fillRect(x - 4, y - 4, w + 8, h + 8);
    const g = c.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, '#9fe6ff');
    g.addColorStop(1, '#5b7fd6');
    c.fillStyle = g;
    c.fillRect(x, y, w, h);
    c.fillStyle = 'rgba(255,255,255,0.5)';
    c.fillRect(x + 4, y + 4, w * 0.3, h - 8);
    if (lit) {
      e.fillStyle = '#ffd6a8';
      e.fillRect(x, y, w, h);
    }
  };
  win(22, 34, 58, 52, true);
  win(176, 34, 58, 52, false);
  c.fillStyle = '#ff7cc0';
  c.fillRect(110, 40, 36, 78);
  c.fillStyle = '#ffd95e';
  c.fillRect(138, 78, 4, 4);
  const out = { map: toTexture(cv, false), emissive: toTexture(ev, false) };
  roadCache.set('house', out);
  return out;
}

/** Soft grey grain multiplied over the terrain's vertex colours. */
export function grainTexture() {
  const hit = signCache.get('grain');
  if (hit) return hit;
  const [cv, c] = canvas(256, 256);
  const rand = mulberry32(9);
  c.fillStyle = '#f2f2f2';
  c.fillRect(0, 0, 256, 256);
  for (let i = 0; i < 2600; i++) {
    const v = 215 + Math.floor(rand() * 40);
    c.fillStyle = `rgb(${v},${v},${v})`;
    c.fillRect(rand() * 256, rand() * 256, 1 + rand() * 3, 1 + rand() * 3);
  }
  const t = toTexture(cv, true);
  signCache.set('grain', t);
  return t;
}
