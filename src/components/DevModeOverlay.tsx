import { useEffect, useState } from 'react';
import pkg from '../../package.json';

export const APP_VERSION: string = pkg.version;

interface DevModeOverlayProps {
  enabled: boolean;
  /** Top offset Tailwind class so the badge sits cleanly beneath page headers. */
  topOffsetClass?: string;
  /** Optional measured 3D scene render FPS so FPS caps are reflected accurately. */
  renderFps?: number | null;
}

export function DevModeOverlay({
  enabled,
  topOffsetClass = 'top-3',
  renderFps = null,
}: DevModeOverlayProps) {
  const [rafFps, setRafFps] = useState<number>(0);

  useEffect(() => {
    if (!enabled || renderFps !== null) return;

    let rafId = 0;
    let frames = 0;
    let lastSampleTime = performance.now();

    const tick = (now: number) => {
      frames += 1;
      const elapsed = now - lastSampleTime;
      if (elapsed >= 500) {
        const measured = Math.round((frames * 1000) / elapsed);
        setRafFps(measured);
        frames = 0;
        lastSampleTime = now;
      }
      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => {
      window.cancelAnimationFrame(rafId);
    };
  }, [enabled, renderFps]);

  if (!enabled) return null;

  const displayFps = renderFps !== null ? renderFps : rafFps;

  return (
    <div
      aria-live="off"
      className={`pointer-events-none fixed right-3 ${topOffsetClass} z-50 flex flex-col gap-0.5 text-right font-mono-tabular text-[22px] leading-snug text-white select-none`}
    >
      <div>Developer Mode</div>
      <div>v{APP_VERSION}</div>
      <div>{displayFps} FPS</div>
    </div>
  );
}
