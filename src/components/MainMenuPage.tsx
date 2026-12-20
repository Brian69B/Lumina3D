import { useRef, useState } from 'react';
import { ArrowRight, ExternalLink, Play, Rotate3D, Trophy, Upload, X } from 'lucide-react';
import { parseImportedSceneJson } from '../utils/sceneExport';
import { StreetPanoramaCanvas } from './StreetPanoramaCanvas';

export type ImportedSceneData = ReturnType<typeof parseImportedSceneJson>;

interface MainMenuPageProps {
  onLaunchGame: () => void;
  onLoadGame: (scene: ImportedSceneData) => void;
  onOpenChallenges: () => void;
  onOpenDev: () => void;
}

export function MainMenuPage({
  onLaunchGame,
  onLoadGame,
  onOpenChallenges,
  onOpenDev,
}: MainMenuPageProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const handleFileSelected = (file: File) => {
    setLoadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const imported = parseImportedSceneJson(text);
        onLoadGame(imported);
      } catch (err) {
        setLoadError(
          err instanceof Error ? err.message : 'Could not load scene file.',
        );
      }
    };
    reader.onerror = () => {
      setLoadError('Could not read the selected file.');
    };
    reader.readAsText(file);
  };

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090E] text-slate-100 select-none">
      {/* Live 360° 3D Panorama of the Street Light */}
      <StreetPanoramaCanvas />

      {/* Measured contrast scrims so text stays readable without blocking the light beam */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-r from-[#07090E]/88 via-[#07090E]/48 to-transparent"
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090E]/80 via-transparent to-[#07090E]/35"
      />

      {/* Minimal Top Bar */}
      <header className="pointer-events-none relative z-10 flex items-center justify-between gap-8 px-6 py-5 sm:px-10">
        <a
          href="/"
          onClick={(e) => e.preventDefault()}
          className="pointer-events-auto text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0"
        >
          LuminaStreet 3D
        </a>

        <button
          type="button"
          onClick={onLaunchGame}
          className="pointer-events-auto flex min-h-[40px] items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Open Simulator</span>
          <ArrowRight className="h-3.5 w-3.5" />
        </button>
      </header>

      {/* Main Menu Foreground Controls */}
      <main className="pointer-events-none relative z-10 flex h-[calc(100vh-80px)] flex-col justify-end px-6 pb-10 sm:justify-center sm:px-10 sm:pb-16 lg:px-14">
        <div className="pointer-events-auto max-w-lg space-y-6">
          <div className="space-y-3">
            <h1 className="text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-[3.5rem] lg:leading-[1.08]">
              Street Light &amp; Beam Simulator
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-slate-200 sm:text-base">
              Design street fixtures, shape 360° beam shields, and explore live
              traffic and shadow patterns in 3D.
            </p>
          </div>

          <div className="space-y-3">
            <input
              ref={fileInputRef}
              type="file"
              accept=".json,application/json"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleFileSelected(file);
                e.target.value = '';
              }}
            />

            {/* Primary Yellow Actions matching the Beam tab button */}
            <button
              type="button"
              onClick={onLaunchGame}
              className="flex min-h-[50px] w-full max-w-xs items-center justify-between gap-4 rounded-md bg-amber-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-950/30 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Play className="h-4 w-4 fill-current" />
                <span>Start Simulator</span>
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex min-h-[50px] w-full max-w-xs items-center justify-between gap-4 rounded-md bg-amber-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-950/30 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Upload className="h-4 w-4" />
                <span>Load Game</span>
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onOpenChallenges}
              className="flex min-h-[50px] w-full max-w-xs items-center justify-between gap-4 rounded-md bg-amber-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-950/30 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer whitespace-nowrap"
            >
              <span className="flex items-center gap-2.5">
                <Trophy className="h-4 w-4" />
                <span>Challenges</span>
              </span>
              <ArrowRight className="h-4 w-4" />
            </button>

            <a
              href="https://sites.google.com/view/bioglowlightpollution/home"
              target="_blank"
              rel="noopener noreferrer"
              className="flex min-h-[50px] w-full max-w-xs items-center justify-between gap-4 rounded-md bg-amber-500 px-5 py-3 text-sm font-semibold text-slate-950 shadow-lg shadow-amber-950/30 transition-colors hover:bg-amber-400 active:bg-amber-600 whitespace-nowrap"
            >
              <span>Take Our Survey</span>
              <ExternalLink className="h-4 w-4 shrink-0" />
            </a>

            {loadError && (
              <div
                role="alert"
                className="flex max-w-xs items-center justify-between gap-2 rounded-md border border-rose-500/50 bg-[#0b0e17]/95 px-3 py-2 text-xs text-rose-200"
              >
                <span className="min-w-0">{loadError}</span>
                <button
                  type="button"
                  onClick={() => setLoadError(null)}
                  aria-label="Dismiss load error"
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-rose-300 hover:bg-rose-500/20"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>
            )}
          </div>
        </div>
      </main>

      {/* Bottom-right developer button & quiet panorama cue */}
      <div className="pointer-events-none absolute right-5 bottom-5 z-10 flex flex-col items-end gap-2 sm:right-10 sm:bottom-6">
        <div className="hidden items-center gap-2 text-xs text-slate-300/85 sm:flex">
          <Rotate3D className="h-4 w-4 text-amber-400" />
          <span>Drag to orbit 360°</span>
        </div>
        <button
          type="button"
          onClick={onOpenDev}
          className="pointer-events-auto inline-flex min-h-[34px] items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 shadow-md shadow-amber-950/30 transition-colors hover:bg-amber-400 active:bg-amber-600 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <span>Developer</span>
        </button>
      </div>
    </div>
  );
}
