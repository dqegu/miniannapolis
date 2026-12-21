import { Container, Graphics } from 'pixi.js';
import type { Node } from './layout';
import { INK, PALETTE } from './theme';

const OUTFITS = [PALETTE.hotPink, PALETTE.mint, PALETTE.lilac, PALETTE.lemon, PALETTE.sky, PALETTE.coral];

/**
 * Placeholder mini Anna: big head, big eyes, bold outline. Walks the street
 * graph from intersection to intersection. Replaced by sprite sheets once the
 * character sheet is made.
 */
export class MiniAnna extends Container {
  private legs = new Graphics();
  private bodyC = new Container();
  private graph: Node[];
  private from: number;
  private to: number;
  private progress = 0;
  private speed: number;
  private laneOffset: number;
  private t = Math.random() * 10;

  constructor(graph: Node[], start: number) {
    super();
    this.graph = graph;
    this.from = start;
    this.to = this.pickNext(start, -1);
    this.speed = 40 + Math.random() * 30; // px/s
    this.laneOffset = (Math.random() < 0.5 ? -1 : 1) * (18 + Math.random() * 6);
    this.progress = Math.random();

    const outfit = OUTFITS[Math.floor(Math.random() * OUTFITS.length)];
    const body = new Graphics();
    // Dress
    body.poly([-9, -14, 9, -14, 13, 4, -13, 4]).fill(outfit).stroke({ width: 2.5, color: INK, join: 'round' });
    // Hair back
    body.circle(0, -27, 13).fill(PALETTE.hair).stroke({ width: 2.5, color: INK });
    body.roundRect(-13, -28, 26, 18, 6).fill(PALETTE.hair);
    // Face
    body.circle(0, -25, 10.5).fill(PALETTE.skin).stroke({ width: 2.5, color: INK });
    // Fringe
    body.poly([-11, -28, -6, -36, 4, -37, 11, -29, 3, -31]).fill(PALETTE.hair);
    // Eyes
    body.ellipse(-4, -24, 2.2, 3).fill(INK);
    body.ellipse(4, -24, 2.2, 3).fill(INK);
    body.circle(-3.4, -25, 0.9).fill(0xffffff);
    body.circle(4.6, -25, 0.9).fill(0xffffff);
    // Smile + blush
    body.arc(0, -21, 3, 0.2, Math.PI - 0.2).stroke({ width: 1.6, color: INK });
    body.circle(-7, -20.5, 1.8).fill({ color: PALETTE.hotPink, alpha: 0.5 });
    body.circle(7, -20.5, 1.8).fill({ color: PALETTE.hotPink, alpha: 0.5 });

    const shadow = new Graphics().ellipse(0, 14, 10, 3.5).fill({ color: INK, alpha: 0.2 });
    this.bodyC.addChild(body);
    this.addChild(shadow, this.legs, this.bodyC);
    this.scale.set(1.15);
  }

  private pickNext(at: number, avoid: number): number {
    const options = this.graph[at].links.filter((l) => l !== avoid);
    const pool = options.length ? options : this.graph[at].links;
    return pool[Math.floor(Math.random() * pool.length)];
  }

  update(dt: number) {
    const a = this.graph[this.from];
    const b = this.graph[this.to];
    const len = Math.hypot(b.x - a.x, b.y - a.y) || 1;
    this.progress += (this.speed * dt) / 1000 / len;
    if (this.progress >= 1) {
      const prev = this.from;
      this.from = this.to;
      this.to = this.pickNext(this.from, prev);
      this.progress = 0;
      return;
    }
    const dx = (b.x - a.x) / len, dy = (b.y - a.y) / len;
    // Walk on the sidewalk: offset perpendicular to the direction of travel.
    const px = -dy * this.laneOffset, py = dx * this.laneOffset;
    this.position.set(a.x + (b.x - a.x) * this.progress + px, a.y + (b.y - a.y) * this.progress + py);
    if (Math.abs(dx) > 0.1) this.bodyC.scale.x = dx > 0 ? 1 : -1;

    this.t += dt / 1000;
    const step = Math.sin(this.t * 12);
    this.bodyC.y = -Math.abs(step) * 2;
    this.legs.clear();
    this.legs.moveTo(-4, 3).lineTo(-4 + step * 3, 13).stroke({ width: 3, color: INK, cap: 'round' });
    this.legs.moveTo(4, 3).lineTo(4 - step * 3, 13).stroke({ width: 3, color: INK, cap: 'round' });
  }
}
