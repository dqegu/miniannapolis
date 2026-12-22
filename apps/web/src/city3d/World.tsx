import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, glowsAtNight } from './materials';
import { neonMaterial } from './primitives';
import { grainTexture, groundTexture, roadTextures } from './textures';
import {
  AIRPORT, BEACH, DOWNTOWN, DREAM, DREAM_LAKE, HILL_SIGN, PLACEMENTS, PIER, ROADS, SEA_LEVEL, SIDEWALK, WORLD, coastX, heightAt, noise2, roadPoint,
  type RoadKind,
} from './layout';

// ---------------------------------------------------------------- terrain

const C = (hex: string) => new THREE.Color(hex);
const SAND = C('#ffb3bf');
const WET_SAND = C('#e98fa8');
const GRASS_A = C('#5fd07e');
const GRASS_B = C('#3fbf86');
const FOREST = C('#2f9e74');
const PEAK = C('#a083e0');
const PAVING = C('#e3cfe6');
const DREAMY = C('#d6b8ff');
const TARMAC = C('#c9c3dc');
const SEABED = C('#7fe7e6');

function terrainColor(x: number, z: number, h: number, out: THREE.Color) {
  const dx = x - coastX(z);
  if (dx < 0) return out.copy(SEABED).lerp(C('#3fb6d9'), Math.min(1, -dx / 120));
  if (dx < BEACH) return out.copy(WET_SAND).lerp(SAND, Math.min(1, dx / 14));
  const n = noise2(x * 0.02, z * 0.02);
  out.copy(GRASS_A).lerp(GRASS_B, n);
  if (dx < BEACH + 16) out.lerp(SAND, 1 - (dx - BEACH) / 16);
  // Hills: forest green, lavender peaks
  if (h > 4) out.lerp(FOREST, Math.min(1, (h - 4) / 40));
  if (h > 150) out.lerp(PEAK, Math.min(1, (h - 150) / 60));
  // Paved districts
  const dd = Math.hypot(x - DOWNTOWN.x, z - DOWNTOWN.z);
  if (dd < DOWNTOWN.r + 40) out.lerp(PAVING, Math.min(1, (DOWNTOWN.r + 40 - dd) / 40));
  const dr = Math.hypot(x - DREAM.x, z - DREAM.z);
  if (dr < DREAM.r + 30) out.lerp(DREAMY, Math.min(1, (DREAM.r + 30 - dr) / 40));
  const da = Math.hypot(x - AIRPORT.x - 20, z - AIRPORT.z);
  if (da < 200) out.lerp(TARMAC, Math.min(1, (200 - da) / 30));
  return out;
}

export function Terrain() {
  const geo = useMemo(() => {
    const W = WORLD.maxX - WORLD.minX + 1600;
    const D = WORLD.maxZ - WORLD.minZ + 1600;
    const g = new THREE.PlaneGeometry(W, D, Math.round(W / 12), Math.round(D / 12));
    g.rotateX(-Math.PI / 2);
    g.translate((WORLD.minX + WORLD.maxX) / 2, 0, (WORLD.minZ + WORLD.maxZ) / 2);
    const pos = g.attributes.position as THREE.BufferAttribute;
    const uv = g.attributes.uv as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), z = pos.getZ(i);
      const h = heightAt(x, z);
      pos.setY(i, h);
      uv.setXY(i, x / 40, z / 40);
      terrainColor(x, z, h, c);
      col.set([c.r, c.g, c.b], i * 3);
    }
    g.setAttribute('color', new THREE.BufferAttribute(col, 3));
    g.computeVertexNormals();
    return g;
  }, []);
  const map = useMemo(() => grainTexture(), []);
  return (
    <mesh geometry={geo} receiveShadow>
      <meshStandardMaterial vertexColors map={map} roughness={0.95} />
    </mesh>
  );
}

// ---------------------------------------------------------------- sea

export function Ocean() {
  const foam = useRef<THREE.MeshStandardMaterial>(null);
  const foamGeo = useMemo(() => {
    const pts: number[] = [];
    const idx: number[] = [];
    let n = 0;
    for (let z = WORLD.minZ - 400; z <= WORLD.maxZ + 400; z += 6, n++) {
      const x = coastX(z);
      pts.push(x - 7, SEA_LEVEL + 0.12, z, x + 1.5, SEA_LEVEL + 0.12, z);
      if (n > 0) {
        const a = (n - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    return g;
  }, []);
  useFrame(({ clock }) => {
    if (foam.current) foam.current.opacity = 0.55 + Math.sin(clock.elapsedTime * 1.3) * 0.3;
  });
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[-1500, SEA_LEVEL, 0]}>
        <planeGeometry args={[7000, 9000]} />
        <meshStandardMaterial color="#12b5e6" transparent opacity={0.88} roughness={0.25} metalness={0} envMapIntensity={0.12} />
      </mesh>
      <mesh geometry={foamGeo}>
        <meshStandardMaterial ref={foam} color="#ffffff" emissive="#ffffff" emissiveIntensity={0.4} transparent opacity={0.7} depthWrite={false} side={THREE.DoubleSide} />
      </mesh>
      <Pier />
      <BeachProps />
    </group>
  );
}

function Pier() {
  const len = PIER.x0 - PIER.x1;
  const cx = (PIER.x0 + PIER.x1) / 2;
  const piles = useMemo(() => {
    const out: Array<[number, number]> = [];
    for (let x = PIER.x1 + 4; x < PIER.x0; x += 12) for (const s of [-1, 1]) out.push([x, PIER.z + s * (PIER.w / 2 - 1.5)]);
    return out;
  }, []);
  const lampMat = neonMaterial('#ff8ae0');
  return (
    <group>
      <mesh position={[cx, PIER.deck - 0.4, PIER.z]} castShadow receiveShadow>
        <boxGeometry args={[len, 0.8, PIER.w]} />
        <meshStandardMaterial map={groundTexture('paving', '#ffffff')} color="#f7e3d7" roughness={0.9} />
      </mesh>
      {piles.map(([x, z], i) => (
        <mesh key={i} position={[x, (PIER.deck + SEA_LEVEL - 6) / 2, z]} material={M.trunk} castShadow>
          <cylinderGeometry args={[0.6, 0.6, PIER.deck - SEA_LEVEL + 6, 8]} />
        </mesh>
      ))}
      {/* Railings with pink lamps */}
      {[-1, 1].map((s) => (
        <group key={s}>
          <mesh position={[cx, PIER.deck + 0.6, PIER.z + s * (PIER.w / 2 - 0.2)]} material={M.white}>
            <boxGeometry args={[len, 0.2, 0.2]} />
          </mesh>
          {Array.from({ length: Math.floor(len / 18) }, (_, i) => (
            <group key={i} position={[PIER.x1 + 8 + i * 18, PIER.deck, PIER.z + s * (PIER.w / 2 - 0.2)]}>
              <mesh position={[0, 2, 0]} material={M.white}>
                <cylinderGeometry args={[0.1, 0.14, 4, 6]} />
              </mesh>
              <mesh position={[0, 4.2, 0]} material={lampMat}>
                <sphereGeometry args={[0.4, 10, 8]} />
              </mesh>
            </group>
          ))}
        </group>
      ))}
    </group>
  );
}

/** Umbrellas, towels and lifeguard huts dotted along the sand. */
function BeachProps() {
  const items = useMemo(() => {
    const out: Array<{ x: number; z: number; kind: 'umbrella' | 'hut'; c: string }> = [];
    const cols = ['#ff5ca8', '#7fdcff', '#ffd95e', '#b48cff', '#ffffff'];
    let k = 0;
    for (let z = -620; z < 700; z += 34) {
      if (Math.abs(z - PIER.z) < 30) continue;
      k++;
      const hut = k % 6 === 0;
      out.push({ x: coastX(z) + (hut ? 26 : 16 + (k % 3) * 9), z: z + (k % 2) * 10, kind: hut ? 'hut' : 'umbrella', c: cols[k % cols.length] });
    }
    return out;
  }, []);
  return (
    <group>
      {items.map((it, i) =>
        it.kind === 'umbrella' ? (
          <group key={i} position={[it.x, heightAt(it.x, it.z), it.z]}>
            <mesh position={[0, 1.4, 0]} material={M.white}>
              <cylinderGeometry args={[0.06, 0.06, 2.8, 6]} />
            </mesh>
            <mesh position={[0, 2.8, 0]} castShadow>
              <coneGeometry args={[2.2, 0.9, 10]} />
              <meshStandardMaterial color={it.c} roughness={0.6} />
            </mesh>
            <mesh position={[1.6, 0.05, 0.4]} rotation={[-Math.PI / 2, 0, 0.3]}>
              <planeGeometry args={[1.1, 2.2]} />
              <meshStandardMaterial color={it.c} roughness={0.8} />
            </mesh>
          </group>
        ) : (
          <group key={i} position={[it.x, heightAt(it.x, it.z), it.z]} rotation={[0, -Math.PI / 2, 0]}>
            {[[-1.4, -1.4], [1.4, -1.4], [-1.4, 1.4], [1.4, 1.4]].map(([x, z], j) => (
              <mesh key={j} position={[x, 2, z]} material={M.white}>
                <boxGeometry args={[0.25, 4, 0.25]} />
              </mesh>
            ))}
            <mesh position={[0, 5.3, 0]} castShadow>
              <boxGeometry args={[4, 2.6, 4]} />
              <meshStandardMaterial color={it.c} roughness={0.5} />
            </mesh>
            <mesh position={[0, 7.1, 0]} rotation={[0, Math.PI / 4, 0]} material={M.white} castShadow>
              <coneGeometry args={[3.4, 1.2, 4]} />
            </mesh>
          </group>
        ),
      )}
    </group>
  );
}

// ---------------------------------------------------------------- landmark lots

/** A pale plaza with a thin pink rim under each landmark, so every building reads as its own place. */
export function LandmarkLots() {
  const paving = useMemo(() => {
    const t = groundTexture('paving', '#ffffff').clone();
    t.repeat.set(12, 12);
    t.needsUpdate = true;
    return t;
  }, []);
  const lots = PLACEMENTS.filter((p) => p.id !== 'garden');
  return (
    <group>
      {lots.map((p) => (
        <group key={p.id} position={[p.x, p.y + 0.22, p.z]}>
          <mesh rotation={[-Math.PI / 2, 0, 0]} receiveShadow>
            <circleGeometry args={[p.r + 10, 48]} />
            <meshStandardMaterial map={paving} color="#fff0f8" roughness={0.9} polygonOffset polygonOffsetFactor={-1} polygonOffsetUnits={-1} />
          </mesh>
          <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} material={neonMaterial('#ff8ad0')}>
            <ringGeometry args={[p.r + 9.4, p.r + 10, 64]} />
          </mesh>
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- dream lake

/** Lilac lake ringed in pink neon, with a crystal floating over a little island. */
export function DreamLake() {
  const crystal = useRef<THREE.Mesh>(null);
  const crystalMat = useMemo(
    () => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#ffb8ec', emissive: new THREE.Color('#ff5fc8'), metalness: 0.3, roughness: 0.1 }), 0.8, 3.5),
    [],
  );
  useFrame(({ clock }) => {
    if (!crystal.current) return;
    crystal.current.rotation.y = clock.elapsedTime * 0.6;
    crystal.current.position.y = 16 + Math.sin(clock.elapsedTime * 1.2) * 1.5;
  });
  const { x, z, r } = DREAM_LAKE;
  return (
    <group position={[x, heightAt(x, z), z]}>
      <mesh position={[0, 0.35, 0]} receiveShadow>
        <cylinderGeometry args={[r, r, 0.3, 64]} />
        <meshStandardMaterial color="#9a7dff" roughness={0.08} metalness={0.2} envMapIntensity={0.6} />
      </mesh>
      <mesh position={[0, 0.6, 0]} rotation={[Math.PI / 2, 0, 0]} material={neonMaterial('#ff6fd0')}>
        <torusGeometry args={[r + 0.6, 0.5, 8, 96]} />
      </mesh>
      <mesh position={[0, 0.45, 0]} rotation={[Math.PI / 2, 0, 0]}>
        <torusGeometry args={[r + 2.4, 1.6, 6, 96]} />
        <meshStandardMaterial color="#fff2fb" roughness={0.6} />
      </mesh>
      <mesh position={[0, 1, 0]} castShadow>
        <cylinderGeometry args={[9, 11, 1.6, 24]} />
        <meshStandardMaterial color="#ffd6f0" roughness={0.7} />
      </mesh>
      <mesh ref={crystal} position={[0, 16, 0]} material={crystalMat} castShadow scale={[1, 1.6, 1]}>
        <octahedronGeometry args={[4.5, 0]} />
      </mesh>
      {[0, 1, 2, 3, 4, 5].map((i) => {
        const a = (i / 6) * Math.PI * 2;
        return (
          <mesh key={i} position={[Math.cos(a) * 6.5, 2.2, Math.sin(a) * 6.5]} material={crystalMat} rotation={[0.3, a, 0.2]}>
            <octahedronGeometry args={[1.1, 0]} />
          </mesh>
        );
      })}
    </group>
  );
}

// ---------------------------------------------------------------- hillside sign

function letterTexture(ch: string) {
  const cv = document.createElement('canvas');
  cv.width = 128;
  cv.height = 160;
  const c = cv.getContext('2d')!;
  c.font = 'italic 900 150px "Exo 2", "Arial Black", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.lineJoin = 'round';
  c.lineWidth = 16;
  c.strokeStyle = '#ff4fa3';
  c.strokeText(ch, 64, 86);
  c.fillStyle = '#ffffff';
  c.fillText(ch, 64, 86);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export function HillSign() {
  // Redraw the letters once the display font has loaded.
  const [fontReady, setFontReady] = useState(false);
  useEffect(() => {
    let alive = true;
    document.fonts.load('italic 900 40px "Exo 2"').then(() => alive && setFontReady(true), () => undefined);
    return () => {
      alive = false;
    };
  }, []);
  const letters = useMemo(() => {
    const chars = HILL_SIGN.text.split('');
    const spacing = 13;
    return chars.map((ch, i) => {
      const x = HILL_SIGN.x + (i - (chars.length - 1) / 2) * spacing;
      const z = HILL_SIGN.z + Math.sin(i * 0.9) * 3;
      const map = letterTexture(ch);
      const mat = new THREE.MeshStandardMaterial({ map, transparent: true, alphaTest: 0.3, emissive: new THREE.Color('#ffffff'), emissiveMap: map, side: THREE.DoubleSide, roughness: 0.6 });
      glowsAtNight(mat, 0.35, 1.8);
      return { x, z, y: heightAt(x, z), mat, rot: (Math.sin(i * 2.3) * 0.06) as number };
    });
  }, [fontReady]);
  return (
    <group>
      {letters.map((l, i) => (
        <group key={i} position={[l.x, l.y, l.z]} rotation={[-0.12, l.rot, 0]}>
          <mesh position={[0, 9.5, 0]} material={l.mat} castShadow>
            <planeGeometry args={[12.5, 15.5]} />
          </mesh>
          {[-3, 3].map((x) => (
            <mesh key={x} position={[x, 2.5, -0.6]} material={M.metal}>
              <boxGeometry args={[0.3, 6, 0.3]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- roads

const LIFT = 0.28;

function ribbon(halfW: number, y: number, vScale: number, kinds: RoadKind[] | null) {
  const parts: THREE.BufferGeometry[] = [];
  for (const r of ROADS) {
    if (kinds && !kinds.includes(r.kind)) continue;
    const hw = halfW < 0 ? r.width / 2 + SIDEWALK : r.width / 2;
    const n = r.xs.length;
    const pos = new Float32Array(n * 2 * 3);
    const uv = new Float32Array(n * 2 * 2);
    const idx: number[] = [];
    for (let i = 0; i < n; i++) {
      const lx = r.tzs[i], lz = -r.txs[i];
      const yy = r.ys[i] + y + (r.ys[i] > 2 ? 0.45 : 0);
      pos.set([r.xs[i] + lx * hw, yy, r.zs[i] + lz * hw, r.xs[i] - lx * hw, yy, r.zs[i] - lz * hw], i * 6);
      const v = (i * (r.length / (n - 1))) / vScale;
      uv.set(halfW < 0 ? [0, v, (hw * 2) / 4, v] : [0, v, 1, v], i * 4);
      if (i > 0) {
        const a = (i - 1) * 2;
        idx.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    g.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    g.setIndex(idx);
    g.computeVertexNormals();
    parts.push(g);
  }
  return parts.length ? mergeGeometries(parts) : null;
}

export function Roads() {
  const layers = useMemo(() => {
    const kinds: RoadKind[] = ['hwy', 'blvd', 'street', 'hill'];
    // Order matters at junctions: smaller roads first, bigger ones drawn over them.
    return kinds.reverse().map((k, i) => {
      const tex = roadTextures(k);
      const mat = new THREE.MeshStandardMaterial({
        map: tex.map, emissiveMap: tex.emissive, emissive: new THREE.Color('#ffffff'), roughness: 0.75,
        polygonOffset: true, polygonOffsetFactor: -2 - i, polygonOffsetUnits: -2 - i,
      });
      glowsAtNight(mat, 0.25, 1.4);
      return { geo: ribbon(1, LIFT + i * 0.02, 16, [k]), mat, order: i };
    });
  }, []);
  const walk = useMemo(() => {
    const t = groundTexture('paving', '#ffffff').clone();
    t.needsUpdate = true;
    const mat = new THREE.MeshStandardMaterial({ map: t, color: '#fbe4ef', roughness: 0.9, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    return { geo: ribbon(-1, LIFT - 0.1, 4, ['blvd', 'street']), mat };
  }, []);
  return (
    <group>
      {walk.geo && <mesh geometry={walk.geo} material={walk.mat} receiveShadow />}
      {layers.map((l) => l.geo && <mesh key={l.order} geometry={l.geo} material={l.mat} receiveShadow renderOrder={l.order} />)}
      <Lamps />
    </group>
  );
}

/** Street lamps with pink and cyan neon heads, instanced. */
function Lamps() {
  const lamps = useMemo(() => {
    const out: Array<{ x: number; y: number; z: number; ox: number; oz: number; pink: boolean }> = [];
    let k = 0;
    for (const r of ROADS) {
      for (let s = 12; s < r.length; s += 36) {
        const p = roadPoint(r, s);
        const side = k++ % 2 ? 1 : -1;
        const lx = p.tz * side, lz = -p.tx * side;
        const off = r.width / 2 + (r.kind === 'hill' || r.kind === 'hwy' ? 1 : SIDEWALK - 0.8);
        out.push({ x: p.x + lx * off, y: p.y, z: p.z + lz * off, ox: -lx, oz: -lz, pink: k % 4 < 2 });
      }
    }
    return out;
  }, []);
  const pole = useRef<THREE.InstancedMesh>(null);
  const pinkHead = useRef<THREE.InstancedMesh>(null);
  const cyanHead = useRef<THREE.InstancedMesh>(null);
  const pinks = lamps.filter((l) => l.pink);
  const cyans = lamps.filter((l) => !l.pink);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const one = new THREE.Vector3(1, 1, 1);
    lamps.forEach((l, i) => pole.current!.setMatrixAt(i, m.compose(new THREE.Vector3(l.x, l.y + 3.2, l.z), q, one)));
    pinks.forEach((l, i) => pinkHead.current!.setMatrixAt(i, m.compose(new THREE.Vector3(l.x + l.ox * 1.2, l.y + 6.3, l.z + l.oz * 1.2), q, one)));
    cyans.forEach((l, i) => cyanHead.current!.setMatrixAt(i, m.compose(new THREE.Vector3(l.x + l.ox * 1.2, l.y + 6.3, l.z + l.oz * 1.2), q, one)));
    for (const r of [pole, pinkHead, cyanHead]) r.current!.instanceMatrix.needsUpdate = true;
  }, [lamps, pinks, cyans]);
  return (
    <>
      <instancedMesh ref={pole} args={[undefined, undefined, lamps.length]} material={M.white} castShadow>
        <cylinderGeometry args={[0.1, 0.16, 6.4, 6]} />
      </instancedMesh>
      <instancedMesh ref={pinkHead} args={[undefined, undefined, pinks.length]} material={neonMaterial('#ff6fbf')}>
        <sphereGeometry args={[0.5, 10, 8]} />
      </instancedMesh>
      <instancedMesh ref={cyanHead} args={[undefined, undefined, cyans.length]} material={neonMaterial('#6ff3ff')}>
        <sphereGeometry args={[0.5, 10, 8]} />
      </instancedMesh>
    </>
  );
}
