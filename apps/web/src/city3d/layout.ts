import * as THREE from 'three';
import type { BuildingId } from '@ma/shared';

// World units are metres. x = east, z = south, y = up.
//
// MiniAnnapolis is laid out like a sunny coastal sprawl: ocean and a pink-sand
// beach to the west, forested hills to the north (with the hillside sign and the
// observatory), downtown towers in the middle, the Dream District to the south,
// and the airport out east. Winding boulevards connect neighbourhoods that have
// space, parks and palms between them.

export function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const clamp01 = (v: number) => Math.min(1, Math.max(0, v));
/** Smoothstep that also works when e0 > e1. */
export function smooth(e0: number, e1: number, x: number) {
  const t = clamp01((x - e0) / (e1 - e0));
  return t * t * (3 - 2 * t);
}

function hash2(x: number, y: number) {
  const s = Math.sin(x * 127.1 + y * 311.7) * 43758.5453;
  return s - Math.floor(s);
}
/** Smooth value noise in [0, 1]. */
export function noise2(x: number, y: number) {
  const xi = Math.floor(x), yi = Math.floor(y);
  const xf = x - xi, yf = y - yi;
  const u = xf * xf * (3 - 2 * xf), v = yf * yf * (3 - 2 * yf);
  const a = hash2(xi, yi), b = hash2(xi + 1, yi), c = hash2(xi, yi + 1), d = hash2(xi + 1, yi + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

// ---------------------------------------------------------------- geography

export const WORLD = { minX: -1300, maxX: 1500, minZ: -1100, maxZ: 1000 };
export const SEA_LEVEL = -1.2;
export const BEACH = 90; // sand width from the waterline
export const DOWNTOWN = { x: 0, z: 0, r: 250 };
export const DREAM = { x: 120, z: 450, r: 230 };
export const AIRPORT = { x: 900, z: 470 };

/** x of the waterline at a given z. */
export function coastX(z: number) {
  return -640 + 45 * Math.sin(z / 170) + 20 * Math.sin(z / 61 + 1.3);
}
export const pchX = (z: number) => coastX(z) + BEACH + 18;

/** How "hilly" a point is: 0 in the basin, 1 deep in the northern hills. */
export const hilliness = (z: number) => smooth(-330, -760, z);

function rawHeight(x: number, z: number) {
  const north = hilliness(z);
  let h = north * (80 + 90 * noise2(x * 0.004, z * 0.004)) + north * north * 70;
  h += north * 26 * (noise2(x * 0.017 + 4, z * 0.017) - 0.5);
  const east = smooth(700, 1250, x);
  h += east * (35 + 55 * noise2(x * 0.006 + 7, z * 0.006));
  // Beach and sea floor
  const dx = x - coastX(z);
  h *= smooth(BEACH * 0.6, BEACH + 160, dx); // hills melt down to the sand
  if (dx < BEACH) h = Math.min(h, -0.35 + (0.35 * Math.max(0, dx)) / BEACH);
  if (dx < 0) h = Math.max(-14, -0.35 + dx * 0.07);
  return h;
}

interface Pad { x: number; z: number; r: number; h: number }
const PADS: Pad[] = [];
function addPad(x: number, z: number, r: number, h = rawHeight(x, z)) {
  PADS.push({ x, z, r, h });
}

/** Ground height, including flat terraces for hilltop buildings. */
export function heightAt(x: number, z: number) {
  let h = rawHeight(x, z);
  for (const p of PADS) {
    const d = Math.hypot(x - p.x, z - p.z);
    if (d < p.r + 70) h += (p.h - h) * (1 - smooth(p.r, p.r + 70, d));
  }
  return h;
}

export type GroundKind = 'sea' | 'beach' | 'land';
export function groundKind(x: number, z: number): GroundKind {
  const dx = x - coastX(z);
  return dx < 0 ? 'sea' : dx < BEACH ? 'beach' : 'land';
}

// ---------------------------------------------------------------- roads

export type RoadKind = 'hwy' | 'blvd' | 'street' | 'hill';
interface RoadSpec {
  id: string;
  kind: RoadKind;
  pts: Array<[number, number]>;
  closed?: boolean;
  palms?: boolean;
}

const pch = (z: number): [number, number] => [pchX(z), z];
const loop = (cx: number, cz: number, r: number, n: number, wob: number): Array<[number, number]> =>
  Array.from({ length: n }, (_, i) => {
    const a = (i / n) * Math.PI * 2;
    const rr = r + Math.sin(a * 3) * wob;
    return [cx + Math.cos(a) * rr, cz + Math.sin(a) * rr];
  });

const ROAD_SPECS: RoadSpec[] = [
  { id: 'pch', kind: 'hwy', palms: true, pts: Array.from({ length: 21 }, (_, i) => pch(-800 + i * 80)) },
  {
    id: 'wilshire', kind: 'blvd', palms: true,
    pts: [pch(40), [-430, 36], [-300, 22], [-160, 4], [0, 0], [160, -4], [320, 12], [480, 30], [640, 26], [800, 40], [980, 60], [1250, 40]],
  },
  {
    id: 'sunset', kind: 'blvd', palms: true,
    pts: [pch(-300), [-460, -280], [-340, -235], [-200, -262], [-60, -215], [80, -240], [220, -200], [380, -245], [540, -215], [700, -250], [900, -230], [1250, -260]],
  },
  { id: 'grand', kind: 'street', pts: [[-60, -217], [5, -110], [0, 0], [-5, 110], [20, 220], [60, 292]] },
  // Hope runs on into the Dream District loop.
  { id: 'hope', kind: 'street', pts: [[-200, -262], [-150, -120], [-155, 4], [-150, 120], [-120, 250], [-55, 330], [-6, 377]] },
  // Fifth runs from the coast highway to Sunset.
  { id: 'fifth', kind: 'street', pts: [pch(-105), [-400, -104], [-300, -105], [-150, -114], [5, -110], [150, -106], [300, -118], [355, -175], [380, -245]] },
  // Third runs from the coast highway to Wilshire.
  { id: 'third', kind: 'street', pts: [pch(112), [-400, 114], [-300, 112], [-150, 120], [-5, 110], [150, 118], [300, 126], [470, 150], [640, 26]] },
  { id: 'dream-loop', kind: 'street', closed: true, palms: true, pts: loop(DREAM.x, DREAM.z, 160, 12, 14) },
  { id: 'dreamway', kind: 'street', palms: true, pts: [pch(420), [-380, 430], [-200, 450], [-40, 445]] },
  { id: 'airport-rd', kind: 'street', pts: [[800, 40], [850, 180], [790, 320], [800, 420]] },
  {
    id: 'mulholland', kind: 'hill',
    pts: [[-560, -520], [-430, -480], [-330, -500], [-200, -450], [-60, -480], [80, -440], [200, -510], [280, -560], [400, -520], [540, -560], [720, -520]],
  },
  { id: 'canyon-w', kind: 'hill', pts: [[-200, -262], [-250, -330], [-190, -390], [-200, -450]] },
  { id: 'canyon-e', kind: 'hill', pts: [[380, -245], [350, -330], [420, -420], [400, -520]] },
];

export const ROAD_WIDTH: Record<RoadKind, number> = { hwy: 18, blvd: 16, street: 13, hill: 11 };
export const SIDEWALK = 4;
const STEP = 3;

export interface Road {
  id: string;
  kind: RoadKind;
  width: number;
  closed: boolean;
  palms: boolean;
  length: number;
  /** Samples every STEP metres: x, z, tangent x, tangent z. y comes from heightAt. */
  xs: Float32Array;
  zs: Float32Array;
  ys: Float32Array;
  txs: Float32Array;
  tzs: Float32Array;
}

function buildRoad(spec: RoadSpec): Road {
  const curve = new THREE.CatmullRomCurve3(
    spec.pts.map(([x, z]) => new THREE.Vector3(x, 0, z)),
    !!spec.closed,
    'centripetal',
  );
  const length = curve.getLength();
  const n = Math.max(2, Math.round(length / STEP) + 1);
  const xs = new Float32Array(n), zs = new Float32Array(n), ys = new Float32Array(n), txs = new Float32Array(n), tzs = new Float32Array(n);
  const p = new THREE.Vector3(), t = new THREE.Vector3();
  for (let i = 0; i < n; i++) {
    const u = i / (n - 1);
    curve.getPointAt(u, p);
    curve.getTangentAt(u, t);
    const tl = Math.hypot(t.x, t.z) || 1;
    xs[i] = p.x;
    zs[i] = p.z;
    txs[i] = t.x / tl;
    tzs[i] = t.z / tl;
  }
  return { id: spec.id, kind: spec.kind, width: ROAD_WIDTH[spec.kind], closed: !!spec.closed, palms: !!spec.palms, length, xs, zs, ys, txs, tzs };
}

export const ROADS: Road[] = ROAD_SPECS.map(buildRoad);
const roadById = (id: string) => ROADS.find((r) => r.id === id)!;

/** Point on a road at distance s (wraps on loops, clamps otherwise). */
export function roadPoint(road: Road, s: number, out = { x: 0, y: 0, z: 0, tx: 0, tz: 1 }) {
  const n = road.xs.length;
  let f = (s / road.length) * (n - 1);
  if (road.closed) f = ((f % (n - 1)) + (n - 1)) % (n - 1);
  else f = Math.min(n - 1, Math.max(0, f));
  const i = Math.min(n - 2, Math.floor(f));
  const k = f - i;
  out.x = road.xs[i] + (road.xs[i + 1] - road.xs[i]) * k;
  out.z = road.zs[i] + (road.zs[i + 1] - road.zs[i]) * k;
  out.y = road.ys[i] + (road.ys[i + 1] - road.ys[i]) * k;
  out.tx = road.txs[i] + (road.txs[i + 1] - road.txs[i]) * k;
  out.tz = road.tzs[i] + (road.tzs[i + 1] - road.tzs[i]) * k;
  return out;
}

// Spatial hash of road samples, for "how far is the nearest road?" queries.
const CELL = 24;
const roadGrid = new Map<string, Array<[road: number, i: number]>>();
ROADS.forEach((r, ri) => {
  for (let i = 0; i < r.xs.length; i++) {
    const key = `${Math.floor(r.xs[i] / CELL)},${Math.floor(r.zs[i] / CELL)}`;
    let cell = roadGrid.get(key);
    if (!cell) roadGrid.set(key, (cell = []));
    cell.push([ri, i]);
  }
});

/** Nearest road sample within `maxDist` (clearance from the road edge is `dist - width/2`). */
export function nearestRoad(x: number, z: number, maxDist = 80) {
  const reach = Math.ceil(maxDist / CELL);
  const cx = Math.floor(x / CELL), cz = Math.floor(z / CELL);
  let best: { road: Road; i: number; dist: number; edge: number } | null = null;
  for (let a = -reach; a <= reach; a++) {
    for (let b = -reach; b <= reach; b++) {
      const cell = roadGrid.get(`${cx + a},${cz + b}`);
      if (!cell) continue;
      for (const [ri, i] of cell) {
        const r = ROADS[ri];
        const d = Math.hypot(r.xs[i] - x, r.zs[i] - z);
        const edge = d - r.width / 2 - SIDEWALK;
        if (d <= maxDist && (!best || edge < best.edge)) best = { road: r, i, dist: d, edge };
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------- landmarks

export const LANDMARK_SCALE = 1.4;

/** Rough footprint radius of each landmark model (before LANDMARK_SCALE). */
const FOOTPRINT: Partial<Record<BuildingId, number>> = {
  'town-hall': 22, garden: 27, university: 26, 'wishing-well': 22, hq: 14, market: 15, 'clock-tower': 11, mirrors: 12,
};

interface LandmarkSpec {
  id: BuildingId;
  /** Snap next to this road, on the side of `near`. */
  road: string;
  near: [number, number];
}

const LANDMARK_SPECS: LandmarkSpec[] = [
  // Downtown
  { id: 'hq', road: 'wilshire', near: [80, -40] },
  { id: 'news-studio', road: 'wilshire', near: [210, 40] },
  { id: 'bank', road: 'wilshire', near: [-100, -40] },
  { id: 'town-hall', road: 'wilshire', near: [-78, 60] },
  { id: 'clock-tower', road: 'hope', near: [-180, 70] },
  { id: 'post-office', road: 'fifth', near: [-75, -150] },
  { id: 'radio', road: 'sunset', near: [90, -200] },
  // West side
  { id: 'university', road: 'sunset', near: [-330, -190] },
  { id: 'library', road: 'wilshire', near: [-300, -20] },
  // Beach (between the highway and the sea)
  { id: 'spa', road: 'pch', near: [pchX(-160) - 60, -160] },
  { id: 'restaurant', road: 'pch', near: [pchX(-40) - 60, -40] },
  { id: 'gym', road: 'pch', near: [pchX(180) - 60, 180] },
  // East side
  { id: 'garden', road: 'sunset', near: [240, -150] },
  { id: 'market', road: 'wilshire', near: [330, 60] },
  { id: 'apartment', road: 'wilshire', near: [480, -30] },
  // The hills
  { id: 'observatory', road: 'mulholland', near: [290, -610] },
  { id: 'bedroom', road: 'mulholland', near: [80, -400] },
  { id: 'temple', road: 'mulholland', near: [-330, -550] },
  // Dream District
  { id: 'dream-cinema', road: 'dream-loop', near: [-70, 420] },
  { id: 'wishing-well', road: 'dream-loop', near: [160, 410] },
  { id: 'mirrors', road: 'dream-loop', near: [60, 490] },
  { id: 'gallery', road: 'dream-loop', near: [310, 470] },
  { id: 'archive', road: 'dream-loop', near: [130, 640] },
];

export interface Placement {
  id: BuildingId;
  x: number;
  y: number;
  z: number;
  /** Rotation about y so the model's front (+z) faces its road. */
  rot: number;
  /** Footprint radius in world units (scaled). */
  r: number;
}

function placeOnRoad(road: Road, near: [number, number], radius: number): Omit<Placement, 'id' | 'y'> {
  let bi = 0, bd = Infinity;
  for (let i = 0; i < road.xs.length; i++) {
    const d = Math.hypot(road.xs[i] - near[0], road.zs[i] - near[1]);
    if (d < bd) [bi, bd] = [i, d];
  }
  const px = road.xs[bi], pz = road.zs[bi];
  // Left of the tangent (tx, tz) is (tz, -tx).
  const lx = road.tzs[bi], lz = -road.txs[bi];
  const side = Math.sign((near[0] - px) * lx + (near[1] - pz) * lz) || 1;
  const off = road.width / 2 + SIDEWALK + 3 + radius;
  const x = px + lx * side * off, z = pz + lz * side * off;
  return { x, z, rot: Math.atan2(px - x, pz - z), r: radius };
}

/** Landmarks that turn their back to the road and face into the city. */
const FACE_INWARD = new Set<BuildingId>(['radio']);

export const PLACEMENTS: Placement[] = LANDMARK_SPECS.map((s) => {
  const r = (FOOTPRINT[s.id] ?? 13) * LANDMARK_SCALE;
  const extra = s.id === 'town-hall' ? 28 : 0; // room for the plaza in front
  const p = placeOnRoad(roadById(s.road), s.near, r + extra);
  if (FACE_INWARD.has(s.id)) p.rot += Math.PI;
  return { id: s.id, y: 0, ...p, r: r + extra * 0.6 };
});

export const AIRPORT_PLACEMENT: Placement = { id: 'airport', x: AIRPORT.x, y: 0, z: AIRPORT.z, rot: 0, r: 170 };

/** Town plaza sits between the Town Hall and Wilshire. */
export const TOWN_PLAZA = (() => {
  const th = PLACEMENTS.find((p) => p.id === 'town-hall')!;
  const d = 22 * LANDMARK_SCALE + 6;
  return { x: th.x + Math.sin(th.rot) * d, z: th.z + Math.cos(th.rot) * d, rot: th.rot, r: 26 };
})();

/** The pier sticks out into the sea where Wilshire meets the coast. */
export const PIER = { z: 40, x0: coastX(40) + 30, x1: coastX(40) - 170, w: 22, deck: 3.2 };

// Terraces for buildings on the hills, then heights for the road samples.
for (const p of PLACEMENTS) if (hilliness(p.z) > 0.01) addPad(p.x, p.z, p.r + 6);
addPad(AIRPORT.x, AIRPORT.z, 200, 0);
for (const p of PLACEMENTS) p.y = heightAt(p.x, p.z);
AIRPORT_PLACEMENT.y = heightAt(AIRPORT.x, AIRPORT.z);
for (const r of ROADS) for (let i = 0; i < r.xs.length; i++) r.ys[i] = heightAt(r.xs[i], r.zs[i]);

/** A glowing lake in the middle of the Dream District loop. */
export const DREAM_LAKE = { x: DREAM.x + 5, z: DREAM.z + 5, r: 52 };

/** The hillside sign, on the slope above Sunset. */
export const HILL_SIGN = { x: -150, z: -430, text: 'MINIANNAPOLIS' };

// ---------------------------------------------------------------- occupancy

interface Circle { x: number; z: number; r: number }
/** Clear ground kept around each landmark so it stands on its own. */
const LANDMARK_CLEARANCE = 24;
const occupied: Circle[] = [
  ...PLACEMENTS.map((p) => ({ x: p.x, z: p.z, r: p.r + LANDMARK_CLEARANCE })),
  { ...TOWN_PLAZA },
  { x: AIRPORT.x + 20, z: AIRPORT.z, r: 175 },
  { x: HILL_SIGN.x, z: HILL_SIGN.z, r: 100 },
  { x: DREAM_LAKE.x, z: DREAM_LAKE.z, r: DREAM_LAKE.r + 8 },
];
const occGrid = new Map<string, Circle[]>();
const OCELL = 40;
function occAdd(c: Circle) {
  occupied.push(c);
  const r = Math.ceil(c.r / OCELL);
  const cx = Math.floor(c.x / OCELL), cz = Math.floor(c.z / OCELL);
  for (let a = -r; a <= r; a++) for (let b = -r; b <= r; b++) {
    const k = `${cx + a},${cz + b}`;
    let cell = occGrid.get(k);
    if (!cell) occGrid.set(k, (cell = []));
    cell.push(c);
  }
}
for (const c of occupied.splice(0)) occAdd(c);

function isFree(x: number, z: number, r: number) {
  const cx = Math.floor(x / OCELL), cz = Math.floor(z / OCELL);
  for (let a = -1; a <= 1; a++) for (let b = -1; b <= 1; b++) {
    for (const c of occGrid.get(`${cx + a},${cz + b}`) ?? []) if (Math.hypot(c.x - x, c.z - z) < c.r + r) return false;
  }
  return true;
}

/** Road samples bucketed by cell, so buildings can keep off every road (not just the one they front). */
const roadCells = new Map<string, Array<{ x: number; z: number; clear: number }>>();
for (const r of ROADS)
  for (let i = 0; i < r.xs.length; i++) {
    const k = `${Math.floor(r.xs[i] / OCELL)},${Math.floor(r.zs[i] / OCELL)}`;
    let cell = roadCells.get(k);
    if (!cell) roadCells.set(k, (cell = []));
    cell.push({ x: r.xs[i], z: r.zs[i], clear: r.width / 2 + SIDEWALK / 2 });
  }
/** Is a building of this half-size clear of the roads and their sidewalks? */
export function clearOfRoads(x: number, z: number, half: number) {
  const cx = Math.floor(x / OCELL), cz = Math.floor(z / OCELL);
  for (let a = -1; a <= 1; a++)
    for (let b = -1; b <= 1; b++)
      for (const p of roadCells.get(`${cx + a},${cz + b}`) ?? []) if (Math.hypot(p.x - x, p.z - z) < p.clear + half * 0.85) return false;
  return true;
}

// ---------------------------------------------------------------- buildings

export type FillerKind = 'tower' | 'round' | 'mid' | 'dream';
export interface Filler {
  kind: FillerKind;
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  style: 'glass' | 'office' | 'stucco' | 'modern' | 'brick';
  color: string;
  tiers: number;
  crown: 'flat' | 'antenna' | 'spire' | 'helipad' | 'none';
  neon: string | null;
  rotation: number;
}

export interface House {
  x: number;
  y: number;
  z: number;
  w: number;
  d: number;
  h: number;
  rot: number;
  color: string;
  roof: 'flat' | 'hip';
  pool: boolean;
}

const TOWER_PALETTE: Array<[Filler['style'], string]> = [
  ['glass', '#ff5fb0'], ['glass', '#4fc8ff'], ['glass', '#9d6bff'], ['glass', '#c9d4ff'], ['glass', '#6a8dff'],
  ['glass', '#ff8ad0'], ['office', '#ffc2e2'], ['glass', '#3fdccc'], ['glass', '#d070ff'],
];
const MID_PALETTE: Array<[Filler['style'], string]> = [
  ['stucco', '#ff8fc4'], ['stucco', '#ffd066'], ['modern', '#6fd3ff'], ['stucco', '#b393ff'], ['modern', '#ff9a7a'],
  ['stucco', '#6fe0a8'], ['glass', '#ff5fb0'], ['modern', '#fff4fb'], ['stucco', '#ff7aa8'],
];
const DREAM_PALETTE: Array<[Filler['style'], string]> = [
  ['modern', '#ff8fd0'], ['stucco', '#c79bff'], ['glass', '#9a6bff'], ['modern', '#7fdcff'], ['stucco', '#ffb3e6'],
];
const NEONS = ['#ff4fa3', '#3ff0ff', '#c86bff', '#ff8ae0', '#7dffb2'];
const HOUSE_COLORS = ['#ffa8cf', '#ffe08a', '#9fe2ff', '#c9b0ff', '#ffb894', '#9ff0c4', '#ffffff', '#ff8fb5'];

const dist = (x: number, z: number, c: { x: number; z: number }) => Math.hypot(x - c.x, z - c.z);

function zoneAt(x: number, z: number): 'downtown' | 'dream' | 'mid' | 'suburb' | 'none' {
  if (groundKind(x, z) !== 'land' || x - coastX(z) < BEACH + 25) return 'none';
  if (dist(x, z, DOWNTOWN) < DOWNTOWN.r) return 'downtown';
  if (dist(x, z, DREAM) < DREAM.r) return 'dream';
  if (heightAt(x, z) > 60 || x > 1150 || z > 820) return 'none';
  if (dist(x, z, DOWNTOWN) < 420) return 'mid';
  return 'suburb';
}

/** Lowest ground under a footprint, so buildings on slopes don't float. */
function baseY(x: number, z: number, r: number) {
  return Math.min(heightAt(x, z), heightAt(x + r, z), heightAt(x - r, z), heightAt(x, z + r), heightAt(x, z - r));
}

function buildCity() {
  const rand = mulberry32(2026);
  const fillers: Filler[] = [];
  const houses: House[] = [];
  const pick = <T,>(a: T[]) => a[Math.floor(rand() * a.length)];
  let tallLeft = 5;

  const tryBuilding = (x: number, z: number, faceRot: number, roadDist: number) => {
    const zone = zoneAt(x, z);
    if (zone === 'none') return false;
    if (zone === 'suburb') {
      const w = 11 + rand() * 5, d = 10 + rand() * 4;
      const r = Math.hypot(w, d) / 2 + 5;
      if (!isFree(x, z, r) || !clearOfRoads(x, z, Math.max(w, d) / 2)) return false;
      const pool = rand() < 0.55;
      occAdd({ x, z, r: pool ? r + 4 : r });
      houses.push({
        x, z, w, d, y: baseY(x, z, r), h: rand() < 0.3 ? 7 : 4.2, rot: faceRot, color: pick(HOUSE_COLORS),
        roof: rand() < 0.45 ? 'hip' : 'flat', pool,
      });
      return true;
    }
    const centre = zone === 'downtown' ? 1 - dist(x, z, DOWNTOWN) / DOWNTOWN.r : 0;
    const w = zone === 'downtown' ? 18 + rand() * 8 : 15 + rand() * 7;
    const d = zone === 'downtown' ? 18 + rand() * 8 : 14 + rand() * 6;
    const r = Math.hypot(w, d) / 2 + 7;
    if (!isFree(x, z, r) || !clearOfRoads(x, z, Math.max(w, d) / 2)) return false;
    occAdd({ x, z, r });
    let h: number, kind: FillerKind, palette: typeof TOWER_PALETTE;
    if (zone === 'downtown') {
      // Mostly low and mid-rise; only a handful of real towers right in the centre.
      const tall = tallLeft > 0 && centre > 0.35 && rand() < 0.3;
      if (tall) tallLeft--;
      h = Math.round(tall ? 45 + centre * 35 + rand() * 15 : 12 + rand() * 22);
      kind = tall && rand() < 0.4 ? 'round' : 'tower';
      palette = TOWER_PALETTE;
    } else if (zone === 'dream') {
      h = Math.round(10 + rand() * 16);
      kind = 'dream';
      palette = DREAM_PALETTE;
    } else {
      h = Math.round(9 + rand() * (roadDist < 30 ? 22 : 12));
      kind = 'mid';
      palette = MID_PALETTE;
    }
    const [style, color] = pick(palette);
    const tall = h > 50;
    fillers.push({
      kind, x, z, w, d, h, style, color, y: baseY(x, z, r),
      tiers: tall ? 1 + Math.floor(rand() * 3) : 1,
      crown: tall ? pick(['antenna', 'spire', 'helipad', 'flat'] as const) : kind === 'mid' && rand() < 0.5 ? 'flat' : 'none',
      neon: tall || kind === 'round' ? pick(NEONS) : kind === 'tower' ? (rand() < 0.35 ? pick(NEONS) : null) : kind === 'dream' ? pick(NEONS) : rand() < 0.25 ? pick(NEONS) : null,
      rotation: faceRot,
    });
    return true;
  };

  // 1. Frontage along every road (except hill tracks), both sides, a couple of rows deep.
  for (const road of ROADS) {
    if (road.kind === 'hill') continue;
    for (let s = 10; s < road.length; s += 16) {
      const p = roadPoint(road, s);
      const lx = p.tz, lz = -p.tx;
      const zone = zoneAt(p.x, p.z);
      // Dense downtown; elsewhere leave gaps for lawns, parks and breathing room.
      const odds = zone === 'downtown' ? [0.6, 0.2, 0] : zone === 'dream' ? [0.35, 0, 0] : zone === 'mid' ? [0.28, 0.05, 0] : [0.3, 0.08, 0];
      for (const side of [1, -1]) {
        for (const row of [0, 1, 2]) {
          const off = road.width / 2 + SIDEWALK + 13 + row * 26 + rand() * 4;
          const x = p.x + lx * side * off, z = p.z + lz * side * off;
          // Face the road we are fronting.
          const rot = Math.atan2(-lx * side, -lz * side);
          if (rand() < odds[row]) tryBuilding(x, z, rot, off);
        }
      }
    }
  }
  return { fillers, houses };
}

export const CITY = buildCity();

// ---------------------------------------------------------------- trees

export interface TreeInstance { x: number; y: number; z: number; s: number; kind: 'pine' | 'round' | 'jacaranda' | 'blossom' }
export interface PalmInstance { x: number; y: number; z: number; s: number; lean: number; rot: number }

function buildGreenery() {
  const rand = mulberry32(77);
  const trees: TreeInstance[] = [];
  const palms: PalmInstance[] = [];

  // Palms line the boulevards and the beach.
  for (const road of ROADS) {
    if (!road.palms) continue;
    for (let s = 6; s < road.length; s += 16) {
      const p = roadPoint(road, s);
      for (const side of [1, -1]) {
        const off = road.width / 2 + SIDEWALK - 1.2;
        const x = p.x + p.tz * side * off, z = p.z - p.tx * side * off;
        if (!isFreeOfLandmarks(x, z)) continue;
        palms.push({ x, z, y: heightAt(x, z), s: 0.85 + rand() * 0.4, lean: (rand() - 0.5) * 0.25, rot: rand() * Math.PI * 2 });
      }
    }
  }
  for (let z = -700; z < 760; z += 22 + rand() * 20) {
    const x = coastX(z) + BEACH * (0.55 + rand() * 0.35);
    if (Math.abs(z - PIER.z) < 20 || !isFreeOfLandmarks(x, z)) continue;
    palms.push({ x, z, y: heightAt(x, z), s: 0.9 + rand() * 0.5, lean: (rand() - 0.5) * 0.5, rot: rand() * Math.PI * 2 });
  }

  // Forests on the hills and the eastern ridges, parks and street trees in town.
  for (let i = 0; i < 70000 && trees.length < 9000; i++) {
    const x = WORLD.minX + rand() * (WORLD.maxX - WORLD.minX);
    const z = WORLD.minZ + rand() * (WORLD.maxZ - WORLD.minZ);
    if (groundKind(x, z) !== 'land' || x - coastX(z) < BEACH + 10) continue;
    const hill = hilliness(z), east = smooth(650, 1100, x);
    const wild = Math.max(hill, east, smooth(780, 1000, z));
    const parkNoise = noise2(x * 0.006 + 11, z * 0.006 - 3);
    const want = wild > 0.15 ? 0.25 + wild * 0.75 : parkNoise > 0.62 ? 0.7 : 0.08;
    if (rand() > want) continue;
    const nr = nearestRoad(x, z, 30);
    if (nr && nr.edge < 3) continue;
    if (!isFree(x, z, 2.5)) continue;
    const kind: TreeInstance['kind'] =
      wild > 0.15 ? (rand() < 0.62 ? 'pine' : 'round') : dist(x, z, DREAM) < DREAM.r ? 'blossom' : rand() < 0.4 ? 'jacaranda' : 'round';
    trees.push({ x, z, y: heightAt(x, z), s: (wild > 0.15 ? 1.4 : 1) * (0.8 + rand() * 0.7), kind });
  }
  return { trees, palms };
}

function isFreeOfLandmarks(x: number, z: number) {
  return PLACEMENTS.every((p) => Math.hypot(p.x - x, p.z - z) > p.r + 13) && Math.hypot(TOWN_PLAZA.x - x, TOWN_PLAZA.z - z) > TOWN_PLAZA.r;
}

export const GREENERY = buildGreenery();
