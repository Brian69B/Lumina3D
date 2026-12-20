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
  formatTimeOfDay,
  getTimeOfDayKelvin,
  getTimeOfDayPhaseLabel,
  isUiDisabled,
  LightFixture,
  MAX_TIME_OF_DAY,
  MIN_TIME_OF_DAY,
  PhotometricStats,
  TIME_OF_DAY_OPTIONS,
  UiElementId,
  ViewportSettings,
  WEATHER_OPTIONS,
} from '../types/lighting';
import { getFixtureHex } from '../utils/photometrics';

interface TopTelemetryBarProps {
  activeFixture: LightFixture | undefined;
  fixtureCount: number;
  stats: PhotometricStats;
  settings: ViewportSettings;
  onUpdateSettings: (patch: Partial<ViewportSettings>) => void;
  showLuxHeatmap: boolean;
  luxThreshold: number;
  moveSpeed: number;
  speedHighlighted: boolean;
  onExportSceneJson: () => void;
  onExportPhotometricCsv: () => void;
  onExportSnapshotPng: () => void;
  onImportSceneFile: (file: File) => void;
  onOpenMenu?: () => void;
  disabledUi?: UiElementId[];
}

export const TopTelemetryBar = memo(function TopTelemetryBar({
  activeFixture,
  fixtureCount,
  stats,
  settings,
  onUpdateSettings,
  showLuxHeatmap,
  luxThreshold,
  moveSpeed,
  speedHighlighted,
  onExportSceneJson,
  onExportPhotometricCsv,
  onExportSnapshotPng,
  onImportSceneFile,
  onOpenMenu,
  disabledUi,
}: TopTelemetryBarProps) {
  const hideTelemetry = isUiDisabled(disabledUi, 'telemetry');
  const hideTimeWeather = isUiDisabled(disabledUi, 'timeWeather');
  const hideExportMenu = isUiDisabled(disabledUi, 'exportMenu');
  const hideImportScene = isUiDisabled(disabledUi, 'importScene');
  const [exportOpen, setExportOpen] = useState(false);
  const [atmosphereOpen, setAtmosphereOpen] = useState(false);
  const exportMenuRef = useRef<HTMLDivElement | null>(null);
  const atmosphereMenuRef = useRef<HTMLDivElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!exportOpen && !atmosphereOpen) return;
    const handleOutside = (e: PointerEvent) => {
      const target = e.target as Node;
      if (
        exportOpen &&
        exportMenuRef.current &&
        !exportMenuRef.current.contains(target)
      ) {
        setExportOpen(false);
      }
      if (
        atmosphereOpen &&
        atmosphereMenuRef.current &&
        !atmosphereMenuRef.current.contains(target)
      ) {
        setAtmosphereOpen(false);
      }
    };
    const handleEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setExportOpen(false);
        setAtmosphereOpen(false);
      }
    };
    window.addEventListener('pointerdown', handleOutside);
    window.addEventListener('keydown', handleEsc);
    return () => {
      window.removeEventListener('pointerdown', handleOutside);
      window.removeEventListener('keydown', handleEsc);
    };
  }, [exportOpen, atmosphereOpen]);

  const activeColor = activeFixture ? getFixtureHex(activeFixture) : '#f59e0b';
  const isThresholdOff = luxThreshold <= 0;
  const thresholdLabel = isThresholdOff
    ? 'Off'
    : luxThreshold < 10 && !Number.isInteger(luxThreshold)
      ? luxThreshold.toFixed(1)
      : Math.round(luxThreshold).toLocaleString();
  const scaleMax = Math.round(Math.max(luxThreshold * 16, 250));
  const meetsThreshold =
    !isThresholdOff && stats.cursorLux !== null && stats.cursorLux >= luxThreshold;

  const formattedTime = formatTimeOfDay(settings.timeOfDay);
  const phaseLabel = getTimeOfDayPhaseLabel(settings.timeOfDay);
  const ambientKelvin = getTimeOfDayKelvin(settings.timeOfDay);
  const TimeIcon =
    settings.timeOfDay < 7.5
      ? Sunrise
      : settings.timeOfDay < 17.5
        ? Sun
        : settings.timeOfDay < 19.6
          ? Sunset
          : Moon;
  const timeIconTone =
    settings.timeOfDay < 7.5
      ? 'text-amber-300'
      : settings.timeOfDay < 17.5
        ? 'text-sky-300'
        : settings.timeOfDay < 19.6
          ? 'text-orange-400'
          : 'text-indigo-300';

  const WeatherIcon =
    settings.weather === 'clear'
      ? settings.ambientMode === 'night' || settings.ambientMode === 'twilight'
        ? Moon
        : Sun
      : settings.weather === 'foggy'
        ? CloudFog
        : settings.weather === 'rainy'
          ? CloudRain
          : settings.weather === 'stormy'
            ? CloudLightning
            : Snowflake;
  const weatherLabel =
    WEATHER_OPTIONS.find((w) => w.id === settings.weather)?.label ?? settings.weather;

  return (
    <header className="pointer-events-auto relative z-20 flex h-12 w-full items-center justify-between gap-2.5 border-b border-slate-800/80 bg-[#0b0e17]/95 px-3 sm:gap-3 sm:px-5">
      {/* Zone 1: Brand Lockup (returns to main menu at /) */}
      <div className="flex items-center gap-2.5 min-w-0">
        {onOpenMenu ? (
          <a
            href="/"
            onClick={(e) => {
              e.preventDefault();
              onOpenMenu();
            }}
            className="flex min-h-[34px] items-center gap-2 rounded-md pr-2 text-slate-100 transition-colors hover:text-amber-300 shrink-0"
            title="Return to main menu"
          >
            <img
              src="/assets/app-icon.png"
              alt="LuminaStreet 3D"
              className="h-6 w-6 rounded-md object-cover shadow-sm shrink-0"
            />
            <span className="text-sm font-semibold tracking-tight whitespace-nowrap shrink-0">
              LuminaStreet 3D
            </span>
          </a>
        ) : (
          <>
            <img
              src="/assets/app-icon.png"
              alt="LuminaStreet 3D"
              className="h-6 w-6 rounded-md object-cover shadow-sm shrink-0"
            />
            <span className="text-sm font-semibold tracking-tight text-slate-100 whitespace-nowrap shrink-0">
              LuminaStreet 3D
            </span>
          </>
        )}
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

      {/* Zone 2: Time & Weather Top Tab + Photometric Readouts + File Menu */}
      <div className="flex items-center gap-2.5 sm:gap-4 shrink-0">
        {!hideTelemetry && (
          <>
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
              {isThresholdOff ? (
                <>
                  <span className="text-[11px] text-slate-400">Thresh</span>
                  <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-slate-500">
                    Off
                  </span>
                </>
              ) : (
                <>
                  <span className="text-[11px] text-slate-400">≥{thresholdLabel} lx</span>
                  <span className="font-mono-tabular text-xs sm:text-sm font-semibold text-slate-200">
                    {stats.footprintAreaSqM.toLocaleString()}{' '}
                    <span className="text-[11px] font-normal text-slate-400">m²</span>
                  </span>
                </>
              )}
            </div>

            {showLuxHeatmap && !isThresholdOff && (
              <div className="hidden 2xl:flex items-center gap-1.5 text-[10px] font-mono-tabular text-slate-400 whitespace-nowrap">
                <span>{thresholdLabel}</span>
                <div
                  className="h-1.5 w-14 rounded-sm"
                  style={{
                    background:
                      'linear-gradient(90deg, #0f6be0 0%, #0ac7e6 25%, #24d67a 50%, #faa814 75%, #fff2c7 100%)',
                  }}
                  aria-label={`Lux isoline scale from ${thresholdLabel} to ${scaleMax.toLocaleString()}+ lux`}
                />
                <span>{scaleMax.toLocaleString()}+ lx</span>
              </div>
            )}
          </>
        )}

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

        {/* Time & Weather Top Tab */}
        {!hideTimeWeather && (
        <div ref={atmosphereMenuRef} className="relative">
          <button
            type="button"
            aria-expanded={atmosphereOpen}
            aria-haspopup="dialog"
            onClick={() => {
              setExportOpen(false);
              setAtmosphereOpen((o) => !o);
            }}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-md border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              atmosphereOpen
                ? 'border-amber-500/65 bg-amber-500/15 text-amber-100'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:bg-slate-800 hover:text-white'
            }`}
            title="Time of Day & Weather"
          >
            <TimeIcon className={`h-4 w-4 shrink-0 ${timeIconTone}`} aria-hidden="true" />
            <span className="font-mono-tabular">{formattedTime}</span>
            <span className="hidden md:inline text-slate-500">·</span>
            <WeatherIcon className="hidden md:inline h-4 w-4 text-cyan-300 shrink-0" aria-hidden="true" />
            <span className="hidden md:inline text-slate-200">Time &amp; Weather</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </button>

          {atmosphereOpen && (
            <div
              role="dialog"
              aria-label="Time & Weather"
              className="dock-scroll fixed right-3 top-[54px] z-40 max-h-[calc(100vh-66px)] w-[min(calc(100vw-24px),520px)] overflow-y-auto rounded-xl border border-slate-700/90 bg-[#0b0e17]/98 p-4 shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-1.5"
            >
              {/* Time of Day */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <TimeIcon className={`h-4 w-4 shrink-0 ${timeIconTone}`} aria-hidden="true" />
                    <span className="text-xs font-semibold text-slate-200">
                      Time of Day
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2">
                    <span className="font-mono-tabular text-sm font-semibold text-slate-100">
                      {formattedTime}
                    </span>
                    <span className="text-xs text-slate-300">{phaseLabel}</span>
                    <span className="font-mono-tabular text-[11px] text-slate-400">
                      ~{ambientKelvin} K
                    </span>
                  </div>
                </div>

                <div className="space-y-1.5 rounded-lg border border-slate-800/80 bg-slate-900/65 p-3">
                  <input
                    id="top-time-of-day-slider"
                    type="range"
                    min={MIN_TIME_OF_DAY}
                    max={MAX_TIME_OF_DAY}
                    step={0.1}
                    value={settings.timeOfDay}
                    onChange={(e) =>
                      onUpdateSettings({ timeOfDay: parseFloat(e.target.value) })
                    }
                    aria-label="Time of day"
                    aria-valuetext={`${formattedTime} ${phaseLabel}, ${ambientKelvin} Kelvin`}
                    className="instrument-slider time-of-day-slider"
                  />
                  <div className="flex items-center justify-between text-[11px] font-mono-tabular text-slate-400">
                    <span>06:00 Dawn</span>
                    <span>12:00 Noon</span>
                    <span>18:30 Sunset</span>
                    <span>23:00 Night</span>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2 sm:grid-cols-6">
                  {TIME_OF_DAY_OPTIONS.map((opt) => {
                    const active = settings.ambientMode === opt.id;
                    const OptIcon =
                      opt.id === 'dawn'
                        ? Sunrise
                        : opt.id === 'morning' || opt.id === 'noon'
                          ? Sun
                          : opt.id === 'sunset'
                            ? Sunset
                            : Moon;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => onUpdateSettings({ ambientMode: opt.id })}
                        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'bg-amber-500/20 text-amber-200 ring-1 ring-inset ring-amber-500/50'
                            : 'bg-slate-900/90 text-slate-300 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <OptIcon className="h-3.5 w-3.5 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* Weather */}
              <div className="mt-4 space-y-2.5 border-t border-slate-800/80 pt-3.5">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold text-slate-200">
                    Weather Conditions
                  </span>
                  <span className="text-xs text-slate-400 capitalize">
                    {weatherLabel}
                  </span>
                </div>

                <div
                  className="grid grid-cols-2 gap-2 sm:grid-cols-5"
                  role="group"
                  aria-label="Weather"
                >
                  {WEATHER_OPTIONS.map((opt) => {
                    const active = settings.weather === opt.id;
                    const WIcon =
                      opt.id === 'clear'
                        ? settings.ambientMode === 'night' ||
                          settings.ambientMode === 'twilight'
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
                        onClick={() => onUpdateSettings({ weather: opt.id })}
                        className={`flex min-h-[40px] items-center justify-center gap-1.5 rounded-lg border px-2.5 py-2 text-xs font-medium transition-colors whitespace-nowrap ${
                          active
                            ? 'border-cyan-500/60 bg-cyan-500/18 text-cyan-100'
                            : 'border-slate-800/80 bg-slate-900/75 text-slate-300 hover:border-slate-700 hover:bg-slate-800 hover:text-white'
                        }`}
                      >
                        <WIcon className="h-4 w-4 shrink-0" />
                        <span>{opt.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}
        </div>
        )}

        {/* Export / Import File Menu */}
        {!hideExportMenu && (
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
            onClick={() => {
              setAtmosphereOpen(false);
              setExportOpen((o) => !o);
            }}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-md border px-2.5 sm:px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              exportOpen
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-700/80 bg-slate-900/90 text-slate-200 hover:border-slate-600 hover:bg-slate-800 hover:text-white'
            }`}
            title="Export scene, photometric report, or snapshot"
          >
            <Download className="h-4 w-4 text-cyan-400 shrink-0" />
            <span className="hidden sm:inline">Export</span>
            <ChevronDown className="h-3.5 w-3.5 text-slate-400 shrink-0" />
          </button>

          {exportOpen && (
            <div
              role="menu"
              aria-label="Export or import file"
              className="dock-scroll fixed right-3 top-[54px] z-40 max-h-[calc(100vh-66px)] w-64 overflow-y-auto rounded-xl border border-slate-700/90 bg-[#0b0e17]/98 p-2 shadow-2xl sm:absolute sm:right-0 sm:top-full sm:mt-1.5"
            >
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  onExportSceneJson();
                  setExportOpen(false);
                }}
                className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-800/85 active:bg-slate-800"
              >
                <FileJson className="h-4 w-4 text-amber-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    Export Scene (.json)
                  </div>
                  <div className="text-[11px] text-slate-400">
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
                className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-800/85 active:bg-slate-800"
              >
                <FileSpreadsheet className="h-4 w-4 text-emerald-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    Photometric Report (.csv)
                  </div>
                  <div className="text-[11px] text-slate-400">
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
                className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-800/85 active:bg-slate-800"
              >
                <Camera className="h-4 w-4 text-cyan-400 shrink-0" />
                <div className="min-w-0">
                  <div className="text-xs font-medium text-slate-100">
                    3D Viewport Snapshot (.png)
                  </div>
                  <div className="text-[11px] text-slate-400">
                    High-res image of current view
                  </div>
                </div>
              </button>

              {!hideImportScene && (
                <>
                  <div className="my-1.5 border-t border-slate-800/90" />

                  <button
                    type="button"
                    role="menuitem"
                    onClick={() => {
                      setExportOpen(false);
                      importInputRef.current?.click();
                    }}
                    className="flex min-h-[48px] w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left transition-colors hover:bg-slate-800/85 active:bg-slate-800"
                  >
                    <Upload className="h-4 w-4 text-slate-300 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-slate-100">
                        Import Scene (.json)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Load a saved scene file
                      </div>
                    </div>
                  </button>
                </>
              )}
            </div>
          )}
        </div>
        )}
      </div>
    </header>
  );
});
