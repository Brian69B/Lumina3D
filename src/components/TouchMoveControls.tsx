import {
  memo,
  type PointerEvent as ReactPointerEvent,
  useCallback,
  useEffect,
  useRef,
  useState,
} from 'react';
import {
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  ChevronDown,
  ChevronUp,
  Move,
  X,
} from 'lucide-react';

type MoveDirection = 'forward' | 'backward' | 'left' | 'right' | 'up' | 'down';

interface TouchMoveControlsProps {
  dockCollapsed: boolean;
  onMoveChange: (forward: number, right: number, up: number) => void;
  onDismiss: () => void;
}

export const TouchMoveControls = memo(function TouchMoveControls({
  dockCollapsed,
  onMoveChange,
  onDismiss,
}: TouchMoveControlsProps) {
  const activePointersRef = useRef<Map<number, MoveDirection>>(new Map());
  const [activeDirs, setActiveDirs] = useState<Set<MoveDirection>>(() => new Set());

  const syncMovement = useCallback(() => {
    const dirs = new Set<MoveDirection>(activePointersRef.current.values());
    setActiveDirs(dirs);
    const forward = (dirs.has('forward') ? 1 : 0) - (dirs.has('backward') ? 1 : 0);
    const right = (dirs.has('right') ? 1 : 0) - (dirs.has('left') ? 1 : 0);
    const up = (dirs.has('up') ? 1 : 0) - (dirs.has('down') ? 1 : 0);
    onMoveChange(forward, right, up);
  }, [onMoveChange]);

  const releaseAll = useCallback(() => {
    if (activePointersRef.current.size === 0) return;
    activePointersRef.current.clear();
    setActiveDirs(new Set());
    onMoveChange(0, 0, 0);
  }, [onMoveChange]);

  useEffect(() => {
    window.addEventListener('blur', releaseAll);
    return () => {
      window.removeEventListener('blur', releaseAll);
      activePointersRef.current.clear();
      onMoveChange(0, 0, 0);
    };
  }, [onMoveChange, releaseAll]);

  const handleDirPointerDown = useCallback(
    (dir: MoveDirection) => (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.preventDefault();
      e.stopPropagation();
      try {
        e.currentTarget.setPointerCapture(e.pointerId);
      } catch {
        // Ignore if pointer capture is unavailable for synthetic events
      }
      activePointersRef.current.set(e.pointerId, dir);
      syncMovement();
    },
    [syncMovement],
  );

  const handleDirPointerEnd = useCallback(
    (e: ReactPointerEvent<HTMLButtonElement>) => {
      e.stopPropagation();
      if (activePointersRef.current.delete(e.pointerId)) {
        syncMovement();
      }
    },
    [syncMovement],
  );

  const posBottomClass = dockCollapsed
    ? 'bottom-3'
    : 'bottom-[calc(min(376px,46vh)+12px)] min-[1440px]:bottom-3';

  const getPadBtnClass = (dir: MoveDirection) =>
    `flex h-11 w-11 items-center justify-center rounded-lg border transition-transform touch-none select-none ${
      activeDirs.has(dir)
        ? 'scale-95 border-amber-400 bg-amber-500/30 text-amber-100 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
        : 'border-slate-700/90 bg-slate-900/90 text-slate-200 active:scale-95'
    }`;

  return (
    <>
      {/* Left Thumb Cluster: Planar Camera Movement D-Pad */}
      <div
        role="group"
        aria-label="Touch camera movement pad"
        onContextMenu={(e) => e.preventDefault()}
        onPointerMove={(e) => e.stopPropagation()}
        className={`pointer-events-auto absolute left-3 z-20 rounded-xl border border-slate-700/80 bg-[#0b0e17]/80 p-1.5 backdrop-blur-md shadow-2xl touch-none select-none transition-[bottom] duration-150 ${posBottomClass}`}
      >
        <div className="grid grid-cols-3 gap-1">
          <div />
          <button
            type="button"
            aria-label="Move forward"
            onPointerDown={handleDirPointerDown('forward')}
            onPointerUp={handleDirPointerEnd}
            onPointerCancel={handleDirPointerEnd}
            onLostPointerCapture={handleDirPointerEnd}
            className={getPadBtnClass('forward')}
          >
            <ArrowUp className="h-5 w-5" />
          </button>
          <div />

          <button
            type="button"
            aria-label="Strafe left"
            onPointerDown={handleDirPointerDown('left')}
            onPointerUp={handleDirPointerEnd}
            onPointerCancel={handleDirPointerEnd}
            onLostPointerCapture={handleDirPointerEnd}
            className={getPadBtnClass('left')}
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div className="flex h-11 w-11 items-center justify-center rounded-lg border border-slate-800/80 bg-slate-950/60 text-slate-500">
            <Move className="h-4 w-4" />
          </div>
          <button
            type="button"
            aria-label="Strafe right"
            onPointerDown={handleDirPointerDown('right')}
            onPointerUp={handleDirPointerEnd}
            onPointerCancel={handleDirPointerEnd}
            onLostPointerCapture={handleDirPointerEnd}
            className={getPadBtnClass('right')}
          >
            <ArrowRight className="h-5 w-5" />
          </button>

          <div />
          <button
            type="button"
            aria-label="Move backward"
            onPointerDown={handleDirPointerDown('backward')}
            onPointerUp={handleDirPointerEnd}
            onPointerCancel={handleDirPointerEnd}
            onLostPointerCapture={handleDirPointerEnd}
            className={getPadBtnClass('backward')}
          >
            <ArrowDown className="h-5 w-5" />
          </button>
          <div />
        </div>
      </div>

      {/* Right Thumb Cluster: Elevation Up / Down & Dismiss */}
      <div
        role="group"
        aria-label="Touch camera elevation controls"
        onContextMenu={(e) => e.preventDefault()}
        onPointerMove={(e) => e.stopPropagation()}
        className={`pointer-events-auto absolute right-3 z-20 flex flex-col items-center gap-1 rounded-xl border border-slate-700/80 bg-[#0b0e17]/80 p-1.5 backdrop-blur-md shadow-2xl touch-none select-none transition-[bottom] duration-150 ${posBottomClass}`}
      >
        <div className="flex w-full items-center justify-between px-1 pb-0.5">
          <span className="text-[9px] font-semibold uppercase tracking-wider text-slate-400">
            Elev
          </span>
          <button
            type="button"
            aria-label="Hide touch controls"
            title="Hide touch controls"
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => {
              e.stopPropagation();
              releaseAll();
              onDismiss();
            }}
            className="flex h-5 w-5 items-center justify-center rounded text-slate-400 hover:bg-slate-800 hover:text-slate-100"
          >
            <X className="h-3 w-3" />
          </button>
        </div>

        <button
          type="button"
          aria-label="Move camera up"
          onPointerDown={handleDirPointerDown('up')}
          onPointerUp={handleDirPointerEnd}
          onPointerCancel={handleDirPointerEnd}
          onLostPointerCapture={handleDirPointerEnd}
          className={`flex h-11 w-12 flex-col items-center justify-center rounded-lg border transition-transform touch-none select-none ${
            activeDirs.has('up')
              ? 'scale-95 border-amber-400 bg-amber-500/30 text-amber-100 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
              : 'border-slate-700/90 bg-slate-900/90 text-slate-200 active:scale-95'
          }`}
        >
          <ChevronUp className="h-4 w-4" />
          <span className="text-[9px] font-semibold uppercase tracking-wider leading-none">
            Up
          </span>
        </button>

        <button
          type="button"
          aria-label="Move camera down"
          onPointerDown={handleDirPointerDown('down')}
          onPointerUp={handleDirPointerEnd}
          onPointerCancel={handleDirPointerEnd}
          onLostPointerCapture={handleDirPointerEnd}
          className={`flex h-11 w-12 flex-col items-center justify-center rounded-lg border transition-transform touch-none select-none ${
            activeDirs.has('down')
              ? 'scale-95 border-amber-400 bg-amber-500/30 text-amber-100 shadow-[0_0_12px_rgba(245,158,11,0.35)]'
              : 'border-slate-700/90 bg-slate-900/90 text-slate-200 active:scale-95'
          }`}
        >
          <ChevronDown className="h-4 w-4" />
          <span className="text-[9px] font-semibold uppercase tracking-wider leading-none">
            Dn
          </span>
        </button>
      </div>
    </>
  );
});
