import type { BuildingId } from '@ma/shared';
import { PALETTE } from './theme';

// The town is three streets. Buildings sit on lots just above each street;
// mini Annas walk the street grid. The bottom street is the manifestation
// district (lilac grass).

export type RoofStyle = 'flat' | 'peak' | 'dome' | 'tower' | 'sawtooth' | 'none';

export interface Lot {
  id: BuildingId;
  x: number; // left
  w: number;
  h: number; // body height
  street: number; // index into STREETS_Y
  body: number;
  roof: number;
  roofStyle: RoofStyle;
}

export const LOT_W = 250;
export const MARGIN_X = 160;
export const ROAD_H = 64;
export const STREETS_Y = [520, 1040, 1560]; // top edge of each road
export const AVENUES_X = [80, 1200, 2320]; // left edge of vertical roads
export const WORLD_W = 2480;
export const WORLD_H = 1760;
/** Ground below this y is the dream district. */
export const DREAM_DISTRICT_Y = 1100;

type Row = Array<[BuildingId, number, number, number, RoofStyle, number?]>; // id, body, roof, h, roof style, width multiplier

const ROWS: Row[] = [
  [
    ['clock-tower', PALETTE.lemon, PALETTE.coral, 260, 'tower'],
    ['hq', PALETTE.lilac, PALETTE.hotPink, 200, 'flat'],
    ['town-hall', PALETTE.white, PALETTE.sky, 190, 'dome'],
    ['news-studio', PALETTE.pink, PALETTE.lemon, 170, 'flat'],
    ['post-office', PALETTE.sky, PALETTE.coral, 140, 'peak'],
    ['restaurant', PALETTE.peach, PALETTE.mint, 140, 'sawtooth'],
    ['market', PALETTE.mint, PALETTE.pink, 120, 'sawtooth'],
    ['gym', PALETTE.coral, PALETTE.lilac, 150, 'flat'],
  ],
  [
    ['library', PALETTE.cream, PALETTE.coral, 180, 'peak'],
    ['bank', PALETTE.mint, PALETTE.lemon, 190, 'dome'],
    ['garden', PALETTE.grassDark, PALETTE.pink, 60, 'none'],
    ['university', PALETTE.lilac, PALETTE.sky, 210, 'tower'],
    ['spa', PALETTE.white, PALETTE.mint, 130, 'dome'],
    ['apartment', PALETTE.peach, PALETTE.hotPink, 230, 'flat'],
    ['airport', PALETTE.sky, PALETTE.white, 120, 'sawtooth', 1.6],
  ],
  [
    ['bedroom', PALETTE.lilac, PALETTE.hotPink, 150, 'peak'],
    ['dream-cinema', PALETTE.hotPink, PALETTE.lemon, 170, 'flat'],
    ['temple', PALETTE.white, PALETTE.lilac, 160, 'dome'],
    ['observatory', PALETTE.sky, PALETTE.lilac, 190, 'dome'],
    ['mirrors', PALETTE.pink, PALETTE.white, 160, 'peak'],
    ['gallery', PALETTE.cream, PALETTE.pink, 140, 'flat'],
    ['archive', PALETTE.lemon, PALETTE.lilac, 150, 'peak'],
    ['wishing-well', PALETTE.sky, PALETTE.coral, 50, 'none'],
  ],
];

export const LOTS: Lot[] = ROWS.flatMap((row, street) => {
  let x = MARGIN_X + 20;
  return row.map(([id, body, roof, h, roofStyle, wm = 1]) => {
    const w = Math.round((LOT_W - 60) * wm);
    // Skip over the middle avenue.
    if (x < AVENUES_X[1] + ROAD_H && x + w > AVENUES_X[1] - 20) x = AVENUES_X[1] + ROAD_H + 30;
    const lot: Lot = { id, x, w, h, street, body, roof, roofStyle };
    x += w + 60;
    return lot;
  });
});

/** Walkable graph: intersections of streets and avenues (sidewalk centre lines). */
export interface Node { x: number; y: number; links: number[] }

export function buildWalkGraph(): Node[] {
  const nodes: Node[] = [];
  const idx = (s: number, a: number) => s * AVENUES_X.length + a;
  for (const sy of STREETS_Y) {
    for (const ax of AVENUES_X) nodes.push({ x: ax + ROAD_H / 2, y: sy + ROAD_H / 2, links: [] });
  }
  for (let s = 0; s < STREETS_Y.length; s++) {
    for (let a = 0; a < AVENUES_X.length; a++) {
      const n = nodes[idx(s, a)];
      if (a > 0) n.links.push(idx(s, a - 1));
      if (a < AVENUES_X.length - 1) n.links.push(idx(s, a + 1));
      if (s > 0) n.links.push(idx(s - 1, a));
      if (s < STREETS_Y.length - 1) n.links.push(idx(s + 1, a));
    }
  }
  return nodes;
}
