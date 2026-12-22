import { useRef, useState } from 'react';
import { useFrame, type ThreeEvent } from '@react-three/fiber';
import { Html } from '@react-three/drei';
import * as THREE from 'three';
import { BUILDINGS, type BuildingId } from '@ma/shared';
import { LANDMARK_MODELS } from './landmarks';

export interface Bubble {
  text: string;
  onTap: () => void;
}

/** Positions a landmark model and gives it a label, hover feedback and a speech bubble. */
export function Landmark({
  id, position, rotation, built, bubble, onTap, scale = 1,
}: {
  id: BuildingId;
  position: [number, number, number];
  rotation: number;
  built: boolean;
  scale?: number;
  bubble?: Bubble;
  onTap: (id: BuildingId) => void;
}) {
  const { C, labelY } = LANDMARK_MODELS[id];
  const info = BUILDINGS[id];
  const [hover, setHover] = useState(false);
  const group = useRef<THREE.Group>(null);
  const down = useRef<{ x: number; y: number } | null>(null);

  useFrame((_, dt) => {
    if (!group.current) return;
    const target = (hover ? 1.03 : 1) * scale;
    const s = THREE.MathUtils.lerp(group.current.scale.y, target, Math.min(1, dt * 10));
    group.current.scale.setScalar(s);
  });

  const over = (e: ThreeEvent<PointerEvent>) => {
    e.stopPropagation();
    setHover(true);
    document.body.style.cursor = 'pointer';
  };
  const out = () => {
    setHover(false);
    document.body.style.cursor = '';
  };
  // Only treat it as a tap if the pointer didn't drag the camera.
  const pDown = (e: ThreeEvent<PointerEvent>) => {
    down.current = { x: e.nativeEvent.clientX, y: e.nativeEvent.clientY };
  };
  const pUp = (e: ThreeEvent<PointerEvent>) => {
    const d = down.current;
    down.current = null;
    if (!d) return;
    if (Math.hypot(e.nativeEvent.clientX - d.x, e.nativeEvent.clientY - d.y) > 6) return;
    e.stopPropagation();
    onTap(id);
  };

  return (
    <group position={position} rotation={[0, rotation, 0]}>
      <group ref={group} scale={scale} onPointerOver={over} onPointerOut={out} onPointerDown={pDown} onPointerUp={pUp}>
        <C />
      </group>
      {/* The name only shows while hovering, so labels never cover the panel. */}
      {hover && (
        <Html position={[0, labelY * scale + 4, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: 'none' }}>
          <div className={`label3d ${built ? '' : 'is-soon'} district-${info.district}`}>
            <span className="label3d-emoji">{info.emoji}</span> {info.name}
            {!built && <em>soon</em>}
          </div>
        </Html>
      )}
      {bubble && (
        <Html position={[0, labelY * scale + 16, 0]} center zIndexRange={[30, 0]} distanceFactor={420}>
          <button className="bubble3d" onClick={bubble.onTap}>
            {bubble.text}
          </button>
        </Html>
      )}
    </group>
  );
}
