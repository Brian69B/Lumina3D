import { ArrowRight, CheckCircle2, Home, List, RotateCcw, Trophy, X } from 'lucide-react';
import {
  LIGHT_SENSOR_HEAD_HEIGHT,
  LightFixture,
  StreetTarget,
  VictoryCondition,
} from '../types/lighting';
import { computeIlluminanceAtPoint } from '../utils/photometrics';

export interface VictorySensorCheck {
  sensorId: string;
  label: string;
  lux: number;
  minLux?: number;
  maxLux?: number;
  passed: boolean;
  missing?: boolean;
}

export interface VictoryEvaluation {
  active: boolean;
  met: boolean;
  passingCount: number;
  totalCount: number;
  checks: VictorySensorCheck[];
}

export function formatLuxRange(minLux?: number, maxLux?: number): string {
  const fmt = (v: number) => (v >= 100 ? v.toFixed(0) : v >= 1 ? v.toFixed(1) : v.toFixed(2));
  if (minLux !== undefined && maxLux !== undefined) {
    return `${fmt(minLux)} – ${fmt(maxLux)} lx`;
  }
  if (minLux !== undefined) return `≥ ${fmt(minLux)} lx`;
  if (maxLux !== undefined) return `≤ ${fmt(maxLux)} lx`;
  return 'Any';
}

export function evaluateVictoryCondition(
  condition: VictoryCondition | undefined,
  targets: StreetTarget[],
  fixtures: LightFixture[],
): VictoryEvaluation {
  if (!condition || condition.enabled === false) {
    return {
      active: false,
      met: false,
      passingCount: 0,
      totalCount: 0,
      checks: [],
    };
  }

  const sensorsById = new Map<string, StreetTarget>();
  const allSensors: StreetTarget[] = [];
  for (const t of targets) {
    if (t.kind === 'light-sensor') {
      sensorsById.set(t.id, t);
      allSensors.push(t);
    }
  }

  const up = { x: 0, y: 1, z: 0 };
  const checks: VictorySensorCheck[] = [];

  if (condition.sensors && condition.sensors.length > 0) {
    for (const rule of condition.sensors) {
      const target = sensorsById.get(rule.sensorId);
      const minLux = rule.minLux ?? condition.minLux;
      const maxLux = rule.maxLux ?? condition.maxLux;
      if (!target) {
        checks.push({
          sensorId: rule.sensorId,
          label: rule.sensorId,
          lux: 0,
          minLux,
          maxLux,
          passed: false,
          missing: true,
        });
        continue;
      }
      const lux = computeIlluminanceAtPoint(
        { x: target.position.x, y: LIGHT_SENSOR_HEAD_HEIGHT, z: target.position.z },
        up,
        fixtures,
      );
      const passed =
        (minLux === undefined || lux >= minLux) &&
        (maxLux === undefined || lux <= maxLux);
      checks.push({
        sensorId: target.id,
        label: target.label,
        lux,
        minLux,
        maxLux,
        passed,
      });
    }
  } else {
    const minLux = condition.minLux;
    const maxLux = condition.maxLux;
    for (const target of allSensors) {
      const lux = computeIlluminanceAtPoint(
        { x: target.position.x, y: LIGHT_SENSOR_HEAD_HEIGHT, z: target.position.z },
        up,
        fixtures,
      );
      const passed =
        (minLux === undefined || lux >= minLux) &&
        (maxLux === undefined || lux <= maxLux);
      checks.push({
        sensorId: target.id,
        label: target.label,
        lux,
        minLux,
        maxLux,
        passed,
      });
    }
  }

  const totalCount = checks.length;
  const passingCount = checks.filter((c) => c.passed).length;
  const mode = condition.mode ?? 'all';
  const met =
    totalCount > 0 && (mode === 'any' ? passingCount > 0 : passingCount === totalCount);

  return {
    active: true,
    met,
    passingCount,
    totalCount,
    checks,
  };
}

interface VictoryOverlayProps {
  condition: VictoryCondition;
  evaluation: VictoryEvaluation;
  onContinue: () => void;
  onMainMenu: () => void;
  onBackToChallenges?: () => void;
  onNextChallenge?: () => void;
  nextChallengeLabel?: string;
  onResetLevel?: () => void;
}

export function VictoryOverlay({
  condition,
  evaluation,
  onContinue,
  onMainMenu,
  onBackToChallenges,
  onNextChallenge,
  nextChallengeLabel,
  onResetLevel,
}: VictoryOverlayProps) {
  const title = condition.title ?? 'Victory';
  const message =
    condition.message ??
    (condition.mode === 'any'
      ? 'A light sensor reached the target lux range.'
      : 'All required light sensors are within the target lux range.');

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="victory-screen-title"
      className="fixed inset-0 z-40 flex items-center justify-center bg-[#07090E]/68 p-4 backdrop-blur-sm"
    >
      <div className="w-full max-w-md rounded-2xl border border-emerald-500/35 bg-[#0b0e17]/95 p-6 text-slate-100 shadow-2xl">
        <div className="flex flex-col items-center text-center">
          <div className="mb-3 flex h-14 w-14 items-center justify-center rounded-full bg-emerald-500/15 ring-1 ring-emerald-400/40">
            <Trophy className="h-7 w-7 text-emerald-300" />
          </div>
          <h2
            id="victory-screen-title"
            className="text-2xl font-bold tracking-tight text-white"
          >
            {title}
          </h2>
          <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
            {message}
          </p>
        </div>

        <div className="mt-5 max-h-52 divide-y divide-slate-800/70 overflow-y-auto rounded-xl border border-slate-800/80 bg-slate-950/60 px-3">
          {evaluation.checks.map((check) => (
            <div
              key={check.sensorId}
              className="flex items-center justify-between gap-3 py-2.5 text-xs"
            >
              <div className="flex min-w-0 items-center gap-2">
                {check.passed ? (
                  <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
                ) : (
                  <X className="h-4 w-4 shrink-0 text-rose-400" />
                )}
                <span className="truncate font-medium text-slate-100">
                  {check.label}
                </span>
              </div>
              <div className="flex items-center gap-2 whitespace-nowrap font-mono-tabular">
                <span className={check.passed ? 'text-emerald-300' : 'text-slate-300'}>
                  {check.missing ? 'Missing' : `${check.lux.toFixed(1)} lx`}
                </span>
                <span className="text-[11px] text-slate-500">
                  ({formatLuxRange(check.minLux, check.maxLux)})
                </span>
              </div>
            </div>
          ))}
        </div>

        <div className="mt-5 space-y-2.5">
          {onNextChallenge && (
            <button
              type="button"
              onClick={onNextChallenge}
              className="flex min-h-[42px] w-full items-center justify-center gap-2 rounded-lg bg-amber-500 px-4 py-2 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer"
            >
              <span>{nextChallengeLabel ?? 'Next Challenge'}</span>
              <ArrowRight className="h-4 w-4" />
            </button>
          )}
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onContinue}
              className="flex min-h-[42px] flex-1 items-center justify-center rounded-lg bg-emerald-500/20 px-4 py-2 text-sm font-semibold text-emerald-200 ring-1 ring-inset ring-emerald-400/45 transition-colors hover:bg-emerald-500/30 cursor-pointer"
            >
              Keep Editing
            </button>
            {onResetLevel && (
              <button
                type="button"
                onClick={onResetLevel}
                title="Reset level"
                aria-label="Reset level"
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-3 py-2 text-sm font-medium text-slate-200 ring-1 ring-inset ring-slate-700/80 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>Reset</span>
              </button>
            )}
            {onBackToChallenges ? (
              <button
                type="button"
                onClick={onBackToChallenges}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 ring-1 ring-inset ring-slate-700/80 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <List className="h-4 w-4" />
                <span>Challenges</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={onMainMenu}
                className="flex min-h-[42px] items-center justify-center gap-1.5 rounded-lg bg-slate-900 px-4 py-2 text-sm font-medium text-slate-200 ring-1 ring-inset ring-slate-700/80 transition-colors hover:bg-slate-800 hover:text-white cursor-pointer"
              >
                <Home className="h-4 w-4" />
                <span>Menu</span>
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
