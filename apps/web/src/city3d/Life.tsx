import { useMemo, useRef } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { M, glowsAtNight } from './materials';
import { BEACH, DOWNTOWN, ROADS, SIDEWALK, coastX, heightAt, mulberry32, roadPoint, type Road } from './layout';
import { signTexture } from './textures';
import type { HairStyle, PersonLook } from '@ma/shared';

// ---------------------------------------------------------------- cars

const CAR_COLORS = ['#ff5c8a', '#ffffff', '#4fc3f7', '#ffd95e', '#7fd8c4', '#b79cff', '#ff8a5c', '#2b2d3a', '#e5484d'];
const headlight = glowsAtNight(new THREE.MeshStandardMaterial({ color: '#fffbe6', emissive: new THREE.Color('#fff2b0') }), 0.2, 4);
const taillight = glowsAtNight(new THREE.MeshStandardMaterial({ color: '#ff4d4d', emissive: new THREE.Color('#ff2020') }), 0.3, 3);
const carMats = new Map<string, THREE.MeshStandardMaterial>();
const carMat = (c: string) => {
  let m = carMats.get(c);
  if (!m) carMats.set(c, (m = new THREE.MeshStandardMaterial({ color: c, metalness: 0.5, roughness: 0.3 })));
  return m;
};

function Car({ color, kind }: { color: string; kind: 'car' | 'bus' | 'taxi' }) {
  const body = carMat(kind === 'taxi' ? '#ffd23f' : kind === 'bus' ? '#e5484d' : color);
  const L = kind === 'bus' ? 10 : 4.2;
  const H = kind === 'bus' ? 3.2 : 1;
  return (
    <group>
      <mesh position={[0, 0.45 + H / 2, 0]} material={body} castShadow>
        <boxGeometry args={[1.9, H, L]} />
      </mesh>
      {kind !== 'bus' ? (
        <mesh position={[0, 1.45 + 0.35, -0.2]} material={M.glassDark} castShadow>
          <boxGeometry args={[1.7, 0.75, 2.2]} />
        </mesh>
      ) : (
        <mesh position={[0, 2.6, 0]} material={M.glassDark}>
          <boxGeometry args={[1.95, 1.1, 9.4]} />
        </mesh>
      )}
      {kind === 'taxi' && (
        <mesh position={[0, 2.3, -0.2]} material={M.dark}>
          <boxGeometry args={[0.7, 0.25, 0.4]} />
        </mesh>
      )}
      {[[-0.95, L / 2 - 0.9], [0.95, L / 2 - 0.9], [-0.95, -L / 2 + 0.9], [0.95, -L / 2 + 0.9]].map(([x, z], i) => (
        <mesh key={i} position={[x, 0.42, z]} rotation={[0, 0, Math.PI / 2]} material={M.dark}>
          <cylinderGeometry args={[0.42, 0.42, 0.3, 12]} />
        </mesh>
      ))}
      {[-0.6, 0.6].map((x) => (
        <group key={x}>
          <mesh position={[x, 0.85, L / 2 + 0.01]} material={headlight}>
            <boxGeometry args={[0.4, 0.22, 0.05]} />
          </mesh>
          <mesh position={[x, 0.85, -L / 2 - 0.01]} material={taillight}>
            <boxGeometry args={[0.4, 0.22, 0.05]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

interface CarState {
  road: Road;
  s: number;
  dir: 1 | -1;
  speed: number;
  color: string;
  kind: 'car' | 'bus' | 'taxi';
}

const pt = { x: 0, y: 0, z: 0, tx: 0, tz: 1 };

export function Traffic({ count = 60 }: { count?: number }) {
  const refs = useRef<Array<THREE.Group | null>>([]);
  const cars = useMemo<CarState[]>(() => {
    const rand = mulberry32(8);
    const total = ROADS.reduce((a, r) => a + r.length, 0);
    return Array.from({ length: count }, (_, i) => {
      // Pick a road weighted by length.
      let x = rand() * total;
      const road = ROADS.find((r) => (x -= r.length) < 0) ?? ROADS[0];
      const r = rand();
      return {
        road,
        s: rand() * road.length,
        dir: rand() < 0.5 ? 1 : -1,
        speed: (road.kind === 'hwy' ? 16 : road.kind === 'hill' ? 8 : 11) + rand() * 5,
        color: CAR_COLORS[i % CAR_COLORS.length],
        kind: r < 0.1 ? 'bus' : r < 0.25 ? 'taxi' : 'car',
      } as CarState;
    });
  }, [count]);

  useFrame((_, dt) => {
    const step = Math.min(dt, 0.1);
    cars.forEach((c, i) => {
      const g = refs.current[i];
      if (!g) return;
      c.s += c.dir * c.speed * step;
      if (!c.road.closed && (c.s < 0 || c.s > c.road.length)) {
        // U-turn at the end of the road.
        c.s = Math.min(c.road.length, Math.max(0, c.s));
        c.dir = -c.dir as 1 | -1;
      }
      roadPoint(c.road, c.s, pt);
      // Drive on the left: the left of travel direction (dir·t) is dir·(tz, −tx).
      const lane = c.road.width * 0.25;
      g.position.set(pt.x + pt.tz * c.dir * lane, pt.y + (pt.y > 2 ? 0.75 : 0.3), pt.z - pt.tx * c.dir * lane);
      g.rotation.y = Math.atan2(pt.tx * c.dir, pt.tz * c.dir);
    });
  });

  return (
    <group>
      {cars.map((c, i) => (
        <group key={i} ref={(el) => {
          refs.current[i] = el;
        }}>
          <Car color={c.color} kind={c.kind} />
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- mini Annas

// Anna: Kenyan, medium-to-dark skin, long black hair, brown eyes, Y2K / Bratz-inspired style.
const mat = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.6, ...o });
const skin = mat('#8a5636', { roughness: 0.5 });
const hair = mat('#120d0c', { roughness: 0.35, metalness: 0.1 });
const eyeWhite = mat('#fbf7f2', { roughness: 0.3 });
const iris = mat('#5a3420', { roughness: 0.2 });
const pupil = mat('#120d0c', { roughness: 0.1 });
const lips = mat('#c25b7a', { roughness: 0.15, metalness: 0.2 }); // glossy
const hoop = mat('#f2c14e', { metalness: 0.9, roughness: 0.2 });

/** Y2K outfit sets: top, bottom, bottom style, platform shoes. */
const OUTFITS: Array<{ top: string; bottom: string; flares: boolean; shoes: string; topMetal?: boolean }> = [
  { top: '#ff5ca8', bottom: '#5b8fd6', flares: true, shoes: '#ff5ca8' }, // pink crop + denim flares
  { top: '#bfe6ff', bottom: '#ff8ac6', flares: false, shoes: '#ffffff' }, // baby blue + pink mini
  { top: '#d9dce6', bottom: '#1d1433', flares: true, shoes: '#d9dce6', topMetal: true }, // silver + black flares
  { top: '#ffd95e', bottom: '#5b8fd6', flares: false, shoes: '#ffd95e' }, // yellow + denim mini
  { top: '#b79cff', bottom: '#ffffff', flares: true, shoes: '#b79cff' }, // lilac + white flares
  { top: '#ff3d8b', bottom: '#2b2d3a', flares: false, shoes: '#ff3d8b' }, // hot pink + black mini
  { top: '#7fd8c4', bottom: '#d9dce6', flares: true, shoes: '#ffffff' }, // mint + silver flares
];
const outfitMats = OUTFITS.map((o) => ({
  top: mat(o.top, o.topMetal ? { metalness: 0.8, roughness: 0.25 } : {}),
  bottom: mat(o.bottom, { roughness: o.bottom === '#5b8fd6' ? 0.85 : 0.5 }),
  shoes: mat(o.shoes, { roughness: 0.3 }),
  flares: o.flares,
}));

/** Anna's own look (outfit varies). */
const ANNA = { skin, hair };

type BodyMats = {
  skin: THREE.Material; hair: THREE.Material; top: THREE.Material; bottom: THREE.Material; shoes: THREE.Material;
  flares: boolean; style: HairStyle; glasses: boolean;
};

const lookCache = new Map<string, BodyMats>();
function lookMats(look: PersonLook): BodyMats {
  const key = JSON.stringify(look);
  let m = lookCache.get(key);
  if (!m) {
    m = {
      skin: mat(look.skin, { roughness: 0.5 }),
      hair: mat(look.hair, { roughness: 0.35, metalness: 0.1 }),
      top: mat(look.top),
      bottom: mat(look.bottom, { roughness: 0.6 }),
      shoes: mat(look.shoes, { roughness: 0.3 }),
      flares: look.flares,
      style: look.hairStyle,
      glasses: look.glasses,
    };
    lookCache.set(key, m);
  }
  return m;
}
const frames = mat('#2b2d3a', { roughness: 0.3 });

/** Hair, in head space (the head is a 0.34 sphere centred at y = 0.3). */
function Hair({ style, material }: { style: HairStyle; material: THREE.Material }) {
  const crown = (
    <mesh position={[0, 0.37, -0.03]} material={material} castShadow>
      <sphereGeometry args={[0.37, 24, 16, 0, Math.PI * 2, 0, Math.PI * 0.5]} />
    </mesh>
  );
  const back = (
    <mesh position={[0, 0.3, -0.12]} material={material}>
      <sphereGeometry args={[0.36, 20, 14]} />
    </mesh>
  );
  switch (style) {
    case 'afro':
      return (
        <mesh position={[0, 0.42, -0.2]} material={material} castShadow>
          <sphereGeometry args={[0.47, 20, 16]} />
        </mesh>
      );
    case 'short':
      return <>{crown}{back}</>;
    case 'bun':
      return (
        <>
          {crown}
          {back}
          <mesh position={[0, 0.72, -0.12]} material={material} castShadow>
            <sphereGeometry args={[0.17, 14, 10]} />
          </mesh>
        </>
      );
    case 'bob':
      return (
        <>
          {crown}
          {back}
          <mesh position={[0, 0.12, -0.12]} material={material}>
            <boxGeometry args={[0.72, 0.3, 0.42]} />
          </mesh>
        </>
      );
    case 'braids':
      return (
        <>
          {crown}
          {back}
          {[-0.24, -0.08, 0.08, 0.24].map((x) => (
            <mesh key={x} position={[x, -0.2, -0.2]} material={material} castShadow>
              <cylinderGeometry args={[0.045, 0.035, 0.9, 6]} />
            </mesh>
          ))}
        </>
      );
    default: // long
      return (
        <>
          {crown}
          {back}
          <mesh position={[0, -0.1, -0.2]} material={material} castShadow>
            <boxGeometry args={[0.6, 0.85, 0.16]} />
          </mesh>
          {[-0.29, 0.29].map((x) => (
            <mesh key={x} position={[x, 0, 0.02]} material={material}>
              <boxGeometry args={[0.1, 0.65, 0.18]} />
            </mesh>
          ))}
        </>
      );
  }
}

/**
 * Placeholder chibi person (≈ 1.8 m with the big head): mini Anna by default,
 * or anyone else with `look`. To be replaced by a proper rigged model.
 */
export function MiniAnna({
  outfit = 0, look, legL, legR, armL, armR, head, hat, handL, handR,
}: {
  outfit?: number;
  look?: PersonLook;
  legL?: React.Ref<THREE.Group>;
  legR?: React.Ref<THREE.Group>;
  /** Arms pivot at the shoulder; the hand is at y = -0.44 in the arm's space. */
  armL?: React.Ref<THREE.Group>;
  armR?: React.Ref<THREE.Group>;
  /** The head pivots at the neck (y = 1.15); head space has the face centre at y = 0.3. */
  head?: React.Ref<THREE.Group>;
  hat?: React.ReactNode;
  handL?: React.ReactNode;
  handR?: React.ReactNode;
}) {
  const m: BodyMats = look
    ? lookMats(look)
    : { ...ANNA, ...outfitMats[outfit % outfitMats.length], style: 'long', glasses: false };
  return (
    <group>
      {([[-0.11, legL], [0.11, legR]] as const).map(([x, ref], i) => (
        <group key={i} ref={ref} position={[x, 0.62, 0]}>
          {m.flares ? (
            <mesh position={[0, -0.28, 0]} material={m.bottom}>
              <cylinderGeometry args={[0.075, 0.12, 0.52, 8]} />
            </mesh>
          ) : (
            <mesh position={[0, -0.28, 0]} material={m.skin}>
              <cylinderGeometry args={[0.06, 0.055, 0.52, 8]} />
            </mesh>
          )}
          {/* Platform shoes */}
          <mesh position={[0, -0.57, 0.04]} material={m.shoes}>
            <boxGeometry args={[0.15, 0.14, 0.26]} />
          </mesh>
        </group>
      ))}
      {/* Bottom: mini skirt or the hip part of the flares */}
      {m.flares ? (
        <mesh position={[0, 0.66, 0]} material={m.bottom}>
          <cylinderGeometry args={[0.19, 0.22, 0.16, 12]} />
        </mesh>
      ) : (
        <mesh position={[0, 0.66, 0]} material={m.bottom} castShadow>
          <cylinderGeometry args={[0.19, 0.3, 0.24, 12]} />
        </mesh>
      )}
      {/* Bare midriff + crop top */}
      <mesh position={[0, 0.8, 0]} material={m.skin}>
        <cylinderGeometry args={[0.16, 0.18, 0.12, 12]} />
      </mesh>
      <mesh position={[0, 0.98, 0]} material={m.top} castShadow>
        <cylinderGeometry args={[0.2, 0.17, 0.26, 12]} />
      </mesh>
      {/* Arms, pivoting at the shoulders */}
      {([[-0.22, armL, handL], [0.22, armR, handR]] as const).map(([x, ref, hand]) => (
        <group key={x} ref={ref} position={[x, 1.1, 0]} rotation={[0, 0, x > 0 ? 0.22 : -0.22]}>
          <mesh position={[0, -0.22, 0]} material={m.skin}>
            <cylinderGeometry args={[0.048, 0.045, 0.44, 6]} />
          </mesh>
          {hand && <group position={[0, -0.44, 0]}>{hand}</group>}
        </group>
      ))}
      {/* Head, pivoting at the neck */}
      <group ref={head} position={[0, 1.15, 0]}>
        <mesh position={[0, 0.3, 0]} material={m.skin} castShadow>
          <sphereGeometry args={[0.34, 24, 18]} />
        </mesh>
        <Hair style={m.style} material={m.hair} />
        {/* Big cartoon brown eyes */}
        {[-0.115, 0.115].map((x) => (
          <group key={x} position={[x, 0.31, 0.29]}>
            <mesh material={eyeWhite} scale={[1, 1.25, 0.45]}>
              <sphereGeometry args={[0.085, 14, 10]} />
            </mesh>
            <mesh position={[0, -0.005, 0.03]} material={iris} scale={[1, 1.2, 0.4]}>
              <sphereGeometry args={[0.06, 12, 10]} />
            </mesh>
            <mesh position={[0, -0.005, 0.05]} material={pupil} scale={[1, 1.2, 0.4]}>
              <sphereGeometry args={[0.03, 10, 8]} />
            </mesh>
            <mesh position={[0.025, 0.03, 0.065]} material={M.white}>
              <sphereGeometry args={[0.016, 8, 6]} />
            </mesh>
          </group>
        ))}
        {m.glasses &&
          [-0.115, 0.115].map((x) => (
            <mesh key={x} position={[x, 0.31, 0.34]} material={frames}>
              <torusGeometry args={[0.1, 0.014, 6, 18]} />
            </mesh>
          ))}
        {/* Glossy lips */}
        <mesh position={[0, 0.15, 0.31]} material={lips} scale={[1.6, 0.8, 0.6]}>
          <sphereGeometry args={[0.045, 12, 8]} />
        </mesh>
        {/* Gold hoop earrings */}
        {[-0.33, 0.33].map((x) => (
          <mesh key={x} position={[x, 0.18, 0.02]} rotation={[0, Math.PI / 2, 0]} material={hoop}>
            <torusGeometry args={[0.06, 0.012, 6, 16]} />
          </mesh>
        ))}
        {hat}
      </group>
    </group>
  );
}

interface Walker {
  /** A road (walk its sidewalk) or null for the beach promenade. */
  road: Road | null;
  side: 1 | -1;
  s: number;
  dir: 1 | -1;
  speed: number;
  outfit: number;
}

const BEACH_Z: [number, number] = [-600, 650];

export function Walkers({ count = 60 }: { count?: number }) {
  const groups = useRef<Array<THREE.Group | null>>([]);
  const legsL = useRef<Array<THREE.Group | null>>([]);
  const legsR = useRef<Array<THREE.Group | null>>([]);
  const walkers = useMemo<Walker[]>(() => {
    const rand = mulberry32(12);
    // Walk where people are: downtown, the Dream District and the beach.
    const busy = ROADS.filter((r) => ['grand', 'hope', 'fifth', 'third', 'wilshire', 'dream-loop', 'dreamway'].includes(r.id));
    return Array.from({ length: count }, (_, i) => {
      const beach = i % 4 === 0;
      const road = beach ? null : busy[Math.floor(rand() * busy.length)];
      let s = rand() * (road ? road.length : BEACH_Z[1] - BEACH_Z[0]);
      if (road && road.id === 'wilshire') {
        // Keep Wilshire walkers near downtown.
        const p = roadPoint(road, s);
        if (Math.hypot(p.x - DOWNTOWN.x, p.z - DOWNTOWN.z) > DOWNTOWN.r + 200) s = road.length * (0.35 + rand() * 0.25);
      }
      return { road, side: rand() < 0.5 ? 1 : -1, s, dir: rand() < 0.5 ? 1 : -1, speed: 1.1 + rand() * 0.5, outfit: i } as Walker;
    });
  }, [count]);

  useFrame(({ clock }, dt) => {
    const t = clock.elapsedTime;
    const step = Math.min(dt, 0.1);
    walkers.forEach((w, i) => {
      const g = groups.current[i];
      if (!g) return;
      w.s += w.dir * w.speed * step;
      let x: number, z: number, y: number, hx: number, hz: number;
      if (w.road) {
        if (!w.road.closed && (w.s < 0 || w.s > w.road.length)) {
          w.s = Math.min(w.road.length, Math.max(0, w.s));
          w.dir = -w.dir as 1 | -1;
        }
        roadPoint(w.road, w.s, pt);
        const off = w.road.width / 2 + SIDEWALK / 2;
        x = pt.x + pt.tz * w.side * off;
        z = pt.z - pt.tx * w.side * off;
        y = pt.y + 0.2;
        hx = pt.tx * w.dir;
        hz = pt.tz * w.dir;
      } else {
        const len = BEACH_Z[1] - BEACH_Z[0];
        if (w.s < 0 || w.s > len) {
          w.s = Math.min(len, Math.max(0, w.s));
          w.dir = -w.dir as 1 | -1;
        }
        z = BEACH_Z[0] + w.s;
        x = coastX(z) + BEACH * (0.25 + (w.side > 0 ? 0.1 : 0.4));
        y = heightAt(x, z);
        const ahead = coastX(z + w.dir) - coastX(z);
        hx = ahead;
        hz = w.dir;
      }
      g.position.set(x, y + Math.abs(Math.sin(t * 7 + i)) * 0.05, z);
      g.rotation.y = Math.atan2(hx, hz);
      const swing = Math.sin(t * 7 + i) * 0.5;
      legsL.current[i]?.rotation.set(swing, 0, 0);
      legsR.current[i]?.rotation.set(-swing, 0, 0);
    });
  });

  return (
    <group>
      {walkers.map((w, i) => (
        <group key={i} ref={(el) => {
          groups.current[i] = el;
        }} scale={1.4}>
          <MiniAnna
            outfit={w.outfit}
            legL={(el: THREE.Group | null) => {
              legsL.current[i] = el;
            }}
            legR={(el: THREE.Group | null) => {
              legsR.current[i] = el;
            }}
          />
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- plane

/** A small plane circling the city. When `text` is set, it tows a banner for one lap. */
export function BannerPlane({ text, onDone }: { text: string | null; onDone: () => void }) {
  const ref = useRef<THREE.Group>(null);
  const angle = useRef(0);
  const lapStart = useRef<number | null>(null);
  const bannerMat = useMemo(() => {
    if (!text) return null;
    const map = signTexture(text, '#ff2f8e', '#ffffff', { w: 1024, h: 160, font: 'italic 900 76px "Exo 2", "Arial Black", sans-serif' });
    return new THREE.MeshStandardMaterial({ map, side: THREE.DoubleSide, emissive: new THREE.Color('#ffffff'), emissiveMap: map, emissiveIntensity: 0.25 });
  }, [text]);

  useFrame((_, dt) => {
    const R = 430, Y = 170;
    angle.current += Math.min(dt, 0.1) * 0.075;
    const a = angle.current;
    if (ref.current) {
      ref.current.position.set(-60 + Math.cos(a) * R, Y + Math.sin(a * 3) * 6, -40 + Math.sin(a) * R);
      // Face along the tangent (counter-clockwise when viewed from above).
      ref.current.rotation.set(0, -a, 0);
      ref.current.rotateZ(-0.12);
    }
    if (text) {
      if (lapStart.current === null) lapStart.current = a;
      if (a - lapStart.current > Math.PI * 2) {
        lapStart.current = null;
        onDone();
      }
    }
  });

  return (
    <group ref={ref}>
      {/* Plane points along +z in local space after the rotation above */}
      <group rotation={[0, 0, 0]}>
        <mesh rotation={[Math.PI / 2, 0, 0]} material={M.pink} castShadow>
          <capsuleGeometry args={[1.1, 7, 6, 12]} />
        </mesh>
        <mesh position={[0, 0.2, 1.2]} material={M.lemon}>
          <boxGeometry args={[11, 0.25, 1.8]} />
        </mesh>
        <mesh position={[0, 1.4, -3.8]} material={M.lemon}>
          <boxGeometry args={[0.25, 2.4, 1.4]} />
        </mesh>
        <mesh position={[0, 0.4, -3.8]} material={M.lemon}>
          <boxGeometry args={[4, 0.2, 1.2]} />
        </mesh>
        <mesh position={[0, 0.5, 2.4]} material={M.glassBlue}>
          <sphereGeometry args={[0.8, 12, 8]} />
        </mesh>
      </group>
      {bannerMat && (
        <group position={[0, -0.5, -5]}>
          <mesh position={[0, 0, -4]} rotation={[0, 0, 0]}>
            <boxGeometry args={[0.05, 0.05, 8]} />
            <meshStandardMaterial color="#1d1433" />
          </mesh>
          <mesh position={[0, 0, -8 - 24]} rotation={[0, Math.PI / 2, 0]} material={bannerMat}>
            <planeGeometry args={[48, 7.5]} />
          </mesh>
        </group>
      )}
    </group>
  );
}
