interface OrionCoreProps {
  size?: 'sm' | 'md' | 'lg';
  active?: boolean;
}

export function OrionCore({ size = 'md', active = false }: OrionCoreProps) {
  const dim = size === 'sm' ? 40 : size === 'lg' ? 116 : 64;
  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: dim, height: dim }}
      aria-hidden="true"
    >
      <svg viewBox="0 0 120 120" className="w-full h-full overflow-visible">
        <defs>
          <radialGradient id="orionCoreGlow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#35D6F2" stopOpacity="0.95" />
            <stop offset="55%" stopColor="#8B6CFF" stopOpacity="0.45" />
            <stop offset="100%" stopColor="#090B12" stopOpacity="0" />
          </radialGradient>
        </defs>

        <circle
          cx="60"
          cy="60"
          r="54"
          fill="none"
          stroke="rgba(53, 214, 242, 0.25)"
          strokeWidth="1"
          strokeDasharray="6 6"
          className="origin-center animate-cz-spin"
        />
        <circle
          cx="60"
          cy="60"
          r="43"
          fill="none"
          stroke={active ? 'rgba(139, 108, 255, 0.72)' : 'rgba(139, 108, 255, 0.38)'}
          strokeWidth="1.5"
          strokeDasharray="24 14 8 14"
          className="origin-center animate-cz-spin-reverse"
        />
        <circle
          cx="60"
          cy="60"
          r="30"
          fill="none"
          stroke="rgba(244, 245, 247, 0.2)"
          strokeWidth="1"
        />
        <circle cx="60" cy="60" r={active ? 26 : 22} fill="url(#orionCoreGlow)" />
        <circle
          cx="60"
          cy="60"
          r="10"
          fill="#090B12"
          stroke="#35D6F2"
          strokeWidth={active ? '2.5' : '1.75'}
        />
        <circle cx="60" cy="60" r="3.5" fill={active ? '#FFB547' : '#35D6F2'} />
      </svg>
    </div>
  );
}
