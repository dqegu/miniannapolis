import { Container, Graphics, Text } from 'pixi.js';
import { BUILDINGS, type BuildingInfo } from '@ma/shared';
import type { Lot } from './layout';
import { INK, OUTLINE, PALETTE } from './theme';

const stroke = { width: OUTLINE, color: INK, join: 'round' as const };

/** A placeholder vector building. Drawn upward from its base line at y = 0. */
export class Building extends Container {
  readonly info: BuildingInfo;
  readonly lot: Lot;
  readonly built: boolean;
  private windows = new Graphics();
  /** Lit windows; added by the scene to a layer that the night tint doesn't darken. */
  readonly glow = new Graphics();
  private windowRects: Array<[number, number, number, number]> = [];
  private bubble?: Container;
  private bubbleBaseY = 0;
  private t = Math.random() * 10;
  private hoverScale = 1;
  hovered = false;

  constructor(lot: Lot, built: boolean) {
    super();
    this.lot = lot;
    this.info = BUILDINGS[lot.id];
    this.built = built;
    this.pivot.set(lot.w / 2, 0);
    this.draw();
    this.eventMode = 'static';
    this.cursor = 'pointer';
    this.on('pointerover', () => (this.hovered = true));
    this.on('pointerout', () => (this.hovered = false));
  }

  private draw() {
    const { w, h, body, roof, roofStyle } = this.lot;
    const g = new Graphics();

    // Shadow
    g.ellipse(w / 2, 4, w / 2 + 10, 12).fill({ color: INK, alpha: 0.15 });

    if (roofStyle === 'none') {
      this.addChild(g);
      this.drawOpenSpace(g);
      this.addLabel();
      return;
    }

    // Body
    g.roundRect(0, -h, w, h, 6).fill(body).stroke(stroke);
    // Glossy cartoon highlight
    g.roundRect(8, -h + 8, 10, h - 40, 5).fill({ color: 0xffffff, alpha: 0.35 });

    // Roof
    switch (roofStyle) {
      case 'flat':
        g.roundRect(-8, -h - 18, w + 16, 22, 6).fill(roof).stroke(stroke);
        break;
      case 'peak':
        g.poly([-14, -h + 2, w / 2, -h - 70, w + 14, -h + 2]).fill(roof).stroke(stroke);
        break;
      case 'dome':
        g.roundRect(-6, -h - 14, w + 12, 18, 4).fill(roof).stroke(stroke);
        g.moveTo(w / 2 - w * 0.32, -h - 14).arc(w / 2, -h - 14, w * 0.32, Math.PI, 0).closePath().fill(roof).stroke(stroke);
        g.circle(w / 2, -h - 14 - w * 0.32 - 8, 7).fill(PALETTE.lemon).stroke({ ...stroke, width: 3 });
        break;
      case 'sawtooth': {
        const teeth = Math.max(3, Math.round(w / 55));
        const tw = w / teeth;
        const pts: number[] = [0, -h];
        for (let i = 0; i < teeth; i++) pts.push(i * tw, -h - 34, (i + 1) * tw, -h);
        g.poly(pts).fill(roof).stroke(stroke);
        // Striped awning
        for (let i = 0; i < 6; i++) {
          g.rect((w / 6) * i, -62, w / 6, 16).fill(i % 2 ? PALETTE.white : roof);
        }
        g.rect(0, -62, w, 16).stroke({ ...stroke, width: 3 });
        break;
      }
      case 'tower': {
        const tw = w * 0.5;
        const tx = (w - tw) / 2;
        g.roundRect(tx, -h - 90, tw, 96, 4).fill(body).stroke(stroke);
        g.poly([tx - 10, -h - 88, w / 2, -h - 150, tx + tw + 10, -h - 88]).fill(roof).stroke(stroke);
        // Clock face
        g.circle(w / 2, -h - 44, tw * 0.32).fill(PALETTE.white).stroke(stroke);
        g.moveTo(w / 2, -h - 44).lineTo(w / 2, -h - 44 - tw * 0.22).stroke({ width: 4, color: INK, cap: 'round' });
        g.moveTo(w / 2, -h - 44).lineTo(w / 2 + tw * 0.16, -h - 40).stroke({ width: 4, color: INK, cap: 'round' });
        break;
      }
    }

    // Door
    const dw = Math.min(46, w * 0.24);
    g.roundRect(w / 2 - dw / 2, -58, dw, 58, 10).fill(PALETTE.hotPink).stroke(stroke);
    g.circle(w / 2 + dw / 4, -28, 3.5).fill(PALETTE.lemon);

    // Window grid (glow drawn separately so it can light up at night)
    const cols = Math.max(2, Math.floor(w / 58));
    const rows = Math.max(1, Math.floor((h - 90) / 52));
    const ww = 30, wh = 30;
    const gapX = (w - cols * ww) / (cols + 1);
    for (let r = 0; r < rows; r++) {
      for (let c = 0; c < cols; c++) {
        const x = gapX + c * (ww + gapX);
        const y = -h + 26 + r * 52;
        if (y + wh > -66) continue;
        this.windowRects.push([x, y, ww, wh]);
      }
    }

    this.addChild(g);
    this.addChild(this.windows);
    this.setNightness(0);

    if (!this.built) this.drawScaffolding();
    this.addLabel();
  }

  private drawOpenSpace(g: Graphics) {
    const { w, id } = this.lot;
    if (id === 'garden') {
      g.roundRect(0, -60, w, 60, 18).fill(PALETTE.grassDark).stroke(stroke);
      for (let i = 0; i < 5; i++) {
        const x = 22 + i * ((w - 44) / 4);
        g.moveTo(x, -16).lineTo(x, -40).stroke({ width: 4, color: 0x3f9d4a, cap: 'round' });
        g.circle(x, -46, 10).fill([PALETTE.pink, PALETTE.lemon, PALETTE.lilac, PALETTE.coral, PALETTE.white][i]).stroke({ ...stroke, width: 3 });
      }
      g.rect(-4, -66, w + 8, 8).fill(PALETTE.white).stroke({ ...stroke, width: 3 });
    } else {
      // Wishing well
      const cx = w / 2;
      g.roundRect(cx - 50, -50, 100, 50, 10).fill(0xb9a7d6).stroke(stroke);
      g.ellipse(cx, -50, 50, 12).fill(PALETTE.sky).stroke(stroke);
      g.moveTo(cx - 44, -50).lineTo(cx - 44, -120).stroke({ width: 6, color: INK });
      g.moveTo(cx + 44, -50).lineTo(cx + 44, -120).stroke({ width: 6, color: INK });
      g.poly([cx - 62, -112, cx, -150, cx + 62, -112]).fill(PALETTE.coral).stroke(stroke);
    }
    if (!this.built) this.drawScaffolding(70);
  }

  private drawScaffolding(hOverride?: number) {
    const g = new Graphics();
    this.addChild(g);
    const { w } = this.lot;
    const h = hOverride ?? this.lot.h;
    const c = { width: 3, color: 0x8a6a3a, alpha: 0.9 };
    g.rect(0, -h, w, h).fill({ color: 0xffffff, alpha: 0.35 });
    for (let x = 0; x <= w; x += w / 3) g.moveTo(x, 0).lineTo(x, -h - 10).stroke(c);
    for (let y = 0; y >= -h; y -= 44) g.moveTo(-6, y).lineTo(w + 6, y).stroke(c);
    for (let x = 0; x < w - 1; x += w / 3) g.moveTo(x, 0).lineTo(x + w / 3, -Math.min(h, 88)).stroke(c);
    // Sign
    const sx = w / 2 - 52, sy = -h / 2 - 16;
    g.roundRect(sx, sy, 104, 30, 6).fill(PALETTE.lemon).stroke({ ...stroke, width: 3 });
    for (let i = 0; i < 6; i++) g.rect(sx + 4 + i * 17, sy + 24, 9, 5).fill(INK);
    const t = new Text({ text: 'COMING SOON', style: { fontFamily: 'Arial Black, Arial', fontSize: 12, fill: INK, fontWeight: '900' } });
    t.anchor.set(0.5);
    t.position.set(w / 2, sy + 12);
    this.addChild(t);
  }

  private addLabel() {
    const { w } = this.lot;
    const label = new Container();
    const text = new Text({
      text: `${this.info.emoji} ${this.info.name}`,
      style: { fontFamily: 'Trebuchet MS, Arial Rounded MT Bold, Arial', fontSize: 15, fontWeight: '800', fill: INK },
    });
    const pad = 9;
    const bg = new Graphics()
      .roundRect(-text.width / 2 - pad, 0, text.width + pad * 2, text.height + 6, 12)
      .fill(this.built ? PALETTE.white : 0xeeeaf5)
      .stroke({ width: 3, color: INK });
    text.anchor.set(0.5, 0);
    text.position.set(0, 3);
    label.addChild(bg, text);
    label.position.set(w / 2, 10);
    this.addChild(label);
  }

  setNightness(n: number) {
    this.windows.clear();
    this.glow.clear();
    for (const [x, y, ww, wh] of this.windowRects) {
      // Some windows stay dark at night so it looks lived in.
      const lit = n > 0.35 && (x * 7 + y * 13) % 5 !== 0;
      const target = lit ? this.glow : this.windows;
      if (lit) target.roundRect(x - 6, y - 6, ww + 12, wh + 12, 10).fill({ color: PALETTE.windowNight, alpha: 0.3 * n });
      target.roundRect(x, y, ww, wh, 5).fill(lit ? PALETTE.windowNight : PALETTE.windowDay).stroke({ width: 3, color: INK });
      target.moveTo(x + ww / 2, y).lineTo(x + ww / 2, y + wh).stroke({ width: 2, color: INK, alpha: 0.6 });
      if (!lit) target.rect(x + 5, y + 5, 6, 10).fill({ color: 0xffffff, alpha: 0.7 });
    }
  }

  /** Speech bubble from a mini Anna inside this building. */
  showBubble(text: string, onClick: () => void) {
    this.hideBubble();
    const b = new Container();
    const t = new Text({
      text,
      style: { fontFamily: 'Trebuchet MS, Arial', fontSize: 14, fontWeight: '700', fill: INK, wordWrap: true, wordWrapWidth: 180 },
    });
    const pad = 10;
    const bw = t.width + pad * 2, bh = t.height + pad * 2;
    const g = new Graphics()
      .roundRect(-bw / 2, -bh - 14, bw, bh, 14)
      .fill(PALETTE.white)
      .stroke({ width: 3, color: INK })
      .poly([-8, -16, 8, -16, 0, -2])
      .fill(PALETTE.white)
      .stroke({ width: 3, color: INK });
    t.position.set(-bw / 2 + pad, -bh - 14 + pad);
    b.addChild(g, t);
    const topY = -this.lot.h - (this.lot.roofStyle === 'tower' ? 160 : this.lot.roofStyle === 'none' ? 0 : 70);
    this.bubbleBaseY = topY - 6;
    b.position.set(this.lot.w / 2, this.bubbleBaseY);
    b.eventMode = 'static';
    b.cursor = 'pointer';
    b.on('pointertap', (e) => {
      e.stopPropagation();
      onClick();
    });
    this.bubble = b;
    this.addChild(b);
  }

  hideBubble() {
    this.bubble?.destroy({ children: true });
    this.bubble = undefined;
  }

  get hasBubble() {
    return !!this.bubble;
  }

  update(dt: number) {
    this.t += dt / 1000;
    const target = this.hovered ? 1.05 : 1;
    this.hoverScale += (target - this.hoverScale) * Math.min(1, dt / 80);
    const squash = this.hovered ? Math.sin(this.t * 10) * 0.01 : 0;
    this.scale.set(this.hoverScale - squash, this.hoverScale + squash);
    this.glow.position.copyFrom(this.position);
    this.glow.pivot.copyFrom(this.pivot);
    this.glow.scale.copyFrom(this.scale);
    this.glow.visible = this.visible;
    if (this.bubble) this.bubble.y = this.bubbleBaseY + Math.sin(this.t * 3) * 4;
  }
}
