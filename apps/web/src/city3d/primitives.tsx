import { useMemo } from 'react';
import * as THREE from 'three';
import { M, facadeBox, facadeMaterial, facadeUnits, glowsAtNight, roofMaterial } from './materials';
import { mulberry32 } from './layout';
import { signTexture, stripeTexture, type FacadeStyle } from './textures';

type V3 = [number, number, number];

/** A textured building volume sitting on y = 0 of its parent. */
export function FacadeBlock({
  w, h, d, style, color, position = [0, 0, 0], roof = '#6c6f80', seed = 1,
}: { w: number; h: number; d: number; style: FacadeStyle; color: string; position?: V3; roof?: string; seed?: number }) {
  const [uw, uh] = facadeUnits(style);
  const geo = facadeBox(w, h, d, uw, uh);
  const mats = useMemo(() => [facadeMaterial(style, color, seed), roofMaterial(roof)], [style, color, seed, roof]);
  return (
    <mesh geometry={geo} material={mats} position={[position[0], position[1] + h / 2, position[2]]} castShadow receiveShadow />
  );
}

/** A shopfront podium + tower with optional setbacks and crown. */
export function Tower({
  w, d, h, style, color, tiers = 1, crown = 'flat', shop = true, seed = 1, neon = null,
}: {
  w: number; d: number; h: number; style: FacadeStyle; color: string;
  tiers?: number; crown?: 'flat' | 'antenna' | 'spire' | 'helipad' | 'mansard' | 'none'; shop?: boolean; seed?: number;
  neon?: string | null;
}) {
  const shopH = shop ? 4.6 : 0;
  const parts: Array<{ w: number; d: number; y: number; h: number }> = [];
  let y = shopH, cw = w, cd = d;
  const body = h - shopH;
  for (let i = 0; i < tiers; i++) {
    const th = i === tiers - 1 ? body - (y - shopH) : body * (i === 0 ? 0.55 : 0.25);
    parts.push({ w: cw, d: cd, y, h: th });
    y += th;
    cw *= 0.78;
    cd *= 0.78;
  }
  const top = parts[parts.length - 1];
  const topY = top.y + top.h;
  return (
    <group>
      {shop && <FacadeBlock w={w + 0.4} h={shopH} d={d + 0.4} style="shop" color={color} seed={seed} />}
      {shop && (
        <mesh position={[0, shopH + 0.15, 0]} castShadow receiveShadow material={M.white}>
          <boxGeometry args={[w + 1.2, 0.5, d + 1.2]} />
        </mesh>
      )}
      {parts.map((p, i) => (
        <group key={i}>
          <FacadeBlock w={p.w} h={p.h} d={p.d} style={style} color={color} position={[0, p.y, 0]} seed={seed + i} />
          {/* Cornice / parapet */}
          <mesh position={[0, p.y + p.h + 0.4, 0]} castShadow material={style === 'glass' ? M.metal : M.white}>
            <boxGeometry args={[p.w + 0.6, 0.8, p.d + 0.6]} />
          </mesh>
        </group>
      ))}
      {neon && <NeonRim w={top.w + 0.7} d={top.d + 0.7} y={topY + 0.85} color={neon} />}
      {crown !== 'none' && <Crown kind={crown} w={top.w} d={top.d} y={topY + 0.8} seed={seed} />}
    </group>
  );
}

const neonCache = new Map<string, THREE.MeshStandardMaterial>();
/** Glowing tube material: softly lit by day, blazing at night. */
export function neonMaterial(color: string) {
  let m = neonCache.get(color);
  if (!m) {
    m = new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), roughness: 0.3 });
    glowsAtNight(m, 1.4, 4.5);
    neonCache.set(color, m);
  }
  return m;
}

/** A neon outline around a roof edge. */
export function NeonRim({ w, d, y, color, t = 0.45 }: { w: number; d: number; y: number; color: string; t?: number }) {
  const m = neonMaterial(color);
  return (
    <group position={[0, y, 0]}>
      <mesh position={[0, 0, d / 2]} material={m}><boxGeometry args={[w, t, t]} /></mesh>
      <mesh position={[0, 0, -d / 2]} material={m}><boxGeometry args={[w, t, t]} /></mesh>
      <mesh position={[w / 2, 0, 0]} material={m}><boxGeometry args={[t, t, d]} /></mesh>
      <mesh position={[-w / 2, 0, 0]} material={m}><boxGeometry args={[t, t, d]} /></mesh>
    </group>
  );
}

const roundCache = new Map<string, THREE.CylinderGeometry>();
/** Cylinder with UVs scaled to metres, so the facade tiles keep their size. */
function roundGeo(r: number, h: number, unitW: number, unitH: number) {
  const key = [r, h, unitW, unitH].map((n) => n.toFixed(1)).join('|');
  let g = roundCache.get(key);
  if (!g) {
    g = new THREE.CylinderGeometry(r, r, h, 40, 1, true);
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const cu = Math.max(1, Math.round((Math.PI * 2 * r) / unitW));
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cu, (uv.getY(i) * h) / unitH);
    roundCache.set(key, g);
  }
  return g;
}

/** A round chrome/glass tower with a stepped crown: very Y2K downtown. */
export function RoundTower({ r, h, style, color, neon, seed = 1 }: { r: number; h: number; style: FacadeStyle; color: string; neon?: string | null; seed?: number }) {
  const [uw, uh] = facadeUnits(style);
  const mat = facadeMaterial(style, color, seed);
  const ring = neon ? neonMaterial(neon) : M.metal;
  return (
    <group>
      <mesh geometry={roundGeo(r, h, uw, uh)} material={mat} position={[0, h / 2, 0]} castShadow receiveShadow />
      <mesh position={[0, h + 0.4, 0]} material={M.mirror} castShadow>
        <cylinderGeometry args={[r + 0.5, r + 0.5, 0.8, 40]} />
      </mesh>
      <mesh position={[0, h + 0.9, 0]} material={ring}>
        <torusGeometry args={[r + 0.5, 0.3, 8, 48]} />
      </mesh>
      <mesh position={[0, h + 3, 0]} material={M.mirror} castShadow>
        <cylinderGeometry args={[r * 0.6, r * 0.8, 4, 32]} />
      </mesh>
      <mesh position={[0, h + 5.6, 0]} material={M.glassBlue} castShadow>
        <sphereGeometry args={[r * 0.6, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      <mesh position={[0, h + 5.6 + r * 0.6 + 4, 0]} material={M.metal}>
        <cylinderGeometry args={[0.2, 0.35, 8, 8]} />
      </mesh>
      <mesh position={[0, h + 5.6 + r * 0.6 + 8.3, 0]} material={M.redBlink}>
        <sphereGeometry args={[0.45, 10, 10]} />
      </mesh>
    </group>
  );
}

function Crown({ kind, w, d, y, seed }: { kind: string; w: number; d: number; y: number; seed: number }) {
  if (kind === 'mansard') return <Mansard w={w} d={d} y={y - 0.8} />;
  return (
    <group position={[0, y, 0]}>
      <RoofClutter w={w} d={d} seed={seed} />
      {kind === 'antenna' && (
        <>
          <mesh position={[0, 8, 0]} material={M.metal}>
            <cylinderGeometry args={[0.25, 0.4, 16, 8]} />
          </mesh>
          <mesh position={[0, 16.3, 0]} material={M.redBlink}>
            <sphereGeometry args={[0.5, 12, 12]} />
          </mesh>
        </>
      )}
      {kind === 'spire' && (
        <>
          <mesh position={[0, 2, 0]} material={M.metal} castShadow>
            <boxGeometry args={[w * 0.5, 4, d * 0.5]} />
          </mesh>
          <mesh position={[0, 10, 0]} material={M.metal} castShadow>
            <coneGeometry args={[Math.min(w, d) * 0.3, 12, 4]} />
          </mesh>
          <mesh position={[0, 16.5, 0]} material={M.redBlink}>
            <sphereGeometry args={[0.4, 10, 10]} />
          </mesh>
        </>
      )}
      {kind === 'helipad' && (
        <group position={[0, 1.2, 0]}>
          <mesh material={M.dark} receiveShadow>
            <cylinderGeometry args={[Math.min(w, d) * 0.42, Math.min(w, d) * 0.42, 0.4, 32]} />
          </mesh>
          <mesh position={[0, 0.22, 0]} rotation={[-Math.PI / 2, 0, 0]}>
            <planeGeometry args={[Math.min(w, d) * 0.5, Math.min(w, d) * 0.5]} />
            <meshStandardMaterial map={signTexture('H', '#ffffff', null, { w: 128, h: 128 })} transparent />
          </mesh>
        </group>
      )}
    </group>
  );
}

/** Parisian slate mansard roof with dormers. */
export function Mansard({ w, d, y }: { w: number; d: number; y: number }) {
  const geo = useMemo(() => {
    // Truncated pyramid
    const g = new THREE.CylinderGeometry(Math.SQRT1_2 * 0.78, Math.SQRT1_2, 1, 4, 1);
    g.rotateY(Math.PI / 4);
    return g;
  }, []);
  const dormers = Math.max(2, Math.round(w / 6));
  return (
    <group position={[0, y, 0]}>
      <mesh geometry={geo} material={M.slate} scale={[w + 0.6, 5, d + 0.6]} position={[0, 2.5, 0]} castShadow />
      {[1, -1].map((side) =>
        Array.from({ length: dormers }, (_, i) => {
          const x = (i - (dormers - 1) / 2) * ((w - 4) / Math.max(1, dormers - 1));
          return (
            <group key={`${side}-${i}`} position={[x, 2.2, side * (d / 2 - 0.2)]} rotation={[0, side > 0 ? 0 : Math.PI, 0]}>
              <mesh material={M.white} castShadow>
                <boxGeometry args={[1.8, 2.2, 1.2]} />
              </mesh>
              <mesh position={[0, 0, 0.61]} material={M.glassBlue}>
                <planeGeometry args={[1.1, 1.5]} />
              </mesh>
              <mesh position={[0, 1.4, 0]} rotation={[0, 0, Math.PI / 4]} material={M.slate} castShadow>
                <boxGeometry args={[1.6, 1.6, 1.3]} />
              </mesh>
            </group>
          );
        }),
      )}
      {/* Chimneys */}
      <mesh position={[w * 0.3, 5.5, 0]} material={M.terracotta} castShadow>
        <boxGeometry args={[1.2, 2.5, 1.2]} />
      </mesh>
      <mesh position={[-w * 0.25, 5.2, d * 0.1]} material={M.terracotta} castShadow>
        <boxGeometry args={[1, 2, 1]} />
      </mesh>
    </group>
  );
}

/** AC units, water tanks and vents for flat roofs. */
export function RoofClutter({ w, d, seed = 1 }: { w: number; d: number; seed?: number }) {
  const items = useMemo(() => {
    const r = mulberry32(seed * 97 + 13);
    return Array.from({ length: 2 + Math.floor(r() * 4) }, () => ({
      kind: r() < 0.3 ? 'tank' : 'ac',
      x: (r() - 0.5) * w * 0.7,
      z: (r() - 0.5) * d * 0.7,
      s: 0.8 + r() * 0.8,
    }));
  }, [w, d, seed]);
  return (
    <group>
      {items.map((it, i) =>
        it.kind === 'tank' ? (
          <group key={i} position={[it.x, 0, it.z]} scale={it.s}>
            <mesh position={[0, 2.2, 0]} material={M.trunk} castShadow>
              <cylinderGeometry args={[1.3, 1.3, 2.4, 14]} />
            </mesh>
            <mesh position={[0, 3.8, 0]} material={M.trunk} castShadow>
              <coneGeometry args={[1.4, 0.9, 14]} />
            </mesh>
            {[-0.8, 0.8].map((x) => (
              <mesh key={x} position={[x, 0.5, 0]} material={M.dark}>
                <boxGeometry args={[0.15, 1, 0.15]} />
              </mesh>
            ))}
          </group>
        ) : (
          <mesh key={i} position={[it.x, 0.6 * it.s, it.z]} material={M.metal} castShadow>
            <boxGeometry args={[2 * it.s, 1.2 * it.s, 1.4 * it.s]} />
          </mesh>
        ),
      )}
    </group>
  );
}

const leafGeo = new THREE.IcosahedronGeometry(1, 1);

export function Tree({ position, scale = 1, kind = 'green' }: { position: V3; scale?: number; kind?: 'green' | 'blossom' | 'dream' }) {
  const leaf = kind === 'blossom' ? M.blossom : kind === 'dream' ? M.lilacLeaf : M.leaf;
  return (
    <group position={position} scale={scale}>
      <mesh position={[0, 1.5, 0]} material={M.trunk} castShadow>
        <cylinderGeometry args={[0.22, 0.32, 3, 8]} />
      </mesh>
      <mesh geometry={leafGeo} material={leaf} position={[0, 3.9, 0]} scale={[1.9, 1.7, 1.9]} castShadow />
      <mesh geometry={leafGeo} material={kind === 'green' ? M.leafDark : leaf} position={[0.9, 3.3, 0.4]} scale={1.2} castShadow />
      <mesh geometry={leafGeo} material={leaf} position={[-0.8, 3.5, -0.5]} scale={1.3} castShadow />
    </group>
  );
}

export function StreetLamp({ position, rotation = 0 }: { position: V3; rotation?: number }) {
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <mesh position={[0, 2.6, 0]} material={M.dark}>
        <cylinderGeometry args={[0.08, 0.12, 5.2, 8]} />
      </mesh>
      <mesh position={[0, 5.2, 0.5]} rotation={[Math.PI / 2, 0, 0]} material={M.dark}>
        <cylinderGeometry args={[0.06, 0.06, 1, 6]} />
      </mesh>
      <mesh position={[0, 5.05, 1]} material={M.lampGlow}>
        <sphereGeometry args={[0.3, 12, 10]} />
      </mesh>
    </group>
  );
}

export function Awning({ w, position, colors = ['#ff5c8a', '#ffffff'], depth = 2 }: { w: number; position: V3; colors?: [string, string]; depth?: number }) {
  const map = stripeTexture(colors[0], colors[1], Math.max(4, Math.round(w / 1.2)));
  return (
    <mesh position={position} rotation={[0.45, 0, 0]} castShadow>
      <boxGeometry args={[w, 0.12, depth]} />
      <meshStandardMaterial map={map} roughness={0.8} />
    </mesh>
  );
}

/** Painted or neon sign. Faces +z. */
export function Sign({
  text, position, rotation = [0, 0, 0], w = 8, h = 2, fg = '#ffffff', bg = null, neon = false,
}: { text: string; position: V3; rotation?: V3; w?: number; h?: number; fg?: string; bg?: string | null; neon?: boolean }) {
  const mat = useMemo(() => {
    const map = signTexture(text, fg, bg, { w: 512, h: Math.round((512 * h) / w), glow: neon });
    const m = new THREE.MeshStandardMaterial({
      map,
      transparent: !bg,
      emissive: new THREE.Color('#ffffff'),
      emissiveMap: neon ? map : null,
      roughness: 0.5,
    });
    if (neon) glowsAtNight(m, 0.6, 2.4);
    return m;
  }, [text, fg, bg, neon, w, h]);
  return (
    <mesh position={position} rotation={rotation} material={mat}>
      <planeGeometry args={[w, h]} />
    </mesh>
  );
}

export function Columns({ count, span, h, r = 0.55, z = 0, y = 0, material = M.marble }: { count: number; span: number; h: number; r?: number; z?: number; y?: number; material?: THREE.Material }) {
  return (
    <group position={[0, y, z]}>
      {Array.from({ length: count }, (_, i) => {
        const x = count === 1 ? 0 : -span / 2 + (span / (count - 1)) * i;
        return (
          <group key={i} position={[x, 0, 0]}>
            <mesh position={[0, h / 2, 0]} material={material} castShadow>
              <cylinderGeometry args={[r * 0.85, r, h, 16]} />
            </mesh>
            <mesh position={[0, h, 0]} material={material}>
              <boxGeometry args={[r * 2.4, 0.4, r * 2.4]} />
            </mesh>
          </group>
        );
      })}
    </group>
  );
}

/** Low box helper with a plain material. */
export function Box({ args, position, material, rotation }: { args: V3; position: V3; material: THREE.Material; rotation?: V3 }) {
  return (
    <mesh position={position} rotation={rotation} material={material} castShadow receiveShadow>
      <boxGeometry args={args} />
    </mesh>
  );
}

export function Dome({ r, position, material = M.copper, finial = true }: { r: number; position: V3; material?: THREE.Material; finial?: boolean }) {
  return (
    <group position={position}>
      <mesh material={material} castShadow>
        <sphereGeometry args={[r, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2]} />
      </mesh>
      {finial && (
        <>
          <mesh position={[0, r + 0.6, 0]} material={M.gold}>
            <cylinderGeometry args={[0.15, 0.3, 1.4, 8]} />
          </mesh>
          <mesh position={[0, r + 1.5, 0]} material={M.gold}>
            <sphereGeometry args={[0.45, 12, 12]} />
          </mesh>
        </>
      )}
    </group>
  );
}
