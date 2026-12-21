import { Application, Container, Graphics, Text } from 'pixi.js';
import { BUILDINGS, CURRENT_PHASE, type BuildingId } from '@ma/shared';
import { Building } from './Building';
import { MiniAnna } from './MiniAnna';
import { BannerPlane } from './Plane';
import {
  AVENUES_X, DREAM_DISTRICT_Y, LOTS, ROAD_H, STREETS_Y, WORLD_H, WORLD_W, buildWalkGraph,
} from './layout';
import { INK, PALETTE, lerpColor, nightnessAt, skyColorAt } from './theme';

export interface CitySceneOptions {
  onBuildingTap: (id: BuildingId) => void;
  /** Override the clock for testing, e.g. ?hour=21. */
  hourOverride?: number;
}

/** In Phase 0 the Phase 1 buildings render as built so the town doesn't look empty. */
const VISUALLY_BUILT_PHASE = Math.max(CURRENT_PHASE, 1);

export class CityScene {
  private app = new Application();
  private world = new Container();
  private groundLayer = new Container();
  /** Buildings and walkers, depth-sorted by y. */
  private entities = new Container({ sortableChildren: true });
  private glowLayer = new Container();
  private skyLayer = new Container();
  private clouds: Graphics[] = [];
  private buildings = new Map<BuildingId, Building>();
  private walkers: MiniAnna[] = [];
  private planes: BannerPlane[] = [];
  private planeQueue: string[] = [];
  private lastNightness = -1;
  private opts: CitySceneOptions;
  private destroyed = false;
  private cleanup: Array<() => void> = [];

  // Camera
  private zoom = 0.6;
  private dragging = false;
  private dragMoved = 0;
  private pointers = new Map<number, { x: number; y: number }>();
  private pinchDist = 0;

  constructor(opts: CitySceneOptions) {
    this.opts = opts;
  }

  async mount(el: HTMLElement) {
    await this.app.init({
      resizeTo: el,
      antialias: true,
      autoDensity: true,
      resolution: Math.min(window.devicePixelRatio || 1, 2),
      background: skyColorAt(this.hour()),
    });
    if (this.destroyed) {
      this.app.destroy(true);
      return;
    }
    el.appendChild(this.app.canvas);
    this.app.stage.addChild(this.world);
    this.world.addChild(this.groundLayer, this.entities, this.glowLayer, this.skyLayer);

    this.drawGround();
    this.drawRoads();
    this.drawDecor();
    this.placeBuildings();
    this.spawnWalkers(14);
    this.spawnClouds();

    this.fitInitialView();
    this.bindCamera(this.app.canvas);
    this.app.ticker.add((t) => this.update(t.deltaMS));
  }

  destroy() {
    this.destroyed = true;
    this.cleanup.forEach((f) => f());
    // init() may still be pending; mount() handles that case.
    if (this.app.renderer) this.app.destroy(true, { children: true });
  }

  // ---------------------------------------------------------------- public API

  flyBanner(text: string) {
    this.planeQueue.push(text);
  }

  showBubble(id: BuildingId, text: string, onTap: () => void) {
    this.buildings.get(id)?.showBubble(text, onTap);
  }

  hideBubble(id: BuildingId) {
    this.buildings.get(id)?.hideBubble();
  }

  // ---------------------------------------------------------------- drawing

  private hour() {
    if (this.opts.hourOverride !== undefined) return this.opts.hourOverride;
    const d = new Date();
    return d.getHours() + d.getMinutes() / 60;
  }

  private drawGround() {
    const g = new Graphics();
    g.roundRect(0, 0, WORLD_W, WORLD_H, 40).fill(PALETTE.grass).stroke({ width: 6, color: INK });
    g.roundRect(0, DREAM_DISTRICT_Y, WORLD_W, WORLD_H - DREAM_DISTRICT_Y, 40).fill(PALETTE.dreamGrass);
    g.rect(0, DREAM_DISTRICT_Y, WORLD_W, 40).fill(PALETTE.dreamGrass);
    g.roundRect(0, 0, WORLD_W, WORLD_H, 40).stroke({ width: 6, color: INK });
    // Grass tufts and dream sparkles
    const rand = mulberry32(7);
    for (let i = 0; i < 260; i++) {
      const x = rand() * WORLD_W, y = rand() * WORLD_H;
      if (y > DREAM_DISTRICT_Y) {
        const s = 3 + rand() * 4;
        g.poly([x, y - s, x + s * 0.3, y - s * 0.3, x + s, y, x + s * 0.3, y + s * 0.3, x, y + s, x - s * 0.3, y + s * 0.3, x - s, y, x - s * 0.3, y - s * 0.3])
          .fill({ color: 0xffffff, alpha: 0.7 });
      } else {
        g.moveTo(x, y).lineTo(x - 3, y - 7).moveTo(x, y).lineTo(x + 3, y - 7).stroke({ width: 2, color: 0x7cc777 });
      }
    }
    this.groundLayer.addChild(g);
  }

  private drawRoads() {
    const g = new Graphics();
    const x0 = AVENUES_X[0], x1 = AVENUES_X[AVENUES_X.length - 1] + ROAD_H;
    const y0 = STREETS_Y[0], y1 = STREETS_Y[STREETS_Y.length - 1] + ROAD_H;
    const pave = 14;
    // Pavements
    for (const y of STREETS_Y) g.rect(x0 - pave, y - pave, x1 - x0 + pave * 2, ROAD_H + pave * 2).fill(PALETTE.pavement);
    for (const x of AVENUES_X) g.rect(x - pave, y0 - pave, ROAD_H + pave * 2, y1 - y0 + pave * 2).fill(PALETTE.pavement);
    // Tarmac
    for (const y of STREETS_Y) g.rect(x0, y, x1 - x0, ROAD_H).fill(PALETTE.road);
    for (const x of AVENUES_X) g.rect(x, y0, ROAD_H, y1 - y0).fill(PALETTE.road);
    // Centre dashes
    for (const y of STREETS_Y) {
      for (let x = x0 + 20; x < x1 - 20; x += 46) {
        if (AVENUES_X.some((ax) => x + 24 > ax && x < ax + ROAD_H)) continue;
        g.roundRect(x, y + ROAD_H / 2 - 3, 24, 6, 3).fill(PALETTE.roadLine);
      }
    }
    for (const x of AVENUES_X) {
      for (let y = y0 + 20; y < y1 - 20; y += 46) {
        if (STREETS_Y.some((sy) => y + 24 > sy && y < sy + ROAD_H)) continue;
        g.roundRect(x + ROAD_H / 2 - 3, y, 6, 24, 3).fill(PALETTE.roadLine);
      }
    }
    this.groundLayer.addChild(g);
  }

  private drawDecor() {
    const g = new Graphics();
    const rand = mulberry32(42);
    const tree = (x: number, y: number, s = 1) => {
      g.ellipse(x, y + 4, 20 * s, 7 * s).fill({ color: INK, alpha: 0.15 });
      g.rect(x - 5 * s, y - 24 * s, 10 * s, 26 * s).fill(0x9a6b4f).stroke({ width: 3, color: INK });
      const leaf = y > DREAM_DISTRICT_Y ? PALETTE.pink : 0x5cc46a;
      g.circle(x, y - 40 * s, 24 * s).fill(leaf).stroke({ width: 3.5, color: INK });
      g.circle(x - 8 * s, y - 48 * s, 6 * s).fill({ color: 0xffffff, alpha: 0.35 });
    };
    // Tree lines in the margins and between rows
    for (let x = 200; x < WORLD_W - 120; x += 150 + rand() * 60) tree(x, 120 + rand() * 30, 0.9 + rand() * 0.3);
    for (const y of [380, 900, 1420]) tree(40, y, 1);
    for (const y of [380, 900, 1420]) tree(WORLD_W - 40, y, 1);
    for (let x = 220; x < WORLD_W - 120; x += 220 + rand() * 80) tree(x, STREETS_Y[2] + ROAD_H + 120 + rand() * 30, 0.9);
    this.groundLayer.addChild(g);

    const sign = (text: string, x: number, y: number, fill: number) => {
      const c = new Container();
      const t = new Text({ text, style: { fontFamily: 'Arial Black, Arial', fontSize: 30, fontWeight: '900', fill: INK, letterSpacing: 1 } });
      const pad = 18;
      const bg = new Graphics()
        .rect(-4, t.height + pad, 8, 50).fill(0x9a6b4f).stroke({ width: 3, color: INK })
        .roundRect(-t.width / 2 - pad, 0, t.width + pad * 2, t.height + pad, 16).fill(fill).stroke({ width: 5, color: INK });
      t.anchor.set(0.5, 0);
      t.position.set(0, pad / 2);
      c.addChild(bg, t);
      c.position.set(x, y);
      this.groundLayer.addChild(c);
    };
    sign('✨ Welcome to MiniAnnapolis ✨', 1790, 640, PALETTE.pink);
    sign('🌙 Dream District', WORLD_W / 2 + 560, DREAM_DISTRICT_Y + 30, PALETTE.lilac);
  }

  private placeBuildings() {
    for (const lot of LOTS) {
      const built = this.phaseOf(lot.id) <= VISUALLY_BUILT_PHASE;
      const b = new Building(lot, built);
      b.position.set(lot.x + lot.w / 2, STREETS_Y[lot.street] - 18);
      b.on('pointertap', () => {
        if (this.dragMoved < 8) this.opts.onBuildingTap(lot.id);
      });
      b.zIndex = b.y;
      this.buildings.set(lot.id, b);
      this.entities.addChild(b);
      this.glowLayer.addChild(b.glow);
    }
  }

  private phaseOf(id: BuildingId) {
    return BUILDINGS[id].phase;
  }

  private spawnWalkers(n: number) {
    const graph = buildWalkGraph();
    for (let i = 0; i < n; i++) {
      const w = new MiniAnna(graph, Math.floor(Math.random() * graph.length));
      this.walkers.push(w);
      this.entities.addChild(w);
    }
  }

  private spawnClouds() {
    const rand = mulberry32(3);
    for (let i = 0; i < 7; i++) {
      const c = new Graphics();
      const s = 0.8 + rand() * 0.8;
      for (const [dx, dy, r] of [[0, 0, 34], [36, -14, 40], [76, 0, 32], [38, 10, 30]] as const) {
        c.circle(dx * s, dy * s, r * s).fill({ color: 0xffffff, alpha: 0.75 });
      }
      c.position.set(rand() * WORLD_W, 60 + rand() * (WORLD_H - 200));
      this.clouds.push(c);
      this.skyLayer.addChild(c);
    }
  }

  // ---------------------------------------------------------------- camera

  private fitInitialView() {
    const { width, height } = this.app.screen;
    // Show most of the town at once; on small screens start zoomed in on the main street.
    this.zoom = clamp(Math.min(width / (WORLD_W * 0.92), height / (WORLD_H * 0.8)), 0.3, 1.2);
    if (width < 700) this.zoom = 0.45;
    this.world.scale.set(this.zoom);
    const focusY = width < 700 ? STREETS_Y[0] - 120 : WORLD_H * 0.47;
    this.world.position.set(width / 2 - (WORLD_W / 2) * this.zoom, height / 2 - focusY * this.zoom);
    this.clampCamera();
  }

  private clampCamera() {
    const { width, height } = this.app.screen;
    const ww = WORLD_W * this.zoom, wh = WORLD_H * this.zoom;
    const slack = 160;
    const minX = Math.min(width - ww - slack, (width - ww) / 2);
    const maxX = Math.max(slack, (width - ww) / 2);
    const minY = Math.min(height - wh - slack, (height - wh) / 2);
    const maxY = Math.max(slack, (height - wh) / 2);
    this.world.x = clamp(this.world.x, minX, maxX);
    this.world.y = clamp(this.world.y, minY, maxY);
  }

  private zoomAt(sx: number, sy: number, factor: number) {
    const newZoom = clamp(this.zoom * factor, 0.25, 1.6);
    const wx = (sx - this.world.x) / this.zoom;
    const wy = (sy - this.world.y) / this.zoom;
    this.zoom = newZoom;
    this.world.scale.set(newZoom);
    this.world.position.set(sx - wx * newZoom, sy - wy * newZoom);
    this.clampCamera();
  }

  private bindCamera(canvas: HTMLCanvasElement) {
    canvas.style.touchAction = 'none';
    const local = (e: PointerEvent | WheelEvent) => {
      const r = canvas.getBoundingClientRect();
      return { x: e.clientX - r.left, y: e.clientY - r.top };
    };
    const down = (e: PointerEvent) => {
      this.pointers.set(e.pointerId, local(e));
      this.dragging = true;
      if (this.pointers.size === 1) this.dragMoved = 0;
      if (this.pointers.size === 2) this.pinchDist = this.currentPinch();
    };
    const move = (e: PointerEvent) => {
      if (!this.pointers.has(e.pointerId)) return;
      const prev = this.pointers.get(e.pointerId)!;
      const p = local(e);
      this.pointers.set(e.pointerId, p);
      if (this.pointers.size === 2) {
        const d = this.currentPinch();
        const [a, b] = [...this.pointers.values()];
        if (this.pinchDist > 0) this.zoomAt((a.x + b.x) / 2, (a.y + b.y) / 2, d / this.pinchDist);
        this.pinchDist = d;
        this.dragMoved += 10;
        return;
      }
      if (!this.dragging) return;
      const dx = p.x - prev.x, dy = p.y - prev.y;
      this.dragMoved += Math.abs(dx) + Math.abs(dy);
      this.world.x += dx;
      this.world.y += dy;
      this.clampCamera();
    };
    const up = (e: PointerEvent) => {
      this.pointers.delete(e.pointerId);
      if (this.pointers.size < 2) this.pinchDist = 0;
      if (this.pointers.size === 0) this.dragging = false;
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      const p = local(e);
      // Trackpad pinch arrives as ctrl+wheel; regular wheel scroll pans.
      if (e.ctrlKey) this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.01));
      else if (Math.abs(e.deltaX) > 0 || !Number.isInteger(e.deltaY)) {
        this.world.x -= e.deltaX;
        this.world.y -= e.deltaY;
        this.clampCamera();
      } else this.zoomAt(p.x, p.y, Math.exp(-e.deltaY * 0.0015));
    };
    canvas.addEventListener('pointerdown', down);
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
    window.addEventListener('pointercancel', up);
    canvas.addEventListener('wheel', wheel, { passive: false });
    const onResize = () => this.clampCamera();
    window.addEventListener('resize', onResize);
    this.cleanup.push(() => {
      canvas.removeEventListener('pointerdown', down);
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      window.removeEventListener('pointercancel', up);
      canvas.removeEventListener('wheel', wheel);
      window.removeEventListener('resize', onResize);
    });
  }

  private currentPinch() {
    const [a, b] = [...this.pointers.values()];
    return Math.hypot(a.x - b.x, a.y - b.y);
  }

  // ---------------------------------------------------------------- loop

  private update(dt: number) {
    dt = Math.min(dt, 100);
    const hour = this.hour();
    const night = nightnessAt(hour);
    this.app.renderer.background.color = skyColorAt(hour);
    if (Math.abs(night - this.lastNightness) > 0.01) {
      this.lastNightness = night;
      // Multiplicative night tint: blue-violet dusk rather than grey murk.
      const tint = lerpColor(0xffffff, 0x6a64b8, night);
      this.groundLayer.tint = tint;
      this.entities.tint = tint;
      this.skyLayer.alpha = 1 - night * 0.6;
      for (const b of this.buildings.values()) b.setNightness(night);
    }
    for (const b of this.buildings.values()) b.update(dt);
    for (const w of this.walkers) {
      w.update(dt);
      w.zIndex = w.y;
    }

    for (const c of this.clouds) {
      c.x += (12 * dt) / 1000;
      if (c.x > WORLD_W + 120) c.x = -160;
    }

    if (this.planes.length === 0 && this.planeQueue.length) {
      const text = this.planeQueue.shift()!;
      const p = new BannerPlane(text, this.app.screen.width, 70 + Math.random() * 40);
      this.planes.push(p);
      this.app.stage.addChild(p);
    }
    for (const p of this.planes) p.update(dt);
    for (const p of this.planes.filter((p) => p.done)) p.destroy({ children: true });
    this.planes = this.planes.filter((p) => !p.done);
  }
}

function clamp(v: number, lo: number, hi: number) {
  return Math.max(lo, Math.min(hi, v));
}

function mulberry32(seed: number) {
  return () => {
    seed |= 0;
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
