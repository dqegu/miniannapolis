import * as THREE from 'three';
import { facadeTexture, groundTexture, type FacadeStyle } from './textures';

/** Mutable per-frame world state shared by animated components. */
export const world = { night: 0, hour: 12 };

// Materials whose glow follows the time of day.
const nightMats: Array<{ m: THREE.MeshStandardMaterial; day: number; night: number }> = [];

export function glowsAtNight<T extends THREE.MeshStandardMaterial>(m: T, day: number, night: number): T {
  nightMats.push({ m, day, night });
  m.emissiveIntensity = day;
  return m;
}

export function updateNightMaterials(n: number) {
  for (const { m, day, night } of nightMats) m.emissiveIntensity = day + (night - day) * n;
}

// ---------------------------------------------------------------- facades

const facadeCache = new Map<string, THREE.MeshStandardMaterial>();

export function facadeMaterial(style: FacadeStyle, color: string, seed = 1) {
  const key = `${style}|${color}|${seed}`;
  let m = facadeCache.get(key);
  if (!m) {
    const tex = facadeTexture(style, color, seed);
    const isGlass = style === 'glass';
    m = new THREE.MeshStandardMaterial({
      map: tex.map,
      emissiveMap: tex.emissive,
      emissive: new THREE.Color('#ffffff'),
      roughness: isGlass ? 0.08 : style === 'office' || style === 'modern' ? 0.45 : 0.85,
      metalness: isGlass ? 0.35 : 0.05,
      envMapIntensity: isGlass ? 1.0 : 0.6,
    });
    glowsAtNight(m, 0, style === 'shop' ? 1.3 : 1.1);
    facadeCache.set(key, m);
  }
  return m;
}

export function facadeUnits(style: FacadeStyle): [number, number] {
  const t = facadeTexture(style, '#ffffff', 0);
  return [t.unitW, t.unitH];
}

const roofCache = new Map<string, THREE.MeshStandardMaterial>();
export function roofMaterial(color = '#6c6f80') {
  let m = roofCache.get(color);
  if (!m) {
    const map = groundTexture('roof', color);
    m = new THREE.MeshStandardMaterial({ map, roughness: 0.9 });
    roofCache.set(color, m);
  }
  return m;
}

/**
 * A box whose side UVs are scaled to metres, so windows keep a constant size
 * whatever the building's dimensions. Material groups: sides 0, roof/floor 1.
 */
const boxCache = new Map<string, THREE.BoxGeometry>();
export function facadeBox(w: number, h: number, d: number, unitW: number, unitH: number) {
  const key = [w, h, d, unitW, unitH].map((n) => n.toFixed(2)).join('|');
  let g = boxCache.get(key);
  if (g) return g;
  g = new THREE.BoxGeometry(w, h, d);
  const uv = g.attributes.uv as THREE.BufferAttribute;
  const faceSize: Array<[number, number]> = [
    [d, h], [d, h], // +x, −x
    [w, d], [w, d], // +y, −y
    [w, h], [w, h], // +z, −z
  ];
  for (let f = 0; f < 6; f++) {
    const [fu, fv] = faceSize[f];
    for (let v = 0; v < 4; v++) {
      const i = f * 4 + v;
      uv.setXY(i, (uv.getX(i) * fu) / unitW, (uv.getY(i) * fv) / unitH);
    }
  }
  // Groups: [+x, −x, +y, −y, +z, −z] → sides use material 0, top/bottom material 1.
  g.clearGroups();
  g.addGroup(0, 12, 0);
  g.addGroup(12, 12, 1);
  g.addGroup(24, 12, 0);
  boxCache.set(key, g);
  return g;
}

// ---------------------------------------------------------------- palette

const std = (color: string, opts: Partial<THREE.MeshStandardMaterialParameters> = {}) =>
  new THREE.MeshStandardMaterial({ color, roughness: 0.7, ...opts });

export const M = {
  white: std('#fbf7f0'),
  marble: std('#f3efe8', { roughness: 0.35 }),
  stone: std('#d9cfc0'),
  darkStone: std('#8d8494'),
  slate: std('#5d6a86', { roughness: 0.6 }),
  gold: std('#f2c14e', { metalness: 0.8, roughness: 0.25 }),
  copper: std('#5fc2a8', { metalness: 0.3, roughness: 0.45 }),
  dark: std('#2b2d3a'),
  metal: std('#b9c2cf', { metalness: 0.7, roughness: 0.3 }),
  glassDark: std('#3a2c78', { metalness: 0.8, roughness: 0.08, envMapIntensity: 1.8 }),
  glassBlue: std('#5aa9e6', { metalness: 0.7, roughness: 0.06, envMapIntensity: 2 }),
  mirror: std('#dfe8ff', { metalness: 1, roughness: 0.03, envMapIntensity: 2.2 }),
  trunk: std('#8a5a3c'),
  leaf: std('#4fbf6a', { roughness: 0.8 }),
  leafDark: std('#3a9d56', { roughness: 0.8 }),
  blossom: std('#ff9ccf', { roughness: 0.8 }),
  lilacLeaf: std('#b79cff', { roughness: 0.8 }),
  water: std('#4fc3f7', { metalness: 0.2, roughness: 0.05, envMapIntensity: 1.5 }),
  pink: std('#ff7eb6'),
  hotPink: std('#ff3d8b'),
  mint: std('#7fd8c4'),
  lilac: std('#b9a3ff'),
  lemon: std('#ffd95e'),
  coral: std('#ff8a7a'),
  sky: std('#7cc8f5'),
  red: std('#e5484d'),
  terracotta: std('#c8664a'),
  cream: std('#fff1d6'),
  lampGlow: glowsAtNight(std('#fff3c4', { emissive: new THREE.Color('#ffd27a') }), 0.1, 3),
  redBlink: glowsAtNight(std('#ff4d4d', { emissive: new THREE.Color('#ff2020') }), 0.5, 4),
};
