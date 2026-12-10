import { useState } from 'react';
import { FileSearch } from 'lucide-react';

interface EvidenceImageProps {
  src: string | null | undefined;
  alt: string;
  label?: string;
  className?: string;
}

export function EvidenceImage({ src, alt, label, className = '' }: EvidenceImageProps) {
  const [failed, setFailed] = useState(false);

  if (!src || failed) {
    return (
      <div
        className={`flex flex-col items-center justify-center bg-[#141A29] text-slate-400 select-none ${className}`}
        role="img"
        aria-label={alt}
      >
        <FileSearch className="w-6 h-6 text-[#35D6F2]/70 mb-1.5" aria-hidden="true" />
        <span className="text-[11px] font-mono tracking-wider text-slate-400 px-3 text-center truncate max-w-full">
          {label || 'NO PHOTO ATTACHED'}
        </span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={alt}
      loading="lazy"
      decoding="async"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`object-cover ${className}`}
    />
  );
}
