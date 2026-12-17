import React, { useRef, useState } from 'react';

interface LobbyTouchControlsProps {
  /** Normalized movement vector: x (-1 left .. +1 right), y (-1 back .. +1 forward) */
  onMove: (x: number, y: number) => void;
  /** Pointer delta in CSS pixels for camera orbit on right side */
  onCameraDrag: (dx: number, dy: number) => void;
  disabled?: boolean;
}

const JOYSTICK_RADIUS = 44;
const DEADZONE = 0.1;

/**
 * Multi-touch lobby controls:
 * - Bottom-left virtual touch joystick for avatar walking
 * - Right-side touch/mouse drag surface for smooth camera rotation
 * Note: intentionally avoids backdrop-filter over WebGL for Android GPU stability.
 */
export const LobbyTouchControls: React.FC<LobbyTouchControlsProps> = ({
  onMove,
  onCameraDrag,
  disabled = false,
}) => {
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const joyPointerIdRef = useRef<number | null>(null);
  const camPointerIdRef = useRef<number | null>(null);
  const camLastPosRef = useRef<{ x: number; y: number }>({ x: 0, y: 0 });

  const [knobOffset, setKnobOffset] = useState<{ x: number; y: number }>({ x: 0, y: 0 });
  const [joyActive, setJoyActive] = useState(false);

  const updateJoystickFromClient = (clientX: number, clientY: number) => {
    const base = joyBaseRef.current;
    if (!base) return;
    const rect = base.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const dist = Math.hypot(dx, dy);

    if (dist > JOYSTICK_RADIUS) {
      dx = (dx / dist) * JOYSTICK_RADIUS;
      dy = (dy / dist) * JOYSTICK_RADIUS;
    }

    setKnobOffset({ x: dx, y: dy });

    const normX = dx / JOYSTICK_RADIUS;
    // Invert screen Y so pushing thumb UP sends positive forward (+1)
    const normY = -dy / JOYSTICK_RADIUS;
    const mag = Math.hypot(normX, normY);
    if (mag < DEADZONE) {
      onMove(0, 0);
    } else {
      onMove(normX, normY);
    }
  };

  const resetJoystick = () => {
    joyPointerIdRef.current = null;
    setJoyActive(false);
    setKnobOffset({ x: 0, y: 0 });
    onMove(0, 0);
  };

  if (disabled) return null;

  return (
    <>
      {/* Right-side Camera Drag Surface (full height right half behind HUD buttons) */}
      <div
        aria-label="Drag to rotate lobby camera"
        className="absolute top-0 right-0 bottom-0 w-1/2 z-10 touch-none select-none cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          if (camPointerIdRef.current !== null) return;
          camPointerIdRef.current = e.pointerId;
          camLastPosRef.current = { x: e.clientX, y: e.clientY };
          e.currentTarget.setPointerCapture(e.pointerId);
        }}
        onPointerMove={(e) => {
          if (camPointerIdRef.current !== e.pointerId) return;
          const dx = e.clientX - camLastPosRef.current.x;
          const dy = e.clientY - camLastPosRef.current.y;
          camLastPosRef.current = { x: e.clientX, y: e.clientY };
          onCameraDrag(dx, dy);
        }}
        onPointerUp={(e) => {
          if (camPointerIdRef.current !== e.pointerId) return;
          camPointerIdRef.current = null;
        }}
        onPointerCancel={(e) => {
          if (camPointerIdRef.current !== e.pointerId) return;
          camPointerIdRef.current = null;
        }}
      />

      {/* Bottom-Left Touch Joystick (positioned cleanly above the bottom HUD dock) */}
      <div className="absolute left-3.5 bottom-[92px] z-20 select-none">
        <div
          ref={joyBaseRef}
          role="application"
          aria-label="Move avatar joystick"
          className={`relative w-[108px] h-[108px] rounded-full touch-none flex items-center justify-center border-2 transition-colors ${
            joyActive
              ? 'bg-[#0B1220]/70 border-[#F5C542]/80'
              : 'bg-[#0B1220]/50 border-white/25'
          }`}
          onPointerDown={(e) => {
            if (joyPointerIdRef.current !== null) return;
            joyPointerIdRef.current = e.pointerId;
            setJoyActive(true);
            e.currentTarget.setPointerCapture(e.pointerId);
            updateJoystickFromClient(e.clientX, e.clientY);
          }}
          onPointerMove={(e) => {
            if (joyPointerIdRef.current !== e.pointerId) return;
            updateJoystickFromClient(e.clientX, e.clientY);
          }}
          onPointerUp={(e) => {
            if (joyPointerIdRef.current !== e.pointerId) return;
            resetJoystick();
          }}
          onPointerCancel={(e) => {
            if (joyPointerIdRef.current !== e.pointerId) return;
            resetJoystick();
          }}
        >
          {/* Subtle inner directional guide ring */}
          <div className="w-11 h-11 rounded-full border border-white/15 pointer-events-none" />
          {/* Draggable thumbstick puck */}
          <div
            className="absolute w-11 h-11 rounded-full bg-gradient-to-br from-[#F8FAFC] to-[#CBD5E1] border-2 border-[#0F172A]/40 shadow-md pointer-events-none"
            style={{
              transform: `translate3d(${knobOffset.x}px, ${knobOffset.y}px, 0)`,
            }}
          />
        </div>
      </div>
    </>
  );
};
