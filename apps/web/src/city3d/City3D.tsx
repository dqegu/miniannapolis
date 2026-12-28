import { memo, Suspense, useEffect, useRef } from 'react';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { Environment, Lightformer, MapControls, Sparkles } from '@react-three/drei';
import { Bloom, BrightnessContrast, ChromaticAberration, EffectComposer, HueSaturation, ToneMapping, Vignette } from '@react-three/postprocessing';
import { BlendFunction, ToneMappingMode } from 'postprocessing';
import * as THREE from 'three';
import type { MapControls as MapControlsImpl } from 'three-stdlib';
import { BUILDINGS, BUILT, CURRENT_PHASE, type BuildingId } from '@ma/shared';
import { Clouds, DayNight, Mountains } from './Backdrop';
import { Buildings, Forest, Houses, Palms } from './Fill';
import { BannerPlane, Traffic, Walkers } from './Life';
import { Cast, castActors, type Actor } from './Cast';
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

/**
 * Pink and cyan studio lights: what the chrome and glass reflect. Memoised so it
 * renders once: re-rendering it re-captures the environment (a black flash) and
 * resets the environment intensity to daytime.
 */
const StudioLights = memo(function StudioLights() {
  return (
      <Environment resolution={256} frames={1}>
          <Lightformer form="rect" intensity={2.4} color="#9fe8ff" position={[0, 60, -120]} scale={[400, 120, 1]} />
          <Lightformer form="rect" intensity={1.6} color="#ffffff" position={[0, 200, 0]} rotation-x={Math.PI / 2} scale={[300, 300, 1]} />
          <Lightformer form="rect" intensity={2} color="#ff9ad5" position={[150, 40, 100]} rotation-y={-Math.PI / 2} scale={[200, 60, 1]} />
          <Lightformer form="rect" intensity={1.4} color="#c3a6ff" position={[-150, 30, 0]} rotation-y={Math.PI / 2} scale={[200, 60, 1]} />
          <Lightformer form="ring" intensity={3} color="#ff4fa3" position={[0, 20, 160]} scale={60} />
        </Environment>
  );
});

export const City3D = memo(function City3D({ onBuildingTap, hourOverride, banner, onBannerDone, bubbles, lite }: City3DProps) {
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
        <StudioLights />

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
            built={BUILDINGS[p.id].phase <= VISUALLY_BUILT_PHASE || BUILT.includes(p.id)}
            bubble={bubbles[p.id]}
            onTap={(id) => {
              flyTo.current?.(new THREE.Vector3(p.x, p.y + 12, p.z));
              onBuildingTap(id);
            }}
          />
        ))}
        <Traffic count={lite ? 40 : 80} />
        <Walkers count={lite ? 40 : 80} />
        <Cast />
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
});

const START_TARGET = new THREE.Vector3(...vecParam('look', [-230, 0, -110]));

/** Hold-to-spin from the HUD buttons: dispatch `ma-spin` with detail -1, 0 or 1. */
export const spinCity = (dir: -1 | 0 | 1) => window.dispatchEvent(new CustomEvent('ma-spin', { detail: dir }));
/** Hold-to-tilt: -1 towards a top-down view, 1 towards street level, 0 stop. */
export const tiltCity = (dir: -1 | 0 | 1) => window.dispatchEvent(new CustomEvent('ma-tilt', { detail: dir }));

/** The idle tour: after this long without input, the camera visits the cast. `?idle=<seconds>` overrides. */
const IDLE_MS = (Number(new URLSearchParams(location.search).get('idle')) || 60) * 1000;
const DWELL_S = 11;
/** Tour captions: listen for `ma-tour` (detail: the actor, or null when the tour stops). */
const announce = (a: Actor | null) => window.dispatchEvent(new CustomEvent('ma-tour', { detail: a }));

/** Fly the camera to someone in the cast (by actor key). */
export const visitActor = (key: string) => window.dispatchEvent(new CustomEvent('ma-visit', { detail: key }));

/** Tilt range: straight down (map view) to just above street level. */
const MIN_POLAR = 0.001;
const MAX_POLAR = 1.48;

const UP = new THREE.Vector3(0, 1, 0);

function CameraRig({ flyToRef }: { flyToRef: React.MutableRefObject<((p: THREE.Vector3) => void) | null> }) {
  const controls = useRef<MapControlsImpl>(null);
  const { camera, gl } = useThree();
  const goal = useRef<{ target: THREE.Vector3; pos: THREE.Vector3 } | null>(null);
  const spin = useRef(0); // -1 left, 0 still, 1 right (buttons / keys)
  const swipe = useRef(0); // pending rotation from trackpad swipes, radians
  const tilt = useRef(0); // -1 towards top-down, 0 still, 1 towards street level
  const lastInput = useRef(performance.now());
  const tour = useRef<{ i: number; since: number } | null>(null);
  const tourNext = useRef(Math.floor(Math.random() * 10));

  const orbit = (angle: number) => {
    const c = controls.current;
    if (!c) return;
    const offset = camera.position.clone().sub(c.target).applyAxisAngle(UP, angle);
    camera.position.copy(c.target).add(offset);
    goal.current = null;
  };

  const pitch = (angle: number) => {
    const c = controls.current;
    if (!c) return;
    const s = new THREE.Spherical().setFromVector3(camera.position.clone().sub(c.target));
    s.phi = THREE.MathUtils.clamp(s.phi + angle, MIN_POLAR, MAX_POLAR);
    camera.position.copy(c.target).add(new THREE.Vector3().setFromSpherical(s));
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
    // W / S (or up / down arrows) tilt between a top-down map and street level.
    const tiltDir = (e: KeyboardEvent) =>
      e.key === 'w' || e.key === 'W' || e.key === 'ArrowUp' ? -1 : e.key === 's' || e.key === 'S' || e.key === 'ArrowDown' ? 1 : 0;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.target as HTMLElement)?.closest?.('input, textarea, .panel-backdrop')) return;
      const d = keyDir(e);
      if (d) spin.current = d;
      const t = tiltDir(e);
      if (t) {
        e.preventDefault();
        tilt.current = t;
      }
    };
    const onKeyUp = (e: KeyboardEvent) => {
      if (keyDir(e) === spin.current) spin.current = 0;
      if (tiltDir(e) === tilt.current) tilt.current = 0;
    };
    const onSpin = (e: Event) => (spin.current = (e as CustomEvent<number>).detail);
    // `ma-visit` (detail: actor key) flies in close to someone in the cast.
    const onVisit = (e: Event) => {
      const a = castActors().find((x) => x.key === (e as CustomEvent<string>).detail);
      if (!a) return;
      const ang = a.facing + 0.35;
      goal.current = {
        target: new THREE.Vector3(a.x, a.y + 2.8, a.z),
        pos: new THREE.Vector3(a.x + Math.sin(ang) * (a.cam?.dist ?? 16), a.y + (a.cam?.height ?? 8), a.z + Math.cos(ang) * (a.cam?.dist ?? 16)),
      };
    };
    window.addEventListener('ma-visit', onVisit);
    const onTilt = (e: Event) => (tilt.current = (e as CustomEvent<number>).detail);
    const el = gl.domElement.parentElement ?? gl.domElement;
    // Any input at all wakes the city up and ends the tour.
    const wake = (e: Event) => {
      if ((e.target as Element | null)?.closest?.('.tour-caption')) return; // tapping the caption visits, handled there
      lastInput.current = performance.now();
      if (tour.current) {
        tour.current = null;
        announce(null);
      }
    };
    const wakeEvents = ['pointerdown', 'wheel', 'keydown', 'touchstart'] as const;
    for (const ev of wakeEvents) window.addEventListener(ev, wake, { capture: true, passive: true });
    el.addEventListener('wheel', onWheel, { capture: true, passive: false });
    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('ma-spin', onSpin);
    window.addEventListener('ma-tilt', onTilt);
    return () => {
      c?.removeEventListener('start', cancel);
      el.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('ma-spin', onSpin);
      window.removeEventListener('ma-tilt', onTilt);
      window.removeEventListener('ma-visit', onVisit);
      for (const ev of wakeEvents) window.removeEventListener(ev, wake, { capture: true });
    };
  }, [camera, gl, flyToRef]);

  useFrame((_, dt) => {
    const c = controls.current;
    if (!c) return;
    if (spin.current) orbit(spin.current * dt * 0.9);
    if (tilt.current) pitch(tilt.current * dt * 0.7);
    if (Math.abs(swipe.current) > 0.0005) {
      const step = swipe.current * Math.min(1, dt * 12);
      swipe.current -= step;
      orbit(step);
    }
    // Idle tour: glide from one mini Anna (or friend) to the next.
    const now = performance.now();
    const cast = castActors();
    if (!tour.current && cast.length && now - lastInput.current > IDLE_MS && !document.querySelector('.panel-backdrop')) {
      tour.current = { i: tourNext.current % cast.length, since: now };
      goal.current = null;
      announce(cast[tour.current.i]);
    }
    if (tour.current && document.querySelector('.panel-backdrop')) {
      tour.current = null;
      lastInput.current = now;
      announce(null);
    }
    if (tour.current && cast.length) {
      let el = (now - tour.current.since) / 1000;
      if (el > DWELL_S) {
        tour.current = { i: (tour.current.i + 1) % cast.length, since: now };
        tourNext.current = tour.current.i + 1;
        el = 0;
        announce(cast[tour.current.i]);
      }
      const a = cast[tour.current.i % cast.length];
      const ang = a.facing + 0.35 + Math.sin(el * 0.28) * 0.45;
      const tgt = new THREE.Vector3(a.x, a.y + 2.8, a.z);
      const dist = a.cam?.dist ?? 15;
      const pos = new THREE.Vector3(a.x + Math.sin(ang) * dist, a.y + (a.cam?.height ?? 7), a.z + Math.cos(ang) * dist);
      // Fly high between stops so the camera never cuts through buildings.
      pos.y += Math.min(220, c.target.distanceTo(tgt) * 0.7);
      const k = 1 - Math.pow(0.3, dt);
      c.target.lerp(tgt, k);
      camera.position.lerp(pos, k);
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
      minDistance={12}
      maxDistance={1500}
      maxPolarAngle={MAX_POLAR}
      minPolarAngle={MIN_POLAR}
      screenSpacePanning={false}
      zoomSpeed={1}
      panSpeed={1.4}
    />
  );
}
