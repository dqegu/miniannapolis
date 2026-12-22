import { useLayoutEffect, useMemo, useRef } from 'react';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { M, glowsAtNight } from './materials';
import { RoundTower, Tower } from './primitives';
import { houseTextures } from './textures';
import { CITY, GREENERY } from './layout';

/** Downtown towers, mid-rise blocks and Dream District buildings. */
export function Buildings() {
  return (
    <group>
      {CITY.fillers.map((f, i) => (
        <group key={i} position={[f.x, f.y, f.z]} rotation={[0, f.rotation, 0]}>
          {f.kind === 'round' ? (
            <RoundTower r={Math.min(f.w, f.d) / 2} h={f.h} style="glass" color={f.color} neon={f.neon} seed={i + 300} />
          ) : (
            <Tower
              w={f.w} d={f.d} h={f.h} style={f.style} color={f.color} tiers={f.tiers} crown={f.crown}
              shop={f.kind !== 'mid' || f.h > 14} neon={f.neon} seed={i + 100}
            />
          )}
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- houses

const ROOF_COLORS = ['#f08a74', '#8c7fd6', '#ff8fb8', '#6fb6d9'];

/** Low pastel houses with flat or hipped roofs and backyard pools (instanced). */
export function Houses() {
  const houses = CITY.houses;
  const hips = useMemo(() => houses.filter((h) => h.roof === 'hip'), [houses]);
  const flats = useMemo(() => houses.filter((h) => h.roof === 'flat'), [houses]);
  const pools = useMemo(() => houses.filter((h) => h.pool), [houses]);
  const body = useRef<THREE.InstancedMesh>(null);
  const hip = useRef<THREE.InstancedMesh>(null);
  const slab = useRef<THREE.InstancedMesh>(null);
  const pool = useRef<THREE.InstancedMesh>(null);
  const deck = useRef<THREE.InstancedMesh>(null);

  const bodyMat = useMemo(() => {
    const t = houseTextures();
    const m = new THREE.MeshStandardMaterial({ map: t.map, emissiveMap: t.emissive, emissive: new THREE.Color('#ffffff'), roughness: 0.8 });
    return glowsAtNight(m, 0, 1);
  }, []);
  const hipGeo = useMemo(() => {
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
    g.rotateY(Math.PI / 4);
    g.translate(0, 0.5, 0);
    return g;
  }, []);
  const poolMat = useMemo(
    () => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#39e0ff', emissive: new THREE.Color('#39e0ff'), roughness: 0.05, metalness: 0.1 }), 0.15, 1.2),
    [],
  );

  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const c = new THREE.Color();
    houses.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      body.current!.setMatrixAt(i, m.compose(new THREE.Vector3(h.x, h.y + h.h / 2, h.z), q, new THREE.Vector3(h.w, h.h, h.d)));
      body.current!.setColorAt(i, c.set(h.color));
    });
    hips.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      hip.current!.setMatrixAt(i, m.compose(new THREE.Vector3(h.x, h.y + h.h, h.z), q, new THREE.Vector3(h.w + 1.2, 3.2, h.d + 1.2)));
      hip.current!.setColorAt(i, c.set(ROOF_COLORS[i % ROOF_COLORS.length]));
    });
    flats.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      slab.current!.setMatrixAt(i, m.compose(new THREE.Vector3(h.x, h.y + h.h + 0.3, h.z), q, new THREE.Vector3(h.w + 1, 0.6, h.d + 1)));
    });
    pools.forEach((h, i) => {
      q.setFromAxisAngle(up, h.rot);
      // Behind the house (the front faces the road along +z local).
      const back = new THREE.Vector3(0, 0, -(h.d / 2 + 5)).applyQuaternion(q);
      deck.current!.setMatrixAt(i, m.compose(new THREE.Vector3(h.x + back.x, h.y + 0.12, h.z + back.z), q, new THREE.Vector3(h.w * 0.85, 0.24, 7.5)));
      pool.current!.setMatrixAt(i, m.compose(new THREE.Vector3(h.x + back.x, h.y + 0.2, h.z + back.z), q, new THREE.Vector3(h.w * 0.6, 0.2, 4.6)));
    });
    for (const r of [body, hip, slab, pool, deck]) r.current!.instanceMatrix.needsUpdate = true;
    body.current!.instanceColor!.needsUpdate = true;
    if (hip.current!.instanceColor) hip.current!.instanceColor.needsUpdate = true;
  }, [houses, hips, flats, pools]);

  return (
    <group>
      <instancedMesh ref={body} args={[undefined, bodyMat, houses.length]} castShadow receiveShadow>
        <boxGeometry />
      </instancedMesh>
      <instancedMesh ref={hip} args={[hipGeo, undefined, Math.max(1, hips.length)]} castShadow>
        <meshStandardMaterial roughness={0.7} />
      </instancedMesh>
      <instancedMesh ref={slab} args={[undefined, M.white, Math.max(1, flats.length)]} castShadow>
        <boxGeometry />
      </instancedMesh>
      <instancedMesh ref={deck} args={[undefined, M.cream, Math.max(1, pools.length)]} receiveShadow>
        <boxGeometry />
      </instancedMesh>
      <instancedMesh ref={pool} args={[undefined, poolMat, Math.max(1, pools.length)]}>
        <boxGeometry />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------- palms

const PALM_H = 13;

function frondGeometry() {
  const parts: THREE.BufferGeometry[] = [];
  for (let k = 0; k < 8; k++) {
    const g = new THREE.BoxGeometry(1.3, 0.12, 6);
    // Taper the tip and droop the frond.
    const pos = g.attributes.position as THREE.BufferAttribute;
    for (let i = 0; i < pos.count; i++) {
      const z = pos.getZ(i) + 3; // 0 at the trunk, 6 at the tip
      pos.setX(i, pos.getX(i) * (1 - z / 7.5));
      pos.setY(i, pos.getY(i) - (z * z) / 14);
      pos.setZ(i, z);
    }
    g.rotateX(-0.35);
    g.rotateY((k / 8) * Math.PI * 2 + (k % 2) * 0.2);
    parts.push(g);
  }
  const nut = new THREE.SphereGeometry(0.8, 8, 6);
  parts.push(nut.toNonIndexed() as THREE.BufferGeometry);
  const merged = mergeGeometries(parts.map((p) => (p.index ? p.toNonIndexed() : p)))!;
  merged.computeVertexNormals();
  return merged;
}

export function Palms() {
  const palms = GREENERY.palms;
  const trunk = useRef<THREE.InstancedMesh>(null);
  const crown = useRef<THREE.InstancedMesh>(null);
  const trunkGeo = useMemo(() => {
    const g = new THREE.CylinderGeometry(0.28, 0.45, 1, 7);
    g.translate(0, 0.5, 0);
    return g;
  }, []);
  const crownGeo = useMemo(frondGeometry, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const e = new THREE.Euler();
    const c = new THREE.Color();
    palms.forEach((p, i) => {
      e.set(p.lean, p.rot, p.lean * 0.6);
      q.setFromEuler(e);
      const h = PALM_H * p.s;
      trunk.current!.setMatrixAt(i, m.compose(new THREE.Vector3(p.x, p.y, p.z), q, new THREE.Vector3(p.s, h, p.s)));
      const top = new THREE.Vector3(0, h, 0).applyQuaternion(q);
      crown.current!.setMatrixAt(i, m.compose(new THREE.Vector3(p.x + top.x, p.y + top.y, p.z + top.z), q, new THREE.Vector3(p.s, p.s, p.s)));
      crown.current!.setColorAt(i, c.set(i % 3 === 0 ? '#2fbf6e' : i % 3 === 1 ? '#3fd47c' : '#26a866'));
    });
    trunk.current!.instanceMatrix.needsUpdate = true;
    crown.current!.instanceMatrix.needsUpdate = true;
    crown.current!.instanceColor!.needsUpdate = true;
  }, [palms]);
  return (
    <group>
      <instancedMesh ref={trunk} args={[trunkGeo, undefined, palms.length]} castShadow>
        <meshStandardMaterial color="#c99a72" roughness={0.9} />
      </instancedMesh>
      <instancedMesh ref={crown} args={[crownGeo, undefined, palms.length]} castShadow>
        <meshStandardMaterial roughness={0.7} side={THREE.DoubleSide} />
      </instancedMesh>
    </group>
  );
}

// ---------------------------------------------------------------- trees

const PINE_COLORS = ['#2f9a6a', '#268a5e', '#38a873', '#2a8f6e'];
const ROUND_COLORS = ['#47c26f', '#3aae63', '#5fd17e', '#35a868'];

function pineGeometry() {
  const a = new THREE.ConeGeometry(2.6, 5, 8);
  a.translate(0, 4.5, 0);
  const b = new THREE.ConeGeometry(2, 4.4, 8);
  b.translate(0, 7.2, 0);
  const c = new THREE.ConeGeometry(1.3, 3.4, 8);
  c.translate(0, 9.6, 0);
  return mergeGeometries([a, b, c])!;
}

export function Forest() {
  const trees = GREENERY.trees;
  const pines = useMemo(() => trees.filter((t) => t.kind === 'pine'), [trees]);
  const rounds = useMemo(() => trees.filter((t) => t.kind !== 'pine'), [trees]);
  const trunk = useRef<THREE.InstancedMesh>(null);
  const pine = useRef<THREE.InstancedMesh>(null);
  const round = useRef<THREE.InstancedMesh>(null);
  const pineGeo = useMemo(pineGeometry, []);
  useLayoutEffect(() => {
    const m = new THREE.Matrix4();
    const q = new THREE.Quaternion();
    const c = new THREE.Color();
    trees.forEach((t, i) => trunk.current!.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y + 1.6 * t.s, t.z), q, new THREE.Vector3(t.s, t.s, t.s))));
    pines.forEach((t, i) => {
      pine.current!.setMatrixAt(i, m.compose(new THREE.Vector3(t.x, t.y, t.z), q, new THREE.Vector3(t.s, t.s * (0.9 + (i % 5) * 0.08), t.s)));
      pine.current!.setColorAt(i, c.set(PINE_COLORS[i % PINE_COLORS.length]));
    });
    rounds.forEach((t, i) => {
      m.compose(new THREE.Vector3(t.x, t.y + 4.4 * t.s, t.z), q, new THREE.Vector3(2.3 * t.s, 2.1 * t.s, 2.3 * t.s));
      round.current!.setMatrixAt(i, m);
      const col = t.kind === 'jacaranda' ? '#b48cff' : t.kind === 'blossom' ? (i % 2 ? '#ff9ccf' : '#ffc4e4') : ROUND_COLORS[i % ROUND_COLORS.length];
      round.current!.setColorAt(i, c.set(col));
    });
    for (const r of [trunk, pine, round]) r.current!.instanceMatrix.needsUpdate = true;
    pine.current!.instanceColor!.needsUpdate = true;
    round.current!.instanceColor!.needsUpdate = true;
  }, [trees, pines, rounds]);
  return (
    <group>
      <instancedMesh ref={trunk} args={[undefined, M.trunk, trees.length]} castShadow>
        <cylinderGeometry args={[0.25, 0.38, 3.2, 6]} />
      </instancedMesh>
      <instancedMesh ref={pine} args={[pineGeo, undefined, Math.max(1, pines.length)]} castShadow receiveShadow>
        <meshStandardMaterial roughness={0.85} flatShading />
      </instancedMesh>
      <instancedMesh ref={round} args={[undefined, undefined, Math.max(1, rounds.length)]} castShadow receiveShadow>
        <icosahedronGeometry args={[1, 1]} />
        <meshStandardMaterial roughness={0.8} flatShading />
      </instancedMesh>
    </group>
  );
}
