// Placeholder palette for the early-2000s flash-cartoon look: bold ink outlines,
// flat saturated pastels. Swap for the final art direction once the character
// sheet exists.

export const INK = 0x1d1433;
export const OUTLINE = 4;

export const PALETTE = {
  pink: 0xff7eb6,
  hotPink: 0xff3d8b,
  mint: 0x9be7d8,
  lilac: 0xc9b6ff,
  sky: 0x8fd3ff,
  lemon: 0xffe37a,
  peach: 0xffb894,
  coral: 0xff8a7a,
  white: 0xfffaf5,
  cream: 0xfff0dc,
  grass: 0xa8e6a1,
  grassDark: 0x8fd88a,
  dreamGrass: 0xd9c8ff,
  road: 0x6d6a8a,
  roadLine: 0xfff3a8,
  pavement: 0xe9e4f2,
  windowDay: 0xbfe9ff,
  windowNight: 0xffe58a,
  skin: 0xffd7bd,
  hair: 0x4a2c2a,
};

/** Sky colours keyed by hour, interpolated by time of day. */
export const SKY_STOPS: Array<[hour: number, color: number]> = [
  [0, 0x1b1640],
  [5, 0x2a2160],
  [6, 0xff9fb8],
  [8, 0x9fdcff],
  [16, 0x8fd3ff],
  [18.5, 0xffa07a],
  [20, 0x5b3d8f],
  [22, 0x1b1640],
  [24, 0x1b1640],
];

export function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 255, ag = (a >> 8) & 255, ab = a & 255;
  const br = (b >> 16) & 255, bg = (b >> 8) & 255, bb = b & 255;
  return (
    (Math.round(ar + (br - ar) * t) << 16) |
    (Math.round(ag + (bg - ag) * t) << 8) |
    Math.round(ab + (bb - ab) * t)
  );
}

export function skyColorAt(hour: number): number {
  for (let i = 0; i < SKY_STOPS.length - 1; i++) {
    const [h0, c0] = SKY_STOPS[i];
    const [h1, c1] = SKY_STOPS[i + 1];
    if (hour >= h0 && hour <= h1) return lerpColor(c0, c1, (hour - h0) / (h1 - h0));
  }
  return SKY_STOPS[0][1];
}

/** 0 = full day, 1 = full night. */
export function nightnessAt(hour: number): number {
  if (hour >= 8 && hour <= 17) return 0;
  if (hour > 17 && hour < 21) return (hour - 17) / 4;
  if (hour >= 21 || hour < 5) return 1;
  return 1 - (hour - 5) / 3; // 05:00–08:00 dawn
}
