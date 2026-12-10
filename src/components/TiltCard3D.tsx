import { useRef, useState, type ReactNode } from 'react';
import { computeTiltCardTransform } from '../utils/scene3dMath.ts';

interface TiltCard3DProps {
  children: ReactNode;
  className?: string;
  maxTilt?: number;
  glowColor?: string;
  onClick?: () => void;
  asButton?: boolean;
}

export function TiltCard3D({
  children,
  className = '',
  maxTilt = 5,
  glowColor = 'rgba(53, 214, 242, 0.14)',
  onClick,
  asButton = false,
}: TiltCard3DProps) {
  const cardRef = useRef<HTMLDivElement | null>(null);
  const [transform, setTransform] = useState({
    rotateX: 0,
    rotateY: 0,
    glareX: 50,
    glareY: 50,
    active: false,
  });

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const el = cardRef.current;
    if (!el) return;
    const reduced =
      typeof window !== 'undefined' &&
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const rect = el.getBoundingClientRect();
    const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    const next = computeTiltCardTransform(relX, relY, maxTilt, reduced);
    setTransform({ ...next, active: true });
  };

  const handlePointerLeave = () => {
    setTransform({ rotateX: 0, rotateY: 0, glareX: 50, glareY: 50, active: false });
  };

  const cardStyle: React.CSSProperties = {
    transform: transform.active
      ? `perspective(960px) rotateX(${transform.rotateX}deg) rotateY(${transform.rotateY}deg) translateZ(0)`
      : 'perspective(960px) rotateX(0deg) rotateY(0deg) translateZ(0)',
    transition: transform.active
      ? 'transform 90ms cubic-bezier(0.16, 1, 0.3, 1), border-color 180ms ease'
      : 'transform 280ms cubic-bezier(0.16, 1, 0.3, 1), border-color 220ms ease',
    willChange: 'transform',
  };

  const specularOverlay = (
    <div
      aria-hidden="true"
      className="pointer-events-none absolute inset-0 rounded-[inherit] transition-opacity duration-200"
      style={{
        opacity: transform.active ? 1 : 0,
        background: `radial-gradient(380px circle at ${transform.glareX}% ${transform.glareY}%, ${glowColor}, transparent 68%)`,
      }}
    />
  );

  if (asButton) {
    return (
      <div
        ref={cardRef}
        onPointerMove={handlePointerMove}
        onPointerLeave={handlePointerLeave}
        style={cardStyle}
        className={`relative ${className}`}
      >
        {specularOverlay}
        <button
          type="button"
          onClick={onClick}
          className="relative z-10 w-full h-full text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#35D6F2]/70 rounded-[inherit]"
        >
          {children}
        </button>
      </div>
    );
  }

  return (
    <div
      ref={cardRef}
      onPointerMove={handlePointerMove}
      onPointerLeave={handlePointerLeave}
      onClick={onClick}
      style={cardStyle}
      className={`relative ${className}`}
    >
      {specularOverlay}
      <div className="relative z-10 h-full">{children}</div>
    </div>
  );
}
