import { type DragEvent, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  FileJson,
  Grid3X3,
  Layers,
  Lightbulb,
  MapPin,
  Moon,
  Sun,
  Upload,
  X,
} from 'lucide-react';
import { SCENE_PRESETS } from '../utils/photometrics';
import { parseImportedSceneJson } from '../utils/sceneExport';
import type { ImportedSceneData } from './MainMenuPage';
import { StreetPanoramaCanvas } from './StreetPanoramaCanvas';

type LoadTab = 'presets' | 'blank' | 'file';

interface LoadGamePageProps {
  onBackToMenu: () => void;
  onSelectPreset: (presetId: string) => void;
  onLoadScene: (scene: ImportedSceneData) => void;
}

export function LoadGamePage({
  onBackToMenu,
  onSelectPreset,
  onLoadScene,
}: LoadGamePageProps) {
  const [activeTab, setActiveTab] = useState<LoadTab>('presets');
  const [blankTime, setBlankTime] = useState<'night' | 'noon'>('night');
  const [isDragging, setIsDragging] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const handleFileSelected = (file: File) => {
    setLoadError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const imported = parseImportedSceneJson(text);
        onLoadScene(imported);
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

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (file) {
      handleFileSelected(file);
    }
  };

  const handleLaunchBlank = () => {
    onLoadScene({
      activePresetId: 'blank',
      fixtures: [],
      targets: [],
      settings: {
        ambientMode: blankTime === 'night' ? 'night' : 'noon',
        timeOfDay: blankTime === 'night' ? 23.0 : 13.0,
        weather: 'clear',
        showGrid: true,
        showLuxHeatmap: false,
        showBeamEnvelope: true,
        luxThreshold: 2.0,
      },
    });
  };

  const tabs: ReadonlyArray<{ id: LoadTab; label: string; icon: typeof Layers }> = [
    { id: 'presets', label: 'Presets', icon: Layers },
    { id: 'blank', label: 'Blank', icon: Grid3X3 },
    { id: 'file', label: 'From File', icon: Upload },
  ];

  return (
    <div className="relative h-screen w-screen overflow-hidden bg-[#07090E] text-slate-100 select-none">
      {/* Live 360° 3D panorama background */}
      <StreetPanoramaCanvas />

      {/* Readability scrim */}
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 bg-gradient-to-b from-[#07090E]/82 via-[#07090E]/74 to-[#07090E]/88"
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

      {/* Main Content */}
      <main className="relative z-10 h-[calc(100vh-70px)] overflow-y-auto px-6 pb-12 sm:px-10">
        <div className="mx-auto max-w-5xl pt-2">
          <div className="mb-6 space-y-1.5">
            <h1 className="text-3xl font-bold tracking-tight text-white sm:text-4xl">
              Load Game
            </h1>
            <p className="max-w-xl text-sm text-slate-300 sm:text-base">
              Pick a built-in preset map, start fresh on a blank ground plane, or
              import a saved JSON scene file.
            </p>
          </div>

          {/* Source Switcher Tabs */}
          <div
            role="tablist"
            aria-label="Load game source"
            className="mb-6 inline-flex flex-wrap gap-2 rounded-lg border border-slate-700/80 bg-[#0b0e17]/88 p-1.5 backdrop-blur-md"
          >
            {tabs.map((tab) => {
              const Icon = tab.icon;
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  role="tab"
                  type="button"
                  aria-selected={active}
                  onClick={() => {
                    setActiveTab(tab.id);
                    setLoadError(null);
                  }}
                  className={`flex min-h-[38px] items-center gap-2 rounded-md px-4 py-2 text-xs font-semibold transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-amber-500 text-slate-950'
                      : 'text-slate-300 hover:bg-slate-800/80 hover:text-white'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                </button>
              );
            })}
          </div>

          {/* Tab Panel: Presets */}
          {activeTab === 'presets' && (
            <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:grid-cols-3">
              {SCENE_PRESETS.map((preset) => (
                <article
                  key={preset.id}
                  className="flex flex-col justify-between rounded-xl border border-slate-700/80 bg-[#0b0e17]/86 p-5 backdrop-blur-md transition-colors hover:border-amber-400/55"
                >
                  <div>
                    <h2 className="text-lg font-bold tracking-tight text-white">
                      {preset.name}
                    </h2>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">
                      {preset.subtitle}
                    </p>
                  </div>

                  <div className="mt-4 space-y-3 border-t border-slate-800/80 pt-3.5">
                    <div className="flex items-center gap-4 text-[11px] text-slate-300">
                      <span className="inline-flex items-center gap-1">
                        <Lightbulb className="h-3.5 w-3.5 text-amber-400" />
                        {preset.fixtures.length}{' '}
                        {preset.fixtures.length === 1 ? 'light' : 'lights'}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="h-3.5 w-3.5 text-sky-300" />
                        {preset.targets.length} objects
                      </span>
                    </div>

                    <button
                      type="button"
                      onClick={() => onSelectPreset(preset.id)}
                      className="flex min-h-[40px] w-full items-center justify-between rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer"
                    >
                      <span>Load Preset</span>
                      <ArrowRight className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </article>
              ))}
            </div>
          )}

          {/* Tab Panel: Blank */}
          {activeTab === 'blank' && (
            <div className="max-w-lg rounded-xl border border-slate-700/80 bg-[#0b0e17]/88 p-6 backdrop-blur-md">
              <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-lg bg-amber-500/15 ring-1 ring-amber-400/35">
                <Grid3X3 className="h-6 w-6 text-amber-300" />
              </div>
              <h2 className="text-xl font-bold tracking-tight text-white">
                Start from a Blank Map
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-slate-300">
                Opens an empty ground grid with no lights, roads, or buildings so
                you can build any street layout from scratch.
              </p>

              <div className="mt-5 space-y-2">
                <div className="text-xs font-semibold text-slate-300">
                  Starting Time of Day
                </div>
                <div className="grid grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => setBlankTime('night')}
                    className={`flex min-h-[42px] items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      blankTime === 'night'
                        ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    <Moon className="h-4 w-4" />
                    <span>Night (23:00)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBlankTime('noon')}
                    className={`flex min-h-[42px] items-center justify-center gap-2 rounded-md border px-3 py-2 text-xs font-semibold transition-colors cursor-pointer ${
                      blankTime === 'noon'
                        ? 'border-amber-400 bg-amber-500/15 text-amber-200'
                        : 'border-slate-700/80 bg-slate-900/70 text-slate-300 hover:border-slate-500 hover:text-white'
                    }`}
                  >
                    <Sun className="h-4 w-4" />
                    <span>Midday (13:00)</span>
                  </button>
                </div>
              </div>

              <button
                type="button"
                onClick={handleLaunchBlank}
                className="mt-6 flex min-h-[44px] w-full items-center justify-between rounded-md bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer"
              >
                <span>Create Blank Map</span>
                <ArrowRight className="h-4 w-4" />
              </button>
            </div>
          )}

          {/* Tab Panel: From File */}
          {activeTab === 'file' && (
            <div className="max-w-xl space-y-4">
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

              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={handleDrop}
                className={`flex flex-col items-center justify-center rounded-xl border-2 border-dashed p-10 text-center backdrop-blur-md transition-colors ${
                  isDragging
                    ? 'border-amber-400 bg-amber-500/12'
                    : 'border-slate-600/80 bg-[#0b0e17]/88 hover:border-amber-400/60'
                }`}
              >
                <div className="mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-amber-500/15 ring-1 ring-amber-400/35">
                  <FileJson className="h-7 w-7 text-amber-300" />
                </div>
                <h2 className="text-xl font-bold tracking-tight text-white">
                  Import a Scene File
                </h2>
                <p className="mt-1.5 max-w-sm text-sm text-slate-300">
                  Drag and drop an exported{' '}
                  <span className="font-mono text-slate-200">.json</span> file
                  here, or browse your computer.
                </p>

                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="mt-6 inline-flex min-h-[42px] items-center gap-2 rounded-md bg-amber-500 px-5 py-2.5 text-sm font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 cursor-pointer"
                >
                  <Upload className="h-4 w-4" />
                  <span>Choose JSON File</span>
                </button>
              </div>

              {loadError && (
                <div
                  role="alert"
                  className="flex items-center justify-between gap-2 rounded-md border border-rose-500/50 bg-[#0b0e17]/95 px-4 py-3 text-xs text-rose-200"
                >
                  <span className="min-w-0">{loadError}</span>
                  <button
                    type="button"
                    onClick={() => setLoadError(null)}
                    aria-label="Dismiss load error"
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-rose-300 hover:bg-rose-500/20 cursor-pointer"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}
            </div>
          )}
        </div>
      </main>
    </div>
  );
}
