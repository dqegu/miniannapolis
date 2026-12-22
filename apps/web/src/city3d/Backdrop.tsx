import { useLayoutEffect, useMemo, useRef } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { updateNightMaterials, world } from './materials';
import { mulberry32 } from './layout';

// ---------------------------------------------------------------- time of day

type Stop = [hour: number, color: string];
// Y2K candy sky: cyan-to-pink days, magenta sunsets, violet neon nights.
const SKY_TOP: Stop[] = [[0, '#12062e'], [5, '#1d0b45'], [6.5, '#6a4bd6'], [9, '#38a8ff'], [16, '#3aa4ff'], [18.5, '#6a3cff'], [20, '#2a0c5e'], [24, '#12062e']];
const SKY_HORIZON: Stop[] = [[0, '#6a1a7a'], [5, '#7a2a8a'], [6.5, '#ff8fc2'], [8.5, '#ffd0ec'], [16, '#ffd3ee'], [18.5, '#ff5fa8'], [20, '#a0287f'], [24, '#6a1a7a']];

function sample(stops: Stop[], h: number, out: THREE.Color) {
  for (let i = 0; i < stops.length - 1; i++) {
    const [h0, c0] = stops[i];
    const [h1, c1] = stops[i + 1];
    if (h >= h0 && h <= h1) return out.set(c0).lerp(new THREE.Color(c1), (h - h0) / (h1 - h0));
  }
  return out.set(stops[0][1]);
}

export function nightnessAt(h: number) {
  if (h >= 8 && h <= 17) return 0;
  if (h > 17 && h < 20.5) return (h - 17) / 3.5;
  if (h >= 20.5 || h < 5) return 1;
  return 1 - (h - 5) / 3;
}

const skyVert = /* glsl */ `
varying vec3 vDir;
void main() {
  vDir = normalize(position);
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;
const skyFrag = /* glsl */ `
uniform vec3 top;
uniform vec3 horizon;
uniform vec3 sunDir;
uniform float night;
varying vec3 vDir;
void main() {
  float h = clamp(vDir.y, 0.0, 1.0);
  vec3 col = mix(horizon, top, pow(h, 0.55));
  float s = max(dot(normalize(vDir), normalize(sunDir)), 0.0);
  col += vec3(1.0, 0.85, 0.6) * pow(s, 400.0) * 1.6 * (1.0 - night);
  col += vec3(1.0, 0.7, 0.5) * pow(s, 8.0) * 0.25 * (1.0 - night);
  // A soft moon glow at night
  col += vec3(0.75, 0.8, 1.0) * pow(max(dot(normalize(vDir), normalize(vec3(-sunDir.x, abs(sunDir.y) + 0.3, -sunDir.z))), 0.0), 600.0) * night * 1.5;
  if (vDir.y < 0.0) col = horizon;
  gl_FragColor = vec4(col, 1.0);
}`;

export function DayNight({ hourOverride, shadowSize = 4096 }: { hourOverride?: number; shadowSize?: number }) {
  const { scene } = useThree();
  const sun = useRef<THREE.DirectionalLight>(null);
  const hemi = useRef<THREE.HemisphereLight>(null);
  const skyMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: skyVert,
        fragmentShader: skyFrag,
        side: THREE.BackSide,
        depthWrite: false,
        fog: false,
        uniforms: {
          top: { value: new THREE.Color() },
          horizon: { value: new THREE.Color() },
          sunDir: { value: new THREE.Vector3(0, 1, 0) },
          night: { value: 0 },
        },
      }),
    [],
  );
  const fog = useMemo(() => new THREE.Fog('#ffd3ee', 1300, 4200), []);
  useLayoutEffect(() => {
    scene.fog = fog;
    return () => {
      scene.fog = null;
    };
  }, [scene, fog]);

  const lastHour = useRef(-1);
  const sunDir = useRef(new THREE.Vector3(0, 1, 0));
  const focus = useRef(new THREE.Vector3());
  const controls = useThree((s) => s.controls) as unknown as { target?: THREE.Vector3 } | null;
  useFrame(() => {
    // The shadow camera follows whatever the player is looking at (snapped, to avoid shimmer).
    if (sun.current) {
      const t = controls?.target;
      if (t) focus.current.set(Math.round(t.x / 16) * 16, 0, Math.round(t.z / 16) * 16);
      sun.current.position.copy(focus.current).addScaledVector(sunDir.current, 700);
      sun.current.target.position.copy(focus.current);
      sun.current.target.updateMatrixWorld();
    }
    const d = new Date();
    const hour = hourOverride ?? d.getHours() + d.getMinutes() / 60;
    // Re-applied every frame (it is cheap): anything that resets a light or the
    // environment intensity in between, such as a re-render, is undone at once.
    lastHour.current = hour;
    const n = nightnessAt(hour);
    world.hour = hour;
    world.night = n;

    sample(SKY_TOP, hour, skyMat.uniforms.top.value);
    sample(SKY_HORIZON, hour, skyMat.uniforms.horizon.value);
    skyMat.uniforms.night.value = n;

    // Sun travels east → south → west between 06:00 and 18:00.
    const t = THREE.MathUtils.clamp((hour - 6) / 12, 0, 1);
    const elev = Math.sin(t * Math.PI) * 1.05 + 0.12;
    const az = Math.PI * (0.15 + t * 0.7);
    const dir = new THREE.Vector3(Math.cos(az) * Math.cos(elev), Math.sin(elev), Math.sin(az) * Math.cos(elev));
    skyMat.uniforms.sunDir.value.copy(dir);

    sunDir.current.copy(n > 0.6 ? new THREE.Vector3(-dir.x, 0.75, -dir.z).normalize() : dir); // moonlight at night
    if (sun.current) {
      sun.current.intensity = THREE.MathUtils.lerp(2.3, 0.45, n);
      sun.current.color.set(n > 0.6 ? '#b9a0ff' : hour < 8 || hour > 17 ? '#ffb0c8' : '#fff1f4');
    }
    if (hemi.current) {
      hemi.current.intensity = THREE.MathUtils.lerp(0.65, 0.32, n);
      hemi.current.color.copy(skyMat.uniforms.horizon.value).lerp(new THREE.Color('#ffffff'), 0.4);
      hemi.current.groundColor.set(n > 0.5 ? '#3a1a60' : '#b9f0c8');
    }
    fog.color.copy(skyMat.uniforms.horizon.value);
    scene.environmentIntensity = THREE.MathUtils.lerp(1, 0.14, n);
    updateNightMaterials(n);
  });

  return (
    <>
      <mesh material={skyMat} scale={5200} renderOrder={-1}>
        <sphereGeometry args={[1, 32, 16]} />
      </mesh>
      <hemisphereLight ref={hemi} args={['#ffffff', '#a9c98f', 1]} />
      <directionalLight
        ref={sun}
        castShadow
        shadow-mapSize={[shadowSize, shadowSize]}
        shadow-intensity={0.55}
        shadow-bias={-0.0004}
        shadow-normalBias={0.6}
        shadow-camera-left={-380}
        shadow-camera-right={380}
        shadow-camera-top={380}
        shadow-camera-bottom={-380}
        shadow-camera-near={10}
        shadow-camera-far={1600}
      />
      <Stars />
    </>
  );
}

function Stars() {
  const ref = useRef<THREE.Points>(null);
  const geo = useMemo(() => {
    const rand = mulberry32(5);
    const pts: number[] = [];
    for (let i = 0; i < 1500; i++) {
      const u = rand() * Math.PI * 2;
      const v = Math.acos(rand() * 0.95);
      pts.push(Math.cos(u) * Math.sin(v) * 4800, Math.cos(v) * 4800 + 60, Math.sin(u) * Math.sin(v) * 4800);
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.Float32BufferAttribute(pts, 3));
    return g;
  }, []);
  useFrame(() => {
    if (!ref.current) return;
    const m = ref.current.material as THREE.PointsMaterial;
    m.opacity = Math.max(0, world.night - 0.3) / 0.7;
    ref.current.visible = m.opacity > 0.01;
  });
  return (
    <points ref={ref} geometry={geo}>
      <pointsMaterial color="#ffffff" size={3} sizeAttenuation={false} transparent opacity={0} fog={false} depthWrite={false} />
    </points>
  );
}

// ---------------------------------------------------------------- scenery

export function Clouds() {
  const group = useRef<THREE.Group>(null);
  const clouds = useMemo(() => {
    const rand = mulberry32(17);
    return Array.from({ length: 26 }, () => {
      const a = rand() * Math.PI * 2;
      const r = 300 + rand() * 1700;
      return {
        pos: [Math.cos(a) * r, 320 + rand() * 260, Math.sin(a) * r] as [number, number, number],
        s: 26 + rand() * 30,
        puffs: Array.from({ length: 5 + Math.floor(rand() * 4) }, (_, i) => [
          (i - 3) * 1.1 + rand() * 0.6,
          rand() * 0.7,
          (rand() - 0.5) * 1.2,
          0.9 + rand() * 0.8,
        ]),
      };
    });
  }, []);
  const mat = useMemo(() => new THREE.MeshStandardMaterial({ color: '#ffffff', emissive: new THREE.Color('#ffffff'), emissiveIntensity: 0.35, roughness: 1, transparent: true, opacity: 0.95 }), []);
  useFrame((_, dt) => {
    if (group.current) group.current.rotation.y += dt * 0.004;
    mat.emissiveIntensity = 0.35 * (1 - world.night) + 0.03;
    mat.color.set(world.night > 0.5 ? '#9a6cc8' : '#ffffff');
  });
  return (
    <group ref={group}>
      {clouds.map((c, i) => (
        <group key={i} position={c.pos} scale={c.s}>
          {c.puffs.map(([x, y, z, s], j) => (
            <mesh key={j} position={[x, y, z]} scale={[s, s * 0.75, s]} material={mat}>
              <sphereGeometry args={[1, 16, 12]} />
            </mesh>
          ))}
        </group>
      ))}
    </group>
  );
}

export function Mountains() {
  const geo = useMemo(() => {
    const rand = mulberry32(31);
    const parts: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 60; i++) {
      const a = (i / 60) * Math.PI * 2 + rand() * 0.1;
      // No mountains out to sea (west).
      if (Math.cos(a) < -0.55) continue;
      const north = Math.max(0, -Math.sin(a));
      const r = 2300 + rand() * 500 - north * 300;
      const h = 260 + rand() * 360 + north * 260;
      const g = new THREE.ConeGeometry(300 + rand() * 260, h, 7, 4);
      // Snow caps via vertex colours
      const pos = g.attributes.position;
      const col: number[] = [];
      for (let v = 0; v < pos.count; v++) {
        const y = pos.getY(v) / h + 0.5;
        pos.setX(v, pos.getX(v) * (1 + (rand() - 0.5) * 0.25));
        pos.setZ(v, pos.getZ(v) * (1 + (rand() - 0.5) * 0.25));
        const c = y > 0.74 ? new THREE.Color('#fff4fb') : new THREE.Color('#9a7fd6').lerp(new THREE.Color('#e3a6e0'), y);
        col.push(c.r, c.g, c.b);
      }
      g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
      g.translate(Math.cos(a) * r, h / 2 - 10, Math.sin(a) * r);
      parts.push(g.toNonIndexed());
    }
    const merged = mergeGeometries(parts)!;
    merged.computeVertexNormals();
    return merged;
  }, []);
  return (
    <mesh geometry={geo}>
      <meshStandardMaterial vertexColors flatShading roughness={1} />
    </mesh>
  );
}

