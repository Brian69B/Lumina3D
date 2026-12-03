import { memo, useEffect, useRef, useState } from 'react';
import {
  Camera,
  ChevronDown,
  CloudFog,
  CloudLightning,
  CloudRain,
  Download,
  FileJson,
  FileSpreadsheet,
  Moon,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
  Upload,
} from 'lucide-react';
import {
  AmbientMode,
  formatTimeOfDay,
  getTimeOfDayKelvin,
  getTimeOfDayPhaseLabel,
  LightFixture,
  MAX_TIME_OF_DAY,
  MIN_TIME_OF_DAY,
  PhotometricStats,
  WEATHER_OPTIONS,
  WeatherMode,
} from '../types/lighting';
import { getFixtureHex } from '../utils/photometrics';

interface TopTelemetryBarProps {
  activeFixture: LightFixture | undefined;
  fixtureCount: number;
  stats: PhotometricStats;
  showLuxHeatmap: boolean;
  luxThreshold: number;
  moveSpeed: number;
  speedHighlighted: boolean;
  timeOfDay: number;
  ambientMode: AmbientMode;
  weather: WeatherMode;
  onTimeOfDayChange: (timeOfDay: number) => void;
  onWeatherChange: (weather: WeatherMode) => void;
  onExportSceneJson: () => void;
  onExportPhotometricCsv: () => void;
  onExportSnapshotPng: () => void;
  onImportSceneFile: (file: File) => void;
}

const WEATHER_SHORT_LABELS: Record<WeatherMode, string> = {
  clear: 'Clear',
  foggy: 'Fog',
  rainy: 'Rain',
  stormy: 'Storm',
  snowing: 'Snow',
};

export const TopTelemetryBar = memo(function TopTelemetryBar({
  activeFixture,
  fixtureCount,
  stats,
  showLuxHeatmap,
  luxThreshold,
  moveSpeed,
  speedHighlighted,
  timeOfDay,
  ambientMode,
  weather,
  onTimeOfDayChange,
  onWeatherChange,
  onExportSceneJson,
  onExportPhotometricCsv,
  onExportSnapshotPng,
  onImportSceneFile,
}: TopTelemetryBarProps) {
  const [exportOpen, setExportOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!exportOpen) return;
    const handleOutside = (e: PointerEvent) => {
      if (exportMenuRef.current && !exportMenuRef.current.contains(e.target as Node)) {
        setExportOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setExportOpen(false);
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [exportOpen]);

  const activeColor = activeFixture ? getFixtureHex(activeFixture) : '#f59e0b';
  const thresholdLabel = Number.isInteger(luxThreshold)
    ? luxThreshold.toFixed(0)
    : luxThreshold.toFixed(1);
  const scaleMax = Math.round(Math.max(luxThreshold * 16, 250));
  const meetsThreshold = stats.cursorLux !== null && stats.cursorLux >= luxThreshold;

  const formattedTime = formatTimeOfDay(timeOfDay);
  const phaseLabel = getTimeOfDayPhaseLabel(timeOfDay);
  const ambientKelvin = getTimeOfDayKelvin(timeOfDay);
  const TimeIcon =
    timeOfDay < 7.5
      ? Sunrise
      : timeOfDay < 17.5
        ? Sun
        : timeOfDay < 19.6
          ? Sunset
          : Moon;
  const iconTone =
    timeOfDay < 7.5
      ? 'text-amber-300'
      : timeOfDay < 17.5
        ? 'text-sky-300'
        : timeOfDay < 19.6
          ? 'text-orange-400'
          : 'text-indigo-300';

  return (
    <header className="pointer-events-auto relative z-20 flex h-11 w-full items-center justify-between gap-4 border-b border-slate-800/80 bg-[#0b0e17]/95 px-3 sm:px-5">
      {/* Zone 1: Brand Lockup */}
      <div className="flex items-center gap-2.5 min-w-0">
        <img
          src="/assets/app-icon.png"
          alt="LuminaStreet 3D"
          className="h-6 w-6 rounded-md object-cover shadow-sm shrink-0"
        />
        <span className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          LuminaStreet 3D
        </span>
        {activeFixture && (
          <div className="hidden 2xl:flex items-center gap-1.5 text-xs text-slate-400 whitespace-nowrap min-w-0 pl-1">
            <span
              className="inline-block h-2 w-2 rounded-xs shrink-0"
              style={{ backgroundColor: activeColor }}
              aria-hidden="true"
            />
            <span className="text-slate-300 truncate max-w-[140px]">
              {activeFixture.name}
            </span>
            {fixtureCount > 1 && (
              <span className="font-mono-tabular text-[11px] text-slate-500">
                · {fixtureCount} lights
              </span>
            )}
          </div>
        )}
      </div>

      {/* Zone 2: Atmosphere Controls (Time of Day + Weather) */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="flex items-center gap-2 rounded-md bg-slate-900/75 px-2.5 py-1 whitespace-nowrap"
          title={`Time of day: ${formattedTime} (${phaseLabel}, ~${ambientKelvin} K ambient)`}
        >
          <TimeIcon className={`h-3.5 w-3.5 shrink-0 ${iconTone}`} aria-hidden="true" />
          <input
            id="top-time-of-day-slider"
            type="range"
            min={MIN_TIME_OF_DAY}
            max={MAX_TIME_OF_DAY}
            step={0.1}
            value={timeOfDay}
            onChange={(e) => onTimeOfDayChange(parseFloat(e.target.value))}
            aria-label="Time of day"
            aria-valuetext={`${formattedTime} ${phaseLabel}, ${ambientKelvin} Kelvin`}
            className="instrument-slider time-of-day-slider w-20 sm:w-24"
          />
          <div className="flex items-baseline gap-1 min-w-[74px]">
            <span className="font-mono-tabular text-xs font-semibold text-slate-100">
              {formattedTime}
            </span>
            <span className="text-[11px] text-slate-400">
              {phaseLabel}
            </span>
          </div>
        </div>

        <div
          className="hidden md:flex items-center gap-0.5 rounded-md bg-slate-900/75 p-0.5"
          role="group"
          aria-label="Weather"
        >
          {WEATHER_OPTIONS.map((opt) => {
            const active = weather === opt.id;
            const Icon =
              opt.id === 'clear'
                ? ambientMode === 'night' || ambientMode === 'twilight'
                  ? Moon
                  : Sun
                : opt.id === 'foggy'
                  ? CloudFog
                  : opt.id === 'rainy'
                    ? CloudRain
                    : opt.id === 'stormy'
                      ? CloudLightning
                      : Snowflake;
            return (
              <button
                key={opt.id}
                type="button"
                aria-pressed={active}
                title={`Weather: ${opt.label}`}
                onClick={() => onWeatherChange(opt.id)}
                className={`flex items-center gap-1 rounded px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                  active
                    ? 'bg-cyan-500/20 text-cyan-200'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span className="hidden xl:inline">{WEATHER_SHORT_LABELS[opt.id]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Zone 3: Key Photometric Readouts & File Menu */}
      <div className="flex items-center gap-4 shrink-0">
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-[11px] text-slate-400">Probe</span>
          {stats.cursorLux !== null && stats.cursorWorld ? (
            <span
              className={`font-mono-tabular text-xs sm:text-sm font-semibold ${
                meetsThreshold ? 'text-cyan-400' : 'text-slate-200'
              }`}
              title={`Ground coordinates (${stats.cursorWorld.x.toFixed(1)}, ${stats.cursorWorld.z.toFixed(1)}m)`}
            >
              {stats.cursorLux >= 100
                ? stats.cursorLux.toFixed(0)
                : stats.cursorLux.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-400">lx</span>
            </span>
          ) : (
            <span className="font-mono-tabular text-xs text-slate-500">— lx</span>
          )}
        </div>

        <div className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-[11px] text-slate-400">Peak</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-amber-400">
            {stats.peakGroundLux >= 100
              ? stats.peakGroundLux.toFixed(0)
              : stats.peakGroundLux.toFixed(1)}{' '}
            <span className="text-[11px] font-normal text-slate-400">lx</span>
          </span>
        </div>

        <div className="hidden lg:flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-[11px] text-slate-400">≥{thresholdLabel} lx</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-slate-200">
            {stats.footprintAreaSqM.toLocaleString()}{' '}
            <span className="text-[11px] font-normal text-slate-400">m²</span>
          </span>
        </div>

        {speedHighlighted && (
          <div
            className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap"
            title="Camera fly & pan speed (keys 1–9)"
          >
            <span className="text-[11px] text-slate-400">Fly</span>
            <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-amber-400">
              {moveSpeed.toFixed(1)}×
            </span>
          </div>
        )}

        {showLuxHeatmap && (
          <div className="hidden 2xl:flex items-center gap-1.5 text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap">
            <span>{thresholdLabel}</span>
            <div
              className="h-1.5 w-14 rounded-sm"
              style={{
                background:
                  'linear-gradient(90deg, #0f6be0 0%, #0ac7e6 25%, #24d67a 50%, #faa814 75%, #fff2c7 100%)',
              }}
              aria-label={`Lux isoline scale from ${thresholdLabel} to ${scaleMax}+ lux`}
            />
            <span>{scaleMax}+ lx</span>
          </div>
        )}

        {/* Export / Import File Menu */}
        <div ref={exportMenuRef} className="relative">
          <input
            ref={importInputRef}
            type="file"
            accept=".json,application/json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) {
                onImportSceneFile(file);
              }
              e.target.value = '';
            }}
          />
          <button
            type="button"
            aria-expanded={exportOpen}
            aria-haspopup="menu"
            onClick={() => setExportOpen((o) => !o)}
            className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
              exportOpen
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:bg-slate-800 hover:text-white'
            }`}
            title="Export scene, photometric report, or snapshot"
          >
            <Download className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
            <span className="hidden sm:inline">Export</span>
            <ChevronDown className="h-3 w-3 text-slate-400 shrink-0" />
          </button>

          {exportOpen && (
            <div
              role="menu"
              aria-label="Export or import file"
              className="absolute right-0 top-full z-40 mt-1.5 w-60 rounded-lg border border-slate-700/90 bg-[#0b0e17]/98 p-1.5 shadow-2xl backdrop-blur-md"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportSceneJson();
                  setExportOpen(false);
                }}
                className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-slate-800/85"
              >
                <FileJson className="mt-0.5 h-4 w-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    Export Scene (.json)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Lights, objects, and settings
                  </div>
                </div>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportPhotometricCsv();
                  setExportOpen(false);
                }}
                className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-slate-800/85"
              >
                <FileSpreadsheet className="mt-0.5 h-4 w-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    Photometric Report (.csv)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Fixture specs & lux summary
                  </div>
                </div>
              </button>

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportSnapshotPng();
                  setExportOpen(false);
                }}
                className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-slate-800/85"
              >
                <Camera className="mt-0.5 h-4 w-4 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    3D Viewport Snapshot (.png)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    High-res image of current view
                  </div>
                </div>
              </button>

              <div className="my-1 border-t border-slate-800/90" />

              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setExportOpen(false);
                  importInputRef.current?.click();
                }}
                className="flex w-full items-start gap-2.5 rounded-md px-2.5 py-2 text-left transition-colors hover:bg-slate-800/85"
              >
                <Upload className="mt-0.5 h-4 w-4 text-slate-300 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    Import Scene (.json)
                  </div>
                  <div className="text-[10px] text-slate-400">
                    Load a saved scene file
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </div>
    </header>
  );
});
