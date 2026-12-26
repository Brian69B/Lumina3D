import { useEffect, useState } from 'react';
import { Gauge, Keyboard, Mouse, Radar, RotateCcw, Settings } from 'lucide-react';
import {
  formatKeyCode,
  InputControlsConfig,
  KeybindAction,
  MAX_FPS_PRESETS,
  MAX_MAX_FPS,
  MAX_MOVE_SPEED,
  MAX_SIMULATION_DISTANCE,
  MIN_MAX_FPS,
  MIN_MOVE_SPEED,
  MIN_SIMULATION_DISTANCE,
  MouseDragButton,
  MOVE_SPEED_PRESETS,
  SIMULATION_DISTANCE_PRESETS,
} from '../types/lighting';

interface SettingsTabPanelProps {
  controlsConfig: InputControlsConfig;
  onUpdateControlsConfig: (next: InputControlsConfig) => void;
  onResetControlsConfig: () => void;
  hideControlsSubTab?: boolean;
}

type SettingsSubTab = 'general' | 'controls';

const MOUSE_BUTTON_OPTIONS: Array<{ id: MouseDragButton; label: string }> = [
  { id: 'left', label: 'Left' },
  { id: 'middle', label: 'Middle' },
  { id: 'right', label: 'Right' },
];

const KEYBIND_ROWS: Array<{ action: KeybindAction; label: string }> = [
  { action: 'moveForward', label: 'Move Forward' },
  { action: 'moveBackward', label: 'Move Backward' },
  { action: 'moveLeft', label: 'Strafe Left' },
  { action: 'moveRight', label: 'Strafe Right' },
  { action: 'moveUp', label: 'Camera Up' },
  { action: 'moveDown', label: 'Camera Down' },
  { action: 'rotate', label: 'Rotate +45°' },
  { action: 'delete', label: 'Delete Selected' },
  { action: 'toggleDock', label: 'Hide / Show Dock' },
];

export function SettingsTabPanel({
  controlsConfig,
  onUpdateControlsConfig,
  onResetControlsConfig,
  hideControlsSubTab = false,
}: SettingsTabPanelProps) {
  const [subTab, setSubTab] = useState<SettingsSubTab>('general');
  const [listeningAction, setListeningAction] = useState<KeybindAction | null>(null);

  const effectiveSubTab: SettingsSubTab = hideControlsSubTab ? 'general' : subTab;

  useEffect(() => {
    if (effectiveSubTab !== 'controls' && listeningAction) {
      setListeningAction(null);
    }
  }, [effectiveSubTab, listeningAction]);

  useEffect(() => {
    if (!listeningAction) return;

    const handleCaptureKeyDown = (e: KeyboardEvent) => {
      e.preventDefault();
      e.stopPropagation();

      if (e.code === 'Escape') {
        setListeningAction(null);
        return;
      }

      const prevCode = controlsConfig.keybinds[listeningAction];
      const nextKeybinds = { ...controlsConfig.keybinds };

      // If another action already uses this key, swap cleanly so bindings never conflict
      for (const row of KEYBIND_ROWS) {
        if (row.action !== listeningAction && nextKeybinds[row.action] === e.code) {
          nextKeybinds[row.action] = prevCode;
        }
      }
      nextKeybinds[listeningAction] = e.code;

      onUpdateControlsConfig({
        ...controlsConfig,
        keybinds: nextKeybinds,
      });
      setListeningAction(null);
    };

    window.addEventListener('keydown', handleCaptureKeyDown, { capture: true });
    return () => {
      window.removeEventListener('keydown', handleCaptureKeyDown, { capture: true });
    };
  }, [listeningAction, controlsConfig, onUpdateControlsConfig]);

  const handleSetRotateButton = (btn: MouseDragButton) => {
    if (btn === controlsConfig.rotateMouseButton) return;
    const nextPan =
      controlsConfig.panMouseButton === btn
        ? controlsConfig.rotateMouseButton
        : controlsConfig.panMouseButton;
    onUpdateControlsConfig({
      ...controlsConfig,
      rotateMouseButton: btn,
      panMouseButton: nextPan,
    });
  };

  const handleSetPanButton = (btn: MouseDragButton) => {
    if (btn === controlsConfig.panMouseButton) return;
    const nextRotate =
      controlsConfig.rotateMouseButton === btn
        ? controlsConfig.panMouseButton
        : controlsConfig.rotateMouseButton;
    onUpdateControlsConfig({
      ...controlsConfig,
      panMouseButton: btn,
      rotateMouseButton: nextRotate,
    });
  };

  return (
    <div
      className="space-y-3"
      data-keybind-capture={listeningAction ? 'true' : undefined}
    >
      {/* Sub-navigation inside Settings */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
        <div
          role="tablist"
          aria-label="Settings sections"
          className="inline-flex items-center gap-1 rounded-lg bg-slate-900 p-1"
        >
          <button
            type="button"
            role="tab"
            aria-selected={effectiveSubTab === 'general'}
            onClick={() => setSubTab('general')}
            className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
              effectiveSubTab === 'general'
                ? 'bg-amber-500 text-slate-950 font-semibold'
                : 'text-slate-300 hover:bg-slate-800 hover:text-white'
            }`}
          >
            <Settings className="h-3.5 w-3.5" />
            <span>General</span>
          </button>

          {!hideControlsSubTab && (
            <button
              type="button"
              role="tab"
              aria-selected={effectiveSubTab === 'controls'}
              onClick={() => setSubTab('controls')}
              className={`inline-flex min-h-[34px] items-center gap-1.5 rounded-md px-3 py-1 text-xs font-medium transition-colors whitespace-nowrap ${
                effectiveSubTab === 'controls'
                  ? 'bg-amber-500 text-slate-950 font-semibold'
                  : 'text-slate-300 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Keyboard className="h-3.5 w-3.5" />
              <span>Controls</span>
            </button>
          )}
        </div>

        <button
          type="button"
          onClick={() => {
            setListeningAction(null);
            onResetControlsConfig();
          }}
          className="flex min-h-[34px] items-center gap-1.5 rounded-md border border-slate-800 bg-slate-900 px-3 py-1 text-xs font-medium text-slate-300 hover:border-amber-500/50 hover:text-white whitespace-nowrap shrink-0"
          title="Restore default settings and controls"
        >
          <RotateCcw className="h-3.5 w-3.5" />
          <span>Reset</span>
        </button>
      </div>

      {effectiveSubTab === 'general' && (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-12">
          <div className="space-y-2 lg:col-span-6">
            <span className="text-xs font-semibold text-slate-200">
              Builder
            </span>
            <button
              type="button"
              role="switch"
              aria-checked={controlsConfig.legacyRoadBuilder}
              onClick={() =>
                onUpdateControlsConfig({
                  ...controlsConfig,
                  legacyRoadBuilder: !controlsConfig.legacyRoadBuilder,
                })
              }
              className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                controlsConfig.legacyRoadBuilder
                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-100'
                  : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div className="flex items-center gap-1.5">
                  <span className="text-xs font-semibold">
                    Legacy Road Builder
                  </span>
                </div>
                <p className="text-[11px] text-slate-400">
                  Use the old single-click placement mode for roads, paths, and sidewalks.
                </p>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  controlsConfig.legacyRoadBuilder ? 'bg-amber-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    controlsConfig.legacyRoadBuilder ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>

            <button
              type="button"
              role="switch"
              aria-checked={controlsConfig.clearRemovesStreetlights}
              onClick={() =>
                onUpdateControlsConfig({
                  ...controlsConfig,
                  clearRemovesStreetlights: !controlsConfig.clearRemovesStreetlights,
                })
              }
              className={`flex w-full items-center justify-between gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors ${
                controlsConfig.clearRemovesStreetlights
                  ? 'border-amber-500/60 bg-amber-500/10 text-amber-100'
                  : 'border-slate-800 bg-slate-900/70 text-slate-200 hover:border-slate-700'
              }`}
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold">
                  Clear Removes Streetlights
                </div>
                <p className="text-[11px] text-slate-400">
                  Also remove all streetlights when pressing Clear.
                </p>
              </div>
              <span
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  controlsConfig.clearRemovesStreetlights ? 'bg-amber-500' : 'bg-slate-700'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white transition-transform ${
                    controlsConfig.clearRemovesStreetlights ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </span>
            </button>
          </div>

          <div className="space-y-2 lg:col-span-6">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <Radar className="h-3.5 w-3.5 text-cyan-400" />
                <label
                  htmlFor="ctrl-sim-distance"
                  className="text-xs font-semibold text-slate-200"
                >
                  Simulation Distance
                </label>
              </div>
              <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                {controlsConfig.simulationDistance}m
              </span>
            </div>
            <input
              id="ctrl-sim-distance"
              type="range"
              min={MIN_SIMULATION_DISTANCE}
              max={MAX_SIMULATION_DISTANCE}
              step={5}
              value={controlsConfig.simulationDistance}
              onChange={(e) =>
                onUpdateControlsConfig({
                  ...controlsConfig,
                  simulationDistance: parseInt(e.target.value, 10),
                })
              }
              className="instrument-slider"
            />
            <div className="grid grid-cols-6 gap-1 pt-0.5">
              {SIMULATION_DISTANCE_PRESETS.map((dist) => {
                const active = controlsConfig.simulationDistance === dist;
                return (
                  <button
                    key={dist}
                    type="button"
                    onClick={() =>
                      onUpdateControlsConfig({
                        ...controlsConfig,
                        simulationDistance: dist,
                      })
                    }
                    title={`Unload objects and updates beyond ${dist}m from the camera`}
                    className={`min-h-[36px] rounded-md border py-1 font-mono-tabular text-xs transition-colors ${
                      active
                        ? 'border-amber-400 bg-amber-500/20 text-amber-300 font-semibold'
                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                    }`}
                  >
                    {dist}m
                  </button>
                );
              })}
            </div>
            <p className="text-[11px] text-slate-400">
              Unloads objects, lights, and simulation updates beyond this radius from the camera.
            </p>
            {!hideControlsSubTab && (
              <p className="pt-1 text-[11px] text-slate-400">
                Mouse buttons, camera speed, sensitivity, keybinds, and Max FPS are under{' '}
                <button
                  type="button"
                  onClick={() => setSubTab('controls')}
                  className="font-medium text-amber-400 hover:text-amber-300 underline underline-offset-2"
                >
                  Controls
                </button>
                .
              </p>
            )}
          </div>
        </div>
      )}

      {effectiveSubTab === 'controls' && !hideControlsSubTab && (
        <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 lg:divide-x lg:divide-slate-800/75">
          {/* Left Column: Mouse & Camera, Speed & Sensitivity */}
          <div className="space-y-3 lg:col-span-5">
            <div className="flex items-center gap-1.5">
              <Mouse className="h-3.5 w-3.5 text-cyan-400" />
              <span className="text-xs font-semibold text-slate-200">
                Mouse & Camera
              </span>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300">Rotate Camera</span>
                <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1">
                  {MOUSE_BUTTON_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSetRotateButton(opt.id)}
                      className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        controlsConfig.rotateMouseButton === opt.id
                          ? 'bg-amber-500 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-xs text-slate-300">Pan Camera</span>
                <div className="flex items-center gap-1 rounded-lg bg-slate-900 p-1">
                  {MOUSE_BUTTON_OPTIONS.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => handleSetPanButton(opt.id)}
                      className={`min-h-[36px] rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap ${
                        controlsConfig.panMouseButton === opt.id
                          ? 'bg-cyan-400 text-slate-950 font-semibold'
                          : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2.5 border-t border-slate-800/80 pt-2.5">
              <div className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <label
                    htmlFor="ctrl-move-speed"
                    className="text-[11px] font-medium text-slate-300"
                  >
                    Movement & Pan Speed (Keys 1–9)
                  </label>
                  <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                    {controlsConfig.moveSpeed.toFixed(1)}×
                  </span>
                </div>
                <input
                  id="ctrl-move-speed"
                  type="range"
                  min={MIN_MOVE_SPEED}
                  max={MAX_MOVE_SPEED}
                  step={0.1}
                  value={controlsConfig.moveSpeed}
                  onChange={(e) =>
                    onUpdateControlsConfig({
                      ...controlsConfig,
                      moveSpeed: parseFloat(e.target.value),
                    })
                  }
                  className="instrument-slider"
                />
                <div className="grid grid-cols-9 gap-1 pt-0.5">
                  {MOVE_SPEED_PRESETS.map((spd, idx) => {
                    const active = Math.abs(controlsConfig.moveSpeed - spd) < 0.05;
                    return (
                      <button
                        key={spd}
                        type="button"
                        onClick={() =>
                          onUpdateControlsConfig({
                            ...controlsConfig,
                            moveSpeed: spd,
                          })
                        }
                        title={`Key ${idx + 1}: ${spd.toFixed(1)}× camera fly & pan speed`}
                        className={`min-h-[36px] rounded-md border py-1 font-mono-tabular text-xs transition-colors ${
                          active
                            ? 'border-amber-400 bg-amber-500/20 text-amber-300 font-semibold'
                            : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                        }`}
                      >
                        {idx + 1}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <label
                    htmlFor="ctrl-rotate-sens"
                    className="text-[11px] font-medium text-slate-300"
                  >
                    Look Rotate Sensitivity
                  </label>
                  <span className="font-mono-tabular text-xs font-semibold text-cyan-400">
                    {controlsConfig.rotateSensitivity.toFixed(1)}×
                  </span>
                </div>
                <input
                  id="ctrl-rotate-sens"
                  type="range"
                  min={0.4}
                  max={2.5}
                  step={0.1}
                  value={controlsConfig.rotateSensitivity}
                  onChange={(e) =>
                    onUpdateControlsConfig({
                      ...controlsConfig,
                      rotateSensitivity: parseFloat(e.target.value),
                    })
                  }
                  className="instrument-slider"
                />
              </div>

              <div className="space-y-1">
                <div className="flex items-baseline justify-between">
                  <label
                    htmlFor="ctrl-zoom-sens"
                    className="text-[11px] font-medium text-slate-300"
                  >
                    Scroll Zoom Speed
                  </label>
                  <span className="font-mono-tabular text-xs font-semibold text-slate-200">
                    {controlsConfig.zoomSensitivity.toFixed(1)}×
                  </span>
                </div>
                <input
                  id="ctrl-zoom-sens"
                  type="range"
                  min={0.4}
                  max={2.5}
                  step={0.1}
                  value={controlsConfig.zoomSensitivity}
                  onChange={(e) =>
                    onUpdateControlsConfig({
                      ...controlsConfig,
                      zoomSensitivity: parseFloat(e.target.value),
                    })
                  }
                  className="instrument-slider"
                />
              </div>
            </div>

            <p className="text-[11px] text-slate-400">
              Left-click selects or drags objects & poles · Scroll wheel zooms.
            </p>
          </div>

          {/* Right Column: Keyboard Bindings & FPS */}
          <div className="flex flex-col space-y-3 border-t border-slate-800/75 pt-3 lg:col-span-7 lg:border-t-0 lg:pt-0 lg:pl-5">
            <div className="space-y-2">
              <div className="flex items-center gap-1.5">
                <Keyboard className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-xs font-semibold text-slate-200">
                  Keyboard Bindings
                </span>
                {listeningAction && (
                  <span className="text-[11px] text-cyan-300">
                    · Press any key (Esc cancels)
                  </span>
                )}
              </div>

              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {KEYBIND_ROWS.map((row) => {
                  const isListening = listeningAction === row.action;
                  const boundCode = controlsConfig.keybinds[row.action];
                  return (
                    <div
                      key={row.action}
                      className={`flex min-h-[44px] items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 ${
                        isListening ? 'bg-cyan-500/15' : 'bg-slate-900/60'
                      }`}
                    >
                      <span className="text-xs text-slate-200 truncate">
                        {row.label}
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setListeningAction(isListening ? null : row.action)
                        }
                        className={`min-h-[36px] min-w-[72px] rounded-md border px-2.5 py-1.5 text-center font-mono-tabular text-xs font-semibold transition-colors whitespace-nowrap shrink-0 ${
                          isListening
                            ? 'border-cyan-400 bg-cyan-400 text-slate-950'
                            : 'border-slate-700/80 bg-slate-950 text-amber-300 hover:border-cyan-500/60 hover:text-white'
                        }`}
                      >
                        {isListening ? 'Press…' : formatKeyCode(boundCode)}
                      </button>
                    </div>
                  );
                })}

                <div className="flex min-h-[44px] items-center justify-between gap-2 rounded-lg bg-slate-900/40 px-2.5 py-1.5">
                  <span className="text-xs text-slate-400 truncate">
                    Cancel / Deselect
                  </span>
                  <span className="flex min-h-[36px] min-w-[72px] items-center justify-center rounded-md border border-slate-800/80 bg-slate-950/60 px-2.5 py-1.5 text-center font-mono-tabular text-xs text-slate-400 whitespace-nowrap shrink-0">
                    Esc
                  </span>
                </div>
              </div>
            </div>

            <div className="space-y-1.5 border-t border-slate-800/80 pt-2.5">
              <div className="flex items-center gap-1.5">
                <Gauge className="h-3.5 w-3.5 text-amber-400" />
                <span className="text-xs font-semibold text-slate-200">
                  Max FPS
                </span>
                <span className="ml-auto font-mono-tabular text-xs font-semibold text-amber-400">
                  {controlsConfig.maxFps > 0 ? `${controlsConfig.maxFps} FPS` : 'Unlimited'}
                </span>
              </div>
              <input
                id="ctrl-max-fps"
                type="range"
                min={MIN_MAX_FPS}
                max={MAX_MAX_FPS}
                step={5}
                value={controlsConfig.maxFps > 0 ? controlsConfig.maxFps : MAX_MAX_FPS}
                onChange={(e) => {
                  const raw = parseInt(e.target.value, 10);
                  onUpdateControlsConfig({
                    ...controlsConfig,
                    maxFps: raw,
                  });
                }}
                className="instrument-slider"
              />
              <div className="grid grid-cols-6 gap-1 pt-0.5">
                {MAX_FPS_PRESETS.map((preset) => {
                  const active = controlsConfig.maxFps === preset;
                  return (
                    <button
                      key={preset}
                      type="button"
                      onClick={() =>
                        onUpdateControlsConfig({
                          ...controlsConfig,
                          maxFps: preset,
                        })
                      }
                      title={
                        preset === 0
                          ? 'Uncapped (display refresh rate)'
                          : `Cap rendering at ${preset} FPS`
                      }
                      className={`min-h-[36px] rounded-md border py-1 font-mono-tabular text-xs transition-colors ${
                        active
                          ? 'border-amber-400 bg-amber-500/20 text-amber-300 font-semibold'
                          : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                      }`}
                    >
                      {preset === 0 ? 'Max' : preset}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
