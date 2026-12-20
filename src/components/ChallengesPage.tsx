import { ArrowLeft, Rotate3D } from 'lucide-react';
import { StreetPanoramaCanvas } from './StreetPanoramaCanvas';

interface ChallengesPageProps {
  onBackToMenu: () => void;
}

export function ChallengesPage({ onBackToMenu }: ChallengesPageProps) {
  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090E] text-slate-100 select-none">
      {/* Same live 360° 3D panorama as the main menu */}
      <StreetPanoramaCanvas />

      {/* Measured contrast scrim so text stays readable over the scene */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-t from-[#07090E]/75 via-[#07090E]/35 to-[#07090E]/45"
      />

      {/* Minimal Top Bar */}
      <header className="pointer-events-none relative z-10 flex items-center justify-between gap-8 px-6 py-5 sm:px-10">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onBackToMenu();
          }}
          className="pointer-events-auto text-lg font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-amber-300 transition-colors"
        >
          LuminaStreet 3D
        </a>

        <button
          type="button"
          onClick={onBackToMenu}
          className="pointer-events-auto flex min-h-[40px] items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Menu</span>
        </button>
      </header>

      {/* Centered Work in Progress Message */}
      <main className="pointer-events-none relative z-10 flex h-[calc(100vh-80px)] flex-col items-center justify-center px-6 pb-16 text-center">
        <h1 className="text-balance text-4xl font-bold tracking-tight text-white sm:text-5xl lg:text-6xl">
          Work in Progress
        </h1>
      </main>

      {/* Quiet panorama interaction cue */}
      <div className="pointer-events-none absolute right-6 bottom-6 z-10 hidden items-center gap-2 text-xs text-slate-300/85 sm:flex sm:right-10">
        <Rotate3D className="h-4 w-4 text-amber-400" />
        <span>Drag to orbit 360°</span>
      </div>
    </div>
  );
}
