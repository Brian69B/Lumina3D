import { useState } from 'react';
import {
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  CircleDashed,
  Moon,
  RotateCcw,
  Sun,
  Trophy,
  XCircle,
} from 'lucide-react';
import { formatLuxRange, VictoryEvaluation } from './VictoryOverlay';

interface ChallengeHudProps {
  title: string;
  tip?: string;
  evaluation: VictoryEvaluation;
  onBackToChallenges?: () => void;
  onResetLevel?: () => void;
}

export function ChallengeHud({
  title,
  tip,
  evaluation,
  onBackToChallenges,
  onResetLevel,
}: ChallengeHudProps) {
  const [expanded, setExpanded] = useState(true);
  const [confirmingReset, setConfirmingReset] = useState(false);

  if (!evaluation.active) return null;

  const streetChecks = evaluation.checks.filter(
    (c) => c.minLux !== undefined && c.maxLux === undefined,
  );
  const darkChecks = evaluation.checks.filter((c) => c.maxLux !== undefined);
  const hasSplitGroups = streetChecks.length > 0 && darkChecks.length > 0;

  const renderRow = (check: VictoryEvaluation['checks'][number]) => (
    <div
      key={check.sensorId}
      className="flex items-center justify-between gap-2.5 py-1 text-[11px]"
    >
      <div className="flex min-w-0 items-center gap-1.5">
        {check.passed ? (
          <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-emerald-400" />
        ) : check.missing ? (
          <XCircle className="h-3.5 w-3.5 shrink-0 text-rose-400" />
        ) : (
          <CircleDashed className="h-3.5 w-3.5 shrink-0 text-amber-400" />
        )}
        <span className="truncate text-slate-200">{check.label.replace(/^(Street|Crosswalk|Ring|Dark):\s*/, '')}</span>
      </div>
      <div className="flex shrink-0 items-center gap-1.5 font-mono-tabular whitespace-nowrap">
        <span className={check.passed ? 'text-emerald-300 font-semibold' : 'text-slate-100'}>
          {check.missing ? 'Missing' : `${check.lux.toFixed(1)} lx`}
        </span>
        <span className="text-[10px] text-slate-400">
          {formatLuxRange(check.minLux, check.maxLux)}
        </span>
      </div>
    </div>
  );

  return (
    <aside
      aria-label="Challenge objectives"
      className="pointer-events-auto fixed top-14 left-3 z-20 w-[268px] max-w-[calc(100vw-1.5rem)] rounded-lg border border-slate-700/80 bg-[#0b0e17]/92 text-slate-100 shadow-xl backdrop-blur-md"
    >
      <div className="flex items-center justify-between gap-2 px-3 py-2">
        <button
          type="button"
          onClick={() => setExpanded((prev) => !prev)}
          className="flex min-w-0 flex-1 items-center gap-2 text-left cursor-pointer"
        >
          <Trophy
            className={`h-3.5 w-3.5 shrink-0 ${
              evaluation.met ? 'text-emerald-400' : 'text-amber-400'
            }`}
          />
          <div className="min-w-0 flex-1">
            <div className="truncate text-xs font-semibold text-white">{title}</div>
            <div className="text-[10px] font-medium text-slate-400">
              {evaluation.passingCount} / {evaluation.totalCount} sensors passing
            </div>
          </div>
          {expanded ? (
            <ChevronUp className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 shrink-0 text-slate-400" />
          )}
        </button>
      </div>

      {expanded && (
        <div className="border-t border-slate-800/80 px-3 pt-2 pb-2.5">
          {hasSplitGroups ? (
            <div className="space-y-2">
              <div>
                <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-amber-300/90 uppercase">
                  <Sun className="h-3 w-3" />
                  <span>Keep Street Lit</span>
                </div>
                <div className="divide-y divide-slate-800/50">
                  {streetChecks.map(renderRow)}
                </div>
              </div>
              <div>
                <div className="mb-0.5 flex items-center gap-1.5 text-[10px] font-semibold tracking-wider text-indigo-300/90 uppercase">
                  <Moon className="h-3 w-3" />
                  <span>Keep Surroundings Dark</span>
                </div>
                <div className="divide-y divide-slate-800/50">
                  {darkChecks.map(renderRow)}
                </div>
              </div>
            </div>
          ) : (
            <div className="divide-y divide-slate-800/50">
              {evaluation.checks.map(renderRow)}
            </div>
          )}

          {tip && (
            <p className="mt-2 rounded bg-slate-900/75 px-2 py-1.5 text-[10px] leading-relaxed text-slate-300">
              {tip}
            </p>
          )}

          {(onResetLevel || onBackToChallenges) && (
            <div className="mt-2 flex items-center gap-1.5">
              {onResetLevel && confirmingReset ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmingReset(false);
                      onResetLevel();
                    }}
                    className="flex-1 rounded bg-rose-500/25 px-2.5 py-1.5 text-[11px] font-semibold text-rose-200 ring-1 ring-inset ring-rose-500/60 transition-colors hover:bg-rose-500/35 cursor-pointer whitespace-nowrap"
                  >
                    Confirm Reset
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmingReset(false)}
                    className="flex-1 rounded bg-slate-800/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-slate-700 hover:text-white cursor-pointer whitespace-nowrap"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <>
                  {onResetLevel && (
                    <button
                      type="button"
                      onClick={() => setConfirmingReset(true)}
                      className="inline-flex flex-1 items-center justify-center gap-1 rounded bg-slate-800/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-rose-500/20 hover:text-rose-200 cursor-pointer whitespace-nowrap"
                    >
                      <RotateCcw className="h-3 w-3" />
                      <span>Reset Level</span>
                    </button>
                  )}
                  {onBackToChallenges && (
                    <button
                      type="button"
                      onClick={onBackToChallenges}
                      className="flex-1 rounded bg-slate-800/90 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-slate-700 hover:text-white cursor-pointer whitespace-nowrap"
                    >
                      All Challenges
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </div>
      )}
    </aside>
  );
}
