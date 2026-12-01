import { memo, useState } from 'react';
import {
  Armchair,
  Bike,
  BookOpen,
  Box,
  Briefcase,
  Building,
  Building2,
  Bus,
  Camera,
  Car,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleDot,
  CloudFog,
  CloudLightning,
  CloudRain,
  Coffee,
  Copy,
  CornerDownRight,
  Eye,
  EyeOff,
  Film,
  Flame,
  Footprints,
  Fuel,
  GitFork,
  GraduationCap,
  Hammer,
  Home,
  Hotel,
  Keyboard,
  Landmark,
  LayoutGrid,
  Lightbulb,
  Milestone,
  Moon,
  MousePointer2,
  Plus,
  RotateCw,
  Route,
  ShieldPlus,
  Sliders,
  Snowflake,
  Sprout,
  Spline,
  Sun,
  Sunrise,
  Sunset,
  Trash2,
  Trees,
  Truck,
  User,
  X,
} from 'lucide-react';
import {
  BUILDING_DEFAULT_HEIGHTS,
  BuilderTool,
  CameraPresetId,
  FIXTURE_MAX_X,
  FIXTURE_MAX_Z,
  formatKeyCode,
  formatMouseButton,
  getRoadSidewalkPartKeys,
  InputControlsConfig,
  isBuildingKind,
  LightFixture,
  PhotometricStats,
  StreetTarget,
  TargetKind,
  TIME_OF_DAY_OPTIONS,
  ViewportSettings,
  WEATHER_OPTIONS,
  WeatherMode,
} from '../types/lighting';
import { getFixtureHex, kelvinToRgb, rgbToHex, SCENE_PRESETS } from '../utils/photometrics';
import { ControlsTabPanel } from './ControlsTabPanel';
import { LightShieldDial } from './LightShieldDial';

type DockTab = 'lighting' | 'builder' | 'fixtures' | 'presets' | 'controls';

interface ControlDockProps {
  collapsed: boolean;
  onToggleCollapse: () => void;
  fixtures: LightFixture[];
  activeFixtureId: string;
  onSelectFixture: (id: string) => void;
  onUpdateFixture: (id: string, patch: Partial<LightFixture>) => void;
  onRotateFixture: (id: string, deltaDeg: number) => void;
  onAddFixture: () => void;
  onDuplicateFixture: (id: string) => void;
  onRemoveFixture: (id: string) => void;
  targets: StreetTarget[];
  selectedTargetId: string | null;
  onSelectTarget: (id: string | null) => void;
  onAddTarget: (kind: TargetKind) => void;
  onRotateTarget: (id: string, deltaRad?: number) => void;
  onRemoveTarget: (id: string) => void;
  onClearTargets: () => void;
  onRemoveAllSidewalks: () => void;
  builderTool: BuilderTool;
  builderRotationY: number;
  onSelectBuilderTool: (tool: BuilderTool) => void;
  onRotateBuilderTool: () => void;
  onDragStartBuilderTool?: (tool: Exclude<BuilderTool, null>) => void;
  onDragEndBuilderTool?: () => void;
  settings: ViewportSettings;
  onUpdateSettings: (patch: Partial<ViewportSettings>) => void;
  stats: PhotometricStats;
  activePresetId: string;
  onApplyPreset: (presetId: string) => void;
  onCameraPreset: (preset: CameraPresetId) => void;
  controlsConfig: InputControlsConfig;
  onUpdateControlsConfig: (next: InputControlsConfig) => void;
  onResetControlsConfig: () => void;
}

const ANGLE_QUICK_STOPS = [
  { label: '0° Beam', value: 0 },
  { label: '25° Spot', value: 25 },
  { label: '60° Flood', value: 60 },
  { label: '90° Hemi', value: 90 },
  { label: '180° Sphere', value: 180 },
];

const KELVIN_STOPS = [
  { label: '2000K HPS', value: 2000 },
  { label: '3000K Warm', value: 3000 },
  { label: '4000K Neutral', value: 4000 },
  { label: '5700K Daylight', value: 5700 },
  { label: '8000K Cool', value: 8000 },
];

const CUSTOM_SWATCHES = ['#fff4e0', '#38bdf8', '#f59e0b', '#34d399', '#f43f5e', '#a78bfa'];

const LUX_THRESHOLD_STOPS = [1, 2, 5, 10, 20, 50];

type BuilderCategory =
  | 'Roads & Paths'
  | 'Buildings & Scenery'
  | 'People & Vehicles'
  | 'Props & Lights';

type BuildingSubFilter =
  | 'All'
  | 'Civic'
  | 'Commercial'
  | 'Neighborhood'
  | 'Skyline'
  | 'Scenery';

const BUILDER_CATALOG: Array<{
  id: Exclude<BuilderTool, null>;
  label: string;
  detail: string;
  category: BuilderCategory;
  buildingGroup?: Exclude<BuildingSubFilter, 'All'>;
  icon: typeof Building2;
}> = [
  {
    id: 'road-2lane',
    label: '2-Lane Street',
    detail: '8×9m asphalt',
    category: 'Roads & Paths',
    icon: Route,
  },
  {
    id: 'road-intersection',
    label: '4-Way Junction',
    detail: '9×9m intersection',
    category: 'Roads & Paths',
    icon: LayoutGrid,
  },
  {
    id: 'road-t-junction',
    label: 'T-Junction',
    detail: '9×9m 3-way branch',
    category: 'Roads & Paths',
    icon: GitFork,
  },
  {
    id: 'road-turn-90',
    label: '90° Road Turn',
    detail: '12×12m curved corner',
    category: 'Roads & Paths',
    icon: CornerDownRight,
  },
  {
    id: 'road-curve-45',
    label: '45° Gentle Curve',
    detail: '16m diagonal bend',
    category: 'Roads & Paths',
    icon: Spline,
  },
  {
    id: 'road-crosswalk',
    label: 'Crosswalk Road',
    detail: '6×9m zebra stripes',
    category: 'Roads & Paths',
    icon: Route,
  },
  {
    id: 'road-roundabout',
    label: 'Grand Roundabout',
    detail: '20m 4-way island',
    category: 'Roads & Paths',
    icon: CircleDot,
  },
  {
    id: 'road-culdesac',
    label: 'Mini Roundabout',
    detail: '12m plaza ring',
    category: 'Roads & Paths',
    icon: CircleDot,
  },
  {
    id: 'road-deadend',
    label: 'Cul-de-Sac End',
    detail: '12m turnaround bulb',
    category: 'Roads & Paths',
    icon: CircleDot,
  },
  {
    id: 'path-sidewalk',
    label: 'Concrete Path',
    detail: '8×3m walkway',
    category: 'Roads & Paths',
    icon: Footprints,
  },
  {
    id: 'path-bike',
    label: 'Bike Lane',
    detail: '8×2.4m cycle path',
    category: 'Roads & Paths',
    icon: Bike,
  },
  {
    id: 'path-cobble',
    label: 'Cobble Plaza',
    detail: '6×6m stone pavers',
    category: 'Roads & Paths',
    icon: LayoutGrid,
  },
  {
    id: 'path-gravel',
    label: 'Park Trail',
    detail: '8×2.2m gravel',
    category: 'Roads & Paths',
    icon: Footprints,
  },
  {
    id: 'parking-lot',
    label: 'Parking Lot',
    detail: '12.8×9.4m · 6 stalls · Road link',
    category: 'Roads & Paths',
    icon: Car,
  },
  {
    id: 'building-kiosk',
    label: '1-Story',
    detail: 'Pavilion · 3.8×3.8×3.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Building2,
  },
  {
    id: 'building-small',
    label: '2-Story',
    detail: 'Storefront · 4.4×4.4×6.3m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Building2,
  },
  {
    id: 'building-cafe',
    label: 'Corner Cafe',
    detail: 'Awning · 4.8×4.4×4.6m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Coffee,
  },
  {
    id: 'building-gas-station',
    label: 'Gas Station',
    detail: 'Pump Canopy · 9.2×5.8×4.6m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Fuel,
  },
  {
    id: 'building-library',
    label: 'Public Library',
    detail: 'Timber Glass · 9.2×5.8×7.4m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: BookOpen,
  },
  {
    id: 'building-townhouse',
    label: 'Twin Townhouse',
    detail: 'Brownstone · 6.8×4.8×8.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Home,
  },
  {
    id: 'building-rowhouse',
    label: 'Rowhouse',
    detail: '3-Bay Brick · 9.4×4.6×8.2m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Home,
  },
  {
    id: 'building-apartments',
    label: 'L-Apartments',
    detail: 'Balcony · 9.0×7.0×15.2m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Neighborhood',
    icon: Building,
  },
  {
    id: 'building-hospital',
    label: 'Hospital',
    detail: 'Helipad · 9.6×6.4×15.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Civic',
    icon: ShieldPlus,
  },
  {
    id: 'building-fire-station',
    label: 'Fire Station',
    detail: 'Twin Bays · 8.6×6.0×7.6m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Civic',
    icon: Flame,
  },
  {
    id: 'building-school',
    label: 'Public School',
    detail: 'Clock Cupola · 10.2×6.0×8.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Civic',
    icon: GraduationCap,
  },
  {
    id: 'building-hotel',
    label: 'Boutique Hotel',
    detail: 'Valet Canopy · 7.4×5.8×19.5m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Civic',
    icon: Hotel,
  },
  {
    id: 'building-civic',
    label: 'Civic Hall',
    detail: 'Colonnade · 10.4×6.8×10.4m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Civic',
    icon: Landmark,
  },
  {
    id: 'building-theater',
    label: 'Cinema Theater',
    detail: 'Lit Marquee · 8.4×6.2×9.6m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Film,
  },
  {
    id: 'building-bank',
    label: 'Reserve Bank',
    detail: 'Columns · 8.8×6.0×9.2m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Landmark,
  },
  {
    id: 'building-office',
    label: 'Modern Office',
    detail: 'Spandrel · 7.8×5.6×13.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Briefcase,
  },
  {
    id: 'building-garage',
    label: 'Parking Garage',
    detail: '4-Level · 9.6×6.4×9.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Car,
  },
  {
    id: 'building-commercial',
    label: 'Retail Strip',
    detail: 'Canopy Plaza · 10.6×4.8×4.8m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Building2,
  },
  {
    id: 'building-warehouse',
    label: 'Industrial Hall',
    detail: 'Sawtooth · 10.2×6.4×7.4m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Building2,
  },
  {
    id: 'building-tall',
    label: '4-Story',
    detail: 'Mid-Rise · 5.2×5.2×11.6m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Commercial',
    icon: Building,
  },
  {
    id: 'building-highrise',
    label: '8-Story',
    detail: 'Tower · 5.6×5.6×22m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Skyline',
    icon: Building,
  },
  {
    id: 'building-curtain-tower',
    label: 'Curtain Tower',
    detail: 'Glass Wall · 7.0×6.0×26.5m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Skyline',
    icon: Building,
  },
  {
    id: 'building-supertall',
    label: 'Supertall Spire',
    detail: 'Beacon · 7.6×6.4×38.0m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Skyline',
    icon: Building,
  },
  {
    id: 'building-mixed-use',
    label: 'Mixed-Use Tower',
    detail: 'Retail Base · 8.0×6.4×24.0m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Skyline',
    icon: Building,
  },
  {
    id: 'building-skyscraper',
    label: 'Skyscraper',
    detail: 'Setback · 7.8×6.2×30m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Skyline',
    icon: Building,
  },
  {
    id: 'tree',
    label: 'Street Tree',
    detail: 'Canopy · 4.2m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Scenery',
    icon: Trees,
  },
  {
    id: 'hedge',
    label: 'Hedge',
    detail: 'Planter · 2.6×1.1m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Scenery',
    icon: Sprout,
  },
  {
    id: 'bench',
    label: 'Park Bench',
    detail: 'Timber · 1.9m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Scenery',
    icon: Armchair,
  },
  {
    id: 'pedestrian',
    label: 'Person',
    detail: 'Pedestrian · 1.75m',
    category: 'People & Vehicles',
    icon: User,
  },
  {
    id: 'bike',
    label: 'Bicycle',
    detail: 'Cycle · 1.8m',
    category: 'People & Vehicles',
    icon: Bike,
  },
  {
    id: 'motorcycle',
    label: 'Motorcycle',
    detail: 'Moto · 2.1m',
    category: 'People & Vehicles',
    icon: Bike,
  },
  {
    id: 'sedan',
    label: 'Sedan',
    detail: 'Car · 4.3m',
    category: 'People & Vehicles',
    icon: Car,
  },
  {
    id: 'van',
    label: 'Delivery Van',
    detail: 'Van · 5.1m',
    category: 'People & Vehicles',
    icon: Truck,
  },
  {
    id: 'truck',
    label: 'Box Truck',
    detail: 'Freight · 6.8m',
    category: 'People & Vehicles',
    icon: Truck,
  },
  {
    id: 'bus',
    label: 'City Bus',
    detail: 'Transit · 9.2m',
    category: 'People & Vehicles',
    icon: Bus,
  },
  {
    id: 'bollard',
    label: 'Bollard',
    detail: 'Safety post · 1.0m',
    category: 'Props & Lights',
    icon: Milestone,
  },
  {
    id: 'crate',
    label: 'Cargo Crate',
    detail: 'Utility · 1.2m',
    category: 'Props & Lights',
    icon: Box,
  },
  {
    id: 'traffic-light',
    label: 'Traffic Light',
    detail: '4-way intersection signal',
    category: 'Props & Lights',
    icon: CircleDot,
  },
  {
    id: 'light',
    label: 'Light Pole',
    detail: 'New 8m fixture',
    category: 'Props & Lights',
    icon: Lightbulb,
  },
];

function getBuilderLabel(tool: BuilderTool): string {
  return BUILDER_CATALOG.find((item) => item.id === tool)?.label ?? '';
}

export const ControlDock = memo(function ControlDock({
  collapsed,
  onToggleCollapse,
  fixtures,
  activeFixtureId,
  onSelectFixture,
  onUpdateFixture,
  onRotateFixture,
  onAddFixture,
  onDuplicateFixture,
  onRemoveFixture,
  targets,
  selectedTargetId,
  onSelectTarget,
  onAddTarget,
  onRotateTarget,
  onRemoveTarget,
  onClearTargets,
  onRemoveAllSidewalks,
  builderTool,
  builderRotationY,
  onSelectBuilderTool,
  onRotateBuilderTool,
  onDragStartBuilderTool,
  onDragEndBuilderTool,
  settings,
  onUpdateSettings,
  stats,
  activePresetId,
  onApplyPreset,
  onCameraPreset,
  controlsConfig,
  onUpdateControlsConfig,
  onResetControlsConfig,
}: ControlDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('lighting');
  const [builderFilter, setBuilderFilter] = useState<'All' | BuilderCategory>('All');
  const [buildingSubFilter, setBuildingSubFilter] = useState<BuildingSubFilter>('All');

  const hasRemovableSidewalk = targets.some(
    (t) =>
      t.kind === 'path-sidewalk' ||
      (getRoadSidewalkPartKeys(t.kind).length > 0 &&
        (t.hiddenSidewalks?.length ?? 0) < getRoadSidewalkPartKeys(t.kind).length),
  );

  const activeFixture =
    fixtures.find((f) => f.id === activeFixtureId) ?? fixtures[0];

  const builderAngleDeg =
    ((Math.round((builderRotationY * 180) / Math.PI) % 360) + 360) % 360;

  const spreadDescription =
    activeFixture.angleRange <= 2
      ? 'Straight collimated beam'
      : activeFixture.angleRange < 88
        ? `Conical beam (${activeFixture.angleRange * 2}° total)`
        : activeFixture.angleRange <= 92
          ? '180° downward hemisphere'
          : activeFixture.angleRange < 179
            ? `Wide wrap-around (${activeFixture.angleRange * 2}°)`
            : 'Full 360° circle around';

  const handleOpenBuilder = () => {
    if (builderTool !== null) {
      onSelectBuilderTool(null);
      return;
    }
    setActiveTab('builder');
    if (collapsed) {
      onToggleCollapse();
    }
  };

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-2 z-20 flex flex-col items-center px-2.5 sm:px-3">
      {/* Active Placement Strip (visible even when dock is collapsed) */}
      {builderTool !== null && (
        <div className="pointer-events-auto mb-2 flex flex-wrap items-center gap-2 rounded-lg border border-cyan-500/50 bg-[#0b0e17]/95 px-3 py-1.5 text-xs shadow-lg">
          <Hammer className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
          <span className="font-medium text-cyan-100 whitespace-nowrap">
            Placing: <strong className="text-white">{getBuilderLabel(builderTool)}</strong>
          </span>
          <span className="font-mono-tabular text-[11px] text-cyan-300/80 whitespace-nowrap">
            {builderAngleDeg}°
          </span>
          <span className="hidden sm:inline text-slate-400">
            · Click street to place · {formatMouseButton(controlsConfig.rotateMouseButton)} rotates camera
          </span>
          <button
            type="button"
            onClick={onRotateBuilderTool}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:border-cyan-500/60 hover:text-white whitespace-nowrap shrink-0"
            title={`Rotate placement 45° (${formatKeyCode(controlsConfig.keybinds.rotate)})`}
          >
            <RotateCw className="h-3 w-3 text-cyan-400" />
            <span>Rotate 45° ({formatKeyCode(controlsConfig.keybinds.rotate)})</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectBuilderTool(null)}
            className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-0.5 text-[11px] font-medium text-slate-300 hover:border-rose-500/60 hover:text-rose-200 whitespace-nowrap shrink-0"
            title="Exit placement mode (Esc)"
          >
            <X className="h-3 w-3" />
            <span>Done (Esc)</span>
          </button>
        </div>
      )}

      {/* Dock Handle + Builder Trigger */}
      <div className="pointer-events-auto mb-1 flex items-center gap-1.5">

        <button
          type="button"
          onClick={handleOpenBuilder}
          className={`flex items-center gap-1.5 rounded-t-lg border border-b-0 px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
            builderTool !== null || (!collapsed && activeTab === 'builder')
              ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
              : 'border-slate-800 bg-[#0b0e17]/95 text-slate-300 hover:bg-slate-900 hover:text-white'
          }`}
          title="Open Street Builder palette to place buildings, people, and extra lights"
        >
          <Hammer className="h-3 w-3 text-cyan-400" />
          <span>{builderTool !== null ? 'Exit Builder' : 'Builder'}</span>
        </button>

        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-800 bg-[#0b0e17]/95 px-3 py-1 text-[11px] font-medium text-slate-300 transition-colors hover:bg-slate-900 hover:text-white whitespace-nowrap shrink-0"
          title={`Toggle control dock (${formatKeyCode(controlsConfig.keybinds.toggleDock)})`}
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-3 w-3 text-amber-400" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3 w-3 text-amber-400" />
              <span>Hide Controls</span>
            </>
          )}
        </button>
      </div>

      {/* Main Dock Panel */}
      {!collapsed && (
        <section
          aria-label="Photometric lighting controls"
          className="pointer-events-auto flex max-h-[min(376px,46vh)] w-full max-w-[1080px] flex-col overflow-hidden rounded-xl border border-slate-800/95 bg-[#0b0e17]/95 backdrop-blur-md shadow-2xl"
        >
          {/* Tab Bar + Scalable Fixture Switcher + Overlays */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/90 px-3 py-1.5">
            <div className="flex flex-wrap items-center gap-1 rounded-lg bg-slate-900/90 p-0.5">
              {(
                [
                  { id: 'lighting', label: 'Beam & Optics', icon: Sliders },
                  { id: 'builder', label: 'Builder', icon: Hammer },
                  { id: 'fixtures', label: 'Lights & Objects', icon: Lightbulb },
                  { id: 'presets', label: 'Presets & View', icon: Camera },
                  { id: 'controls', label: 'Controls', icon: Keyboard },
                ] as const
              ).map((tab) => {
                const Icon = tab.icon;
                const isActive = activeTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex items-center gap-1.5 rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? tab.id === 'builder'
                          ? 'bg-cyan-400 text-slate-950 font-semibold'
                          : 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3 w-3" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-2">
              {/* Scalable Active Fixture Switcher (handles unlimited lights cleanly) */}
              {fixtures.length > 1 && (() => {
                const activeIdx = Math.max(
                  0,
                  fixtures.findIndex((f) => f.id === activeFixture.id),
                );
                const prevFixture =
                  fixtures[(activeIdx - 1 + fixtures.length) % fixtures.length];
                const nextFixture = fixtures[(activeIdx + 1) % fixtures.length];
                return (
                  <div className="flex items-center rounded-md border border-slate-800 bg-slate-900/90 p-0.5">
                    <button
                      type="button"
                      onClick={() => onSelectFixture(prevFixture.id)}
                      aria-label="Previous light fixture"
                      title="Previous light fixture"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      <ChevronLeft className="h-3 w-3" />
                    </button>
                    <div className="flex items-center gap-1.5 px-1.5">
                      <span
                        className="h-2 w-2 rounded-xs shrink-0"
                        style={{ backgroundColor: getFixtureHex(activeFixture) }}
                      />
                      <select
                        aria-label="Select active light fixture"
                        value={activeFixture.id}
                        onChange={(e) => onSelectFixture(e.target.value)}
                        className="max-w-[150px] bg-transparent text-[11px] font-medium text-slate-100 outline-none cursor-pointer truncate"
                      >
                        {fixtures.map((f, idx) => (
                          <option
                            key={f.id}
                            value={f.id}
                            className="bg-slate-900 text-slate-100"
                          >
                            L{idx + 1} · {f.name} ({f.height.toFixed(1)}m)
                          </option>
                        ))}
                      </select>
                    </div>
                    <button
                      type="button"
                      onClick={() => onSelectFixture(nextFixture.id)}
                      aria-label="Next light fixture"
                      title="Next light fixture"
                      className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                    >
                      <ChevronRight className="h-3 w-3" />
                    </button>
                  </div>
                );
              })()}

              {/* Unified Viewport Overlay Toggles */}
              <div className="hidden sm:flex items-center gap-1 border-l border-slate-800 pl-2">
                <button
                  type="button"
                  aria-pressed={settings.showBeamEnvelope}
                  onClick={() =>
                    onUpdateSettings({ showBeamEnvelope: !settings.showBeamEnvelope })
                  }
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.showBeamEnvelope
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Beam Shell
                </button>
                <button
                  type="button"
                  aria-pressed={settings.showLuxHeatmap}
                  onClick={() =>
                    onUpdateSettings({ showLuxHeatmap: !settings.showLuxHeatmap })
                  }
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.showLuxHeatmap
                      ? 'border-cyan-500/50 bg-cyan-500/15 text-cyan-200'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Lux Isolines
                </button>
                <button
                  type="button"
                  aria-pressed={settings.showGrid}
                  onClick={() =>
                    onUpdateSettings({ showGrid: !settings.showGrid })
                  }
                  className={`rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.showGrid
                      ? 'border-slate-600 bg-slate-800 text-slate-100'
                      : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                  }`}
                >
                  1m Grid
                </button>
              </div>
            </div>
          </div>

          {/* Tab Content */}
          <div className="dock-scroll min-h-0 flex-1 overflow-y-auto p-3">
            {activeTab === 'lighting' && (
              <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                {/* Card 1: Fixture Geometry & Aim */}
                <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3 lg:col-span-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Geometry & Aim
                    </span>
                    <span className="font-mono-tabular text-[11px] text-slate-400 truncate max-w-[140px]">
                      {activeFixture.name}
                    </span>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                    {/* Height + Tilt Row */}
                    <div className="grid grid-cols-2 gap-3">
                      <div className="space-y-1">
                        <div className="flex items-baseline justify-between">
                          <label
                            htmlFor="slider-height"
                            className="text-[11px] font-medium text-slate-300"
                          >
                            Height
                          </label>
                          <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                            {activeFixture.height.toFixed(1)} m
                          </span>
                        </div>
                        <input
                          id="slider-height"
                          type="range"
                          min={0.5}
                          max={15}
                          step={0.1}
                          value={activeFixture.height}
                          onChange={(e) =>
                            onUpdateFixture(activeFixture.id, {
                              height: parseFloat(e.target.value),
                            })
                          }
                          className="instrument-slider"
                        />
                        <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
                          <span>0.5m</span>
                          <span>15m</span>
                        </div>
                      </div>

                      <div className="space-y-1">
                        <div className="flex items-baseline justify-between">
                          <label
                            htmlFor="slider-tilt"
                            className="text-[11px] font-medium text-slate-300"
                          >
                            Tilt Angle
                          </label>
                          <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                            {activeFixture.tiltAngle}°
                          </span>
                        </div>
                        <input
                          id="slider-tilt"
                          type="range"
                          min={0}
                          max={180}
                          step={1}
                          value={activeFixture.tiltAngle}
                          onChange={(e) =>
                            onUpdateFixture(activeFixture.id, {
                              tiltAngle: parseInt(e.target.value, 10),
                            })
                          }
                          className="instrument-slider"
                        />
                        <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
                          <span>0° down</span>
                          <span>90°</span>
                          <span>180° up</span>
                        </div>
                      </div>
                    </div>

                    {/* Beam Spread + Quick Stops */}
                    <div className="space-y-1 border-t border-slate-800/70 pt-2">
                      <div className="flex items-baseline justify-between gap-2">
                        <label
                          htmlFor="slider-range"
                          className="text-[11px] font-medium text-slate-300"
                        >
                          Beam Spread
                        </label>
                        <span className="text-[10px] text-slate-400 truncate">
                          {spreadDescription}
                        </span>
                        <span className="font-mono-tabular text-xs font-semibold text-cyan-400 shrink-0">
                          {activeFixture.angleRange}°
                        </span>
                      </div>
                      <input
                        id="slider-range"
                        type="range"
                        min={0}
                        max={180}
                        step={1}
                        value={activeFixture.angleRange}
                        onChange={(e) =>
                          onUpdateFixture(activeFixture.id, {
                            angleRange: parseInt(e.target.value, 10),
                          })
                        }
                        className="instrument-slider"
                      />
                      <div className="grid grid-cols-5 gap-1 pt-0.5">
                        {ANGLE_QUICK_STOPS.map((stop) => (
                          <button
                            key={stop.value}
                            type="button"
                            onClick={() =>
                              onUpdateFixture(activeFixture.id, { angleRange: stop.value })
                            }
                            className={`rounded border py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap ${
                              activeFixture.angleRange === stop.value
                                ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                                : 'border-slate-800 bg-slate-900 text-slate-400 hover:border-slate-700 hover:text-slate-200'
                            }`}
                          >
                            {stop.value}°
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Aim Yaw & Pole Coordinates */}
                    <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
                      <div className="flex items-baseline justify-between">
                        <label
                          htmlFor="slider-yaw"
                          className="text-[11px] font-medium text-slate-300"
                        >
                          Aim Yaw
                        </label>
                        <span className="font-mono-tabular text-xs font-semibold text-slate-200">
                          {activeFixture.yawAngle}°
                        </span>
                      </div>
                      <input
                        id="slider-yaw"
                        type="range"
                        min={-180}
                        max={180}
                        step={1}
                        value={activeFixture.yawAngle}
                        onChange={(e) =>
                          onUpdateFixture(activeFixture.id, {
                            yawAngle: parseInt(e.target.value, 10),
                          })
                        }
                        className="instrument-slider"
                      />
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          Pole Coordinates
                        </span>
                        <div className="flex items-center gap-1.5">
                          <label className="flex items-center gap-1 text-[10px] text-slate-400">
                            <span>X</span>
                            <input
                              type="number"
                              aria-label="Pole X position in meters"
                              min={-FIXTURE_MAX_X}
                              max={FIXTURE_MAX_X}
                              step={0.5}
                              value={activeFixture.position.x}
                              onChange={(e) =>
                                onUpdateFixture(activeFixture.id, {
                                  position: {
                                    ...activeFixture.position,
                                    x: Number(e.target.value) || 0,
                                  },
                                })
                              }
                              className="w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono-tabular text-[11px] text-slate-200"
                            />
                          </label>
                          <label className="flex items-center gap-1 text-[10px] text-slate-400">
                            <span>Z</span>
                            <input
                              type="number"
                              aria-label="Pole Z position in meters"
                              min={-FIXTURE_MAX_Z}
                              max={FIXTURE_MAX_Z}
                              step={0.5}
                              value={activeFixture.position.z}
                              onChange={(e) =>
                                onUpdateFixture(activeFixture.id, {
                                  position: {
                                    ...activeFixture.position,
                                    z: Number(e.target.value) || 0,
                                  },
                                })
                              }
                              className="w-14 rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 font-mono-tabular text-[11px] text-slate-200"
                            />
                          </label>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>

                {/* Card 2: Output, Color & Lux Threshold */}
                <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3 lg:col-span-4">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Output & Color
                    </span>
                    <div className="flex items-center gap-1 rounded border border-slate-800 bg-slate-900 p-0.5">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateFixture(activeFixture.id, { useCustomColor: false })
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          !activeFixture.useCustomColor
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Kelvin
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateFixture(activeFixture.id, {
                            useCustomColor: true,
                            customColor: activeFixture.useCustomColor
                              ? activeFixture.customColor
                              : rgbToHex(kelvinToRgb(activeFixture.kelvin)),
                          })
                        }
                        className={`rounded px-1.5 py-0.5 text-[10px] font-medium transition-colors ${
                          activeFixture.useCustomColor
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        Custom RGB
                      </button>
                    </div>
                  </div>

                  {/* Luminous Flux */}
                  <div className="space-y-1">
                    <div className="flex items-baseline justify-between">
                      <label
                        htmlFor="slider-lumens"
                        className="text-[11px] font-medium text-slate-300"
                      >
                        Luminous Flux
                      </label>
                      <span className="font-mono-tabular text-xs font-semibold text-amber-400">
                        {activeFixture.lumens.toLocaleString()} lm
                      </span>
                    </div>
                    <input
                      id="slider-lumens"
                      type="range"
                      min={500}
                      max={30000}
                      step={250}
                      value={activeFixture.lumens}
                      onChange={(e) =>
                        onUpdateFixture(activeFixture.id, {
                          lumens: parseInt(e.target.value, 10),
                        })
                      }
                      className="instrument-slider"
                    />
                    <div className="flex justify-between text-[10px] font-mono-tabular text-slate-500">
                      <span>500 lm</span>
                      <span>15,000</span>
                      <span>30,000 lm</span>
                    </div>
                  </div>

                  {/* Color Temperature & Custom Swatches */}
                  <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
                    <div className="flex items-baseline justify-between">
                      <label
                        htmlFor="slider-kelvin"
                        className="text-[11px] font-medium text-slate-300"
                      >
                        Color Temperature
                      </label>
                      <span className="font-mono-tabular text-xs font-semibold text-slate-100">
                        {activeFixture.useCustomColor
                          ? activeFixture.customColor.toUpperCase()
                          : `${activeFixture.kelvin} K`}
                      </span>
                    </div>
                    <input
                      id="slider-kelvin"
                      type="range"
                      min={1800}
                      max={10000}
                      step={100}
                      value={activeFixture.kelvin}
                      onChange={(e) =>
                        onUpdateFixture(activeFixture.id, {
                          kelvin: parseInt(e.target.value, 10),
                          useCustomColor: false,
                        })
                      }
                      className="instrument-slider"
                    />
                    <div
                      className="h-1 w-full rounded-full"
                      style={{
                        background:
                          'linear-gradient(90deg, #ff7e2e 0%, #ffb46b 25%, #fff2dc 50%, #dceaff 75%, #a8c9ff 100%)',
                      }}
                    />
                    <div className="flex flex-wrap items-center justify-between gap-1.5 pt-0.5">
                      <div className="flex items-center gap-1">
                        {KELVIN_STOPS.map((k) => (
                          <button
                            key={k.value}
                            type="button"
                            onClick={() =>
                              onUpdateFixture(activeFixture.id, {
                                kelvin: k.value,
                                useCustomColor: false,
                              })
                            }
                            className={`rounded border px-1.5 py-0.5 text-[10px] font-mono-tabular transition-colors whitespace-nowrap ${
                              !activeFixture.useCustomColor &&
                              Math.abs(activeFixture.kelvin - k.value) <= 150
                                ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                                : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                            }`}
                            title={k.label}
                          >
                            {k.value / 1000}k
                          </button>
                        ))}
                      </div>
                      <div className="flex items-center gap-1">
                        <input
                          type="color"
                          aria-label="Custom beam RGB color"
                          value={activeFixture.customColor}
                          onChange={(e) =>
                            onUpdateFixture(activeFixture.id, {
                              useCustomColor: true,
                              customColor: e.target.value,
                            })
                          }
                          className="h-5 w-6 cursor-pointer rounded border border-slate-700 bg-slate-900 p-0.5"
                        />
                        {CUSTOM_SWATCHES.map((hex) => (
                          <button
                            key={hex}
                            type="button"
                            aria-label={`Select color ${hex}`}
                            onClick={() =>
                              onUpdateFixture(activeFixture.id, {
                                useCustomColor: true,
                                customColor: hex,
                              })
                            }
                            className="h-3.5 w-3.5 rounded border border-white/20 transition-transform hover:scale-110"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                    </div>
                  </div>

                  {/* Lux Threshold & Ground Coverage */}
                  <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <label
                        htmlFor="slider-lux-threshold"
                        className="text-[11px] font-medium text-slate-300 whitespace-nowrap"
                      >
                        Isoline Threshold
                      </label>
                      <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                        <strong className="text-cyan-300">
                          {stats.footprintAreaSqM.toLocaleString()} m²
                        </strong>
                        {' · '}
                        <strong className="text-amber-300">
                          {stats.peakGroundLux >= 100
                            ? stats.peakGroundLux.toFixed(0)
                            : stats.peakGroundLux.toFixed(1)}{' '}
                          lx
                        </strong>
                      </span>
                      <span className="font-mono-tabular text-xs font-semibold text-cyan-400 shrink-0">
                        {settings.luxThreshold.toFixed(1)} lx
                      </span>
                    </div>
                    <input
                      id="slider-lux-threshold"
                      type="range"
                      min={0.5}
                      max={50}
                      step={0.5}
                      value={settings.luxThreshold}
                      onChange={(e) =>
                        onUpdateSettings({
                          luxThreshold: parseFloat(e.target.value),
                        })
                      }
                      className="instrument-slider"
                    />
                    <div className="grid grid-cols-6 gap-1 pt-0.5">
                      {LUX_THRESHOLD_STOPS.map((val) => (
                        <button
                          key={val}
                          type="button"
                          onClick={() => onUpdateSettings({ luxThreshold: val })}
                          className={`rounded border py-0.5 text-[10px] font-mono-tabular transition-colors whitespace-nowrap ${
                            Math.abs(settings.luxThreshold - val) < 0.05
                              ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                              : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {val} lx
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Card 3: 360-degree Interactive Light Shield Dial */}
                <div className="lg:col-span-4">
                  <LightShieldDial
                    fixture={activeFixture}
                    onChangeMask={(mask) =>
                      onUpdateFixture(activeFixture.id, { shieldSectors: mask })
                    }
                    onChangeSectorAngles={(sectorAngles) =>
                      onUpdateFixture(activeFixture.id, { sectorAngles })
                    }
                  />
                </div>
              </div>
            )}

            {activeTab === 'builder' && (
              <div className="space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2">
                  <div className="flex flex-wrap items-center gap-1 rounded-md border border-slate-800 bg-slate-900/80 p-0.5">
                    {(
                      [
                        'All',
                        'Roads & Paths',
                        'Buildings & Scenery',
                        'People & Vehicles',
                        'Props & Lights',
                      ] as const
                    ).map((filter) => (
                      <button
                        key={filter}
                        type="button"
                        onClick={() => setBuilderFilter(filter)}
                        className={`rounded px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                          builderFilter === filter
                            ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-500/50'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        {filter}
                      </button>
                    ))}
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectBuilderTool(null)}
                      className={`flex items-center gap-1.5 rounded-md border px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                        builderTool === null
                          ? 'border-amber-500/70 bg-amber-500/15 text-amber-200'
                          : 'border-slate-700 bg-slate-900 text-slate-300 hover:text-white'
                      }`}
                    >
                      <MousePointer2 className="h-3.5 w-3.5" />
                      <span>Select / Drag</span>
                    </button>
                    <button
                      type="button"
                      onClick={onRotateBuilderTool}
                      className="flex items-center gap-1.5 rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1 text-[11px] font-medium text-slate-200 hover:border-cyan-500/60 hover:text-white whitespace-nowrap shrink-0"
                      title="Rotate placement heading 45° (R)"
                    >
                      <RotateCw className="h-3.5 w-3.5 text-cyan-400" />
                      <span className="font-mono-tabular">Rotate ({builderAngleDeg}°)</span>
                    </button>
                    <div className="flex items-center gap-1 border-l border-slate-800 pl-1.5">
                      <button
                        type="button"
                        disabled={!hasRemovableSidewalk}
                        onClick={onRemoveAllSidewalks}
                        className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-300 hover:border-amber-500/50 hover:text-amber-200 disabled:opacity-40 whitespace-nowrap shrink-0"
                        title="Remove all sidewalks and concrete paths across the map"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Remove Sidewalks</span>
                      </button>
                      <button
                        type="button"
                        disabled={targets.length === 0}
                        onClick={onClearTargets}
                        className="flex items-center gap-1 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 text-[11px] font-medium text-slate-400 hover:border-rose-500/50 hover:text-rose-300 disabled:opacity-40 whitespace-nowrap shrink-0"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>Clear ({targets.length})</span>
                      </button>
                    </div>
                  </div>
                </div>

                <div className="space-y-3">
                  {(
                    [
                      'Roads & Paths',
                      'Buildings & Scenery',
                      'People & Vehicles',
                      'Props & Lights',
                    ] as const
                  )
                    .filter((cat) => builderFilter === 'All' || builderFilter === cat)
                    .map((category) => {
                      const rawItems = BUILDER_CATALOG.filter((i) => i.category === category);
                      const items =
                        category === 'Buildings & Scenery' && buildingSubFilter !== 'All'
                          ? rawItems.filter((i) => i.buildingGroup === buildingSubFilter)
                          : rawItems;
                      return (
                        <div key={category} className="space-y-1.5">
                          <div className="flex flex-wrap items-center justify-between gap-1.5">
                            <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                              {category}
                            </div>
                            {category === 'Buildings & Scenery' && (
                              <div className="flex flex-wrap items-center gap-1">
                                {(
                                  [
                                    'All',
                                    'Civic',
                                    'Commercial',
                                    'Neighborhood',
                                    'Skyline',
                                    'Scenery',
                                  ] as const
                                ).map((sub) => (
                                  <button
                                    key={sub}
                                    type="button"
                                    onClick={() => setBuildingSubFilter(sub)}
                                    className={`rounded border px-2 py-0.5 text-[10px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                      buildingSubFilter === sub
                                        ? 'border-amber-500/70 bg-amber-500/15 text-amber-200'
                                        : 'border-slate-800 bg-slate-900 text-slate-400 hover:text-slate-200'
                                    }`}
                                  >
                                    {sub}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-1.5 sm:grid-cols-4 lg:grid-cols-5">
                            {items.map((item) => {
                              const Icon = item.icon;
                              const isArmed = builderTool === item.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  draggable
                                  onDragStart={(e) => {
                                    e.dataTransfer.setData(
                                      'application/x-luminastreet-builder',
                                      item.id,
                                    );
                                    e.dataTransfer.setData('text/plain', item.id);
                                    e.dataTransfer.effectAllowed = 'copy';
                                    onDragStartBuilderTool?.(item.id);
                                  }}
                                  onDragEnd={() => onDragEndBuilderTool?.()}
                                  onClick={() =>
                                    onSelectBuilderTool(isArmed ? null : item.id)
                                  }
                                  className={`flex items-start gap-2 rounded-lg border p-2 text-left transition-colors cursor-grab active:cursor-grabbing ${
                                    isArmed
                                      ? 'border-cyan-400 bg-cyan-500/15 text-white'
                                      : 'border-slate-800 bg-slate-900/75 text-slate-200 hover:border-slate-700 hover:bg-slate-900'
                                  }`}
                                  title={`Drag onto 3D street or click to place ${item.label}`}
                                >
                                  <Icon
                                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                                      isArmed
                                        ? 'text-cyan-300'
                                        : item.id === 'light'
                                          ? 'text-amber-400'
                                          : item.id === 'traffic-light'
                                            ? 'text-emerald-400'
                                            : 'text-slate-400'
                                    }`}
                                  />
                                  <div className="min-w-0">
                                    <div className="text-xs font-semibold truncate">
                                      {item.label}
                                    </div>
                                    <div className="text-[10px] text-slate-400 truncate">
                                      {item.id === 'light'
                                        ? `${fixtures.length} placed`
                                        : item.detail}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      );
                    })}
                </div>

                <p className="text-[11px] text-slate-400">
                  Drag any item onto the 176×120m map or click to arm placement. Press{' '}
                  <span className="font-mono-tabular text-slate-200">R</span> to rotate 45° or{' '}
                  <span className="font-mono-tabular text-slate-200">Del</span> to remove selected objects.
                </p>
              </div>
            )}

            {activeTab === 'fixtures' && (
              <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
                {/* Light Fixtures Card */}
                <div className="flex flex-col gap-2.5 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Light Fixtures ({fixtures.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onDuplicateFixture(activeFixture.id)}
                        className="flex items-center gap-1 rounded border border-slate-700 bg-slate-900 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3 w-3" />
                        <span>Duplicate</span>
                      </button>
                      <button
                        type="button"
                        onClick={onAddFixture}
                        className="flex items-center gap-1 rounded bg-amber-500 px-2.5 py-1 text-[11px] font-semibold text-slate-950 hover:bg-amber-400 whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3 w-3" />
                        <span>Add Light</span>
                      </button>
                    </div>
                  </div>

                  <div className="dock-scroll space-y-1 max-h-44 overflow-y-auto pr-1">
                    {fixtures.map((f) => {
                      const isSel = f.id === activeFixture.id;
                      return (
                        <div
                          key={f.id}
                          className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 ${
                            isSel
                              ? 'border-amber-500/60 bg-amber-500/10'
                              : 'border-slate-800/90 bg-slate-900/70'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectFixture(f.id)}
                            className="flex flex-1 items-center gap-2 text-left min-w-0"
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-xs shrink-0"
                              style={{ backgroundColor: getFixtureHex(f) }}
                            />
                            <span className="text-xs font-medium text-slate-100 truncate">
                              {f.name}
                            </span>
                            <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                              {f.height.toFixed(1)}m · {f.yawAngle}° · {f.angleRange}°
                            </span>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Rotate pole 45°"
                              aria-label="Rotate pole 45 degrees"
                              onClick={() => onRotateFixture(f.id, 45)}
                              className="rounded p-1 text-slate-300 hover:bg-slate-800"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              aria-label={f.enabled ? 'Disable light' : 'Enable light'}
                              onClick={() =>
                                onUpdateFixture(f.id, { enabled: !f.enabled })
                              }
                              className="rounded p-1 text-slate-300 hover:bg-slate-800"
                            >
                              {f.enabled ? (
                                <Eye className="h-3.5 w-3.5 text-amber-400" />
                              ) : (
                                <EyeOff className="h-3.5 w-3.5 text-slate-500" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label="Remove light"
                              disabled={fixtures.length <= 1}
                              onClick={() => onRemoveFixture(f.id)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400 disabled:opacity-30"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Scene Objects Card */}
                <div className="flex flex-col gap-2.5 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Scene Objects ({targets.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-1">
                      {(['pedestrian', 'sedan', 'traffic-light', 'building-small'] as TargetKind[]).map(
                        (kind) => (
                          <button
                            key={kind}
                            type="button"
                            onClick={() => onAddTarget(kind)}
                            className="rounded border border-slate-700 bg-slate-900 px-1.5 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-800 whitespace-nowrap shrink-0"
                          >
                            + {kind === 'building-small' ? 'Building' : kind === 'pedestrian' ? 'Person' : kind === 'sedan' ? 'Sedan' : 'Signal'}
                          </button>
                        ),
                      )}
                      <button
                        type="button"
                        onClick={() => setActiveTab('builder')}
                        className="rounded border border-cyan-500/40 bg-cyan-500/10 px-1.5 py-0.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/20 whitespace-nowrap shrink-0"
                      >
                        Builder…
                      </button>
                    </div>
                  </div>

                  <div className="dock-scroll space-y-1 max-h-44 overflow-y-auto pr-1">
                    {targets.map((t) => {
                      const isSel = t.id === selectedTargetId;
                      const deg =
                        ((Math.round((t.rotationY * 180) / Math.PI) % 360) + 360) % 360;
                      const bldgH = isBuildingKind(t.kind)
                        ? t.height ?? BUILDING_DEFAULT_HEIGHTS[t.kind]
                        : undefined;
                      return (
                        <div
                          key={t.id}
                          className={`flex items-center justify-between gap-2 rounded-md border px-2.5 py-1.5 ${
                            isSel
                              ? 'border-cyan-500/60 bg-cyan-500/10'
                              : 'border-slate-800/90 bg-slate-900/70'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectTarget(t.id)}
                            className="flex flex-1 items-center gap-2 text-left min-w-0"
                          >
                            <MousePointer2 className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                            <span className="text-xs font-medium text-slate-100 truncate">
                              {t.label}
                            </span>
                            <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                              {t.routeId === 'Crossing' ? 'Crossing · ' : ''}
                              {bldgH ? `${bldgH.toFixed(1)}m · ` : ''}({t.position.x.toFixed(1)}, {t.position.z.toFixed(1)}) · {deg}°
                            </span>
                          </button>

                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Rotate 45° (R)"
                              aria-label="Rotate target 45 degrees"
                              onClick={() => onRotateTarget(t.id)}
                              className="rounded p-1 text-slate-300 hover:bg-slate-800"
                            >
                              <RotateCw className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              title="Delete object (Del)"
                              aria-label="Remove target"
                              onClick={() => onRemoveTarget(t.id)}
                              className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {targets.length === 0 && (
                      <div className="rounded-lg border border-dashed border-slate-800 py-6 text-center text-xs text-slate-500">
                        No objects placed. Use Builder or the quick-add buttons above.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'presets' && (
              <div className="space-y-3">
                {/* Lighting Presets */}
                <div className="space-y-1.5">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    Street Lighting Presets
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                    {SCENE_PRESETS.map((preset) => {
                      const active = preset.id === activePresetId;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onApplyPreset(preset.id)}
                          className={`rounded-lg border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-amber-500 bg-amber-500/15'
                              : 'border-slate-800 bg-slate-900/75 hover:border-slate-700 hover:bg-slate-900'
                          }`}
                        >
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {preset.name}
                          </div>
                          <div className="mt-0.5 text-[10px] leading-snug text-slate-400">
                            {preset.subtitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Camera Views & Atmosphere */}
                <div className="grid grid-cols-1 gap-3 lg:grid-cols-12">
                  {/* Camera Presets Card */}
                  <div className="flex flex-col justify-between gap-2 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3 lg:col-span-5">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Camera Views
                    </div>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'perspective', label: 'Perspective Street' },
                          { id: 'top', label: 'Top-Down Footprint' },
                          { id: 'side', label: 'Side Elevation' },
                          { id: 'closeup', label: 'Pole Close-Up' },
                        ] as const
                      ).map((cam) => (
                        <button
                          key={cam.id}
                          type="button"
                          onClick={() => onCameraPreset(cam.id)}
                          className="rounded-md border border-slate-700 bg-slate-900 px-2.5 py-1.5 text-[11px] font-medium text-slate-200 transition-colors hover:border-cyan-500/60 hover:bg-slate-800 whitespace-nowrap"
                        >
                          {cam.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {formatMouseButton(controlsConfig.rotateMouseButton)} rotate ·{' '}
                      {formatMouseButton(controlsConfig.panMouseButton)} pan ·{' '}
                      {formatKeyCode(controlsConfig.keybinds.moveForward)}/
                      {formatKeyCode(controlsConfig.keybinds.moveLeft)}/
                      {formatKeyCode(controlsConfig.keybinds.moveBackward)}/
                      {formatKeyCode(controlsConfig.keybinds.moveRight)} move · Scroll zoom
                    </p>
                  </div>

                  {/* Atmosphere & Time Presets Card */}
                  <div className="flex flex-col justify-between gap-2.5 rounded-lg border border-slate-800/90 bg-slate-950/60 p-3 lg:col-span-7">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-300">
                      Atmosphere & Sky
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-xs font-medium text-slate-300">Time Phase</span>
                      <div className="flex flex-wrap items-center gap-1">
                        {TIME_OF_DAY_OPTIONS.map((opt) => {
                          const active = settings.ambientMode === opt.id;
                          const Icon =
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
                              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                active
                                  ? 'border-amber-500 bg-amber-500/20 text-amber-200'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:bg-slate-800'
                              }`}
                            >
                              <Icon className="h-3 w-3" />
                              <span>{opt.label}</span>
                              <span className="font-mono-tabular text-[10px] text-slate-400">
                                {opt.timeLabel}
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2 border-t border-slate-800/70 pt-2">
                      <span className="text-xs font-medium text-slate-300">Weather</span>
                      <div className="flex flex-wrap items-center gap-1">
                        {WEATHER_OPTIONS.map((opt) => {
                          const active = settings.weather === opt.id;
                          const Icon =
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
                              onClick={() => onUpdateSettings({ weather: opt.id })}
                              className={`flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                active
                                  ? 'border-cyan-500 bg-cyan-500/20 text-cyan-200'
                                  : 'border-slate-700 bg-slate-900 text-slate-300 hover:border-slate-600 hover:bg-slate-800'
                              }`}
                            >
                              <Icon className="h-3 w-3" />
                              <span>{opt.label}</span>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
            )}

            {activeTab === 'controls' && (
              <ControlsTabPanel
                controlsConfig={controlsConfig}
                onUpdateControlsConfig={onUpdateControlsConfig}
                onResetControlsConfig={onResetControlsConfig}
              />
            )}
          </div>
        </section>
      )}
    </div>
  );
});
