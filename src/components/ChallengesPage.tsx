import { useEffect, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Lightbulb,
  Moon,
  Play,
  Rotate3D,
  RotateCcw,
  Sun,
  Trophy,
} from 'lucide-react';
import {
  CHALLENGE_MAPS,
  ChallengeDifficulty,
  ChallengeMap,
  getCompletedChallengeIds,
  resetChallengeProgress,
} from '../data/challenges';
import { StreetPanoramaCanvas } from './StreetPanoramaCanvas';

interface ChallengesPageProps {
  onBackToMenu: () => void;
  onSelectChallenge: (challenge: ChallengeMap) => void;
}

const DIFFICULTY_STYLES: Record<ChallengeDifficulty, string> = {
  Starter: 'text-emerald-300 border-emerald-500/35 bg-emerald-500/10',
  Intermediate: 'text-amber-300 border-amber-500/35 bg-amber-500/10',
  Advanced: 'text-orange-300 border-orange-500/35 bg-orange-500/10',
  Expert: 'text-rose-300 border-rose-500/35 bg-rose-500/10',
};

const DIFFICULTY_FILTERS: ReadonlyArray<'All' | ChallengeDifficulty> = [
  'All',
  'Starter',
  'Intermediate',
  'Advanced',
  'Expert',
];

export function ChallengesPage({
  onBackToMenu,
  onSelectChallenge,
}: ChallengesPageProps) {
  const [completedIds, setCompletedIds] = useState<Set<string>>(() =>
    getCompletedChallengeIds(),
  );
  const [difficultyFilter, setDifficultyFilter] = useState<'All' | ChallengeDifficulty>('All');
  const [hideCleared, setHideCleared] = useState(false);
  const [confirmingReset, setConfirmingReset] = useState(false);

  useEffect(() => {
    setCompletedIds(getCompletedChallengeIds());
  }, []);

  const handleResetProgress = () => {
    resetChallengeProgress();
    setCompletedIds(new Set());
    setHideCleared(false);
    setConfirmingReset(false);
  };

  const completedCount = CHALLENGE_MAPS.filter((c) => completedIds.has(c.id)).length;
  const visibleChallenges = CHALLENGE_MAPS.filter((c) => {
    if (difficultyFilter !== 'All' && c.difficulty !== difficultyFilter) return false;
    if (hideCleared && completedIds.has(c.id)) return false;
    return true;
  });

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090E] text-slate-100 select-none">
      {/* Live 360° 3D panorama background */}
      <StreetPanoramaCanvas />

      {/* Contrast scrim keeping the challenge grid crisp and readable */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#07090E]/82 via-[#07090E]/72 to-[#07090E]/88"
      />

      {/* Minimal Top Bar */}
      <header className="pointer-events-none relative z-10 flex items-center justify-between gap-6 px-6 py-4 sm:px-10">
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
          className="pointer-events-auto flex min-h-[38px] items-center gap-2 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 whitespace-nowrap shrink-0 cursor-pointer"
        >
          <ArrowLeft className="h-3.5 w-3.5" />
          <span>Back to Menu</span>
        </button>
      </header>

      {/* Scrollable Challenges Container */}
      <main className="relative z-10 h-[calc(100vh-70px)] overflow-y-auto px-6 pb-12 sm:px-10">
        <div className="mx-auto max-w-6xl pt-2">
          <div className="mb-5 flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl space-y-1.5">
              <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-400 uppercase">
                <Trophy className="h-3.5 w-3.5" />
                <span>Dark-Sky Challenges</span>
              </div>
              <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
                Light the Street, Spare the Night
              </h1>
              <p className="text-sm text-slate-300 sm:text-base">
                Shape beam cones, tilt, height, and 360° shields to keep roads bright
                while surrounding homes, parks, and skies stay dark.
              </p>
            </div>

            <div className="rounded-lg border border-slate-700/80 bg-[#0b0e17]/85 px-4 py-2.5 text-right backdrop-blur-sm">
              <div className="text-[11px] font-medium tracking-wider text-slate-400 uppercase">
                Completed
              </div>
              <div className="font-mono-tabular text-xl font-bold text-white">
                {completedCount}{' '}
                <span className="text-sm font-normal text-slate-400">
                  / {CHALLENGE_MAPS.length}
                </span>
              </div>
            </div>
          </div>

          {/* Difficulty Filter Bar */}
          <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {DIFFICULTY_FILTERS.map((filter) => {
                const count =
                  filter === 'All'
                    ? CHALLENGE_MAPS.length
                    : CHALLENGE_MAPS.filter((c) => c.difficulty === filter).length;
                const active = difficultyFilter === filter;
                return (
                  <button
                    key={filter}
                    type="button"
                    onClick={() => setDifficultyFilter(filter)}
                    className={`rounded-md border px-3 py-1.5 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                      active
                        ? 'border-amber-400 bg-amber-500 text-slate-950'
                        : 'border-slate-700/80 bg-[#0b0e17]/80 text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    {filter} <span className={active ? 'text-slate-800' : 'text-slate-500'}>({count})</span>
                  </button>
                );
              })}
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {completedCount > 0 && (
                <button
                  type="button"
                  onClick={() => setHideCleared((prev) => !prev)}
                  className={`rounded-md border px-3 py-1.5 text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                    hideCleared
                      ? 'border-emerald-400/60 bg-emerald-500/15 text-emerald-200'
                      : 'border-slate-700/80 bg-[#0b0e17]/80 text-slate-300 hover:border-slate-500 hover:text-white'
                  }`}
                >
                  {hideCleared ? 'Showing Unfinished' : 'Hide Cleared'}
                </button>
              )}

              {confirmingReset ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleResetProgress}
                    className="rounded-md border border-rose-500/70 bg-rose-500/20 px-3 py-1.5 text-xs font-semibold text-rose-200 transition-colors hover:bg-rose-500/30 cursor-pointer whitespace-nowrap"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className="rounded-md border border-slate-700/80 bg-[#0b0e17]/80 px-2.5 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-slate-500 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  disabled={completedCount === 0}
                  onClick={() => setConfirmingReset(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-slate-700/80 bg-[#0b0e17]/80 px-3 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:border-rose-500/55 hover:bg-rose-500/10 hover:text-rose-200 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:border-slate-700/80 disabled:hover:bg-[#0b0e17]/80 disabled:hover:text-slate-300 cursor-pointer whitespace-nowrap"
                >
                  <RotateCcw className="h-3.5 w-3.5" />
                  <span>Reset Progress</span>
                </button>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            {visibleChallenges.map((challenge) => {
              const completed = completedIds.has(challenge.id);
              const startCount = challenge.scene.fixtures.length;
              return (
                <article
                  key={challenge.id}
                  className={`flex flex-col justify-between rounded-xl border p-5 backdrop-blur-md transition-colors ${
                    completed
                      ? 'border-emerald-500/45 bg-[#0b1315]/88 hover:border-emerald-400/65'
                      : 'border-slate-700/80 bg-[#0b0e17]/86 hover:border-amber-400/55'
                  }`}
                >
                  <div>
                    <div className="mb-3 flex items-center justify-between gap-2">
                      <span
                        className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${DIFFICULTY_STYLES[challenge.difficulty]}`}
                      >
                        {challenge.difficulty}
                      </span>
                      <div className="flex items-center gap-1.5">
                        {completed && (
                          <span className="inline-flex items-center gap-1 rounded bg-emerald-500/15 px-2 py-0.5 text-[11px] font-semibold text-emerald-300">
                            <CheckCircle2 className="h-3.5 w-3.5" />
                            Cleared
                          </span>
                        )}
                        <span className="font-mono-tabular text-xs font-medium text-slate-500">
                          #{String(challenge.order).padStart(2, '0')}
                        </span>
                      </div>
                    </div>

                    <h2 className="text-lg font-bold tracking-tight text-white">
                      {challenge.title}
                    </h2>
                    <p className="mt-1 text-xs font-medium text-amber-200/90">
                      {challenge.tagline}
                    </p>
                    <p className="mt-2.5 text-xs leading-relaxed text-slate-300">
                      {challenge.description}
                    </p>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-slate-800/80 pt-3.5">
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[11px] text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Sun className="h-3.5 w-3.5 text-amber-400" />
                        {challenge.streetSensorCount} lit
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Moon className="h-3.5 w-3.5 text-indigo-300" />
                        {challenge.darkSensorCount} dark
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Lightbulb className="h-3.5 w-3.5 text-sky-300" />
                        {challenge.extraLightsAllowed > 0
                          ? `${startCount} + ${challenge.extraLightsAllowed} extra`
                          : `${startCount} fixed`}
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectChallenge(challenge)}
                      className={`flex min-h-[40px] w-full items-center justify-between rounded-md px-4 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                        completed
                          ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-inset ring-emerald-400/40 hover:bg-emerald-500/30'
                          : 'bg-amber-500 text-slate-950 hover:bg-amber-400 active:bg-amber-600'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <Play className="h-3.5 w-3.5 fill-current" />
                        <span>{completed ? 'Replay Challenge' : 'Start Challenge'}</span>
                      </span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              );
            })}
          </div>
        </div>
      </main>

      {/* Quiet panorama interaction cue */}
      <div className="pointer-events-none fixed right-6 bottom-4 z-10 hidden items-center gap-2 text-xs text-slate-300/80 sm:flex sm:right-10">
        <Rotate3D className="h-4 w-4 text-amber-400" />
        <span>Drag to orbit 360°</span>
      </div>
    </div>
  );
}
