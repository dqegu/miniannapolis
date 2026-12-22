import { useMemo, useRef, type FC } from 'react';
import { useFrame } from '@react-three/fiber';
import * as THREE from 'three';
import type { BuildingId } from '@ma/shared';
import { M, glowsAtNight } from './materials';
import { Awning, Box, Columns, Dome, FacadeBlock, Mansard, RoofClutter, Sign, Tower, Tree } from './primitives';
import { signTexture } from './textures';

// Every landmark is modelled facing +z (towards its street) and centred on its
// plot(s). Single plot ≈ 22 × 22 m, double plot ≈ 47 × 22 m, full block ≈ 50 × 50 m.

// ---------------------------------------------------------------- helpers

function ClockFace({ position, rotation = 0, r = 3 }: { position: [number, number, number]; rotation?: number; r?: number }) {
  const hour = useRef<THREE.Group>(null);
  const minute = useRef<THREE.Group>(null);
  const face = useMemo(() => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#fffaf0', emissive: new THREE.Color('#fff1c2') }), 0, 1.4), []);
  useFrame(() => {
    const d = new Date();
    const m = d.getMinutes() + d.getSeconds() / 60;
    const h = (d.getHours() % 12) + m / 60;
    if (minute.current) minute.current.rotation.z = -(m / 60) * Math.PI * 2;
    if (hour.current) hour.current.rotation.z = -(h / 12) * Math.PI * 2;
  });
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <mesh rotation={[Math.PI / 2, 0, 0]} material={M.gold}>
        <cylinderGeometry args={[r + 0.35, r + 0.35, 0.3, 40]} />
      </mesh>
      <mesh rotation={[Math.PI / 2, 0, 0]} position={[0, 0, 0.1]} material={face}>
        <cylinderGeometry args={[r, r, 0.3, 40]} />
      </mesh>
      {Array.from({ length: 12 }, (_, i) => (
        <mesh key={i} position={[Math.sin((i / 12) * Math.PI * 2) * r * 0.82, Math.cos((i / 12) * Math.PI * 2) * r * 0.82, 0.3]} material={M.dark}>
          <boxGeometry args={[0.18, i % 3 === 0 ? 0.6 : 0.3, 0.05]} />
        </mesh>
      ))}
      <group ref={hour} position={[0, 0, 0.35]}>
        <mesh position={[0, r * 0.25, 0]} material={M.dark}>
          <boxGeometry args={[0.28, r * 0.5, 0.06]} />
        </mesh>
      </group>
      <group ref={minute} position={[0, 0, 0.42]}>
        <mesh position={[0, r * 0.36, 0]} material={M.dark}>
          <boxGeometry args={[0.18, r * 0.72, 0.06]} />
        </mesh>
      </group>
    </group>
  );
}

function Pediment({ w, h, depth, y, z, material = M.marble }: { w: number; h: number; depth: number; y: number; z: number; material?: THREE.Material }) {
  const geo = useMemo(() => {
    const s = new THREE.Shape();
    s.moveTo(-w / 2, 0);
    s.lineTo(w / 2, 0);
    s.lineTo(0, h);
    s.closePath();
    const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: false });
    g.translate(0, 0, -depth / 2);
    return g;
  }, [w, h, depth]);
  return <mesh geometry={geo} material={material} position={[0, y, z]} castShadow />;
}

function Steps({ w, d, n = 3, z = 0 }: { w: number; d: number; n?: number; z?: number }) {
  return (
    <group position={[0, 0, z]}>
      {Array.from({ length: n }, (_, i) => (
        <Box key={i} args={[w - i * 1.2, 0.4, d - i * 0.9]} position={[0, 0.2 + i * 0.4, -i * 0.45]} material={M.stone} />
      ))}
    </group>
  );
}

function PyramidRoof({ w, d, h, y, material }: { w: number; d: number; h: number; y: number; material: THREE.Material }) {
  const geo = useMemo(() => {
    const g = new THREE.ConeGeometry(Math.SQRT1_2, 1, 4, 1);
    g.rotateY(Math.PI / 4);
    return g;
  }, []);
  return <mesh geometry={geo} material={material} scale={[w, h, d]} position={[0, y + h / 2, 0]} castShadow />;
}

function Flag({ position, color = '#ff3d8b' }: { position: [number, number, number]; color?: string }) {
  const ref = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    if (ref.current) ref.current.rotation.y = Math.sin(clock.elapsedTime * 2 + position[0]) * 0.25;
  });
  return (
    <group position={position}>
      <mesh position={[0, 3, 0]} material={M.metal}>
        <cylinderGeometry args={[0.08, 0.1, 6, 6]} />
      </mesh>
      <group ref={ref} position={[0, 5.3, 0]}>
        <mesh position={[0.9, 0, 0]}>
          <boxGeometry args={[1.8, 1.1, 0.05]} />
          <meshStandardMaterial color={color} side={THREE.DoubleSide} />
        </mesh>
      </group>
    </group>
  );
}

function Bench({ position, rotation = 0 }: { position: [number, number, number]; rotation?: number }) {
  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <Box args={[2, 0.12, 0.6]} position={[0, 0.5, 0]} material={M.trunk} />
      <Box args={[2, 0.5, 0.1]} position={[0, 0.8, -0.28]} material={M.trunk} />
      <Box args={[0.1, 0.5, 0.5]} position={[-0.9, 0.25, 0]} material={M.dark} />
      <Box args={[0.1, 0.5, 0.5]} position={[0.9, 0.25, 0]} material={M.dark} />
    </group>
  );
}

function Lantern({ position }: { position: [number, number, number] }) {
  return (
    <group position={position}>
      <mesh position={[0, 1, 0]} material={M.dark}>
        <cylinderGeometry args={[0.06, 0.08, 2, 6]} />
      </mesh>
      <mesh position={[0, 2.2, 0]} material={M.lampGlow}>
        <boxGeometry args={[0.5, 0.6, 0.5]} />
      </mesh>
    </group>
  );
}

/** Original "dream tree": tall glowing canopy structure for the Dream District. */
export function DreamTree({ position, h = 14, color = '#c86bff' }: { position: [number, number, number]; h?: number; color?: string }) {
  const glow = useMemo(() => glowsAtNight(new THREE.MeshStandardMaterial({ color, emissive: new THREE.Color(color), roughness: 0.4 }), 0.4, 3.2), [color]);
  const trunk = useMemo(() => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#7d5ab8', emissive: new THREE.Color('#ffcf7a') }), 0, 1.1), []);
  return (
    <group position={position}>
      <mesh position={[0, h / 2, 0]} material={trunk} castShadow>
        <cylinderGeometry args={[0.8, 1.8, h, 10, 1, true]} />
      </mesh>
      <mesh position={[0, h + 1, 0]} material={glow} castShadow>
        <cylinderGeometry args={[h * 0.42, 1, 2.5, 18, 1, true]} />
      </mesh>
      <mesh position={[0, h + 2.2, 0]} rotation={[Math.PI / 2, 0, 0]} material={glow}>
        <torusGeometry args={[h * 0.42, 0.25, 6, 32]} />
      </mesh>
    </group>
  );
}

// ---------------------------------------------------------------- landmarks

const ClockTower: FC = () => (
  <group>
    <FacadeBlock w={18} h={12} d={18} style="brick" color="#d07a55" />
    <Box args={[19, 0.8, 19]} position={[0, 12.4, 0]} material={M.white} />
    <FacadeBlock w={11} h={30} d={11} style="stucco" color="#f4e4c4" position={[0, 12.8, 0]} />
    <Box args={[13, 9, 13]} position={[0, 47.3, 0]} material={M.cream} />
    {[0, Math.PI / 2, Math.PI, -Math.PI / 2].map((r) => (
      <ClockFace key={r} position={[Math.sin(r) * 6.6, 47.3, Math.cos(r) * 6.6]} rotation={r} r={3.3} />
    ))}
    <Box args={[14, 0.8, 14]} position={[0, 52.2, 0]} material={M.white} />
    <Columns count={4} span={9} h={5} r={0.45} z={4.5} y={52.6} material={M.white} />
    <Columns count={4} span={9} h={5} r={0.45} z={-4.5} y={52.6} material={M.white} />
    <Box args={[8, 5, 8]} position={[0, 55.1, 0]} material={M.dark} />
    <PyramidRoof w={14} d={14} h={13} y={57.8} material={M.copper} />
    <mesh position={[0, 73, 0]} material={M.gold}>
      <coneGeometry args={[0.4, 4, 8]} />
    </mesh>
    <Awning w={16} position={[0, 4.2, 9.8]} colors={['#ffd95e', '#ffffff']} />
  </group>
);

const HQ: FC = () => (
  <group>
    <Tower w={22} d={22} h={112} style="glass" color="#24365f" tiers={2} crown="helipad" seed={7} />
    {/* Angled crown fin */}
    <mesh position={[0, 118, -4]} rotation={[0.5, 0, 0]} material={M.glassDark} castShadow>
      <boxGeometry args={[14, 14, 1]} />
    </mesh>
    <mesh position={[6, 126, -6]} material={M.metal}>
      <cylinderGeometry args={[0.2, 0.3, 14, 6]} />
    </mesh>
    <mesh position={[6, 133.3, -6]} material={M.redBlink}>
      <sphereGeometry args={[0.5, 10, 10]} />
    </mesh>
    <Sign text="MA" position={[0, 96, 11.05]} w={9} h={5} fg="#ff7eb6" neon />
    <Sign text="MISSION CONTROL" position={[0, 6, 11.3]} w={14} h={1.6} fg="#ffffff" bg="#1d1433" />
  </group>
);

const TownHall: FC = () => (
  <group position={[0, 0, -1]}>
    <Steps w={46} d={22} n={3} />
    <group position={[0, 1.2, -1]}>
      <FacadeBlock w={38} h={14} d={16} style="stucco" color="#f6efe0" roof="#bfb6a6" />
      <Box args={[39, 1, 17]} position={[0, 14.5, 0]} material={M.white} />
      {/* Portico */}
      <Box args={[18, 0.6, 7]} position={[0, 0.3, 11]} material={M.marble} />
      <Columns count={6} span={16} h={12} r={0.7} z={13} y={0.6} />
      <Box args={[19, 1.2, 7]} position={[0, 13.2, 11]} material={M.marble} />
      <Pediment w={20} h={5} depth={7} y={13.8} z={11} />
      <Sign text="TOWN HALL" position={[0, 12.9, 14.55]} w={10} h={1.1} fg="#1d1433" bg="#f3efe8" />
      {/* Drum and dome */}
      <mesh position={[0, 18.5, -1]} material={M.marble} castShadow>
        <cylinderGeometry args={[7, 7, 7, 32]} />
      </mesh>
      <Dome r={7.2} position={[0, 22, -1]} material={M.copper} />
      <Flag position={[-17, 15, 6]} color="#ff7eb6" />
      <Flag position={[17, 15, 6]} color="#7fd8c4" />
    </group>
  </group>
);

const NewsScreen: FC<{ position: [number, number, number] }> = ({ position }) => {
  const mat = useMemo(() => {
    const cv = document.createElement('canvas');
    cv.width = 512;
    cv.height = 288;
    const c = cv.getContext('2d')!;
    const g = c.createLinearGradient(0, 0, 512, 288);
    g.addColorStop(0, '#ff3d8b');
    g.addColorStop(1, '#7a4dff');
    c.fillStyle = g;
    c.fillRect(0, 0, 512, 288);
    c.fillStyle = '#ffffff';
    c.font = '900 92px "Arial Black", sans-serif';
    c.textAlign = 'center';
    c.fillText('MA NEWS', 256, 140);
    c.font = '700 34px "Trebuchet MS", sans-serif';
    c.fillText('Every morning · 05:55', 256, 196);
    c.fillStyle = '#1d1433';
    c.fillRect(0, 238, 512, 50);
    c.fillStyle = '#ffd95e';
    c.font = '800 26px "Trebuchet MS", sans-serif';
    c.textAlign = 'left';
    c.fillText('BREAKING: Anna is building her dream life ✨', 14, 272);
    const t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    return glowsAtNight(new THREE.MeshStandardMaterial({ map: t, emissiveMap: t, emissive: new THREE.Color('#ffffff'), roughness: 0.3 }), 0.7, 1.6);
  }, []);
  return (
    <group position={position}>
      <Box args={[15, 8.8, 0.6]} position={[0, 0, -0.35]} material={M.dark} />
      <mesh material={mat}>
        <planeGeometry args={[14, 7.9]} />
      </mesh>
    </group>
  );
};

const NewsStudio: FC = () => (
  <group>
    <Tower w={20} d={18} h={36} style="glass" color="#4fb3e8" seed={11} />
    <NewsScreen position={[0, 20, 9.4]} />
    <Sign text="ON AIR" position={[6, 7.2, 9.6]} w={5} h={1.4} fg="#ff4d4d" neon />
    {/* Satellite dishes and mast */}
    {[[-5, -3], [4, 4]].map(([x, z], i) => (
      <group key={i} position={[x, 37.6, z]} rotation={[0.7, i * 1.3, 0]}>
        <mesh material={M.white} castShadow>
          <sphereGeometry args={[2.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 3]} />
        </mesh>
        <mesh position={[0, 1.2, 0]} material={M.metal}>
          <cylinderGeometry args={[0.06, 0.06, 2.4, 6]} />
        </mesh>
      </group>
    ))}
    <mesh position={[-6, 46, 5]} material={M.red}>
      <cylinderGeometry args={[0.2, 0.5, 18, 4]} />
    </mesh>
    <mesh position={[-6, 55.3, 5]} material={M.redBlink}>
      <sphereGeometry args={[0.45, 10, 10]} />
    </mesh>
  </group>
);

const PostOffice: FC = () => (
  <group>
    <FacadeBlock w={20} h={16} d={18} style="brick" color="#c8664a" />
    <Box args={[21, 0.9, 19]} position={[0, 16.4, 0]} material={M.white} />
    <Mansard w={20} d={18} y={16.8} />
    <Pediment w={12} h={3} depth={1.2} y={9.6} z={9.4} material={M.white} />
    <Sign text="POST OFFICE" position={[0, 8.6, 9.12]} w={9} h={1.2} fg="#ffffff" bg="#c62f3a" />
    <Box args={[4, 5, 0.4]} position={[0, 2.5, 9.1]} material={M.dark} />
    {[-7, 7].map((x) => (
      <group key={x} position={[x, 0, 11]}>
        <mesh position={[0, 1, 0]} material={M.red} castShadow>
          <cylinderGeometry args={[0.55, 0.55, 2, 14]} />
        </mesh>
        <mesh position={[0, 2.05, 0]} material={M.red}>
          <sphereGeometry args={[0.55, 14, 8, 0, Math.PI * 2, 0, Math.PI / 2]} />
        </mesh>
      </group>
    ))}
  </group>
);

const Restaurant: FC = () => (
  <group>
    <FacadeBlock w={19} h={4.6} d={18} style="shop" color="#ffb894" seed={3} />
    <FacadeBlock w={19} h={11} d={18} style="stucco" color="#ffd9c2" position={[0, 4.6, 0]} seed={4} />
    <Box args={[19.8, 0.6, 18.8]} position={[0, 15.9, 0]} material={M.white} />
    <Mansard w={19} d={18} y={16.2} />
    <Awning w={18} position={[0, 4.4, 9.9]} colors={['#4fc3a1', '#ffffff']} depth={2.6} />
    <Sign text="Chef Anna" position={[0, 6.4, 9.2]} w={9} h={1.8} fg="#ff7eb6" neon />
    {[-6, -1, 4].map((x) => (
      <group key={x} position={[x, 0, 12.5]}>
        <mesh position={[0, 0.75, 0]} material={M.white}>
          <cylinderGeometry args={[0.6, 0.6, 0.06, 16]} />
        </mesh>
        <mesh position={[0, 0.37, 0]} material={M.dark}>
          <cylinderGeometry args={[0.05, 0.05, 0.75, 6]} />
        </mesh>
        <mesh position={[0, 2.6, 0]} material={M.pink} castShadow>
          <coneGeometry args={[1.4, 0.6, 12]} />
        </mesh>
        <mesh position={[0, 1.6, 0]} material={M.dark}>
          <cylinderGeometry args={[0.04, 0.04, 2, 6]} />
        </mesh>
      </group>
    ))}
  </group>
);

const Market: FC = () => {
  const crates = useMemo(
    () => Array.from({ length: 14 }, (_, i) => ({ x: -9 + (i % 7) * 3, z: 11.5 + Math.floor(i / 7) * 1.6, c: ['#ff5c5c', '#ffb347', '#7ed957', '#ffd95e', '#b46cff'][i % 5] })),
    [],
  );
  return (
    <group>
      <FacadeBlock w={22} h={8} d={20} style="modern" color="#f5ecd9" seed={5} />
      {Array.from({ length: 4 }, (_, i) => (
        <mesh key={i} position={[-8.25 + i * 5.5, 10, 0]} rotation={[0, 0, Math.PI / 4]} material={M.glassBlue} castShadow>
          <boxGeometry args={[3.8, 3.8, 20]} />
        </mesh>
      ))}
      <Sign text="MARKET" position={[0, 6.6, 10.05]} w={8} h={1.6} fg="#1d1433" bg="#7fd8c4" />
      {[-8, -2.5, 3, 8.5].map((x, i) => (
        <Awning key={x} w={4.6} position={[x, 3.4, 11.6]} colors={[['#ff5c8a', '#ffffff'], ['#4fc3a1', '#ffffff'], ['#ffb347', '#ffffff'], ['#7a6cf0', '#ffffff']][i] as [string, string]} />
      ))}
      {crates.map((c, i) => (
        <group key={i} position={[c.x, 0.5, c.z]}>
          <Box args={[1.4, 1, 1.2]} position={[0, 0, 0]} material={M.trunk} />
          <mesh position={[0, 0.6, 0]}>
            <sphereGeometry args={[0.55, 8, 6]} />
            <meshStandardMaterial color={c.c} />
          </mesh>
        </group>
      ))}
    </group>
  );
};

const Gym: FC = () => (
  <group>
    <Tower w={20} d={18} h={22} style="modern" color="#ff8a7a" seed={9} />
    <Sign text="GYM" position={[0, 16, 9.05]} w={6} h={2.2} fg="#7dfcff" neon />
    {/* Dumbbell sign */}
    <group position={[0, 19.4, 9.6]} rotation={[0, 0, 0]}>
      <mesh rotation={[0, 0, Math.PI / 2]} material={M.metal}>
        <cylinderGeometry args={[0.2, 0.2, 5, 8]} />
      </mesh>
      {[-2.2, 2.2].map((x) => (
        <mesh key={x} position={[x, 0, 0]} rotation={[0, 0, Math.PI / 2]} material={M.hotPink}>
          <cylinderGeometry args={[1, 1, 0.8, 16]} />
        </mesh>
      ))}
    </group>
    {/* Rooftop court */}
    <mesh position={[0, 23.05, 0]} rotation={[-Math.PI / 2, 0, 0]} material={M.mint}>
      <planeGeometry args={[14, 12]} />
    </mesh>
  </group>
);

const Library: FC = () => (
  <group position={[0, 0, -1.5]}>
    <Steps w={22} d={20} n={3} />
    <group position={[0, 1.2, -0.5]}>
      <FacadeBlock w={22} h={14} d={16} style="brick" color="#d9b48a" seed={12} />
      <Box args={[23, 1, 17]} position={[0, 14.5, 0]} material={M.white} />
      <PyramidRoof w={22} d={16} h={5} y={15} material={M.copper} />
      <Columns count={6} span={18} h={11} r={0.6} z={9.6} />
      <Box args={[20, 1.4, 3]} position={[0, 11.7, 9.6]} material={M.marble} />
      <Sign text="LIBRARY" position={[0, 11.7, 11.12]} w={8} h={1.1} fg="#1d1433" bg="#f3efe8" />
    </group>
  </group>
);

const Bank: FC = () => (
  <group position={[0, 0, -1]}>
    <Steps w={20} d={20} n={3} />
    <group position={[0, 1.2, -0.5]}>
      <FacadeBlock w={20} h={16} d={16} style="stucco" color="#f3efe8" seed={13} />
      <Box args={[21, 1, 17]} position={[0, 16.5, 0]} material={M.white} />
      <Columns count={6} span={16} h={13} r={0.65} z={9.5} />
      <Box args={[18, 1.4, 3]} position={[0, 13.7, 9.5]} material={M.marble} />
      <Pediment w={19} h={4} depth={3} y={14.4} z={9.5} />
      <Sign text="BANK" position={[0, 13.7, 11.02]} w={6} h={1.1} fg="#1d1433" bg="#f2c14e" />
      <mesh position={[0, 19, 0]} material={M.marble}>
        <cylinderGeometry args={[5, 5, 4, 28]} />
      </mesh>
      <Dome r={5.2} position={[0, 21, 0]} material={M.gold} />
    </group>
  </group>
);

const Garden: FC = () => {
  const flowers = useMemo(() => {
    const out: Array<{ p: [number, number, number]; c: THREE.Material }> = [];
    const mats = [M.pink, M.lemon, M.lilac, M.coral, M.white, M.hotPink];
    for (let i = 0; i < 90; i++) {
      const a = (i / 90) * Math.PI * 2;
      const rr = 16 + (i % 3) * 1.1;
      out.push({ p: [Math.cos(a) * rr, 0.45, Math.sin(a) * rr], c: mats[i % mats.length] });
    }
    return out;
  }, []);
  const trees = useMemo(() => {
    const out: Array<[number, number, number, number]> = [];
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2 + 0.2;
      out.push([Math.cos(a) * 21.5, 0, Math.sin(a) * 21.5, 1 + (i % 3) * 0.15]);
    }
    return out;
  }, []);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 0]} receiveShadow material={M.leaf}>
        <planeGeometry args={[50, 50]} />
      </mesh>
      {/* Paths */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.08, 0]} receiveShadow material={M.cream}>
        <ringGeometry args={[12.5, 14.5, 48]} />
      </mesh>
      <Box args={[3, 0.06, 50]} position={[0, 0.08, 0]} material={M.cream} />
      <Box args={[50, 0.06, 3]} position={[0, 0.08, 0]} material={M.cream} />
      {/* Pond and fountain */}
      <mesh position={[0, 0.3, 0]} material={M.stone}>
        <cylinderGeometry args={[8, 8.4, 0.6, 40]} />
      </mesh>
      <mesh position={[0, 0.62, 0]} material={M.water}>
        <cylinderGeometry args={[7.4, 7.4, 0.05, 40]} />
      </mesh>
      <mesh position={[0, 1.6, 0]} material={M.marble}>
        <cylinderGeometry args={[0.6, 1.2, 2.2, 16]} />
      </mesh>
      <mesh position={[0, 2.9, 0]} material={M.marble}>
        <cylinderGeometry args={[2, 1.4, 0.5, 20]} />
      </mesh>
      {/* Gazebo */}
      <group position={[-14, 0, -14]}>
        <mesh position={[0, 0.3, 0]} material={M.white}>
          <cylinderGeometry args={[4, 4, 0.6, 8]} />
        </mesh>
        {Array.from({ length: 8 }, (_, i) => (
          <mesh key={i} position={[Math.cos((i / 8) * Math.PI * 2) * 3.4, 2.4, Math.sin((i / 8) * Math.PI * 2) * 3.4]} material={M.white}>
            <cylinderGeometry args={[0.18, 0.18, 4, 8]} />
          </mesh>
        ))}
        <mesh position={[0, 5.4, 0]} material={M.pink} castShadow>
          <coneGeometry args={[4.6, 2.6, 8]} />
        </mesh>
      </group>
      {/* Greenhouse */}
      <group position={[14, 0, -14]}>
        <Box args={[9, 4, 6]} position={[0, 2, 0]} material={M.glassBlue} />
        <mesh position={[0, 4, 0]} rotation={[0, 0, Math.PI / 2]} material={M.glassBlue}>
          <cylinderGeometry args={[3, 3, 9, 16, 1, false, 0, Math.PI]} />
        </mesh>
      </group>
      {flowers.map((f, i) => (
        <mesh key={i} position={f.p} material={f.c}>
          <sphereGeometry args={[0.45, 8, 6]} />
        </mesh>
      ))}
      {trees.map(([x, y, z, s], i) => (
        <Tree key={i} position={[x, y, z]} scale={s * 1.3} kind={i % 4 === 0 ? 'blossom' : 'green'} />
      ))}
      {[[-5, 9], [5, 9], [-5, -9], [5, -9]].map(([x, z], i) => (
        <Bench key={i} position={[x, 0, z]} rotation={z > 0 ? Math.PI : 0} />
      ))}
    </group>
  );
};

const University: FC = () => (
  <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.05, 6]} receiveShadow material={M.leaf}>
      <planeGeometry args={[30, 26]} />
    </mesh>
    <group position={[0, 0, -16]}>
      <FacadeBlock w={44} h={18} d={14} style="brick" color="#b85a45" seed={21} />
      <Box args={[45, 1, 15]} position={[0, 18.5, 0]} material={M.white} />
      <Mansard w={44} d={14} y={19} />
      <Sign text="UNIVERSITY" position={[0, 14, 7.05]} w={12} h={1.4} fg="#ffffff" bg="#1d4e89" />
      <FacadeBlock w={9} h={34} d={9} style="brick" color="#b85a45" position={[0, 0, 4]} seed={22} />
      <Box args={[10, 6, 10]} position={[0, 37, 4]} material={M.cream} />
      <ClockFace position={[0, 37, 9.05]} r={2.6} />
      <PyramidRoof w={10} d={10} h={10} y={40} material={M.copper} />
    </group>
    {[-19, 19].map((x) => (
      <group key={x} position={[x, 0, 6]}>
        <FacadeBlock w={11} h={14} d={30} style="brick" color="#c0644e" seed={23} />
        <Box args={[12, 0.9, 31]} position={[0, 14.4, 0]} material={M.white} />
      </group>
    ))}
    {[[-7, 2], [7, 2], [-7, 14], [7, 14]].map(([x, z], i) => (
      <Tree key={i} position={[x, 0, z]} scale={1.4} />
    ))}
  </group>
);

const Spa: FC = () => (
  <group>
    <FacadeBlock w={22} h={10} d={18} style="modern" color="#f6f3ee" seed={31} />
    <Box args={[22.6, 0.6, 18.6]} position={[0, 10.3, 0]} material={M.white} />
    <Box args={[14, 0.5, 9]} position={[0, 10.6, -1]} material={M.mint} />
    <mesh position={[0, 10.9, -1]} rotation={[-Math.PI / 2, 0, 0]} material={M.water}>
      <planeGeometry args={[13, 8]} />
    </mesh>
    {[-6, -3, 0, 3, 6].map((x) => (
      <Box key={x} args={[1, 0.3, 2.2]} position={[x, 10.9, 6]} material={M.cream} />
    ))}
    <Sign text="SPA" position={[0, 7.6, 9.05]} w={5} h={1.8} fg="#7fd8c4" neon />
    {[-9, 9].map((x) => (
      <group key={x} position={[x, 10.6, -7]}>
        <mesh position={[0, 2.5, 0]} material={M.trunk}>
          <cylinderGeometry args={[0.18, 0.28, 5, 8]} />
        </mesh>
        {Array.from({ length: 6 }, (_, i) => (
          <mesh key={i} position={[Math.cos(i) * 1.2, 5, Math.sin(i) * 1.2]} rotation={[Math.sin(i) * 0.8, 0, Math.cos(i) * 0.8]} material={M.leaf}>
            <coneGeometry args={[0.5, 3, 4]} />
          </mesh>
        ))}
      </group>
    ))}
  </group>
);

const Apartment: FC = () => (
  <group>
    <Tower w={20} d={18} h={64} style="stucco" color="#ffc9a8" crown="flat" seed={41} />
    {Array.from({ length: 15 }, (_, i) => (
      <group key={i} position={[0, 8 + i * 3.5, 9.6]}>
        <Box args={[16, 0.25, 1.6]} position={[0, 0, 0]} material={M.white} />
        <Box args={[16, 1, 0.08]} position={[0, 0.55, 0.78]} material={M.glassBlue} />
      </group>
    ))}
    {[[-5, -4], [5, 3], [-3, 5]].map(([x, z], i) => (
      <Tree key={i} position={[x, 65.6, z]} scale={0.9} kind={i === 1 ? 'blossom' : 'green'} />
    ))}
  </group>
);

const Bedroom: FC = () => (
  <group>
    <FacadeBlock w={20} h={4.6} d={18} style="shop" color="#c9b6ff" seed={51} />
    <FacadeBlock w={20} h={18} d={18} style="stucco" color="#e8d3f2" position={[0, 4.6, 0]} seed={52} />
    <Box args={[20.8, 0.7, 18.8]} position={[0, 22.95, 0]} material={M.white} />
    <Mansard w={20} d={18} y={23.3} />
    <Sign text="☾ Sweet Dreams" position={[0, 3.2, 9.25]} w={8} h={1.6} fg="#ffe58a" neon />
    {[-6, 0, 6].map((x) => (
      <Box key={x} args={[3.4, 0.6, 0.8]} position={[x, 8.2, 9.3]} material={M.blossom} />
    ))}
  </group>
);

const DreamCinema: FC = () => {
  const bulbs = useMemo(() => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#fff3c4', emissive: new THREE.Color('#ffd27a') }), 0.5, 3), []);
  return (
    <group>
      <FacadeBlock w={22} h={16} d={18} style="modern" color="#ff5c9e" seed={61} />
      {[0, 1, 2].map((i) => (
        <Box key={i} args={[16 - i * 4, 2, 14 - i * 3]} position={[0, 17 + i * 2, 0]} material={i % 2 ? M.lemon : M.hotPink} />
      ))}
      {/* Marquee */}
      <Box args={[18, 3, 4]} position={[0, 6, 10.5]} material={M.dark} />
      <Sign text="NOW SHOWING: YOUR DREAM LIFE" position={[0, 6, 12.55]} w={16} h={2} fg="#ffe58a" bg="#1d1433" />
      {Array.from({ length: 18 }, (_, i) => (
        <mesh key={i} position={[-8.5 + i, 7.65, 12.4]} material={bulbs}>
          <sphereGeometry args={[0.2, 8, 8]} />
        </mesh>
      ))}
      {/* Vertical blade sign */}
      <group position={[9, 14, 10]}>
        <Box args={[0.6, 14, 3]} position={[0, 0, 0]} material={M.dark} />
        <Sign text="DREAM" position={[0.32, 0, 0]} rotation={[0, Math.PI / 2, Math.PI / 2]} w={13} h={2.6} fg="#ff7eb6" neon />
        <Sign text="DREAM" position={[-0.32, 0, 0]} rotation={[0, -Math.PI / 2, -Math.PI / 2]} w={13} h={2.6} fg="#ff7eb6" neon />
      </group>
      <Box args={[4, 0.05, 6]} position={[0, 0.05, 12]} material={M.red} />
    </group>
  );
};

const Temple: FC = () => {
  const roof = M.lilac;
  return (
    <group>
      <Box args={[20, 1.5, 20]} position={[0, 0.75, 0]} material={M.stone} />
      {[0, 1, 2].map((i) => {
        const s = 14 - i * 3.6;
        const y = 1.5 + i * 7;
        return (
          <group key={i} position={[0, y, 0]}>
            <Box args={[s, 5, s]} position={[0, 2.5, 0]} material={M.cream} />
            <Box args={[s * 0.8, 4, 0.2]} position={[0, 2.4, s / 2 + 0.05]} material={M.red} />
            <PyramidRoof w={s + 6} d={s + 6} h={2.2} y={5} material={roof} />
          </group>
        );
      })}
      <mesh position={[0, 26, 0]} material={M.gold}>
        <coneGeometry args={[0.5, 6, 8]} />
      </mesh>
      {[-7, 7].map((x) => (
        <Lantern key={x} position={[x, 1.5, 9]} />
      ))}
      <Sign text="TEMPLE" position={[0, 1.6, 10.05]} w={5} h={1} fg="#1d1433" bg="#f2c14e" />
    </group>
  );
};

const Observatory: FC = () => {
  const dome = useRef<THREE.Group>(null);
  useFrame((_, dt) => {
    if (dome.current) dome.current.rotation.y += dt * 0.05;
  });
  return (
    <group>
      <Box args={[20, 3, 20]} position={[0, 1.5, 0]} material={M.stone} />
      <mesh position={[0, 9, 0]} material={M.white} castShadow>
        <cylinderGeometry args={[7.5, 8, 12, 32]} />
      </mesh>
      <group ref={dome} position={[0, 15, 0]}>
        <Dome r={8} position={[0, 0, 0]} material={M.white} finial={false} />
        <Box args={[2.4, 9, 6]} position={[0, 4, 3.6]} rotation={[0.55, 0, 0]} material={M.dark} />
        <mesh position={[0, 6, 5]} rotation={[-0.9, 0, 0]} material={M.metal}>
          <cylinderGeometry args={[0.9, 1.2, 9, 16]} />
        </mesh>
      </group>
      <Sign text="OBSERVATORY" position={[0, 5, 8.05]} w={9} h={1.2} fg="#ffffff" bg="#5b3d8f" />
    </group>
  );
};

const Mirrors: FC = () => (
  <group>
    {Array.from({ length: 14 }, (_, i) => (
      <mesh key={i} position={[0, 2 + i * 3.6, 0]} rotation={[0, i * 0.09, 0]} material={i % 2 ? M.mirror : M.glassBlue} castShadow>
        <boxGeometry args={[16 - i * 0.45, 3.5, 16 - i * 0.45]} />
      </mesh>
    ))}
    <mesh position={[0, 55, 0]} rotation={[0, 0.4, 0]} material={M.mirror} castShadow>
      <octahedronGeometry args={[5, 0]} />
    </mesh>
    <Sign text="HALL OF MIRRORS" position={[0, 6, 8.3]} w={11} h={1.3} fg="#ffffff" bg="#ff7eb6" />
  </group>
);

const Gallery: FC = () => {
  const art = ['#ff5c8a', '#ffd95e', '#4fc3a1', '#7a6cf0'];
  return (
    <group>
      <FacadeBlock w={22} h={14} d={18} style="modern" color="#fbf7f0" seed={71} />
      {art.map((c, i) => (
        <group key={c} position={[-7.5 + i * 5, 9, 9.05]}>
          <Box args={[4.2, 5.2, 0.2]} position={[0, 0, 0]} material={M.gold} />
          <mesh position={[0, 0, 0.12]}>
            <planeGeometry args={[3.6, 4.6]} />
            <meshStandardMaterial color={c} />
          </mesh>
        </group>
      ))}
      <mesh position={[0, 3.5, 14]} material={M.hotPink} castShadow>
        <torusKnotGeometry args={[1.6, 0.5, 80, 12]} />
      </mesh>
      <Box args={[2, 1.4, 2]} position={[0, 0.7, 14]} material={M.marble} />
      <Sign text="GALLERY" position={[0, 3.2, 9.1]} w={6} h={1.2} fg="#1d1433" bg="#fbf7f0" />
    </group>
  );
};

const Archive: FC = () => (
  <group>
    <FacadeBlock w={22} h={12} d={18} style="stucco" color="#d9cfc0" seed={81} />
    <Box args={[23, 1.2, 19]} position={[0, 12.6, 0]} material={M.stone} />
    <mesh position={[0, 15, -1]} material={M.stone}>
      <cylinderGeometry args={[6, 6, 4, 28]} />
    </mesh>
    <Dome r={6} position={[0, 17, -1]} material={M.lilac} />
    <Columns count={4} span={14} h={10} r={0.8} z={9.8} material={M.stone} />
    <Box args={[16, 1.2, 2.4]} position={[0, 10.6, 9.8]} material={M.stone} />
    <Box args={[4, 6, 0.4]} position={[0, 3, 9.2]} material={M.gold} />
    <Sign text="ARCHIVE" position={[0, 10.6, 11.02]} w={6} h={1} fg="#1d1433" bg="#d9cfc0" />
  </group>
);

const WishingWell: FC = () => {
  const water = useMemo(() => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#7fe9ff', emissive: new THREE.Color('#5fd8ff'), roughness: 0.1 }), 0.6, 2.8), []);
  return (
    <group>
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.06, 0]} receiveShadow>
        <planeGeometry args={[48, 22]} />
        <meshStandardMaterial color="#e6dcf5" roughness={0.9} />
      </mesh>
      <mesh position={[0, 0.8, 0]} material={M.stone} castShadow>
        <cylinderGeometry args={[3, 3.2, 1.6, 24]} />
      </mesh>
      <mesh position={[0, 1.62, 0]} material={water}>
        <cylinderGeometry args={[2.6, 2.6, 0.05, 24]} />
      </mesh>
      {[-2.8, 2.8].map((x) => (
        <Box key={x} args={[0.4, 4.5, 0.4]} position={[x, 2.25, 0]} material={M.trunk} />
      ))}
      <mesh position={[0, 5.2, 0]} rotation={[0, 0, Math.PI / 2]} material={M.coral} castShadow>
        <cylinderGeometry args={[2.2, 2.2, 7, 3]} />
      </mesh>
      <DreamTree position={[-16, 0, 0]} h={13} />
      <DreamTree position={[16, 0, 0]} h={15} color="#ff7ee0" />
      <DreamTree position={[-8, 0, -6]} h={10} color="#7a8cff" />
      <DreamTree position={[9, 0, -6]} h={11} />
      {[-12, -4, 4, 12].map((x) => (
        <Bench key={x} position={[x, 0, 7]} rotation={Math.PI} />
      ))}
      {[-20, 20].map((x) => (
        <Lantern key={x} position={[x, 0, 8]} />
      ))}
    </group>
  );
};

/** Not a building you visit — the Dream District's big wheel. */
export const FerrisWheel: FC = () => {
  const wheel = useRef<THREE.Group>(null);
  const rim = useMemo(() => glowsAtNight(new THREE.MeshStandardMaterial({ color: '#d9b8ff', emissive: new THREE.Color('#c06bff'), metalness: 0.4, roughness: 0.4 }), 0.2, 3), []);
  const cars = 16;
  useFrame((_, dt) => {
    if (!wheel.current) return;
    wheel.current.rotation.z += dt * 0.05;
    for (const c of wheel.current.children) if (c.userData.car) c.rotation.z = -wheel.current.rotation.z;
  });
  const R = 19;
  return (
    <group rotation={[0, Math.PI / 2, 0]}>
      {[-1.5, 1.5].map((z) => (
        <group key={z} position={[0, 0, z]}>
          <mesh position={[-6, 11, 0]} rotation={[0, 0, -0.5]} material={M.white} castShadow>
            <cylinderGeometry args={[0.4, 0.6, 25, 8]} />
          </mesh>
          <mesh position={[6, 11, 0]} rotation={[0, 0, 0.5]} material={M.white} castShadow>
            <cylinderGeometry args={[0.4, 0.6, 25, 8]} />
          </mesh>
        </group>
      ))}
      <group ref={wheel} position={[0, 22, 0]}>
        {[-1, 1].map((z) => (
          <mesh key={z} position={[0, 0, z]} material={rim}>
            <torusGeometry args={[R, 0.35, 8, 64]} />
          </mesh>
        ))}
        {Array.from({ length: cars }, (_, i) => {
          const a = (i / cars) * Math.PI * 2;
          return (
            <mesh key={`s${i}`} position={[Math.cos(a) * R / 2, Math.sin(a) * R / 2, 0]} rotation={[0, 0, a]} material={M.white}>
              <boxGeometry args={[R, 0.18, 0.18]} />
            </mesh>
          );
        })}
        {Array.from({ length: cars }, (_, i) => {
          const a = (i / cars) * Math.PI * 2;
          return (
            <group key={`c${i}`} userData={{ car: true }} position={[Math.cos(a) * R, Math.sin(a) * R, 0]}>
              <mesh position={[0, -1.4, 0]} material={[M.pink, M.mint, M.lemon, M.lilac][i % 4]} castShadow>
                <boxGeometry args={[1.8, 1.8, 1.6]} />
              </mesh>
            </group>
          );
        })}
        <mesh material={M.gold} rotation={[Math.PI / 2, 0, 0]}>
          <cylinderGeometry args={[1, 1, 3.4, 16]} />
        </mesh>
      </group>
    </group>
  );
};

/** Paved civic square in front of Town Hall. */
export const TownPlaza: FC = () => (
  <group>
    <mesh rotation={[-Math.PI / 2, 0, 0]} position={[0, 0.07, 0]} receiveShadow>
      <planeGeometry args={[48, 22]} />
      <meshStandardMaterial color="#e9e1d6" roughness={0.85} />
    </mesh>
    <mesh position={[0, 0.4, 0]} material={M.stone}>
      <cylinderGeometry args={[5, 5.3, 0.8, 32]} />
    </mesh>
    <mesh position={[0, 0.82, 0]} material={M.water}>
      <cylinderGeometry args={[4.5, 4.5, 0.05, 32]} />
    </mesh>
    <mesh position={[0, 2, 0]} material={M.gold}>
      <octahedronGeometry args={[1, 0]} />
    </mesh>
    {[-18, -10, 10, 18].map((x) => (
      <Tree key={x} position={[x, 0, 4]} scale={1.2} kind={Math.abs(x) === 10 ? 'blossom' : 'green'} />
    ))}
    {[-6, 6].map((x) => (
      <Bench key={x} position={[x, 0, 6]} rotation={Math.PI} />
    ))}
  </group>
);

const Airport: FC = () => {
  const roofGeo = useMemo(() => new THREE.CylinderGeometry(14, 14, 64, 32, 1, true, -Math.PI / 3, (Math.PI * 2) / 3), []);
  return (
    <group>
      {/* Runway */}
      <mesh rotation={[-Math.PI / 2, 0, 0]} position={[34, 0.04, 0]} receiveShadow>
        <planeGeometry args={[22, 240]} />
        <meshStandardMaterial color="#45485a" roughness={0.9} />
      </mesh>
      {Array.from({ length: 18 }, (_, i) => (
        <Box key={i} args={[0.8, 0.02, 6]} position={[34, 0.06, -110 + i * 13]} material={M.white} />
      ))}
      {/* Terminal */}
      <FacadeBlock w={20} h={9} d={64} style="glass" color="#7cc8f5" seed={91} />
      <mesh geometry={roofGeo} rotation={[-Math.PI / 2, 0, 0]} position={[0, 2, 0]} material={M.white} castShadow />
      <Sign text="MA AIRPORT" position={[10.05, 6.5, 0]} rotation={[0, Math.PI / 2, 0]} w={14} h={2} fg="#1d1433" bg="#ffffff" />
      {/* Control tower */}
      <group position={[-4, 0, -40]}>
        <mesh position={[0, 14, 0]} material={M.white} castShadow>
          <cylinderGeometry args={[2.2, 3, 28, 16]} />
        </mesh>
        <mesh position={[0, 30, 0]} material={M.glassBlue} castShadow>
          <cylinderGeometry args={[5, 4, 4, 12]} />
        </mesh>
        <mesh position={[0, 32.6, 0]} material={M.white}>
          <cylinderGeometry args={[5.6, 5.6, 1.2, 12]} />
        </mesh>
        <mesh position={[0, 35, 0]} material={M.redBlink}>
          <sphereGeometry args={[0.5, 10, 10]} />
        </mesh>
      </group>
      <ParkedPlane position={[22, 0, 18]} />
    </group>
  );
};

function ParkedPlane({ position }: { position: [number, number, number] }) {
  return (
    <group position={position} rotation={[0, Math.PI, 0]}>
      <mesh position={[0, 3, 0]} rotation={[Math.PI / 2, 0, 0]} material={M.white} castShadow>
        <capsuleGeometry args={[1.8, 20, 8, 16]} />
      </mesh>
      <Box args={[26, 0.4, 4]} position={[0, 2.4, 1]} material={M.white} />
      <Box args={[0.4, 5, 3.5]} position={[0, 6, 11]} material={M.pink} />
      <Box args={[9, 0.3, 2.5]} position={[0, 3.6, 11]} material={M.white} />
      <Box args={[3.8, 0.8, 21.6]} position={[0, 3.2, 0]} rotation={[0, 0, 0]} material={M.pink} />
    </group>
  );
}


/** MA FM: a giant Y2K boombox with a broadcast mast. */
const RadioStation: FC = () => {
  const notes = useRef<THREE.Group>(null);
  useFrame(({ clock }) => {
    const g = notes.current;
    if (!g) return;
    g.children.forEach((n, i) => {
      const t = (clock.elapsedTime * 0.35 + i / g.children.length) % 1;
      n.position.y = 20 + t * 14;
      n.position.x = (i % 2 ? 1 : -1) * (6 + Math.sin(t * 6 + i) * 2);
      n.scale.setScalar(Math.sin(t * Math.PI) * 1.1 + 0.01);
    });
  });
  return (
    <group>
      {/* Plinth and body */}
      <Box args={[26, 1.2, 14]} position={[0, 0.6, 0]} material={M.white} />
      <Box args={[24, 14, 11]} position={[0, 8.2, 0]} material={M.pink} />
      <Box args={[24.4, 1.4, 11.4]} position={[0, 15.4, 0]} material={M.hotPink} />
      {/* Speakers */}
      {[-7.2, 7.2].map((x) => (
        <group key={x} position={[x, 8, 5.55]}>
          <mesh rotation={[Math.PI / 2, 0, 0]} material={M.white}>
            <cylinderGeometry args={[4.6, 4.6, 0.4, 32]} />
          </mesh>
          <mesh position={[0, 0, 0.25]} rotation={[Math.PI / 2, 0, 0]} material={M.dark}>
            <cylinderGeometry args={[4, 4, 0.3, 32]} />
          </mesh>
          <mesh position={[0, 0, 0.45]} rotation={[Math.PI / 2, 0, 0]} material={M.lilac}>
            <cylinderGeometry args={[1.5, 1.5, 0.4, 24]} />
          </mesh>
        </group>
      ))}
      {/* Cassette deck with the door */}
      <Box args={[6.4, 5, 0.4]} position={[0, 10, 5.6]} material={M.glassDark} />
      {[-1.4, 1.4].map((x) => (
        <mesh key={x} position={[x, 10, 5.85]} rotation={[Math.PI / 2, 0, 0]} material={M.white}>
          <torusGeometry args={[0.8, 0.22, 8, 20]} />
        </mesh>
      ))}
      <Box args={[4, 5, 0.4]} position={[0, 3.2, 5.6]} material={M.dark} />
      {[-2.4, -0.8, 0.8, 2.4].map((x) => (
        <Box key={x} args={[1.1, 0.6, 0.5]} position={[x, 6.6, 5.6]} material={M.lemon} />
      ))}
      <Sign text="MA FM" position={[0, 13.85, 5.75]} w={11} h={2.2} fg="#ff3d8b" neon />
      {/* Handle */}
      <mesh position={[0, 16, 0]} material={M.metal}>
        <torusGeometry args={[7, 0.5, 10, 32, Math.PI]} />
      </mesh>
      {/* Broadcast mast */}
      <group position={[8, 16, -2]}>
        <mesh position={[0, 11, 0]} material={M.white} castShadow>
          <cylinderGeometry args={[0.25, 0.9, 22, 4]} />
        </mesh>
        {[5, 10, 15].map((y) => (
          <mesh key={y} position={[0, y, 0]} rotation={[Math.PI / 2, 0, 0]} material={M.hotPink}>
            <torusGeometry args={[1.6 - y * 0.05, 0.12, 6, 20]} />
          </mesh>
        ))}
        <mesh position={[0, 22.4, 0]} material={M.redBlink}>
          <sphereGeometry args={[0.55, 10, 10]} />
        </mesh>
      </group>
      {/* Floating music notes */}
      <group ref={notes} position={[0, 0, 2]}>
        {[0, 1, 2, 3].map((i) => (
          <group key={i}>
            <mesh material={i % 2 ? M.hotPink : M.lilac}>
              <sphereGeometry args={[0.7, 10, 8]} />
            </mesh>
            <mesh position={[0.6, 1.4, 0]} material={i % 2 ? M.hotPink : M.lilac}>
              <boxGeometry args={[0.2, 2.8, 0.2]} />
            </mesh>
          </group>
        ))}
      </group>
    </group>
  );
};

// ---------------------------------------------------------------- registry

export const LANDMARK_MODELS: Record<BuildingId, { C: FC; labelY: number }> = {
  'clock-tower': { C: ClockTower, labelY: 80 },
  hq: { C: HQ, labelY: 138 },
  'town-hall': { C: TownHall, labelY: 34 },
  'news-studio': { C: NewsStudio, labelY: 58 },
  radio: { C: RadioStation, labelY: 42 },
  bedroom: { C: Bedroom, labelY: 32 },
  'post-office': { C: PostOffice, labelY: 26 },
  restaurant: { C: Restaurant, labelY: 26 },
  market: { C: Market, labelY: 16 },
  gym: { C: Gym, labelY: 28 },
  library: { C: Library, labelY: 26 },
  bank: { C: Bank, labelY: 32 },
  garden: { C: Garden, labelY: 12 },
  university: { C: University, labelY: 52 },
  spa: { C: Spa, labelY: 20 },
  apartment: { C: Apartment, labelY: 72 },
  airport: { C: Airport, labelY: 40 },
  'dream-cinema': { C: DreamCinema, labelY: 28 },
  temple: { C: Temple, labelY: 32 },
  observatory: { C: Observatory, labelY: 28 },
  mirrors: { C: Mirrors, labelY: 64 },
  gallery: { C: Gallery, labelY: 20 },
  archive: { C: Archive, labelY: 28 },
  'wishing-well': { C: WishingWell, labelY: 20 },
};

export { RoofClutter };
