import { Container, Graphics, Text } from 'pixi.js';
import { INK, PALETTE } from './theme';

/** A little plane that crosses the screen trailing a banner. Lives in screen space. */
export class BannerPlane extends Container {
  done = false;
  private speed = 170;
  private t = 0;
  private baseY: number;

  constructor(text: string, screenW: number, y: number) {
    super();
    this.baseY = y;

    const banner = new Container();
    const label = new Text({
      text,
      style: { fontFamily: 'Trebuchet MS, Arial', fontSize: 18, fontWeight: '800', fill: INK },
    });
    const bw = label.width + 36, bh = 38;
    const cloth = new Graphics()
      .poly([0, 0, bw, 4, bw - 6, bh / 2, bw, bh - 4, 0, bh])
      .fill(PALETTE.white)
      .stroke({ width: 3, color: INK, join: 'round' });
    label.position.set(14, (bh - label.height) / 2);
    banner.addChild(cloth, label);
    // Rope from plane tail to banner
    const rope = new Graphics().moveTo(-4, bh / 2).lineTo(-46, bh / 2 - 6).stroke({ width: 2, color: INK });
    banner.addChild(rope);
    banner.position.set(52, -bh / 2 + 6);

    const plane = new Graphics();
    // Fuselage
    plane.roundRect(-46, -12, 92, 26, 13).fill(PALETTE.pink).stroke({ width: 3, color: INK });
    // Cockpit window
    plane.roundRect(-36, -7, 20, 11, 5).fill(PALETTE.windowDay).stroke({ width: 2.5, color: INK });
    // Wing
    plane.poly([-6, 2, 16, 2, 26, 22, 2, 22]).fill(PALETTE.lemon).stroke({ width: 3, color: INK, join: 'round' });
    // Tail
    plane.poly([30, -10, 46, -10, 50, -30, 38, -30]).fill(PALETTE.lemon).stroke({ width: 3, color: INK, join: 'round' });
    // Propeller
    plane.ellipse(-50, 1, 3, 15).fill({ color: INK, alpha: 0.6 });

    this.addChild(banner, plane);
    this.position.set(screenW + 80, y);
  }

  update(dt: number) {
    this.t += dt / 1000;
    this.x -= (this.speed * dt) / 1000;
    this.y = this.baseY + Math.sin(this.t * 2) * 6;
    if (this.x < -this.width - 60) this.done = true;
  }
}
