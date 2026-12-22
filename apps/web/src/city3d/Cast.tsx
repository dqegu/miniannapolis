import { useEffect, useMemo, useRef, useState } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import { BUILDINGS, type BuildingId, type CastPose, type Friend, type PersonLook } from '@ma/shared';
import { PERSONAS } from '../ui/personas';
import { getFriends } from '../ui/api';
import { MiniAnna } from './Life';
import { M } from './materials';
import { PLACEMENTS, heightAt } from './layout';

// The cast: named mini Annas doing their jobs outside their buildings, and
// Anna's real friends wherever she put them. The idle camera tour visits them.

export interface Actor {
  key: string;
  building: BuildingId;
  /** Shown in the tour caption. */
  name: string;
  doing: string;
  pose: CastPose;
  outfit?: number;
  look?: PersonLook;
  x: number;
  y: number;
  z: number;
  /** Direction she faces (radians about y, 0 = +z). */
  facing: number;
  friend?: boolean;
  /** Camera distance and height for close-ups (some spots are ringed by trees). */
  cam?: { dist: number; height: number };
}

const SCALE = 2.4;

interface RoleSpec {
  building: BuildingId;
  pose: CastPose;
  doing: string;
  outfit: number;
  /** Distance in front of the landmark centre, as a fraction of its footprint radius plus metres. */
  d?: (r: number) => number;
  side?: number;
  cam?: { dist: number; height: number };
}

const ROLES: RoleSpec[] = [
  { building: 'news-studio', pose: 'presenting', doing: 'is reading the morning news', outfit: 5 },
  // On the inner circular path, facing the flower ring (the trees stand in a ring further out).
  { building: 'garden', pose: 'gardening', doing: 'is watering the flowers', outfit: 6, d: () => 17.5, side: 5, cam: { dist: 8, height: 7 } },
  { building: 'radio', pose: 'dancing', doing: 'is spinning Y2K hits on MA FM', outfit: 2 },
  { building: 'clock-tower', pose: 'writing', doing: 'is planning tomorrow', outfit: 1, side: 6 },
  { building: 'town-hall', pose: 'waving', doing: 'is giving a speech about your dream life', outfit: 0, d: () => 25.5, side: 3 },
  { building: 'restaurant', pose: 'cooking', doing: 'is meal-prepping for the week', outfit: 3 },
  { building: 'gym', pose: 'exercising', doing: 'is doing jumping jacks', outfit: 4 },
  { building: 'hq', pose: 'phone', doing: 'is on a secret mission', outfit: 5, side: -6 },
  { building: 'library', pose: 'reading', doing: 'is reading a good book', outfit: 4 },
  { building: 'wishing-well', pose: 'wishing', doing: 'is tossing a coin and making a wish', outfit: 0, d: (r) => r * 0.55 },
];

function spot(building: BuildingId, d: (r: number) => number, side: number) {
  const p = PLACEMENTS.find((q) => q.id === building)!;
  const fx = Math.sin(p.rot), fz = Math.cos(p.rot);
  const dist = d(p.r);
  const x = p.x + fx * dist + fz * side;
  const z = p.z + fz * dist - fx * side;
  return { x, z, y: heightAt(x, z), facing: p.rot };
}

const ROLE_ACTORS: Actor[] = ROLES.map((r) => {
  const s = spot(r.building, r.d ?? ((rad) => rad + 2), r.side ?? 0);
  return {
    key: `role-${r.building}`,
    building: r.building,
    name: PERSONAS[r.building].role,
    doing: r.doing,
    pose: r.pose,
    outfit: r.outfit,
    cam: r.cam,
    ...s,
  };
});

/** Friends stand next to the building's own Anna, spreading out along the front. */
function friendActors(friends: Friend[]): Actor[] {
  const count = new Map<BuildingId, number>();
  return friends.map((f) => {
    const n = count.get(f.place) ?? 0;
    count.set(f.place, n + 1);
    const role = ROLES.find((r) => r.building === f.place);
    // A tight group around the building's own Anna (the one spot known to be clear),
    // side by side, so nobody ends up inside a tree, a wall or the pavement.
    const k = role ? n + 1 : n;
    const side = (role?.side ?? 0) + (k === 0 ? 0 : (k % 2 ? 1 : -1) * 2.3 * Math.ceil(k / 2));
    const base = role?.d ?? ((rad: number) => rad + 2);
    const s = spot(f.place, base, side);
    return {
      key: `friend-${f.id}`,
      building: f.place,
      name: f.name,
      doing: f.doing || `hanging out at the ${BUILDINGS[f.place].name}`,
      pose: f.pose,
      look: f.look,
      friend: true,
      cam: role?.cam,
      ...s,
    };
  });
}

// Shared with the camera rig, which tours whoever is in the city.
let actors: Actor[] = ROLE_ACTORS;
export const castActors = () => actors;

/** Tell the city the friends list changed. */
export const friendsChanged = () => window.dispatchEvent(new Event('ma-friends'));

export function Cast() {
  const [friends, setFriends] = useState<Friend[]>([]);
  useEffect(() => {
    const load = () => getFriends().then(setFriends).catch(() => {});
    load();
    window.addEventListener('ma-friends', load);
    return () => window.removeEventListener('ma-friends', load);
  }, []);
  const all = useMemo(() => [...ROLE_ACTORS, ...friendActors(friends)], [friends]);
  actors = all;
  return (
    <group>
      {all.map((a, i) => (
        <group key={a.key} position={[a.x, a.y + 0.15, a.z]} rotation={[0, a.facing, 0]} scale={SCALE}>
          <Performer actor={a} phase={i * 1.7} />
        </group>
      ))}
    </group>
  );
}

// ---------------------------------------------------------------- props

const mat = (color: string, o: Partial<THREE.MeshStandardMaterialParameters> = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.5, ...o });
const P = {
  wood: mat('#c98b5b'),
  pinkDesk: mat('#ff7eb6'),
  can: mat('#7fd8c4', { metalness: 0.4, roughness: 0.3 }),
  water: mat('#8fe3ff', { transparent: true, opacity: 0.8 }),
  stem: mat('#3a9d56'),
  petal: [mat('#ff5ca8'), mat('#ffd95e'), mat('#b79cff'), mat('#ffffff')],
  paper: mat('#ffffff'),
  cover: mat('#9b5cff'),
  phone: mat('#ff3d8b', { metalness: 0.3 }),
  pot: mat('#b9c2cf', { metalness: 0.8, roughness: 0.25 }),
  stove: mat('#2b2d3a'),
  chef: mat('#ffffff'),
  gold: mat('#f2c14e', { metalness: 0.9, roughness: 0.2 }),
  phones: mat('#ff3d8b', { metalness: 0.4, roughness: 0.3 }),
  canvas: mat('#fff7fc'),
  paint: [mat('#ff5ca8'), mat('#3fe0ff'), mat('#ffe45c')],
  shades: mat('#120d0c', { metalness: 0.6, roughness: 0.1 }),
  bubble: mat('#ffffff', { transparent: true, opacity: 0.9 }),
};

function Props({ pose }: { pose: CastPose }) {
  switch (pose) {
    case 'presenting':
      return (
        <group position={[0, 0, 0.6]}>
          <mesh position={[0, 0.42, 0]} material={P.pinkDesk} castShadow>
            <boxGeometry args={[1.3, 0.84, 0.5]} />
          </mesh>
          <mesh position={[0.3, 0.96, -0.05]} material={M.dark}>
            <cylinderGeometry args={[0.015, 0.03, 0.24, 6]} />
          </mesh>
          <mesh position={[0.3, 1.1, -0.05]} material={M.metal}>
            <sphereGeometry args={[0.05, 10, 8]} />
          </mesh>
          <mesh position={[-0.25, 0.86, 0]} rotation={[-Math.PI / 2, 0, 0.2]} material={P.paper}>
            <planeGeometry args={[0.3, 0.22]} />
          </mesh>
        </group>
      );
    case 'gardening':
      return (
        <group position={[0, 0, 0.9]}>
          {[-0.5, -0.15, 0.2, 0.55].map((x, i) => (
            <group key={x} position={[x, 0, (i % 2) * 0.25]}>
              <mesh position={[0, 0.2, 0]} material={P.stem}>
                <cylinderGeometry args={[0.02, 0.02, 0.4, 5]} />
              </mesh>
              <mesh position={[0, 0.43, 0]} material={P.petal[i % 4]}>
                <sphereGeometry args={[0.09, 10, 8]} />
              </mesh>
            </group>
          ))}
        </group>
      );
    case 'dancing':
      return (
        <group position={[0, 0, 0.65]}>
          <mesh position={[0, 0.45, 0]} material={M.dark} castShadow>
            <boxGeometry args={[1.2, 0.9, 0.5]} />
          </mesh>
          {[-0.3, 0.3].map((x) => (
            <mesh key={x} position={[x, 0.92, 0]} material={P.cover}>
              <cylinderGeometry args={[0.18, 0.18, 0.04, 20]} />
            </mesh>
          ))}
        </group>
      );
    case 'cooking':
      return (
        <group position={[0, 0, 0.6]}>
          <mesh position={[0, 0.4, 0]} material={P.stove} castShadow>
            <boxGeometry args={[0.8, 0.8, 0.5]} />
          </mesh>
          <mesh position={[0, 0.95, 0]} material={P.pot}>
            <cylinderGeometry args={[0.2, 0.17, 0.26, 16]} />
          </mesh>
        </group>
      );
    case 'painting':
      return (
        <group position={[0.15, 0, 0.7]} rotation={[0, Math.PI, 0]}>
          <mesh position={[0, 0.95, 0]} rotation={[0.12, 0, 0]} material={P.canvas} castShadow>
            <boxGeometry args={[0.8, 0.65, 0.04]} />
          </mesh>
          {P.paint.map((m, i) => (
            <mesh key={i} position={[-0.2 + i * 0.2, 1 - i * 0.08, -0.03]} material={m}>
              <sphereGeometry args={[0.07, 8, 6]} />
            </mesh>
          ))}
          {[-0.3, 0.3].map((x) => (
            <mesh key={x} position={[x, 0.4, 0.1]} rotation={[0.15, 0, 0]} material={P.wood}>
              <boxGeometry args={[0.05, 0.9, 0.05]} />
            </mesh>
          ))}
        </group>
      );
    case 'waving':
      return (
        <group position={[0, 0, 0.55]}>
          <mesh position={[0, 0.45, 0]} material={P.wood} castShadow>
            <boxGeometry args={[0.6, 0.9, 0.4]} />
          </mesh>
          <mesh position={[0, 0.9, 0.05]} rotation={[-0.4, 0, 0]} material={P.gold}>
            <boxGeometry args={[0.62, 0.05, 0.42]} />
          </mesh>
        </group>
      );
    default:
      return null;
  }
}

/** Held in the right hand. */
function RightHand({ pose }: { pose: CastPose }) {
  switch (pose) {
    case 'gardening':
      return (
        <group rotation={[Math.PI / 2, 0, 0]} position={[0, -0.05, 0.12]}>
          <mesh material={P.can}>
            <cylinderGeometry args={[0.11, 0.12, 0.26, 12]} />
          </mesh>
          <mesh position={[0, 0.17, 0.08]} rotation={[0.8, 0, 0]} material={P.can}>
            <cylinderGeometry args={[0.02, 0.03, 0.26, 6]} />
          </mesh>
        </group>
      );
    case 'writing':
      return (
        <mesh position={[0, -0.02, 0.06]} rotation={[0.6, 0, 0]} material={P.gold}>
          <cylinderGeometry args={[0.012, 0.012, 0.16, 5]} />
        </mesh>
      );
    case 'phone':
      return (
        <mesh position={[0, 0, 0.04]} material={P.phone}>
          <boxGeometry args={[0.07, 0.16, 0.025]} />
        </mesh>
      );
    case 'cooking':
      return (
        <mesh position={[0, -0.12, 0]} material={P.wood}>
          <cylinderGeometry args={[0.015, 0.015, 0.36, 5]} />
        </mesh>
      );
    case 'painting':
      return (
        <mesh position={[0, -0.08, 0.04]} rotation={[0.4, 0, 0]} material={P.wood}>
          <cylinderGeometry args={[0.012, 0.01, 0.22, 5]} />
        </mesh>
      );
    case 'wishing':
      return (
        <mesh rotation={[Math.PI / 2, 0, 0]} material={P.gold}>
          <cylinderGeometry args={[0.05, 0.05, 0.012, 12]} />
        </mesh>
      );
    default:
      return null;
  }
}

function LeftHand({ pose }: { pose: CastPose }) {
  if (pose === 'writing')
    return (
      <mesh position={[0.08, -0.02, 0.1]} rotation={[-1.1, 0, 0]} material={P.paper}>
        <boxGeometry args={[0.26, 0.34, 0.02]} />
      </mesh>
    );
  return null;
}

function Hat({ pose }: { pose: CastPose }) {
  if (pose === 'cooking')
    return (
      <group position={[0, 0.66, 0]}>
        <mesh material={P.chef}>
          <cylinderGeometry args={[0.24, 0.22, 0.2, 14]} />
        </mesh>
        <mesh position={[0, 0.17, 0]} material={P.chef}>
          <sphereGeometry args={[0.3, 14, 10]} />
        </mesh>
      </group>
    );
  if (pose === 'dancing')
    return (
      <group position={[0, 0.32, 0]}>
        <mesh rotation={[0, 0, 0]} material={P.phones}>
          <torusGeometry args={[0.39, 0.03, 6, 20, Math.PI]} />
        </mesh>
        {[-0.38, 0.38].map((x) => (
          <mesh key={x} position={[x, -0.02, 0]} rotation={[0, 0, Math.PI / 2]} material={P.phones}>
            <cylinderGeometry args={[0.1, 0.1, 0.08, 12]} />
          </mesh>
        ))}
      </group>
    );
  if (pose === 'phone')
    return (
      <mesh position={[0, 0.33, 0.3]} material={P.shades}>
        <boxGeometry args={[0.5, 0.1, 0.04]} />
      </mesh>
    );
  return null;
}

// ---------------------------------------------------------------- animation

function Performer({ actor, phase }: { actor: Actor; phase: number }) {
  const root = useRef<THREE.Group>(null);
  const armL = useRef<THREE.Group>(null);
  const armR = useRef<THREE.Group>(null);
  const legL = useRef<THREE.Group>(null);
  const legR = useRef<THREE.Group>(null);
  const head = useRef<THREE.Group>(null);
  const fx = useRef<THREE.Group>(null);
  const pose = actor.pose;

  useFrame(({ clock }) => {
    const t = clock.elapsedTime + phase;
    const aL = armL.current, aR = armR.current, h = head.current, r = root.current;
    if (!aL || !aR || !h || !r) return;
    // Defaults: arms hanging, standing still.
    aL.rotation.set(0, 0, -0.22);
    aR.rotation.set(0, 0, 0.22);
    h.rotation.set(0, Math.sin(t * 0.6) * 0.15, 0);
    r.position.y = 0;
    legL.current?.rotation.set(0, 0, 0);
    legR.current?.rotation.set(0, 0, 0);
    const fxg = fx.current;
    if (fxg) fxg.visible = false;

    switch (pose) {
      case 'presenting':
        aR.rotation.set(-0.9 + Math.sin(t * 3) * 0.3, 0, 0.3 + Math.sin(t * 1.5) * 0.15);
        aL.rotation.set(-0.7, 0, -0.2);
        h.rotation.set(Math.sin(t * 4) * 0.05, Math.sin(t * 0.8) * 0.25, 0);
        break;
      case 'gardening': {
        aR.rotation.set(-1.0 + Math.sin(t * 1.2) * 0.12, 0, 0.1);
        h.rotation.set(0.3, 0, 0);
        if (fxg) {
          fxg.visible = true;
          fxg.children.forEach((d, i) => {
            const k = (t * 1.6 + i / 3) % 1;
            d.position.set(0.25, 0.55 - k * 0.5, 0.75 + k * 0.1);
          });
        }
        break;
      }
      case 'dancing': {
        const b = Math.abs(Math.sin(t * 4));
        r.position.y = b * 0.08;
        aR.rotation.set(-1.1 + Math.sin(t * 8) * 0.12, 0, 0.2);
        aL.rotation.set(0, 0, -(2.5 + Math.sin(t * 8) * 0.3));
        h.rotation.set(Math.sin(t * 8) * 0.12, 0, Math.sin(t * 4) * 0.1);
        break;
      }
      case 'writing':
        aL.rotation.set(-1.1, 0, -0.1);
        aR.rotation.set(-1.15 + Math.sin(t * 9) * 0.05, 0, 0.25 + Math.sin(t * 5) * 0.06);
        h.rotation.set(Math.sin(t * 0.5) > 0.7 ? -0.45 : 0.3, 0, 0);
        break;
      case 'waving':
        aR.rotation.set(0, 0, 2.5 + Math.sin(t * 6) * 0.35);
        aL.rotation.set(-0.5, 0, -0.15);
        h.rotation.set(0, Math.sin(t * 0.7) * 0.3, Math.sin(t * 6) * 0.05);
        break;
      case 'cooking':
        aR.rotation.set(-1.0 + Math.sin(t * 4) * 0.15, 0, 0.22 + Math.cos(t * 4) * 0.15);
        aL.rotation.set(-0.6, 0, -0.2);
        h.rotation.set(0.35, 0, 0);
        break;
      case 'exercising': {
        const p = (Math.sin(t * 5) + 1) / 2;
        r.position.y = p * 0.2;
        aR.rotation.set(0, 0, 0.22 + p * 2.6);
        aL.rotation.set(0, 0, -(0.22 + p * 2.6));
        legL.current?.rotation.set(0, 0, -p * 0.35);
        legR.current?.rotation.set(0, 0, p * 0.35);
        break;
      }
      case 'phone':
        aR.rotation.set(-0.3, 0, 2.7);
        h.rotation.set(0, Math.sin(t * 0.9) * 0.7, 0);
        break;
      case 'reading':
        aL.rotation.set(-1.2, 0, 0.15);
        aR.rotation.set(-1.2, 0, -0.15);
        h.rotation.set(0.4, 0, 0);
        break;
      case 'wishing': {
        const k = (t % 4) / 4;
        aR.rotation.set(k < 0.25 ? 0.3 - k * 10 : -2.2 + (k - 0.25) * 3, 0, 0.3);
        if (fxg && k > 0.25 && k < 0.75) {
          fxg.visible = true;
          const c = (k - 0.25) / 0.5;
          fxg.children.forEach((d, i) => d.position.set(i === 0 ? 0.3 : 99, 1.8 + Math.sin(c * Math.PI) * 1.2, -c * 2.2));
        }
        break;
      }
      case 'painting':
        aR.rotation.set(-1.25 + Math.sin(t * 3) * 0.15, 0, 0.25 + Math.sin(t * 2) * 0.2);
        aL.rotation.set(-0.4, 0, -0.2);
        break;
      case 'chatting':
        aR.rotation.set(-0.6 + Math.sin(t * 3) * 0.25, 0, 0.3);
        aL.rotation.set(-0.4 + Math.sin(t * 2.3) * 0.2, 0, -0.3);
        h.rotation.set(Math.sin(t * 3.5) * 0.06, Math.sin(t * 0.8) * 0.35, 0);
        break;
    }
  });

  return (
    <group ref={root}>
      <MiniAnna
        outfit={actor.outfit}
        look={actor.look}
        armL={armL}
        armR={armR}
        legL={legL}
        legR={legR}
        head={head}
        hat={<Hat pose={pose} />}
        handR={<RightHand pose={pose} />}
        handL={<LeftHand pose={pose} />}
      />
      {pose === 'reading' && (
        <group position={[0, 0.9, 0.42]} rotation={[-0.7, 0, 0]}>
          {[-1, 1].map((s) => (
            <mesh key={s} position={[s * 0.12, 0, 0]} rotation={[0, -s * 0.35, 0]} material={s < 0 ? P.cover : P.paper}>
              <boxGeometry args={[0.24, 0.32, 0.02]} />
            </mesh>
          ))}
        </group>
      )}
      <Props pose={pose} />
      <group ref={fx} visible={false}>
        {(pose === 'wishing' ? [0] : [0, 1, 2]).map((i) => (
          <mesh key={i} material={pose === 'wishing' ? P.gold : P.water}>
            {pose === 'wishing' ? <cylinderGeometry args={[0.06, 0.06, 0.015, 12]} /> : <sphereGeometry args={[0.035, 6, 5]} />}
          </mesh>
        ))}
      </group>
    </group>
  );
}
