import { useState } from 'react';
import { ArrowLeft, Check, Copy, Play } from 'lucide-react';
import { VALID_BUILDER_TOOLS, VALID_UI_ELEMENTS } from '../types/lighting';

interface DevDocsPageProps {
  onBackToMenu: () => void;
  onLaunchGame: () => void;
}

const EXAMPLE_MAP_JSON = `{
  "format": "luminastreet-scene",
  "version": 1,
  "exportedAt": "2026-01-01T00:00:00.000Z",
  "activePresetId": "custom-challenge",
  "settings": {
    "showBeamEnvelope": true,
    "showLuxHeatmap": false,
    "showGrid": true,
    "ambientMode": "night",
    "timeOfDay": 22.5,
    "weather": "clear",
    "luxThreshold": 2
  },
  "statsSummary": {
    "peakGroundLux": 42.5,
    "footprintAreaSqM": 185,
    "centerThrowDistM": 6.4,
    "luxThreshold": 2
  },
  "builderLimits": {
    "light": { "enabled": true, "amount": 3 },
    "tree": { "enabled": true, "amount": 4 },
    "bollard": { "enabled": true, "amount": 0 },
    "bench": { "enabled": true, "amount": null },
    "crate": { "enabled": false, "amount": 2 }
  },
  "disabledUi": ["timeWeather", "tabPresets", "importScene"],
  "victoryCondition": {
    "enabled": true,
    "title": "Street Lit!",
    "message": "All light sensors reached the target lux range.",
    "minLux": 10,
    "maxLux": 50,
    "mode": "all",
    "holdSeconds": 0.4,
    "sensors": [
      { "sensorId": "sensor-1", "minLux": 15, "maxLux": 35 }
    ]
  },
  "fixtures": [
    {
      "id": "fix-1",
      "name": "North Pole",
      "enabled": true,
      "position": { "x": 0, "z": -3.2 },
      "height": 8.0,
      "tiltAngle": 22,
      "yawAngle": 0,
      "poleYawAngle": 0,
      "angleRange": 48,
      "lumens": 12000,
      "kelvin": 4000,
      "useCustomColor": false,
      "customColor": "#fff2e0",
      "shieldSectors": 0,
      "sectorAngles": { "0": 35, "12": 60 }
    }
  ],
  "targets": [
    {
      "id": "road-1",
      "kind": "road-2lane",
      "label": "2-Lane Street",
      "position": { "x": 0, "z": 0 },
      "rotationY": 0,
      "length": 18,
      "hiddenSidewalks": ["north"]
    },
    {
      "id": "bldg-1",
      "kind": "building-cafe",
      "label": "Corner Cafe",
      "position": { "x": -10, "z": -8 },
      "rotationY": 0,
      "width": 4.8,
      "length": 4.4,
      "height": 4.6
    },
    {
      "id": "ped-1",
      "kind": "pedestrian",
      "label": "Pedestrian",
      "position": { "x": 2.5, "z": 5.5 },
      "rotationY": 0,
      "motion": "walk",
      "routeId": "Crossing",
      "crossingPath": [
        { "x": 2.5, "z": 5.5, "action": "walk" },
        { "x": 2.5, "z": 3.5, "action": "pause-at-curb", "pauseSec": 1.5 },
        { "x": 2.5, "z": -3.5, "action": "cross" }
      ],
      "color": "#c26d38"
    }
  ]
}`;

const ALL_UI_IDS = Array.from(VALID_UI_ELEMENTS);

const GROUPED_UI_IDS: ReadonlyArray<{ title: string; ids: string[] }> = [
  {
    title: 'Top Bar',
    ids: ALL_UI_IDS.filter((id) =>
      ['topBar', 'telemetry', 'timeWeather', 'exportMenu', 'importScene'].includes(id),
    ),
  },
  {
    title: 'Control Dock & Tabs',
    ids: ALL_UI_IDS.filter((id) =>
      [
        'dock',
        'dockToggle',
        'tabBeam',
        'tabBuilder',
        'tabScene',
        'tabPresets',
        'tabSettings',
        'tabControls',
      ].includes(id),
    ),
  },
  {
    title: 'Beam Controls',
    ids: ALL_UI_IDS.filter((id) =>
      [
        'geometryPanel',
        'height',
        'tilt',
        'beamSpread',
        'aimYaw',
        'position',
        'outputPanel',
        'colorMode',
        'lumens',
        'colorTemp',
        'customColor',
        'luxThreshold',
        'shielding',
      ].includes(id),
    ),
  },
  {
    title: 'Dock Controls & Presets',
    ids: ALL_UI_IDS.filter((id) =>
      [
        'fixtureSwitcher',
        'overlays',
        'overlayBeamShell',
        'overlayLuxIsolines',
        'overlayGrid',
        'builderStaticToggle',
        'builderObjectsButton',
        'builderSidewalksButton',
        'builderClearButton',
        'presetsList',
        'cameraViews',
        'exportImportPanel',
      ].includes(id),
    ),
  },
  {
    title: 'Viewport Overlays',
    ids: ALL_UI_IDS.filter((id) =>
      [
        'selectionInspector',
        'inspectorRename',
        'inspectorDimensions',
        'inspectorLanes',
        'inspectorRotate',
        'inspectorDelete',
        'touchControls',
      ].includes(id),
    ),
  },
];

const ALL_IDS = Array.from(VALID_BUILDER_TOOLS);
const GROUPED_IDS: ReadonlyArray<{ title: string; ids: string[] }> = [
  {
    title: 'Lights & Props',
    ids: ALL_IDS.filter((id) =>
      ['light', 'light-sensor', 'bollard', 'crate', 'traffic-light', 'tree', 'hedge', 'bench', 'bus-stop'].includes(id),
    ),
  },
  {
    title: 'People & Vehicles',
    ids: ALL_IDS.filter((id) =>
      ['pedestrian', 'bike', 'motorcycle', 'sedan', 'van', 'truck', 'bus'].includes(id),
    ),
  },
  {
    title: 'Roads & Paths',
    ids: ALL_IDS.filter(
      (id) => id.startsWith('road-') || id.startsWith('path-') || id === 'parking-lot',
    ),
  },
  {
    title: 'Buildings',
    ids: ALL_IDS.filter((id) => id.startsWith('building-')),
  },
];

function FieldRow({
  name,
  type,
  desc,
}: {
  name: string;
  type: string;
  desc: string;
}) {
  return (
    <tr className="border-t border-slate-800/80">
      <td className="py-2.5 pr-4 font-mono-tabular text-xs font-medium text-amber-300 align-top whitespace-nowrap">
        {name}
      </td>
      <td className="py-2.5 pr-4 font-mono-tabular text-xs text-slate-400 align-top whitespace-nowrap">
        {type}
      </td>
      <td className="py-2.5 text-xs leading-relaxed text-slate-300 align-top">
        {desc}
      </td>
    </tr>
  );
}

export function DevDocsPage({ onBackToMenu, onLaunchGame }: DevDocsPageProps) {
  const [copied, setCopied] = useState(false);
  const [copiedCmd, setCopiedCmd] = useState<string | null>(null);

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(EXAMPLE_MAP_JSON);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframes
    }
  };

  const handleCopyCommand = async (cmd: string) => {
    try {
      await navigator.clipboard.writeText(cmd);
      setCopiedCmd(cmd);
      window.setTimeout(() => {
        setCopiedCmd((cur) => (cur === cmd ? null : cur));
      }, 1800);
    } catch {
      // Clipboard API may be blocked in restricted iframes
    }
  };

  return (
    <div className="h-screen w-screen overflow-y-auto bg-[#07090E] text-slate-100">
      <header className="sticky top-0 z-10 flex items-center justify-between gap-4 border-b border-slate-800/80 bg-[#0b0e17]/95 px-6 py-4 backdrop-blur-sm sm:px-10">
        <a
          href="/"
          onClick={(e) => {
            e.preventDefault();
            onBackToMenu();
          }}
          className="text-base font-bold tracking-tight text-white whitespace-nowrap shrink-0 hover:text-amber-300 transition-colors"
        >
          LuminaStreet 3D
        </a>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onBackToMenu}
            className="flex min-h-[38px] items-center gap-1.5 rounded-md bg-slate-800 px-3.5 py-2 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span>Menu</span>
          </button>
          <button
            type="button"
            onClick={onLaunchGame}
            className="flex min-h-[38px] items-center gap-1.5 rounded-md bg-amber-500 px-3.5 py-2 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 active:bg-amber-600 whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Play className="h-3.5 w-3.5 fill-current" />
            <span>Simulator</span>
          </button>
        </div>
      </header>

      <main className="mx-auto max-w-4xl space-y-10 px-6 py-10 sm:px-10 sm:py-12">
        <section className="space-y-3">
          <h1 className="text-balance text-3xl font-bold tracking-tight text-white sm:text-4xl">
            JSON Map Configuration
          </h1>
          <p className="max-w-2xl text-sm leading-relaxed text-slate-300 sm:text-base">
            Create custom street layouts, lighting setups, and restricted builder
            inventories using a single <span className="font-mono-tabular text-amber-300">.json</span> file.
            Load any map from the main menu with <strong className="text-white">Load Game</strong> or inside
            the simulator under <strong className="text-white">Presets → Import (.json)</strong>.
          </p>
        </section>

        {/* Enable Developer Mode */}
        <section className="space-y-4 rounded-xl border border-slate-800 bg-[#0b0e17] p-5 sm:p-6">
          <div className="space-y-1.5">
            <h2 className="text-lg font-semibold text-white">Enable Developer Mode</h2>
            <p className="text-sm leading-relaxed text-slate-300">
              Developer mode unlocks the <strong className="text-white">Light Sensor</strong> tool
              in the Builder and enables the on-screen developer overlay. The setting is saved in
              your browser&apos;s <span className="font-mono-tabular text-amber-300">localStorage</span>{' '}
              under <span className="font-mono-tabular text-amber-300">luminastreet-dev-mode</span>.
            </p>
          </div>

          <ol className="space-y-2 text-xs leading-relaxed text-slate-300 list-decimal pl-5 sm:text-sm">
            <li>
              Open your browser&apos;s DevTools Console (<span className="font-mono-tabular text-slate-100">F12</span>,{' '}
              <span className="font-mono-tabular text-slate-100">Ctrl+Shift+J</span> on Windows/Linux, or{' '}
              <span className="font-mono-tabular text-slate-100">Cmd+Option+J</span> on Mac).
            </li>
            <li>Paste and run the enable command below, then return to the simulator.</li>
          </ol>

          <div className="space-y-2.5">
            {[
              {
                cmd: 'window.Lumina.enableDev()',
                label: 'Enable developer mode',
              },
              {
                cmd: 'window.Lumina.disableDev()',
                label: 'Disable developer mode',
              },
              {
                cmd: 'window.Lumina.devEnabled',
                label: 'Check current state (returns true / false)',
              },
            ].map(({ cmd, label }) => (
              <div
                key={cmd}
                className="flex flex-col gap-2 rounded-lg border border-slate-800/90 bg-[#07090E] px-3.5 py-2.5 sm:flex-row sm:items-center sm:justify-between"
              >
                <div className="min-w-0 space-y-0.5">
                  <code className="block font-mono-tabular text-xs font-medium text-amber-300 break-all">
                    {cmd}
                  </code>
                  <span className="block text-[11px] text-slate-400">{label}</span>
                </div>
                <button
                  type="button"
                  onClick={() => handleCopyCommand(cmd)}
                  className="flex min-h-[32px] w-fit items-center gap-1.5 rounded-md bg-slate-800 px-2.5 py-1.5 text-xs font-medium text-slate-100 transition-colors hover:bg-slate-700 whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {copiedCmd === cmd ? (
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                  ) : (
                    <Copy className="h-3.5 w-3.5" />
                  )}
                  <span>{copiedCmd === cmd ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            ))}
          </div>
        </section>

        {/* Example JSON */}
        <section className="space-y-3">
          <div className="flex items-center justify-between gap-4">
            <h2 className="text-lg font-semibold text-white">Example Map</h2>
            <button
              type="button"
              onClick={handleCopy}
              className="flex min-h-[34px] items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-amber-400 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
              <span>{copied ? 'Copied' : 'Copy JSON'}</span>
            </button>
          </div>
          <pre className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] p-4 font-mono-tabular text-xs leading-relaxed text-slate-200">
            <code>{EXAMPLE_MAP_JSON}</code>
          </pre>
        </section>

        {/* Top-Level Structure */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Top-Level Fields</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Field</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="format" type='"luminastreet-scene"' desc="Format identifier written on export (optional on import)." />
                <FieldRow name="version" type="number" desc="Schema version (currently 1)." />
                <FieldRow name="exportedAt" type="string" desc="ISO-8601 timestamp written on export (optional on import)." />
                <FieldRow name="activePresetId" type="string" desc="Optional label/id for the loaded preset or map." />
                <FieldRow name="settings" type="object" desc="Optional viewport, time of day, weather, and lux threshold options." />
                <FieldRow name="statsSummary" type="object" desc="Export-only photometric snapshot (peakGroundLux, footprintAreaSqM, centerThrowDistM, luxThreshold). Recomputed live on import." />
                <FieldRow name="fixtures" type="LightFixture[]" desc="Required array of streetlights (may be empty [] for zero lights)." />
                <FieldRow name="targets" type="StreetTarget[]" desc="Optional array of roads, buildings, props, pedestrians, and vehicles." />
                <FieldRow name="builderLimits" type="object" desc="Optional map limiting which builder items are enabled and how many can be placed." />
                <FieldRow name="disabledUi" type="UiElementId[] | object" desc="Optional list (or { id: true } map) of simulator UI elements to hide. Also accepts lowercase disabledui." />
                <FieldRow name="victoryCondition" type="object" desc="Optional victory screen trigger when light sensors fall within a target lux range. Also accepts lowercase victorycondition." />
              </tbody>
            </table>
          </div>
        </section>

        {/* Victory Condition */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Victory Condition (victoryCondition)</h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Show a victory screen automatically once light sensors measure within a specified lux range.
            Hidden light sensors are still evaluated so you can build invisible target checks.
            Lowercase <span className="font-mono-tabular text-amber-300">victorycondition</span> is also accepted on import.
          </p>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Tag</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="enabled" type="boolean" desc="Set to false to disable victory checking (defaults to true when present)." />
                <FieldRow name="title" type="string" desc='Heading shown on the victory overlay (default: "Victory").' />
                <FieldRow name="message" type="string" desc="Optional subtitle text shown under the heading." />
                <FieldRow name="minLux" type="number" desc="Default inclusive minimum lux (0–500,000). Omit for no lower bound." />
                <FieldRow name="maxLux" type="number" desc="Default inclusive maximum lux (0–500,000). Omit for no upper bound." />
                <FieldRow name="sensors" type="array" desc="Optional list of { sensorId, minLux?, maxLux? } overrides. Also accepts id instead of sensorId. Omit to check every light sensor on the map." />
                <FieldRow name="mode" type='"all" | "any"' desc='Whether all checked sensors ("all", default) or at least one ("any") must be in range.' />
                <FieldRow name="holdSeconds" type="number" desc="Seconds sensors must remain in range before showing the screen (0–30, default: 0.4)." />
              </tbody>
            </table>
          </div>
        </section>

        {/* Disabled UI */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Disabled UI Elements (disabledUi)</h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Hide specific simulator panels, tabs, or buttons using an array of IDs (e.g.{' '}
            <span className="font-mono-tabular text-amber-300">{'["timeWeather", "tabPresets"]'}</span>)
            or an object map (e.g.{' '}
            <span className="font-mono-tabular text-amber-300">{'{ "exportMenu": true, "tabBeam": false }'}</span>).
            The lowercase key <span className="font-mono-tabular text-amber-300">disabledui</span> is also accepted on import.
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {GROUPED_UI_IDS.map((group) => (
              <div
                key={group.title}
                className="rounded-lg border border-slate-800 bg-[#0b0e17] p-4 space-y-2"
              >
                <h3 className="text-xs font-semibold text-slate-200">{group.title}</h3>
                <p className="font-mono-tabular text-[11px] leading-relaxed text-amber-300/90 break-words">
                  {group.ids.join(', ')}
                </p>
              </div>
            ))}
          </div>
        </section>

        {/* Builder Limits */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">Custom Builder Limits (builderLimits)</h2>
          <p className="text-sm leading-relaxed text-slate-300">
            Add a <span className="font-mono-tabular text-amber-300">builderLimits</span> object keyed by valid item IDs to restrict
            the Builder palette and quick-add controls. Each item can use an object with{' '}
            <span className="font-mono-tabular text-amber-300">enabled</span> and{' '}
            <span className="font-mono-tabular text-amber-300">amount</span>, or a shorthand value.
          </p>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Tag</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="enabled" type="boolean" desc="Set to true to show the item in the Builder (default when omitted). Set to false to hide and disable it." />
                <FieldRow name="amount" type='number | null | "unlimited"' desc='Non-negative integer placement cap (0–9999; 0 keeps it visible but disabled). Use null, "unlimited", -1, or omit for unlimited.' />
                <FieldRow name="shorthand" type='number | boolean | null | "unlimited"' desc='Direct value instead of an object, e.g. "light": 3, "bench": null, "tree": true, or "crate": false.' />
              </tbody>
            </table>
          </div>
          <ul className="space-y-1.5 text-xs leading-relaxed text-slate-300 list-disc pl-5">
            <li>Omit <span className="font-mono-tabular text-slate-200">builderLimits</span> for normal unlimited sandbox mode.</li>
            <li>Only item IDs included with <span className="font-mono-tabular text-amber-300">enabled: true</span> (or shorthand non-<span className="font-mono-tabular text-slate-200">false</span>) appear in the Builder and quick-add menus.</li>
            <li>Deleting an item that the player placed refunds <span className="font-mono-tabular text-amber-300">+1</span> back to its limit. Deleting pre-placed map objects does not grant extra budget.</li>
          </ul>
        </section>

        {/* statsSummary */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">statsSummary (Export Only)</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Field</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="peakGroundLux" type="number" desc="Peak illuminance measured on the ground plane in lux." />
                <FieldRow name="footprintAreaSqM" type="number" desc="Lit ground area meeting or exceeding luxThreshold (m²)." />
                <FieldRow name="centerThrowDistM" type="number | null" desc="Center beam ground throw distance in meters, or null if aimed above the horizon." />
                <FieldRow name="luxThreshold" type="number" desc="Threshold in lux used when computing footprintAreaSqM." />
              </tbody>
            </table>
          </div>
        </section>

        {/* Settings */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">settings</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Field</th>
                  <th className="py-2 pr-4">Values</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="showBeamEnvelope" type="boolean" desc="Show or hide volumetric light cones." />
                <FieldRow name="showLuxHeatmap" type="boolean" desc="Show ground illuminance heatmap (auto-disabled if luxThreshold is 0)." />
                <FieldRow name="showGrid" type="boolean" desc="Show or hide the ground reference grid." />
                <FieldRow name="ambientMode" type="enum" desc="dawn, morning, noon, sunset, twilight, or night." />
                <FieldRow name="timeOfDay" type="6.0 – 24.0" desc="Exact hour on a 24-hour clock." />
                <FieldRow name="weather" type="enum" desc="clear, foggy, rainy, stormy, or snowing." />
                <FieldRow name="luxThreshold" type="0 – 500000" desc="Heatmap/footprint threshold in lux (0 turns it off)." />
              </tbody>
            </table>
          </div>
        </section>

        {/* Fixtures */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">fixtures (Streetlights)</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Field</th>
                  <th className="py-2 pr-4">Range / Type</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="id" type="string" desc="Unique fixture identifier (up to 64 chars)." />
                <FieldRow name="name" type="string" desc="Display name in the fixture switcher (up to 80 chars)." />
                <FieldRow name="enabled" type="boolean" desc="Turns the streetlight on or off (defaults to true)." />
                <FieldRow name="position.x" type="-86 – 86" desc="World X coordinate in meters." />
                <FieldRow name="position.z" type="-58 – 58" desc="World Z coordinate in meters." />
                <FieldRow name="height" type="0.5 – 15" desc="Mounting height above the ground in meters." />
                <FieldRow name="tiltAngle" type="0 – 180" desc="Pitch in degrees (0 = straight down, 90 = horizontal)." />
                <FieldRow name="yawAngle" type="-180 – 180" desc="Luminaire aim azimuth in degrees." />
                <FieldRow name="poleYawAngle" type="-180 – 180" desc="Optional mast & arm azimuth; defaults to yawAngle." />
                <FieldRow name="angleRange" type="0 – 180" desc="Beam half-angle spread in degrees (180 = full sphere)." />
                <FieldRow name="lumens" type="500 – 30000" desc="Luminous flux output." />
                <FieldRow name="kelvin" type="1800 – 10000" desc="Color temperature in Kelvin when useCustomColor is false." />
                <FieldRow name="useCustomColor" type="boolean" desc="Use customColor hex instead of Kelvin." />
                <FieldRow name="customColor" type="#RRGGBB" desc="Custom hex color when useCustomColor is true." />
                <FieldRow name="shieldSectors" type="24-bit int" desc="Bitmask where bit k shields the 15° slice [k*15°, (k+1)*15°)." />
                <FieldRow name="sectorAngles" type="Record<0–23, 0–180>" desc="Optional per-sector beam half-angle overrides (keys 0–23)." />
              </tbody>
            </table>
          </div>
        </section>

        {/* Targets */}
        <section className="space-y-3">
          <h2 className="text-lg font-semibold text-white">targets (Scene Objects)</h2>
          <div className="overflow-x-auto rounded-lg border border-slate-800 bg-[#0b0e17] px-4 py-2">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="text-[11px] font-medium text-slate-400">
                  <th className="py-2 pr-4">Field</th>
                  <th className="py-2 pr-4">Type</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody>
                <FieldRow name="id" type="string" desc="Unique object identifier (up to 64 chars)." />
                <FieldRow name="kind" type="TargetKind" desc="Any valid item ID below (excluding 'light')." />
                <FieldRow name="label" type="string" desc="Display label in the Scene Objects list (up to 80 chars)." />
                <FieldRow name="position.x" type="-88 – 88" desc="World X coordinate in meters." />
                <FieldRow name="position.z" type="-60 – 60" desc="World Z coordinate in meters." />
                <FieldRow name="rotationY" type="number" desc="Rotation around the vertical axis in radians." />
                <FieldRow name="width" type="1 – 60" desc="Optional custom width (X) in meters for buildings." />
                <FieldRow name="length" type="1 – 60" desc="Optional custom depth (Z) for buildings or segment length (X) for modular roads." />
                <FieldRow name="lanesPerDirection" type="1 – 4" desc="Optional lanes per direction for straight/crosswalk roads (1 = 2 lanes, 2 = 4 lanes, 3 = 6 lanes, 4 = 8 lanes)." />
                <FieldRow name="height" type="1 – 120" desc="Optional custom height (Y) in meters for buildings." />
                <FieldRow name="hiddenSidewalks" type="string[]" desc="Optional removed sidewalk part keys: north, south, nw, ne, sw, se, back, inner, outer, cap-E, cap-N, cap-W, cap-S, ring." />
                <FieldRow name="motion" type='"walk" | "drive"' desc="Enables animation for pedestrians or vehicles. Omit to stay static." />
                <FieldRow name="routeId" type="enum" desc="Optional path ID: Crossing, north-loop, roundabout-cw, south-shuttle, or ped-south." />
                <FieldRow name="crossingPath" type="Waypoint[]" desc="Optional waypoints for pedestrians: { x, z, action, pauseSec? }. action is walk, pause-at-curb, or cross." />
                <FieldRow name="color" type="#RRGGBB" desc="Optional hex tint (e.g. sedan paint or pedestrian jacket)." />
              </tbody>
            </table>
          </div>
        </section>

        {/* All valid IDs */}
        <section className="space-y-4 pb-8">
          <h2 className="text-lg font-semibold text-white">Valid Item IDs</h2>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            {GROUPED_IDS.map((group) => (
              <div
                key={group.title}
                className="rounded-lg border border-slate-800 bg-[#0b0e17] p-4 space-y-2"
              >
                <h3 className="text-xs font-semibold text-slate-200">{group.title}</h3>
                <p className="font-mono-tabular text-[11px] leading-relaxed text-amber-300/90 break-words">
                  {group.ids.join(', ')}
                </p>
              </div>
            ))}
          </div>
        </section>
      </main>
    </div>
  );
}
