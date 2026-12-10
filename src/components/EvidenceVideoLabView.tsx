import { useCallback, useEffect, useRef, useState, type ChangeEvent } from 'react';
import {
  Download,
  Film,
  ImagePlus,
  Play,
  Square,
  Sparkles,
  CheckCircle2,
  Info,
} from 'lucide-react';
import type { CaseRecordDTO } from '../types/caseZero.ts';
import {
  VIDEO_MOTION_PRESETS,
  computeCameraFrameTransform,
  getAspectRatioDimensions,
  type VideoAspectRatio,
  type VideoMotionPresetId,
} from '../utils/videoMotionMath.ts';

interface EvidenceVideoLabViewProps {
  cases: CaseRecordDTO[];
}

const DEFAULT_EVIDENCE_GALLERY = [
  {
    label: 'Brushed Steel Watch (CZ-2026-0001)',
    url: '/src/assets/images/evidence_silver_watch_1796892381738.jpg',
    caption: 'CASE ZERO · CZ-2026-0001 · WATCH EVIDENCE',
  },
  {
    label: '35mm Prime Camera Lens (CZ-2026-0004)',
    url: '/src/assets/images/evidence_camera_lens_1796892385087.jpg',
    caption: 'CASE ZERO · CZ-2026-0004 · OPTICAL LENS',
  },
  {
    label: 'Leather Field Notebook',
    url: '/src/assets/images/evidence_leather_notebook_1796892384341.jpg',
    caption: 'CASE ZERO · ARCHIVE DOSSIER · NOTEBOOK',
  },
  {
    label: 'Titanium Flask',
    url: '/src/assets/images/evidence_titanium_bottle_1796892383001.jpg',
    caption: 'CASE ZERO · EVIDENCE EXHIBIT · TITANIUM',
  },
];

export function EvidenceVideoLabView({ cases }: EvidenceVideoLabViewProps) {
  const [sourceUrl, setSourceUrl] = useState<string>(DEFAULT_EVIDENCE_GALLERY[0].url);
  const [sourceLabel, setSourceLabel] = useState<string>(DEFAULT_EVIDENCE_GALLERY[0].label);
  const [aspectRatio, setAspectRatio] = useState<VideoAspectRatio>('16:9');
  const [motionPreset, setMotionPreset] = useState<VideoMotionPresetId>('push-in');
  const [durationSec, setDurationSec] = useState<number>(5);
  const [overlayText, setOverlayText] = useState<string>('CASE ZERO · FORENSIC EVIDENCE REEL');
  const [showScanOverlay, setShowScanOverlay] = useState<boolean>(true);

  const [previewPlaying, setPreviewPlaying] = useState<boolean>(true);
  const [recording, setRecording] = useState<boolean>(false);
  const [renderProgress, setRenderProgress] = useState<number>(0);
  const [exportedVideoUrl, setExportedVideoUrl] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const loadedImageRef = useRef<HTMLImageElement | null>(null);
  const uploadedObjectUrlRef = useRef<string | null>(null);
  const exportedUrlRef = useRef<string | null>(null);
  const recorderRef = useRef<MediaRecorder | null>(null);

  // Clean up object URLs on unmount
  useEffect(() => {
    return () => {
      if (uploadedObjectUrlRef.current) URL.revokeObjectURL(uploadedObjectUrlRef.current);
      if (exportedUrlRef.current) URL.revokeObjectURL(exportedUrlRef.current);
      if (recorderRef.current && recorderRef.current.state !== 'inactive') {
        recorderRef.current.stop();
      }
    };
  }, []);

  // Load active image cleanly whenever sourceUrl changes
  const [imageReadyTick, setImageReadyTick] = useState(0);
  useEffect(() => {
    setErrorMessage(null);
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      loadedImageRef.current = img;
      setImageReadyTick((n) => n + 1);
    };
    img.onerror = () => {
      setErrorMessage('Could not load the selected photograph. Try uploading a PNG or JPG image.');
    };
    img.src = sourceUrl;
  }, [sourceUrl]);

  const drawFrameAtProgress = useCallback(
    (progress: number) => {
      const canvas = canvasRef.current;
      const img = loadedImageRef.current;
      if (!canvas || !img) return;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const { width, height } = getAspectRatioDimensions(aspectRatio);
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }

      const transform = computeCameraFrameTransform({
        sourceWidth: img.naturalWidth || img.width || 1280,
        sourceHeight: img.naturalHeight || img.height || 720,
        canvasWidth: width,
        canvasHeight: height,
        progress,
        preset: motionPreset,
      });

      ctx.save();
      ctx.fillStyle = '#050811';
      ctx.fillRect(0, 0, width, height);

      ctx.translate(width / 2 + transform.offsetX, height / 2 + transform.offsetY);
      if (transform.rotationRad !== 0) {
        ctx.rotate(transform.rotationRad);
      }
      ctx.drawImage(
        img,
        -transform.drawWidth / 2,
        -transform.drawHeight / 2,
        transform.drawWidth,
        transform.drawHeight,
      );
      ctx.restore();

      // Cinematic vignette for depth
      const vignette = ctx.createRadialGradient(
        width * 0.5,
        height * 0.5,
        Math.min(width, height) * 0.28,
        width * 0.5,
        height * 0.5,
        Math.max(width, height) * 0.72,
      );
      vignette.addColorStop(0, 'rgba(6, 9, 17, 0)');
      vignette.addColorStop(1, 'rgba(4, 7, 14, 0.58)');
      ctx.fillStyle = vignette;
      ctx.fillRect(0, 0, width, height);

      // Subtle cyan forensic sweep beam
      if (showScanOverlay) {
        const beamX = transform.scanBeamX * width;
        const beamGrad = ctx.createLinearGradient(beamX - 70, 0, beamX + 70, 0);
        beamGrad.addColorStop(0, 'rgba(53, 214, 242, 0)');
        beamGrad.addColorStop(0.5, 'rgba(53, 214, 242, 0.14)');
        beamGrad.addColorStop(1, 'rgba(53, 214, 242, 0)');
        ctx.fillStyle = beamGrad;
        ctx.fillRect(0, 0, width, height);

        // Corner calibration ticks
        ctx.strokeStyle = 'rgba(53, 214, 242, 0.45)';
        ctx.lineWidth = 2;
        const pad = 28;
        const len = 24;
        // Top-left
        ctx.beginPath();
        ctx.moveTo(pad, pad + len);
        ctx.lineTo(pad, pad);
        ctx.lineTo(pad + len, pad);
        // Bottom-right
        ctx.moveTo(width - pad, height - pad - len);
        ctx.lineTo(width - pad, height - pad);
        ctx.lineTo(width - pad - len, height - pad);
        ctx.stroke();
      }

      // Lower-third subtle telemetry caption
      if (overlayText.trim()) {
        const barH = aspectRatio === '9:16' ? 88 : 68;
        const barGrad = ctx.createLinearGradient(0, height - barH * 1.4, 0, height);
        barGrad.addColorStop(0, 'rgba(5, 8, 17, 0)');
        barGrad.addColorStop(1, 'rgba(5, 8, 17, 0.82)');
        ctx.fillStyle = barGrad;
        ctx.fillRect(0, height - barH * 1.4, width, barH * 1.4);

        ctx.fillStyle = '#35D6F2';
        ctx.font = '600 15px ui-monospace, monospace';
        ctx.fillText(overlayText.trim().slice(0, 64), 32, height - 30);

        ctx.fillStyle = 'rgba(226, 232, 240, 0.72)';
        ctx.font = '500 13px ui-monospace, monospace';
        const timeSec = (progress * durationSec).toFixed(1);
        const aspectTag = `${aspectRatio} · ${timeSec}s / ${durationSec}.0s`;
        const metrics = ctx.measureText(aspectTag);
        ctx.fillText(aspectTag, width - metrics.width - 32, height - 30);
      }
    },
    [aspectRatio, durationSec, motionPreset, overlayText, showScanOverlay],
  );

  // Continuous preview loop when not actively recording
  useEffect(() => {
    if (recording) return;
    let rafId = 0;
    const startMs = performance.now();

    const tick = (now: number) => {
      const elapsedSec = (now - startMs) / 1000;
      const p = previewPlaying ? (elapsedSec % durationSec) / durationSec : 0.35;
      drawFrameAtProgress(p);
      if (previewPlaying) {
        rafId = requestAnimationFrame(tick);
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [drawFrameAtProgress, durationSec, previewPlaying, recording, imageReadyTick]);

  const handleFileUpload = (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!file.type.startsWith('image/')) {
      setErrorMessage('Please upload a PNG, JPG, or WebP photograph.');
      return;
    }
    if (uploadedObjectUrlRef.current) {
      URL.revokeObjectURL(uploadedObjectUrlRef.current);
    }
    const objUrl = URL.createObjectURL(file);
    uploadedObjectUrlRef.current = objUrl;
    setSourceUrl(objUrl);
    setSourceLabel(file.name);
    setOverlayText(`CASE ZERO · ${file.name.replace(/\.[^.]+$/, '').toUpperCase()}`);
  };

  const handleRenderVideo = () => {
    const canvas = canvasRef.current;
    if (!canvas || !loadedImageRef.current) {
      setErrorMessage('Wait for the photograph to load before rendering.');
      return;
    }
    if (typeof MediaRecorder === 'undefined' || typeof canvas.captureStream !== 'function') {
      setErrorMessage('Video export via MediaRecorder is not supported in this browser.');
      return;
    }

    setErrorMessage(null);
    setRecording(true);
    setRenderProgress(0);

    try {
      const stream = canvas.captureStream(30);
      const preferredMime = MediaRecorder.isTypeSupported('video/webm;codecs=vp9')
        ? 'video/webm;codecs=vp9'
        : MediaRecorder.isTypeSupported('video/webm;codecs=vp8')
          ? 'video/webm;codecs=vp8'
          : 'video/webm';

      const recorder = new MediaRecorder(stream, {
        mimeType: preferredMime,
        videoBitsPerSecond: 4_500_000,
      });
      recorderRef.current = recorder;

      const chunks: BlobPart[] = [];
      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorder.onstop = () => {
        const blob = new Blob(chunks, { type: preferredMime });
        if (exportedUrlRef.current) {
          URL.revokeObjectURL(exportedUrlRef.current);
        }
        const url = URL.createObjectURL(blob);
        exportedUrlRef.current = url;
        setExportedVideoUrl(url);
        setRecording(false);
        setRenderProgress(100);
        stream.getTracks().forEach((t) => t.stop());
      };

      recorder.start();
      const totalMs = durationSec * 1000;
      const started = performance.now();

      const step = (now: number) => {
        const elapsed = now - started;
        const p = Math.min(1, elapsed / totalMs);
        drawFrameAtProgress(p);
        setRenderProgress(Math.round(p * 100));

        if (elapsed < totalMs && recorder.state === 'recording') {
          requestAnimationFrame(step);
        } else if (recorder.state === 'recording') {
          recorder.stop();
        }
      };

      requestAnimationFrame(step);
    } catch (err) {
      setRecording(false);
      setErrorMessage(
        err instanceof Error ? err.message : 'Unable to initialize video recorder.',
      );
    }
  };

  const dossierPhotos = cases
    .filter((c) => Boolean(c.photoUrl))
    .slice(0, 6)
    .map((c) => ({
      label: `${c.itemName} (${c.caseCode})`,
      url: c.photoUrl!,
      caption: `CASE ZERO · ${c.caseCode} · ${c.itemName.toUpperCase()}`,
    }));

  const galleryItems = dossierPhotos.length > 0 ? dossierPhotos : DEFAULT_EVIDENCE_GALLERY;

  return (
    <section className="max-w-6xl space-y-6" aria-label="Evidence Image-to-Video Studio">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <p className="text-xs font-mono text-[#35D6F2] tracking-wider">
            MOTION EVIDENCE LAB · 16:9 LANDSCAPE &amp; 9:16 PORTRAIT
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-[#F4F5F7] mt-1">
            Animate Evidence Into Video
          </h1>
          <p className="text-sm text-slate-400 mt-1 max-w-2xl">
            Upload any photograph or select an open dossier exhibit, choose landscape (16:9) or portrait (9:16) framing, and export a smooth cinematic evidence reel.
          </p>
        </div>
      </div>

      {/* Transparent Local Animator Note */}
      <div className="bg-[#0B1424] border border-white/10 rounded-lg px-4 py-3 flex items-start gap-3 text-xs text-slate-300">
        <Info className="w-4 h-4 text-[#35D6F2] shrink-0 mt-0.5" />
        <p>
          Running in local browser cinema-motion mode (HD WebM export). Cloud AI video synthesis requires a paid Gemini API key, which was skipped during setup.
        </p>
      </div>

      {errorMessage && (
        <div className="bg-[#FF5263]/12 border border-[#FF5263]/35 rounded-lg p-3.5 text-xs text-[#FFB3BB]">
          {errorMessage}
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* Left Controls Column */}
        <div className="lg:col-span-5 cz-surface rounded-xl p-5 space-y-5">
          {/* 1. Photo Upload & Dossier Picker */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider">
                1. Source Photograph
              </span>
              <span className="text-[11px] text-slate-400 truncate max-w-[180px]">
                {sourceLabel}
              </span>
            </div>

            <label className="flex items-center justify-center gap-2 px-4 py-3 rounded-lg border border-dashed border-[#35D6F2]/40 bg-[#0A1424] hover:bg-[#0F1E36] text-xs font-medium text-[#35D6F2] transition-colors cursor-pointer">
              <ImagePlus className="w-4 h-4" />
              <span>Upload Photo from Device</span>
              <input
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={handleFileUpload}
                className="hidden"
              />
            </label>

            <div className="grid grid-cols-2 gap-2 pt-1">
              {galleryItems.slice(0, 4).map((item) => {
                const active = sourceUrl === item.url;
                return (
                  <button
                    key={item.url}
                    type="button"
                    onClick={() => {
                      setSourceUrl(item.url);
                      setSourceLabel(item.label);
                      setOverlayText(item.caption);
                    }}
                    className={`flex items-center gap-2 p-1.5 rounded-md border text-left transition-colors cursor-pointer ${
                      active
                        ? 'border-[#35D6F2]/60 bg-[#122645] text-white'
                        : 'border-white/10 bg-white/[0.02] text-slate-400 hover:border-white/25'
                    }`}
                  >
                    <img
                      src={item.url}
                      alt={item.label}
                      className="w-9 h-9 rounded object-cover shrink-0"
                    />
                    <span className="text-[11px] leading-tight line-clamp-2">
                      {item.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. Aspect Ratio Selector (16:9 / 9:16) */}
          <div className="space-y-2">
            <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">
              2. Aspect Ratio
            </span>
            <div className="grid grid-cols-2 gap-2">
              {(['16:9', '9:16'] as const).map((ratio) => {
                const active = aspectRatio === ratio;
                return (
                  <button
                    key={ratio}
                    type="button"
                    disabled={recording}
                    onClick={() => setAspectRatio(ratio)}
                    className={`px-3 py-2.5 rounded-lg border text-xs font-semibold transition-colors cursor-pointer disabled:opacity-50 ${
                      active
                        ? 'bg-[#122645] border-[#35D6F2]/60 text-[#35D6F2]'
                        : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <span>{ratio}</span>
                    <span className="block text-[10px] font-normal text-slate-400 mt-0.5">
                      {ratio === '16:9' ? 'Landscape · 1280×720' : 'Portrait · 720×1280'}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Camera Motion Preset */}
          <div className="space-y-2">
            <span className="text-[11px] font-mono text-slate-400 uppercase tracking-wider block">
              3. Camera Motion Style
            </span>
            <div className="space-y-1.5">
              {VIDEO_MOTION_PRESETS.map((preset) => {
                const active = motionPreset === preset.id;
                return (
                  <button
                    key={preset.id}
                    type="button"
                    disabled={recording}
                    onClick={() => setMotionPreset(preset.id)}
                    className={`w-full text-left px-3 py-2 rounded-md border transition-colors cursor-pointer ${
                      active
                        ? 'bg-[#122645] border-[#35D6F2]/55 text-white'
                        : 'bg-white/[0.02] border-white/10 text-slate-300 hover:border-white/25'
                    }`}
                  >
                    <p className="text-xs font-semibold">{preset.label}</p>
                    <p className="text-[11px] text-slate-400 mt-0.5">{preset.description}</p>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 4. Duration & Caption */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="text-[11px] font-mono text-slate-400 uppercase block">
                Duration
              </label>
              <div className="flex items-center gap-1.5">
                {[4, 5, 8].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    disabled={recording}
                    onClick={() => setDurationSec(sec)}
                    className={`flex-1 py-1.5 rounded border text-xs font-mono cursor-pointer ${
                      durationSec === sec
                        ? 'bg-[#122645] border-[#35D6F2]/60 text-[#35D6F2]'
                        : 'border-white/10 text-slate-400 hover:text-white'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="text-[11px] font-mono text-slate-400 uppercase block">
                Forensic Sweep
              </label>
              <button
                type="button"
                onClick={() => setShowScanOverlay((v) => !v)}
                className={`w-full py-1.5 px-3 rounded border text-xs font-medium cursor-pointer ${
                  showScanOverlay
                    ? 'bg-[#122645] border-[#35D6F2]/50 text-[#35D6F2]'
                    : 'border-white/10 text-slate-400'
                }`}
              >
                {showScanOverlay ? 'HUD Reticle On' : 'Clean Frame'}
              </button>
            </div>
          </div>

          <div className="space-y-1.5">
            <label
              htmlFor="video-caption-input"
              className="text-[11px] font-mono text-slate-400 uppercase block"
            >
              Lower-Third Label
            </label>
            <input
              id="video-caption-input"
              type="text"
              value={overlayText}
              onChange={(e) => setOverlayText(e.target.value)}
              maxLength={64}
              placeholder="Optional case caption…"
              className="w-full bg-[#060911] border border-white/12 rounded-md px-3 py-2 text-xs text-[#F4F5F7] focus:outline-none focus:border-[#35D6F2]"
            />
          </div>

          {/* Primary Render Button */}
          <button
            type="button"
            disabled={recording}
            onClick={handleRenderVideo}
            className="w-full inline-flex items-center justify-center gap-2 px-5 py-3 rounded-md bg-[#35D6F2] hover:bg-[#5ce0f7] text-[#070B14] text-xs font-bold tracking-wide transition-colors cursor-pointer disabled:opacity-60"
          >
            <Sparkles className="w-4 h-4" />
            <span>
              {recording
                ? `Rendering ${aspectRatio} Video (${renderProgress}%)…`
                : `Generate ${aspectRatio} Video Clip`}
            </span>
          </button>
        </div>

        {/* Right Live Preview & Exported Video Player */}
        <div className="lg:col-span-7 space-y-5">
          <div className="cz-surface rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Film className="w-4 h-4 text-[#35D6F2]" />
                <span className="text-xs font-semibold text-[#F4F5F7]">
                  Live Camera Motion Preview ({aspectRatio})
                </span>
              </div>
              <button
                type="button"
                disabled={recording}
                onClick={() => setPreviewPlaying((v) => !v)}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-white/12 text-[11px] font-mono text-slate-300 hover:border-[#35D6F2]/50 hover:text-[#35D6F2] cursor-pointer"
              >
                {previewPlaying ? <Square className="w-3 h-3" /> : <Play className="w-3 h-3" />}
                <span>{previewPlaying ? 'Pause' : 'Play'}</span>
              </button>
            </div>

            <div className="bg-[#050811] border border-white/10 rounded-lg p-3 flex items-center justify-center">
              <canvas
                ref={canvasRef}
                className={
                  aspectRatio === '9:16'
                    ? 'max-h-[480px] w-auto aspect-[9/16] rounded shadow-lg'
                    : 'w-full max-h-[420px] aspect-video rounded shadow-lg'
                }
              />
            </div>

            {recording && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px] font-mono text-[#35D6F2]">
                  <span>ENCODING REAL-TIME WEBM STREAM…</span>
                  <span>{renderProgress}%</span>
                </div>
                <div className="h-1.5 w-full bg-slate-800 rounded overflow-hidden">
                  <div
                    className="h-full bg-[#35D6F2] transition-all duration-100"
                    style={{ width: `${renderProgress}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          {/* Rendered Video Output Card */}
          {exportedVideoUrl && (
            <div className="cz-surface rounded-xl p-5 space-y-4 border border-[#35D6F2]/30">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-[#F4F5F7]">
                  <CheckCircle2 className="w-4 h-4 text-[#34D399]" />
                  <span>Rendered Evidence Video Ready</span>
                </div>
                <a
                  href={exportedVideoUrl}
                  download={`case-zero-evidence-${aspectRatio.replace(':', 'x')}.webm`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-[#35D6F2] text-[#070B14] text-xs font-bold hover:bg-[#5ce0f7] transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download .webm</span>
                </a>
              </div>
              <div className="bg-[#050811] rounded-lg p-2 flex justify-center">
                <video
                  src={exportedVideoUrl}
                  controls
                  autoPlay
                  loop
                  playsInline
                  className={
                    aspectRatio === '9:16'
                      ? 'max-h-[420px] w-auto rounded'
                      : 'w-full max-h-[380px] rounded'
                  }
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </section>
  );
}
