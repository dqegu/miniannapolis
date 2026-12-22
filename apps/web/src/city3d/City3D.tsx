import { Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, MapControls, Sparkles } from '@react-three/drei';
import { Bloom, BrightnessContrast, ChromaticAberration, EffectComposer, HueSaturation, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import type { MapControls as MapControlsImpl } from 'three-stdlib';
import { BUILDINGS, CURRENT_PHASE, type BuildingId } from '@ma/shared';
import { Clouds, DayNight, Mountains } from './Backdrop';
import { Buildings, Forest, Houses, Palms } from './Fill';
import { BannerPlane, Traffic, Walkers } from './Life';
import { Landmark, type Bubble } from './Landmark';
import { FerrisWheel, TownPlaza } from './landmarks';
import { AIRPORT_PLACEMENT, DOWNTOWN, DREAM, LANDMARK_SCALE, PIER, PLACEMENTS, TOWN_PLAZA, WORLD } from './layout';
import { DreamLake, HillSign, LandmarkLots, Ocean, Roads, Terrain } from './World';

export interface City3DProps {
  onBuildingTap: (id: BuildingId) => void;
  hourOverride?: number;
  banner: string | null;
  onBannerDone: () => void;
  bubbles: Partial<Record<BuildingId, Bubble>>;
  /** Lower quality for phones. */
  lite?: boolean;
}

/** In Phase 0 the Phase 1 buildings render as built so the town doesn't look empty. */
const VISUALLY_BUILT_PHASE = Math.max(CURRENT_PHASE, 1);
const ALL_PLACEMENTS = [...PLACEMENTS, AIRPORT_PLACEMENT];
const CHROMA = new THREE.Vector2(0.0007, 0.0005);
/** `?shot` keeps the drawing buffer so automated screenshots never catch a cleared canvas. */
const SHOT = new URLSearchParams(location.search).has('shot');
/** `?nofx` turns post-processing off (debugging / very slow machines). */
const NO_FX = new URLSearchParams(location.search).has('nofx');
/** `?cam=x,y,z&look=x,y,z` sets the opening view (handy for screenshots and bookmarks). */
const vecParam = (name: string, fallback: [number, number, number]) => {
  const v = new URLSearchParams(location.search).get(name)?.split(',').map(Number);
  return v && v.length === 3 && v.every(Number.isFinite) ? (v as [number, number, number]) : fallback;
};

export function City3D({ onBuildingTap, hourOverride, banner, onBannerDone, bubbles, lite }: City3DProps) {
  const flyTo = useRef<((p: THREE.Vector3) => void) | null>(null);

  return (
    <Canvas
      shadows
      dpr={lite ? [1, 1.5] : [1, 2]}
      gl={{ antialias: false, powerPreference: 'high-performance', preserveDrawingBuffer: SHOT }}
      camera={{ position: vecParam('cam', [-820, 340, 470]), fov: 40, near: 2, far: 12000 }}
      onPointerMissed={() => (document.body.style.cursor = '')}
      style={{ position: 'absolute', inset: 0 }}
    >
      <Suspense fallback={null}>
        <DayNight hourOverride={hourOverride} shadowSize={lite ? 2048 : 4096} />
        {/* Pink and cyan studio lights: they are what the chrome and glass reflect. */}
        <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={2.4} color="#9fe8ff" position={[0, 60, -120]} scale={[400, 120, 1]} />
          <Lightformer form="rect" intensity={1.6} color="#ffffff" position={[0, 200, 0]} rotation-x={Math.PI / 2} scale={[300, 300, 1]} />
          <Lightformer form="rect" intensity={2} color="#ff9ad5" position={[150, 40, 100]} rotation-y={-Math.PI / 2} scale={[200, 60, 1]} />
          <Lightformer form="rect" intensity={1.4} color="#c3a6ff" position={[-150, 30, 0]} rotation-y={Math.PI / 2} scale={[200, 60, 1]} />
          <Lightformer form="ring" intensity={3} color="#ff4fa3" position={[0, 20, 160]} scale={60} />
        </Environment>

        <Terrain />
        <Ocean />
        <Roads />
        <HillSign />
        <DreamLake />
        <LandmarkLots />
        <Buildings />
        <Houses />
        <Palms />
        <Forest />
        <group position={[TOWN_PLAZA.x, 0.3, TOWN_PLAZA.z]} rotation={[0, TOWN_PLAZA.rot, 0]} scale={LANDMARK_SCALE}>
          <TownPlaza />
        </group>
        <group position={[PIER.x1 + 34, PIER.deck, PIER.z]} scale={1.7}>
          <FerrisWheel />
        </group>
        {ALL_PLACEMENTS.map((p) => (
          <Landmark
            key={p.id}
            id={p.id}
            position={[p.x, p.y + 0.3, p.z]}
            rotation={p.rot}
            scale={p.id === 'airport' ? 1.3 : LANDMARK_SCALE}
            built={BUILDINGS[p.id].phase <= VISUALLY_BUILT_PHASE}
            bubble={bubbles[p.id]}
            onTap={(id) => {
              flyTo.current?.(new THREE.Vector3(p.x, p.y + 12, p.z));
              onBuildingTap(id);
            }}
          />
        ))}
        <Traffic count={lite ? 40 : 80} />
        <Walkers count={lite ? 40 : 80} />
        <BannerPlane text={banner} onDone={onBannerDone} />
        <Clouds />
        <Mountains />

        {/* Glitter: pink over the Dream District, cyan over downtown. */}
        <Sparkles count={lite ? 80 : 180} scale={[DREAM.r * 2, 70, DREAM.r * 2]} position={[DREAM.x, 40, DREAM.z]} size={6} speed={0.35} color="#ff8ad8" />
        <Sparkles count={lite ? 60 : 120} scale={[DOWNTOWN.r * 2, 160, DOWNTOWN.r * 2]} position={[DOWNTOWN.x, 90, DOWNTOWN.z]} size={5} speed={0.25} color="#8ff4ff" />

        <CameraRig flyToRef={flyTo} />
        {!NO_FX && <EffectComposer multisampling={lite ? 0 : 4} enableNormalPass={false}>
          <Bloom mipmapBlur luminanceThreshold={0.96} luminanceSmoothing={0.2} intensity={0.85} radius={0.7} />
          {/* Tone-map first: grading HDR values (e.g. sun glints on water) produces NaNs that bloom smears black. */}
          <ToneMapping mode={ToneMappingMode.ACES_FILMIC} />
          <HueSaturation saturation={0.22} />
          <BrightnessContrast brightness={-0.01} contrast={0.12} />
          <ChromaticAberration offset={CHROMA} radialModulation={false} modulationOffset={0} blendFunction={BlendFunction.NORMAL} />
          <Vignette offset={0.3} darkness={0.5} />
        </EffectComposer>}
      </Suspense>
    </Canvas>
  );
}

const START_TARGET = new THREE.Vector3(...vecParam('look', [-230, 0, -110]));

/** Hold-to-spin from the HUD buttons: dispatch `ma-spin` with detail -1, 0 or 1. */
export const spinCity = (dir: -1 | 0 | 1) => window.dispatchEvent(new CustomEvent('ma-spin', { detail: dir }));

const UP = new THREE.Vector3(0, 1, 0);

function CameraRig({ flyToRef }: { flyToRef: React.MutableRefObject<((p: THREE.Vector3) => void) | null> }) {
  const controls = useRef<MapControlsImpl>(null);
  const { camera, gl } = useThree();
  const goal = useRef<{ target: THREE.Vector3; pos: THREE.Vector3 } | null>(null);
  const spin = useRef(0); // -1 left, 0 still, 1 right (buttons / keys)
  const swipe = useRef(0); // pending rotation from trackpad swipes, radians

  const orbit = (angle: number) => {
    const c = controls.current;
    if (!c) return;
    const offset = camera.position.clone().sub(c.target).applyAxisAngle(UP, angle);
    camera.position.copy(c.target).add(offset);
    goal.current = null;
  };

  useEffect(() => {
    flyToRef.current = (p: THREE.Vector3) => {
      const c = controls.current;
      if (!c) return;
      // Keep the current viewing direction, come in to a comfortable distance.
      const dir = camera.position.clone().sub(c.target).normalize();
      const dist = THREE.MathUtils.clamp(camera.position.distanceTo(c.target), 120, 220);
      goal.current = { target: p.clone(), pos: p.clone().add(dir.multiplyScalar(dist)) };
    };
    const c = controls.current;
    const cancel = () => (goal.current = null);
    c?.addEventListener('start', cancel);

    // Two-finger sideways swipe on a trackpad rotates; pinch and vertical scroll still zoom.
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || Math.abs(e.deltaX) <= Math.abs(e.deltaY)) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      swipe.current += e.deltaX * 0.004;
    };
    // Q / E (or the arrow keys) spin the city.
    const keyDir = (e: KeyboardEvent) =>
      e.key === 'q' || e.key === 'Q' || e.key === 'ArrowLeft' ? -1 : e.key === 'e' || e.key === 'E' || e.key === 'ArrowRight' ? 1 : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea')) return;
      const d = keyDir(e);
      if (d) spin.current = d;
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (keyDir(e) === spin.current) spin.current = 0;
    };
    const onSpin = (e: Event) => (spin.current = (e as CustomEvent<number>).detail);
    const el = gl.domElement.parentElement ?? gl.domElement;
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('ma-spin', onSpin);
    return () => {
      c?.removeEventListener('start', cancel);
      el.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('ma-spin', onSpin);
    };
  }, [camera, gl, flyToRef]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    if (spin.current) orbit(spin.current * dt * 0.9);
    if (Math.abs(swipe.current) > 0.0005) {
      const step = swipe.current * Math.min(1, dt * 12);
      swipe.current -= step;
      orbit(step);
    }
    if (goal.current) {
      const k = 1 - Math.pow(0.02, dt);
      c.target.lerp(goal.current.target, k);
      camera.position.lerp(goal.current.pos, k);
      if (camera.position.distanceTo(goal.current.pos) < 0.5) goal.current = null;
    }
    // Keep the view over the city.
    const tx = THREE.MathUtils.clamp(c.target.x, WORLD.minX + 300, WORLD.maxX - 250);
    const tz = THREE.MathUtils.clamp(c.target.z, WORLD.minZ + 250, WORLD.maxZ - 150);
    if (tx !== c.target.x || tz !== c.target.z) {
      camera.position.x += tx - c.target.x;
      camera.position.z += tz - c.target.z;
      c.target.set(tx, c.target.y, tz);
    }
    if (camera.position.y < 10) camera.position.y = 10;
    c.update();
  });

  return (
    <MapControls
      ref={controls}
      makeDefault
      target={START_TARGET}
      enableDamping
      dampingFactor={0.08}
      minDistance={35}
      maxDistance={1500}
      maxPolarAngle={1.35}
      minPolarAngle={0.12}
      screenSpacePanning={false}
      zoomSpeed={1}
      panSpeed={1.4}
    />
  );
}
