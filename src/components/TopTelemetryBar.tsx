import { memo } from 'react';
import {
  CloudFog,
  CloudLightning,
  CloudRain,
  Moon,
  Snowflake,
  Sun,
  Sunrise,
  Sunset,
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
}: TopTelemetryBarProps) {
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
    <header className="pointer-events-auto relative z-20 flex h-12 w-full items-center justify-between gap-3 border-b border-slate-800/90 bg-[#0b0e17]/95 px-3 sm:px-5">
      {/* Zone 1: Brand & Active Fixture Summary */}
      <div className="flex items-center gap-2.5 min-w-0">
        <img
          src="/assets/aistudio/img_7223797c.jpg"
          alt="LuminaStreet 3D"
          className="h-7 w-7 rounded-lg border border-amber-500/35 object-cover shadow-sm shrink-0"
        />
        <span className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
          LuminaStreet 3D
        </span>
        {activeFixture && (
          <div className="hidden 2xl:flex items-center gap-2 border-l border-slate-800/90 pl-3 text-xs text-slate-400 whitespace-nowrap min-w-0">
            <span
              className="inline-block h-2.5 w-2.5 rounded-xs border border-white/20 shrink-0"
              style={{ backgroundColor: activeColor }}
              aria-hidden="true"
            />
            <span className="font-medium text-slate-200 truncate max-w-[140px]">
              {activeFixture.name}
            </span>
            <span className="font-mono-tabular text-slate-400">
              {activeFixture.height.toFixed(1)}m · {activeFixture.angleRange}° ·{' '}
              {activeFixture.useCustomColor
                ? activeFixture.customColor.toUpperCase()
                : `${activeFixture.kelvin}K`}
            </span>
            {fixtureCount > 1 && (
              <span className="font-mono-tabular text-[11px] text-slate-500">
                ({fixtureCount} lights)
              </span>
            )}
          </div>
        )}
      </div>

      {/* Zone 2: Atmosphere Controls (Time of Day + Weather) */}
      <div className="flex items-center gap-2.5 shrink-0">
        <div
          className="flex items-center gap-2 rounded-md border border-slate-800/90 bg-slate-900/70 px-2.5 py-1 whitespace-nowrap"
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
          <div className="flex items-baseline gap-1 min-w-[78px]">
            <span className="font-mono-tabular text-xs font-semibold text-slate-100">
              {formattedTime}
            </span>
            <span className="text-[11px] font-medium text-slate-400">
              {phaseLabel}
            </span>
          </div>
        </div>

        <div
          className="hidden md:flex items-center gap-0.5 rounded-md border border-slate-800/90 bg-slate-900/70 p-0.5"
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
                    ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-500/50'
                    : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-100'
                }`}
              >
                <Icon className="h-3 w-3 shrink-0" />
                <span className="hidden lg:inline">{WEATHER_SHORT_LABELS[opt.id]}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Zone 3: Live Photometric Telemetry */}
      <div className="flex items-center gap-3.5 lg:gap-4 shrink-0">
        {/* Live Cursor Lux Probe */}
        <div className="flex items-baseline gap-1.5 whitespace-nowrap">
          <span className="text-[11px] font-medium text-slate-400">Probe</span>
          {stats.cursorLux !== null && stats.cursorWorld ? (
            <span
              className={`font-mono-tabular text-xs sm:text-sm font-semibold ${
                meetsThreshold ? 'text-cyan-400' : 'text-slate-300'
              }`}
            >
              {stats.cursorLux >= 100
                ? stats.cursorLux.toFixed(0)
                : stats.cursorLux.toFixed(1)}{' '}
              <span className="text-[11px] font-normal text-slate-400">lx</span>
              <span className="hidden xl:inline ml-1.5 text-[10px] font-normal text-slate-500">
                ({stats.cursorWorld.x.toFixed(1)}, {stats.cursorWorld.z.toFixed(1)}m)
              </span>
            </span>
          ) : (
            <span className="font-mono-tabular text-xs text-slate-500">— lx</span>
          )}
        </div>

        {/* Peak Ground Lux */}
        <div className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap border-l border-slate-800/80 pl-3.5">
          <span className="text-[11px] font-medium text-slate-400">Peak</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-amber-400">
            {stats.peakGroundLux >= 100
              ? stats.peakGroundLux.toFixed(0)
              : stats.peakGroundLux.toFixed(1)}{' '}
            <span className="text-[11px] font-normal text-slate-400">lx</span>
          </span>
        </div>

        {/* Lit Footprint Area */}
        <div className="hidden lg:flex items-baseline gap-1.5 whitespace-nowrap border-l border-slate-800/80 pl-3.5">
          <span className="text-[11px] font-medium text-slate-400">
            Area ≥{thresholdLabel}
          </span>
          <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-slate-200">
            {stats.footprintAreaSqM.toLocaleString()}{' '}
            <span className="text-[11px] font-normal text-slate-400">m²</span>
          </span>
        </div>

        {/* Beam Center Throw */}
        <div className="hidden xl:flex items-baseline gap-1.5 whitespace-nowrap border-l border-slate-800/80 pl-3.5">
          <span className="text-[11px] font-medium text-slate-400">Throw</span>
          <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-slate-200">
            {stats.centerThrowDistM !== null
              ? `${stats.centerThrowDistM.toFixed(1)} m`
              : 'Horizon+'}
          </span>
        </div>

        {/* Camera Fly Speed */}
        <div
          className="hidden sm:flex items-baseline gap-1.5 whitespace-nowrap border-l border-slate-800/80 pl-3.5"
          title="Camera fly & pan speed (press keys 1–9)"
        >
          <span className="text-[11px] font-medium text-slate-400">Fly</span>
          <span
            className={`font-mono-tabular text-xs sm:text-sm font-semibold transition-colors ${
              speedHighlighted ? 'text-amber-400' : 'text-slate-200'
            }`}
          >
            {moveSpeed.toFixed(1)}×
          </span>
        </div>

        {/* Lux Isoline Legend */}
        {showLuxHeatmap && (
          <div className="hidden 2xl:flex items-center gap-1.5 text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap border-l border-slate-800/80 pl-3.5">
            <span>{thresholdLabel}</span>
            <div
              className="h-2 w-16 rounded-sm"
              style={{
                background:
                  'linear-gradient(90deg, #0f6be0 0%, #0ac7e6 25%, #24d67a 50%, #faa814 75%, #fff2c7 100%)',
              }}
              aria-label={`Lux isoline scale from ${thresholdLabel} to ${scaleMax}+ lux`}
            />
            <span>{scaleMax}+ lx</span>
          </div>
        )}
      </div>
    </header>
  );
});
