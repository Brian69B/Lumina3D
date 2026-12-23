import { memo, useEffect, useRef, useState } from 'react';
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
  Coffee,
  Copy,
  CornerDownRight,
  Download,
  Eye,
  EyeOff,
  FileJson,
  FileSpreadsheet,
  Film,
  Flame,
  Footprints,
  Fuel,
  Gauge,
  GitFork,
  GraduationCap,
  Hammer,
  Home,
  Hotel,
  Keyboard,
  Landmark,
  LayoutGrid,
  Lightbulb,
  List,
  Milestone,
  MousePointer2,
  Pencil,
  Pin,
  Play,
  Plus,
  RotateCw,
  Route,
  Search,
  Settings,
  ShieldPlus,
  Sliders,
  Sprout,
  Spline,
  Trash2,
  Trees,
  Truck,
  Upload,
  User,
  X,
} from 'lucide-react';
import {
  BUILDING_DEFAULT_HEIGHTS,
  BuilderLimits,
  BuilderTool,
  CameraPresetId,
  canPlaceBuilderItem,
  FIXTURE_MAX_X,
  FIXTURE_MAX_Z,
  formatKeyCode,
  formatMouseButton,
  getBuilderItemRemaining,
  getRoadSidewalkPartKeys,
  InputControlsConfig,
  isBuildingKind,
  isBuilderItemAllowed,
  isMovableKind,
  isUiDisabled,
  LIGHT_SENSOR_HEAD_HEIGHT,
  LightFixture,
  PhotometricStats,
  StreetTarget,
  TargetKind,
  UiElementId,
  ViewportSettings,
} from '../types/lighting';
import {
  computeIlluminanceAtPoint,
  getFixtureHex,
  kelvinToRgb,
  rgbToHex,
  SCENE_PRESETS,
} from '../utils/photometrics';
import { ControlsTabPanel, SettingsTabPanel } from './ControlsTabPanel';
import { LightShieldDial } from './LightShieldDial';

type DockTab = 'lighting' | 'builder' | 'fixtures' | 'presets' | 'settings' | 'controls';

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
  onToggleTargetMotion: (id: string) => void;
  onToggleTargetHidden: (id: string) => void;
  onRenameTarget: (id: string, nextLabel: string) => void;
  onRemoveTarget: (id: string) => void;
  onClearTargets: () => void;
  onRemoveAllSidewalks: () => void;
  builderTool: BuilderTool;
  builderRotationY: number;
  builderLimits?: BuilderLimits;
  builderStaticMode: boolean;
  onToggleBuilderStaticMode: () => void;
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
  onExportSceneJson: () => void;
  onExportPhotometricCsv: () => void;
  onExportSnapshotPng: () => void;
  onImportSceneFile: (file: File) => void;
  disabledUi?: UiElementId[];
  devMode?: boolean;
  targetsLocked?: boolean;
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

const LUX_THRESHOLD_STOPS = [0, 0.1, 2, 50, 5000, 500000];
const LUX_SLIDER_MIN_LX = 0.1;
const LUX_SLIDER_MAX_LX = 500000;
const LUX_SLIDER_STEPS = 1200;

function luxToSliderStep(lux: number): number {
  if (lux <= 0) return 0;
  const clamped = Math.min(LUX_SLIDER_MAX_LX, Math.max(LUX_SLIDER_MIN_LX, lux));
  const u =
    Math.log(clamped / LUX_SLIDER_MIN_LX) /
    Math.log(LUX_SLIDER_MAX_LX / LUX_SLIDER_MIN_LX);
  return Math.round(1 + u * (LUX_SLIDER_STEPS - 1));
}

function sliderStepToLux(step: number): number {
  if (step <= 0) return 0;
  const u = Math.min(1, Math.max(0, (step - 1) / (LUX_SLIDER_STEPS - 1)));
  const raw =
    LUX_SLIDER_MIN_LX * Math.pow(LUX_SLIDER_MAX_LX / LUX_SLIDER_MIN_LX, u);
  if (raw < 1) return Math.round(raw * 10) / 10;
  if (raw < 10) return Math.round(raw * 2) / 2;
  if (raw < 50) return Math.round(raw);
  if (raw < 250) return Math.round(raw / 5) * 5;
  if (raw < 1000) return Math.round(raw / 25) * 25;
  if (raw < 10000) return Math.round(raw / 100) * 100;
  if (raw < 100000) return Math.round(raw / 1000) * 1000;
  return Math.min(LUX_SLIDER_MAX_LX, Math.round(raw / 5000) * 5000);
}

function formatLuxThreshold(lux: number): string {
  if (lux <= 0) return 'Off';
  if (lux < 10 && !Number.isInteger(lux)) return `${lux.toFixed(1)} lx`;
  return `${Math.round(lux).toLocaleString()} lx`;
}

function formatLuxStopLabel(val: number): string {
  if (val === 0) return 'Off';
  if (val >= 1000) return `${Math.round(val / 1000)}k lx`;
  return `${val} lx`;
}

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
  devOnly?: boolean;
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
    id: 'path-raised-sidewalk',
    label: 'Sidewalk',
    detail: '8×2.5m raised curb',
    category: 'Roads & Paths',
    icon: Footprints,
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
    detail: '24.4×12.0m · 16 stalls · 2-lane IN/OUT',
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
    id: 'bus-stop',
    label: 'Bus Stop',
    detail: 'Shelter · 3.8×1.6m',
    category: 'Buildings & Scenery',
    buildingGroup: 'Scenery',
    icon: Bus,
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
    detail: 'Single corner signal',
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
  {
    id: 'light-sensor',
    label: 'Light Sensor',
    detail: 'Live lux meter · 1.55m',
    category: 'Props & Lights',
    devOnly: true,
    icon: Gauge,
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
  onToggleTargetMotion,
  onToggleTargetHidden,
  onRenameTarget,
  onRemoveTarget,
  onClearTargets,
  onRemoveAllSidewalks,
  builderTool,
  builderRotationY,
  builderLimits,
  builderStaticMode,
  onToggleBuilderStaticMode,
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
  onExportSceneJson,
  onExportPhotometricCsv,
  onExportSnapshotPng,
  onImportSceneFile,
  disabledUi,
  devMode = false,
  targetsLocked = false,
}: ControlDockProps) {
  const [activeTab, setActiveTab] = useState<DockTab>('lighting');
  const [builderFilter, setBuilderFilter] = useState<'All' | BuilderCategory>('All');
  const [buildingSubFilter, setBuildingSubFilter] = useState<BuildingSubFilter>('All');
  const [builderSearch, setBuilderSearch] = useState('');
  const [showBuilderObjects, setShowBuilderObjects] = useState(false);
  const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
  const [editingTargetDraft, setEditingTargetDraft] = useState('');
  const dockImportRef = useRef<HTMLInputElement | null>(null);

  const hideDockToggle = isUiDisabled(disabledUi, 'dockToggle');
  const hideTabBeam = isUiDisabled(disabledUi, 'tabBeam');
  const hideTabBuilder = isUiDisabled(disabledUi, 'tabBuilder');
  const hideTabScene = isUiDisabled(disabledUi, 'tabScene');
  const hideTabPresets = isUiDisabled(disabledUi, 'tabPresets');
  const hideTabSettings = isUiDisabled(disabledUi, 'tabSettings');
  const hideTabControls = isUiDisabled(disabledUi, 'tabControls');
  const hideFixtureSwitcher = isUiDisabled(disabledUi, 'fixtureSwitcher');
  const hideAllOverlays = isUiDisabled(disabledUi, 'overlays');
  const hideBeamShell = hideAllOverlays || isUiDisabled(disabledUi, 'overlayBeamShell');
  const hideLuxIsolines = hideAllOverlays || isUiDisabled(disabledUi, 'overlayLuxIsolines');
  const hideGrid = hideAllOverlays || isUiDisabled(disabledUi, 'overlayGrid');
  const hasVisibleOverlay = !hideBeamShell || !hideLuxIsolines || !hideGrid;
  const hideBuilderStaticToggle = isUiDisabled(disabledUi, 'builderStaticToggle');
  const hideBuilderObjectsButton = isUiDisabled(disabledUi, 'builderObjectsButton');
  const hideBuilderSidewalksButton = isUiDisabled(disabledUi, 'builderSidewalksButton');
  const hideBuilderClearButton = isUiDisabled(disabledUi, 'builderClearButton');
  const hidePresetsList = isUiDisabled(disabledUi, 'presetsList');
  const hideCameraViews = isUiDisabled(disabledUi, 'cameraViews');
  const hideExportImportPanel = isUiDisabled(disabledUi, 'exportImportPanel');
  const hideImportScene = isUiDisabled(disabledUi, 'importScene');

  const hideHeight = isUiDisabled(disabledUi, 'height');
  const hideTilt = isUiDisabled(disabledUi, 'tilt');
  const hideBeamSpread = isUiDisabled(disabledUi, 'beamSpread');
  const hideAimYaw = isUiDisabled(disabledUi, 'aimYaw');
  const hidePosition = isUiDisabled(disabledUi, 'position');
  const hideGeometryPanel =
    isUiDisabled(disabledUi, 'geometryPanel') ||
    (hideHeight && hideTilt && hideBeamSpread && hideAimYaw && hidePosition);

  const hideColorMode = isUiDisabled(disabledUi, 'colorMode');
  const hideLumens = isUiDisabled(disabledUi, 'lumens');
  const hideColorTemp = isUiDisabled(disabledUi, 'colorTemp');
  const hideCustomColor = isUiDisabled(disabledUi, 'customColor');
  const hideLuxThreshold = isUiDisabled(disabledUi, 'luxThreshold');
  const hideOutputPanel =
    isUiDisabled(disabledUi, 'outputPanel') ||
    (hideColorMode && hideLumens && hideColorTemp && hideCustomColor && hideLuxThreshold);

  const hideShielding = isUiDisabled(disabledUi, 'shielding');
  const visibleBeamColumnCount =
    (hideGeometryPanel ? 0 : 1) +
    (hideOutputPanel ? 0 : 1) +
    (hideShielding ? 0 : 1);
  const beamColumnSpanClass =
    visibleBeamColumnCount === 1
      ? 'lg:col-span-12'
      : visibleBeamColumnCount === 2
        ? 'lg:col-span-6'
        : 'lg:col-span-4';

  const visibleTabs: ReadonlyArray<{
    id: DockTab;
    label: string;
    icon: typeof Sliders;
  }> = [
    ...(!hideTabBeam ? [{ id: 'lighting' as const, label: 'Beam', icon: Sliders }] : []),
    ...(!hideTabBuilder ? [{ id: 'builder' as const, label: 'Builder', icon: Hammer }] : []),
    ...(!hideTabScene ? [{ id: 'fixtures' as const, label: 'Scene', icon: Lightbulb }] : []),
    ...(!hideTabPresets ? [{ id: 'presets' as const, label: 'Presets', icon: Camera }] : []),
    ...(!hideTabSettings ? [{ id: 'settings' as const, label: 'Settings', icon: Settings }] : []),
    ...(!hideTabControls ? [{ id: 'controls' as const, label: 'Controls', icon: Keyboard }] : []),
  ];

  useEffect(() => {
    if (visibleTabs.length > 0 && !visibleTabs.some((t) => t.id === activeTab)) {
      setActiveTab(visibleTabs[0].id);
    }
  }, [activeTab, visibleTabs]);

  const effectiveTab: DockTab | null =
    visibleTabs.length === 0
      ? null
      : visibleTabs.some((t) => t.id === activeTab)
        ? activeTab
        : visibleTabs[0].id;
  const lastLuxThresholdRef = useRef<number>(2.0);
  if (settings.luxThreshold > 0) {
    lastLuxThresholdRef.current = settings.luxThreshold;
  }

  const hasRemovableSidewalk = targets.some(
    (t) =>
      t.kind === 'path-sidewalk' ||
      t.kind === 'path-raised-sidewalk' ||
      (getRoadSidewalkPartKeys(t.kind).length > 0 &&
        (t.hiddenSidewalks?.length ?? 0) < getRoadSidewalkPartKeys(t.kind).length),
  );

  const activeFixture: LightFixture | undefined =
    fixtures.find((f) => f.id === activeFixtureId) ?? fixtures[0];

  const builderAngleDeg =
    ((Math.round((builderRotationY * 180) / Math.PI) % 360) + 360) % 360;

  const spreadDescription = !activeFixture
    ? 'No streetlight selected'
    : activeFixture.angleRange <= 2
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

  const normalizedSearch = builderSearch.trim().toLowerCase();
  const searchTerms = normalizedSearch ? normalizedSearch.split(/\s+/) : [];
  const activeBuilderCategories = (
    [
      'Roads & Paths',
      'Buildings & Scenery',
      'People & Vehicles',
      'Props & Lights',
    ] as const
  )
    .filter((cat) => builderFilter === 'All' || builderFilter === cat)
    .map((category) => {
      const rawItems = BUILDER_CATALOG.filter(
        (i) =>
          i.category === category &&
          (!i.devOnly || devMode) &&
          isBuilderItemAllowed(builderLimits, i.id),
      );
      const subFiltered =
        category === 'Buildings & Scenery' &&
        buildingSubFilter !== 'All' &&
        searchTerms.length === 0
          ? rawItems.filter((i) => i.buildingGroup === buildingSubFilter)
          : rawItems;
      const items =
        searchTerms.length === 0
          ? subFiltered
          : subFiltered.filter((item) => {
              const haystack = `${item.label} ${item.detail} ${item.category} ${item.buildingGroup ?? ''} ${item.id}`.toLowerCase();
              return searchTerms.every((term) => haystack.includes(term));
            });
      return { category, items };
    });
  const totalBuilderMatches = activeBuilderCategories.reduce(
    (sum, group) => sum + group.items.length,
    0,
  );
  const canAddLight = canPlaceBuilderItem(builderLimits, 'light');
  const lightRemaining = getBuilderItemRemaining(builderLimits, 'light');

  return (
    <div className="pointer-events-none fixed inset-x-0 bottom-2 z-20 flex flex-col items-center px-2.5 sm:px-3">
      {/* Active Placement Strip */}
      {builderTool !== null && (
        <div className="pointer-events-auto mb-2 flex flex-wrap items-center gap-2 rounded-xl border border-cyan-500/45 bg-[#0b0e17]/95 px-3 py-1.5 text-xs shadow-lg">
          <Hammer className="h-4 w-4 text-cyan-400 shrink-0" />
          <span className="font-medium text-cyan-100 whitespace-nowrap">
            Placing: <strong className="text-white">{getBuilderLabel(builderTool)}</strong>
          </span>
          {builderLimits && (() => {
            const rem = getBuilderItemRemaining(builderLimits, builderTool);
            if (rem === null) return null;
            return (
              <span className="font-mono-tabular text-xs text-amber-300 whitespace-nowrap">
                · {rem} left
              </span>
            );
          })()}
          <span className="font-mono-tabular text-xs text-cyan-300/80 whitespace-nowrap">
            {builderAngleDeg}°
          </span>
          {!hideBuilderStaticToggle && builderTool !== 'light' && isMovableKind(builderTool) && (
            <button
              type="button"
              onClick={onToggleBuilderStaticMode}
              className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                builderStaticMode
                  ? 'bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-500/45 hover:bg-amber-500/25'
                  : 'bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-500/45 hover:bg-emerald-500/25'
              }`}
              title={
                builderStaticMode
                  ? 'Placing as Static (click to switch to Moving)'
                  : 'Placing as Moving (click to switch to Static)'
              }
            >
              {builderStaticMode ? (
                <Pin className="h-3.5 w-3.5" />
              ) : (
                <Play className="h-3.5 w-3.5" />
              )}
              <span>{builderStaticMode ? 'Static' : 'Moving'}</span>
            </button>
          )}
          <button
            type="button"
            onClick={onRotateBuilderTool}
            className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
            title={`Rotate placement 45° (${formatKeyCode(controlsConfig.keybinds.rotate)})`}
          >
            <RotateCw className="h-3.5 w-3.5 text-cyan-400" />
            <span>Rotate 45°</span>
          </button>
          <button
            type="button"
            onClick={() => onSelectBuilderTool(null)}
            className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-rose-200 whitespace-nowrap shrink-0"
            title="Exit placement mode (Esc)"
          >
            <X className="h-3.5 w-3.5" />
            <span>Done</span>
          </button>
        </div>
      )}

      {/* Dock Handle (Quick Builder button only when controls are hidden) */}
      {(!hideDockToggle || (collapsed && !hideTabBuilder)) && (
      <div className="pointer-events-auto mb-1 flex items-center gap-2">
        {collapsed && !hideTabBuilder && (
          <button
            type="button"
            onClick={handleOpenBuilder}
            className={`flex min-h-[36px] items-center gap-1.5 rounded-t-lg border border-b-0 px-3.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
              builderTool !== null
                ? 'border-cyan-500/60 bg-cyan-500/15 text-cyan-200'
                : 'border-slate-800 bg-[#0b0e17]/95 text-slate-300 hover:bg-slate-900 hover:text-white'
            }`}
            title="Open Street Builder palette to place buildings, people, and extra lights"
          >
            <Hammer className="h-3.5 w-3.5 text-cyan-400" />
            <span>{builderTool !== null ? 'Exit Builder' : 'Builder'}</span>
          </button>
        )}

        {!hideDockToggle && (
        <button
          type="button"
          onClick={onToggleCollapse}
          className="flex min-h-[36px] items-center gap-1.5 rounded-t-lg border border-b-0 border-slate-800 bg-[#0b0e17]/95 px-4 py-1.5 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-900 hover:text-white whitespace-nowrap shrink-0"
          title={`Toggle control dock (${formatKeyCode(controlsConfig.keybinds.toggleDock)})`}
        >
          {collapsed ? (
            <>
              <ChevronUp className="h-3.5 w-3.5 text-amber-400" />
              <span>Show Controls</span>
            </>
          ) : (
            <>
              <ChevronDown className="h-3.5 w-3.5 text-amber-400" />
              <span>Hide Controls</span>
            </>
          )}
        </button>
        )}
      </div>
      )}

      {/* Main Dock Panel */}
      {!collapsed && (visibleTabs.length > 0 || hasVisibleOverlay || !hideFixtureSwitcher) && (
        <section
          aria-label="Photometric lighting controls"
          className="pointer-events-auto flex max-h-[min(430px,54vh)] w-full max-w-[1080px] flex-col overflow-hidden rounded-xl border border-white/10 bg-[#0b0e17]/95 shadow-2xl"
        >
          {/* Tab Bar + Active Fixture Switcher + Overlays */}
          <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 px-3 py-2">
            {visibleTabs.length > 0 && (
            <div className="dock-scroll flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-slate-900/80 p-1">
              {visibleTabs.map((tab) => {
                const Icon = tab.icon;
                const isActive = effectiveTab === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setActiveTab(tab.id)}
                    className={`flex min-h-[38px] items-center gap-1.5 rounded-md px-3 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      isActive
                        ? tab.id === 'builder'
                          ? 'bg-cyan-400 text-slate-950 font-semibold'
                          : 'bg-amber-500 text-slate-950 font-semibold'
                        : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    <span>{tab.label}</span>
                  </button>
                );
              })}
            </div>
            )}

            <div className="dock-scroll flex max-w-full flex-wrap items-center gap-2">
              {!hideFixtureSwitcher &&
                fixtures.length > 1 &&
                activeFixture &&
                (effectiveTab === 'lighting' || effectiveTab === 'fixtures') &&
                (() => {
                  const activeIdx = Math.max(
                    0,
                    fixtures.findIndex((f) => f.id === activeFixture.id),
                  );
                  const prevFixture =
                    fixtures[(activeIdx - 1 + fixtures.length) % fixtures.length];
                  const nextFixture = fixtures[(activeIdx + 1) % fixtures.length];
                  return (
                    <div className="flex items-center gap-0.5 rounded-lg bg-slate-900/90 p-0.5">
                      <button
                        type="button"
                        onClick={() => onSelectFixture(prevFixture.id)}
                        aria-label="Previous light fixture"
                        title="Previous light fixture"
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                      >
                        <ChevronLeft className="h-4 w-4" />
                      </button>
                      <div className="flex min-h-[36px] items-center gap-1.5 px-1.5">
                        <span
                          className="h-2.5 w-2.5 rounded-xs shrink-0"
                          style={{ backgroundColor: getFixtureHex(activeFixture) }}
                        />
                        <select
                          aria-label="Select active light fixture"
                          value={activeFixture.id}
                          onChange={(e) => onSelectFixture(e.target.value)}
                          className="min-h-[36px] max-w-[155px] bg-transparent text-xs font-medium text-slate-100 outline-none cursor-pointer truncate"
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
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800 hover:text-slate-100"
                      >
                        <ChevronRight className="h-4 w-4" />
                      </button>
                    </div>
                  );
                })()}

              {/* Segmented Viewport Overlay Toggles */}
              {hasVisibleOverlay && (
              <div className="dock-scroll flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-slate-900/80 p-1">
                {!hideBeamShell && (
                <button
                  type="button"
                  aria-pressed={settings.showBeamEnvelope}
                  onClick={() =>
                    onUpdateSettings({ showBeamEnvelope: !settings.showBeamEnvelope })
                  }
                  className={`min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.showBeamEnvelope
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Beam Shell
                </button>
                )}
                {!hideLuxIsolines && (
                <button
                  type="button"
                  aria-pressed={settings.showLuxHeatmap && settings.luxThreshold > 0}
                  onClick={() => {
                    if (settings.showLuxHeatmap && settings.luxThreshold > 0) {
                      onUpdateSettings({ showLuxHeatmap: false });
                    } else {
                      onUpdateSettings({
                        showLuxHeatmap: true,
                        luxThreshold:
                          settings.luxThreshold > 0
                            ? settings.luxThreshold
                            : lastLuxThresholdRef.current,
                      });
                    }
                  }}
                  className={`min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.showLuxHeatmap && settings.luxThreshold > 0
                      ? 'bg-cyan-500/20 text-cyan-200'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  Lux Isolines
                </button>
                )}
                {!hideGrid && (
                <button
                  type="button"
                  aria-pressed={settings.showGrid}
                  onClick={() =>
                    onUpdateSettings({ showGrid: !settings.showGrid })
                  }
                  className={`min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    settings.showGrid
                      ? 'bg-slate-800 text-slate-100'
                      : 'text-slate-400 hover:text-slate-200'
                  }`}
                >
                  1m Grid
                </button>
                )}
              </div>
              )}
            </div>
          </div>

          {/* Tab Content */}
          {effectiveTab !== null && (
          <div className="dock-scroll min-h-0 flex-1 overflow-y-auto p-3">
            {effectiveTab === 'lighting' && !activeFixture && (
              <div className="flex flex-col items-center justify-center gap-3 py-10 text-center">
                <p className="text-xs text-slate-400">
                  No streetlights in the scene.
                </p>
                <button
                  type="button"
                  disabled={!canAddLight}
                  onClick={onAddFixture}
                  className="flex min-h-[38px] items-center gap-1.5 rounded-md bg-amber-500 px-4 py-2 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-40 whitespace-nowrap shrink-0"
                >
                  <Plus className="h-3.5 w-3.5" />
                  <span>
                    Add Light{lightRemaining !== null ? ` (${lightRemaining})` : ''}
                  </span>
                </button>
              </div>
            )}

            {effectiveTab === 'lighting' && activeFixture && (
              visibleBeamColumnCount === 0 ? (
                <div className="py-8 text-center text-xs text-slate-400">
                  Beam controls are disabled for this map.
                </div>
              ) : (
              <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:divide-x lg:divide-slate-800/75">
                {/* Column 1: Geometry & Aim */}
                {!hideGeometryPanel && (
                <div className={`flex flex-col gap-2.5 ${beamColumnSpanClass} lg:pr-1`}>
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200 whitespace-nowrap">
                      Geometry & Aim
                    </span>
                    <div className="relative flex min-h-[36px] max-w-[200px] items-center gap-1.5 rounded-md border border-slate-700/80 bg-slate-900/90 pl-2 pr-1.5 hover:border-slate-600 focus-within:border-amber-500/70">
                      <span
                        className="h-2.5 w-2.5 rounded-xs shrink-0"
                        style={{ backgroundColor: getFixtureHex(activeFixture) }}
                        aria-hidden="true"
                      />
                      <select
                        aria-label="Select street lamp"
                        value={activeFixture.id}
                        onChange={(e) => onSelectFixture(e.target.value)}
                        className="min-h-[34px] w-full appearance-none bg-transparent pr-5 font-mono-tabular text-xs font-medium text-slate-100 outline-none cursor-pointer truncate"
                      >
                        {fixtures.map((f) => (
                          <option
                            key={f.id}
                            value={f.id}
                            className="bg-slate-900 text-slate-100"
                          >
                            {f.name}
                            {f.enabled ? '' : ' (Off)'}
                          </option>
                        ))}
                      </select>
                      <ChevronDown
                        className="pointer-events-none absolute right-1.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-slate-400"
                        aria-hidden="true"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-1">
                    {(!hideHeight || !hideTilt) && (
                    <div className={`grid gap-3 ${!hideHeight && !hideTilt ? 'grid-cols-2' : 'grid-cols-1'}`}>
                      {!hideHeight && (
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
                      </div>
                      )}

                      {!hideTilt && (
                      <div className="space-y-1">
                        <div className="flex items-baseline justify-between">
                          <label
                            htmlFor="slider-tilt"
                            className="text-[11px] font-medium text-slate-300"
                          >
                            Tilt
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
                      </div>
                      )}
                    </div>
                    )}

                    {/* Beam Spread */}
                    {!hideBeamSpread && (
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
                      <div className="grid grid-cols-5 gap-1.5 pt-0.5">
                        {ANGLE_QUICK_STOPS.map((stop) => (
                          <button
                            key={stop.value}
                            type="button"
                            onClick={() =>
                              onUpdateFixture(activeFixture.id, { angleRange: stop.value })
                            }
                            className={`min-h-[36px] rounded-md py-1.5 text-[11px] font-medium transition-colors whitespace-nowrap ${
                              activeFixture.angleRange === stop.value
                                ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-inset ring-cyan-500/50'
                                : 'bg-slate-900/90 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {stop.value}°
                          </button>
                        ))}
                      </div>
                    </div>
                    )}

                    {/* Aim Yaw & Pole Coordinates */}
                    {(!hideAimYaw || !hidePosition) && (
                    <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
                      {!hideAimYaw && (
                      <>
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
                      </>
                      )}
                      {!hidePosition && (
                      <div className="flex items-center justify-between gap-2 pt-0.5">
                        <span className="text-[11px] text-slate-400 whitespace-nowrap">
                          Position
                        </span>
                        <div className="flex items-center gap-2">
                          <label className="flex items-center gap-1.5 text-xs text-slate-400">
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
                              className="min-h-[36px] w-16 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 font-mono-tabular text-xs text-slate-200"
                            />
                          </label>
                          <label className="flex items-center gap-1.5 text-xs text-slate-400">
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
                              className="min-h-[36px] w-16 rounded-md border border-slate-800 bg-slate-900 px-2 py-1 font-mono-tabular text-xs text-slate-200"
                            />
                          </label>
                        </div>
                      </div>
                      )}
                    </div>
                    )}
                  </div>
                </div>
                )}

                {/* Column 2: Output, Color & Lux Threshold */}
                {!hideOutputPanel && (
                <div className={`flex flex-col gap-2.5 ${beamColumnSpanClass} ${!hideGeometryPanel ? 'lg:pl-4' : ''} lg:pr-1`}>
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-slate-200">
                      Output & Color
                    </span>
                    {!hideColorMode && (
                    <div className="flex items-center gap-1 rounded-lg bg-slate-900/90 p-1">
                      <button
                        type="button"
                        onClick={() =>
                          onUpdateFixture(activeFixture.id, { useCustomColor: false })
                        }
                        className={`min-h-[36px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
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
                        className={`min-h-[36px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors ${
                          activeFixture.useCustomColor
                            ? 'bg-amber-500/20 text-amber-200'
                            : 'text-slate-400 hover:text-slate-200'
                        }`}
                      >
                        RGB
                      </button>
                    </div>
                    )}
                  </div>

                  {/* Luminous Flux */}
                  {!hideLumens && (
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
                  </div>
                  )}

                  {/* Color Temperature & Custom Swatches */}
                  {(!hideColorTemp || !hideCustomColor) && (
                  <div className="space-y-1.5 border-t border-slate-800/70 pt-2">
                    {!hideColorTemp && (
                    <>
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
                    </>
                    )}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {!hideColorTemp && (
                      <div className="flex flex-wrap items-center gap-1.5">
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
                            className={`min-h-[36px] rounded-md px-2.5 py-1 text-[11px] font-mono-tabular transition-colors whitespace-nowrap ${
                              !activeFixture.useCustomColor &&
                              Math.abs(activeFixture.kelvin - k.value) <= 150
                                ? 'bg-amber-500/25 text-amber-200 ring-1 ring-inset ring-amber-500/50'
                                : 'bg-slate-900/90 text-slate-400 hover:text-slate-200'
                            }`}
                            title={k.label}
                          >
                            {k.value / 1000}k
                          </button>
                        ))}
                      </div>
                      )}
                      {!hideCustomColor && (
                      <div className="flex items-center gap-1.5">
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
                          className="h-8 w-10 cursor-pointer rounded-md border border-slate-700 bg-slate-900 p-0.5"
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
                            className="h-7 w-7 rounded-md border border-white/25 transition-transform hover:scale-105"
                            style={{ backgroundColor: hex }}
                          />
                        ))}
                      </div>
                      )}
                    </div>
                  </div>
                  )}

                  {/* Lux Threshold & Ground Coverage */}
                  {!hideLuxThreshold && (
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
                          {settings.luxThreshold <= 0
                            ? '—'
                            : stats.footprintAreaSqM.toLocaleString()}{' '}
                          m²
                        </strong>
                        {' · '}
                        <strong className="text-amber-300">
                          {stats.peakGroundLux >= 100
                            ? stats.peakGroundLux.toFixed(0)
                            : stats.peakGroundLux.toFixed(1)}{' '}
                          lx
                        </strong>
                      </span>
                      <span
                        className={`font-mono-tabular text-xs font-semibold shrink-0 ${
                          settings.luxThreshold <= 0 ? 'text-slate-400' : 'text-cyan-400'
                        }`}
                      >
                        {formatLuxThreshold(settings.luxThreshold)}
                      </span>
                    </div>
                    <input
                      id="slider-lux-threshold"
                      type="range"
                      min={0}
                      max={LUX_SLIDER_STEPS}
                      step={1}
                      value={luxToSliderStep(settings.luxThreshold)}
                      onChange={(e) => {
                        const nextLux = sliderStepToLux(parseInt(e.target.value, 10));
                        onUpdateSettings(
                          nextLux <= 0
                            ? { luxThreshold: 0, showLuxHeatmap: false }
                            : { luxThreshold: nextLux, showLuxHeatmap: true },
                        );
                      }}
                      className="instrument-slider"
                    />
                    <div className="grid grid-cols-3 gap-1.5 pt-0.5 sm:grid-cols-6">
                      {LUX_THRESHOLD_STOPS.map((val) => {
                        const isActive =
                          val === 0
                            ? settings.luxThreshold <= 0
                            : Math.abs(settings.luxThreshold - val) <=
                              Math.max(0.05, val * 0.005);
                        return (
                          <button
                            key={val}
                            type="button"
                            onClick={() =>
                              onUpdateSettings(
                                val <= 0
                                  ? { luxThreshold: 0, showLuxHeatmap: false }
                                  : { luxThreshold: val, showLuxHeatmap: true },
                              )
                            }
                            className={`min-h-[36px] rounded-md py-1.5 text-[11px] font-mono-tabular transition-colors whitespace-nowrap ${
                              isActive
                                ? 'bg-cyan-500/25 text-cyan-200 ring-1 ring-inset ring-cyan-500/50'
                                : 'bg-slate-900/90 text-slate-400 hover:text-slate-200'
                            }`}
                          >
                            {formatLuxStopLabel(val)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                  )}
                </div>
                )}

                {/* Column 3: 360-degree Interactive Light Shield Dial */}
                {!hideShielding && (
                <div className={`${beamColumnSpanClass} ${!hideGeometryPanel || !hideOutputPanel ? 'lg:pl-4' : ''}`}>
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
                )}
              </div>
              )
            )}

            {effectiveTab === 'builder' && (
              <div className="space-y-3">
                {/* Search + Category Filters + Tool Actions */}
                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-800/80 pb-2.5">
                  <div className="flex flex-1 flex-wrap items-center gap-2 min-w-[220px]">
                    <div className="relative min-w-[190px] flex-1 max-w-xs">
                      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                      <input
                        type="search"
                        value={builderSearch}
                        onChange={(e) => setBuilderSearch(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape' && builderSearch) {
                            e.stopPropagation();
                            setBuilderSearch('');
                          }
                        }}
                        placeholder="Search roads, buildings, props..."
                        aria-label="Search builder items"
                        className="min-h-[38px] w-full rounded-lg border border-slate-800 bg-slate-900/90 py-1.5 pl-9 pr-9 text-xs text-slate-100 placeholder:text-slate-500 focus:border-cyan-500/70 focus:outline-none"
                      />
                      {builderSearch && (
                        <button
                          type="button"
                          onClick={() => setBuilderSearch('')}
                          aria-label="Clear builder search"
                          className="absolute right-1 top-1/2 flex h-8 w-8 -translate-y-1/2 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>

                    <div className="dock-scroll flex max-w-full items-center gap-1 overflow-x-auto rounded-lg bg-slate-900/80 p-1">
                      {(
                        [
                          { id: 'All', label: 'All' },
                          { id: 'Roads & Paths', label: 'Roads' },
                          { id: 'Buildings & Scenery', label: 'Buildings' },
                          { id: 'People & Vehicles', label: 'Traffic' },
                          { id: 'Props & Lights', label: 'Props' },
                        ] as const
                      ).map((filter) => (
                        <button
                          key={filter.id}
                          type="button"
                          onClick={() => setBuilderFilter(filter.id)}
                          className={`min-h-[36px] rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                            builderFilter === filter.id
                              ? 'bg-cyan-500/20 text-cyan-200'
                              : 'text-slate-400 hover:text-slate-200'
                          }`}
                        >
                          {filter.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => onSelectBuilderTool(null)}
                      className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        builderTool === null
                          ? 'bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-500/50'
                          : 'bg-slate-900 text-slate-300 hover:text-white'
                      }`}
                    >
                      <MousePointer2 className="h-3.5 w-3.5" />
                      <span>Select</span>
                    </button>
                    {!hideBuilderStaticToggle && (
                    <button
                      type="button"
                      onClick={onToggleBuilderStaticMode}
                      aria-pressed={builderStaticMode}
                      className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        builderStaticMode
                          ? 'bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-500/50 hover:bg-amber-500/25'
                          : 'bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-500/50 hover:bg-emerald-500/25'
                      }`}
                      title="Toggle whether placed people and vehicles stay static or move around"
                    >
                      {builderStaticMode ? (
                        <Pin className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>{builderStaticMode ? 'Static' : 'Moving'}</span>
                    </button>
                    )}
                    <button
                      type="button"
                      onClick={onRotateBuilderTool}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                      title="Rotate placement heading 45° (R)"
                    >
                      <RotateCw className="h-3.5 w-3.5 text-cyan-400" />
                      <span className="font-mono-tabular">{builderAngleDeg}°</span>
                    </button>
                    {!hideBuilderObjectsButton && (
                    <button
                      type="button"
                      onClick={() => setShowBuilderObjects((prev) => !prev)}
                      aria-pressed={showBuilderObjects}
                      className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        showBuilderObjects
                          ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-500/45'
                          : 'bg-slate-900 text-slate-200 hover:bg-slate-800 hover:text-white'
                      }`}
                      title="List all placed objects and manage hidden light sensors"
                    >
                      <List className="h-3.5 w-3.5 text-cyan-400" />
                      <span>
                        Objects ({targets.length})
                      </span>
                    </button>
                    )}
                    {!targetsLocked && !hideBuilderSidewalksButton && (
                    <button
                      type="button"
                      disabled={!hasRemovableSidewalk}
                      onClick={onRemoveAllSidewalks}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-amber-200 disabled:opacity-40 whitespace-nowrap shrink-0"
                      title="Remove all sidewalks and concrete paths across the map"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>No Sidewalks</span>
                    </button>
                    )}
                    {!targetsLocked && !hideBuilderClearButton && (
                    <button
                      type="button"
                      disabled={targets.length === 0}
                      onClick={onClearTargets}
                      className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-400 hover:bg-rose-500/15 hover:text-rose-300 disabled:opacity-40 whitespace-nowrap shrink-0"
                      title="Clear all placed targets"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>Clear ({targets.length})</span>
                    </button>
                    )}
                  </div>
                </div>

                {showBuilderObjects ? (() => {
                  const q = builderSearch.trim().toLowerCase();
                  const filteredObjects = q
                    ? targets.filter(
                        (t) =>
                          t.label.toLowerCase().includes(q) ||
                          t.kind.toLowerCase().includes(q),
                      )
                    : targets;
                  const hiddenSensors = targets.filter(
                    (t) => t.kind === 'light-sensor' && t.hidden,
                  );
                  return (
                    <div className="space-y-2">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-xs text-slate-300">
                          <span className="font-semibold text-slate-100">
                            Placed Objects ({filteredObjects.length})
                          </span>
                          {hiddenSensors.length > 0 && (
                            <span className="font-mono-tabular text-[11px] text-amber-300">
                              {hiddenSensors.length} hidden sensor{hiddenSensors.length === 1 ? '' : 's'}
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-1.5">
                          {hiddenSensors.length > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                for (const s of hiddenSensors) {
                                  onToggleTargetHidden(s.id);
                                }
                              }}
                              className="flex min-h-[34px] items-center gap-1.5 rounded-md bg-cyan-500/15 px-2.5 py-1 text-xs font-medium text-cyan-200 ring-1 ring-inset ring-cyan-500/40 hover:bg-cyan-500/25 whitespace-nowrap"
                            >
                              <Eye className="h-3.5 w-3.5" />
                              <span>Show All Sensors ({hiddenSensors.length})</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => setShowBuilderObjects(false)}
                            className="flex min-h-[34px] items-center gap-1 rounded-md bg-slate-900 px-2.5 py-1 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white whitespace-nowrap"
                          >
                            <X className="h-3.5 w-3.5" />
                            <span>Close</span>
                          </button>
                        </div>
                      </div>

                      {filteredObjects.length === 0 ? (
                        <div className="py-6 text-center text-xs text-slate-400">
                          {q
                            ? <>No placed objects match &ldquo;{builderSearch.trim()}&rdquo;</>
                            : 'No objects placed in the scene yet.'}
                        </div>
                      ) : (
                        <div className="dock-scroll divide-y divide-slate-800/50 max-h-56 overflow-y-auto pr-1">
                          {filteredObjects.map((t) => {
                            const isSel = t.id === selectedTargetId;
                            const deg =
                              ((Math.round((t.rotationY * 180) / Math.PI) % 360) + 360) % 360;
                            const bldgH = isBuildingKind(t.kind)
                              ? t.height ?? BUILDING_DEFAULT_HEIGHTS[t.kind]
                              : undefined;
                            return (
                              <div
                                key={t.id}
                                className={`flex min-h-[42px] items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                                  isSel ? 'bg-cyan-500/12' : 'hover:bg-slate-900/60'
                                }`}
                              >
                                {editingTargetId === t.id ? (
                                  <div className="flex flex-1 items-center gap-1.5 min-w-0">
                                    <input
                                      type="text"
                                      autoFocus
                                      maxLength={80}
                                      value={editingTargetDraft}
                                      onChange={(e) => setEditingTargetDraft(e.target.value)}
                                      onKeyDown={(e) => {
                                        if (e.key === 'Enter') {
                                          onRenameTarget(t.id, editingTargetDraft);
                                          setEditingTargetId(null);
                                        } else if (e.key === 'Escape') {
                                          e.stopPropagation();
                                          setEditingTargetId(null);
                                        }
                                      }}
                                      onBlur={() => {
                                        onRenameTarget(t.id, editingTargetDraft);
                                        setEditingTargetId(null);
                                      }}
                                      aria-label="Object name"
                                      className="h-7 flex-1 min-w-[120px] rounded-md border border-cyan-500/60 bg-slate-950/90 px-2 text-xs font-medium text-white focus:border-cyan-400 focus:outline-none"
                                    />
                                  </div>
                                ) : (
                                  <button
                                    type="button"
                                    onClick={() => onSelectTarget(t.id)}
                                    className="flex min-h-[34px] flex-1 items-center gap-2 text-left min-w-0"
                                  >
                                    <span
                                      className={`text-xs font-medium truncate ${
                                        t.hidden ? 'text-slate-400' : 'text-slate-100'
                                      }`}
                                    >
                                      {t.label}
                                    </span>
                                    <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                                      {t.kind === 'light-sensor'
                                        ? `${computeIlluminanceAtPoint(
                                            {
                                              x: t.position.x,
                                              y: LIGHT_SENSOR_HEAD_HEIGHT,
                                              z: t.position.z,
                                            },
                                            { x: 0, y: 1, z: 0 },
                                            fixtures,
                                          ).toFixed(1)} lx · `
                                        : ''}
                                      {t.hidden ? 'Hidden · ' : ''}
                                      {isMovableKind(t.kind) && !t.motion ? 'Static · ' : ''}
                                      {bldgH ? `${bldgH.toFixed(1)}m · ` : ''}
                                      {deg}°
                                    </span>
                                  </button>
                                )}

                                {!targetsLocked && (
                                <div className="flex items-center gap-1 shrink-0">
                                  <button
                                    type="button"
                                    title="Rename object"
                                    aria-label="Rename object"
                                    onClick={() => {
                                      setEditingTargetId(t.id);
                                      setEditingTargetDraft(t.label);
                                    }}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-cyan-200"
                                  >
                                    <Pencil className="h-3.5 w-3.5" />
                                  </button>
                                  {t.kind === 'light-sensor' && (
                                    <button
                                      type="button"
                                      title={t.hidden ? 'Show light sensor' : 'Hide light sensor'}
                                      aria-label={t.hidden ? 'Show light sensor' : 'Hide light sensor'}
                                      aria-pressed={Boolean(t.hidden)}
                                      onClick={() => onToggleTargetHidden(t.id)}
                                      className={`flex h-8 items-center gap-1 rounded-md px-2 text-[11px] font-medium transition-colors whitespace-nowrap ${
                                        t.hidden
                                          ? 'bg-slate-800/90 text-slate-200 hover:bg-cyan-500/20 hover:text-cyan-200'
                                          : 'text-cyan-300 hover:bg-cyan-500/15'
                                      }`}
                                    >
                                      {t.hidden ? (
                                        <>
                                          <EyeOff className="h-3.5 w-3.5" />
                                          <span>Show</span>
                                        </>
                                      ) : (
                                        <>
                                          <Eye className="h-3.5 w-3.5" />
                                          <span>Hide</span>
                                        </>
                                      )}
                                    </button>
                                  )}
                                  {isMovableKind(t.kind) && (
                                    <button
                                      type="button"
                                      title={
                                        t.motion
                                          ? 'Switch to Static (stop moving)'
                                          : 'Switch to Moving (walk/drive around)'
                                      }
                                      aria-label={
                                        t.motion ? 'Set object static' : 'Set object moving'
                                      }
                                      onClick={() => onToggleTargetMotion(t.id)}
                                      className={`flex h-8 w-8 items-center justify-center rounded-md transition-colors ${
                                        t.motion
                                          ? 'text-emerald-400 hover:bg-emerald-500/15'
                                          : 'text-amber-300 hover:bg-amber-500/15'
                                      }`}
                                    >
                                      {t.motion ? (
                                        <Play className="h-3.5 w-3.5" />
                                      ) : (
                                        <Pin className="h-3.5 w-3.5" />
                                      )}
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    title="Rotate 45° (R)"
                                    aria-label="Rotate target 45 degrees"
                                    onClick={() => onRotateTarget(t.id)}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
                                  >
                                    <RotateCw className="h-3.5 w-3.5" />
                                  </button>
                                  <button
                                    type="button"
                                    title="Delete object (Del)"
                                    aria-label="Remove target"
                                    onClick={() => onRemoveTarget(t.id)}
                                    className="flex h-8 w-8 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                                  >
                                    <Trash2 className="h-3.5 w-3.5" />
                                  </button>
                                </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })() : totalBuilderMatches === 0 ? (
                  <div className="flex flex-col items-center justify-center gap-2 py-8 text-center">
                    <p className="text-xs text-slate-400">
                      {builderSearch.trim()
                        ? <>No builder items match &ldquo;{builderSearch.trim()}&rdquo;</>
                        : builderLimits
                          ? 'No builder items are allowed in this category for this map.'
                          : 'No builder items available.'}
                    </p>
                    {(builderSearch.trim() || builderFilter !== 'All' || buildingSubFilter !== 'All') && (
                      <button
                        type="button"
                        onClick={() => {
                          setBuilderSearch('');
                          setBuilderFilter('All');
                          setBuildingSubFilter('All');
                        }}
                        className="min-h-[38px] rounded-md bg-slate-800 px-3.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-slate-700"
                      >
                        Clear Filters
                      </button>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {activeBuilderCategories
                      .filter((group) => group.items.length > 0)
                      .map(({ category, items }) => (
                        <div key={category} className="space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-slate-300">
                              {category}{' '}
                              <span className="font-mono-tabular font-normal text-slate-500">
                                · {items.length}
                              </span>
                            </div>
                            {category === 'Buildings & Scenery' && searchTerms.length === 0 && (
                              <div className="dock-scroll flex max-w-full items-center gap-1 overflow-x-auto">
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
                                    className={`min-h-[34px] rounded-md px-2.5 py-1 text-[11px] font-medium transition-colors whitespace-nowrap shrink-0 ${
                                      buildingSubFilter === sub
                                        ? 'bg-amber-500/20 text-amber-200'
                                        : 'text-slate-400 hover:bg-slate-900 hover:text-slate-200'
                                    }`}
                                  >
                                    {sub}
                                  </button>
                                ))}
                              </div>
                            )}
                          </div>
                          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-5">
                            {items.map((item) => {
                              const Icon = item.icon;
                              const isArmed = builderTool === item.id;
                              const remaining = getBuilderItemRemaining(builderLimits, item.id);
                              const isDepleted = remaining === 0;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  disabled={isDepleted}
                                  draggable={!isDepleted}
                                  onDragStart={(e) => {
                                    if (isDepleted) {
                                      e.preventDefault();
                                      return;
                                    }
                                    e.dataTransfer.setData(
                                      'application/x-luminastreet-builder',
                                      item.id,
                                    );
                                    e.dataTransfer.setData('text/plain', item.id);
                                    e.dataTransfer.effectAllowed = 'copy';
                                    onDragStartBuilderTool?.(item.id);
                                  }}
                                  onDragEnd={() => onDragEndBuilderTool?.()}
                                  onClick={() => {
                                    if (isDepleted) return;
                                    onSelectBuilderTool(isArmed ? null : item.id);
                                  }}
                                  className={`flex min-h-[54px] items-start gap-2.5 rounded-lg border p-2.5 text-left transition-colors ${
                                    isDepleted
                                      ? 'border-slate-800/50 bg-slate-900/30 text-slate-500 opacity-55 cursor-not-allowed'
                                      : isArmed
                                        ? 'border-cyan-400 bg-cyan-500/15 text-white cursor-grab active:cursor-grabbing'
                                        : 'border-slate-800/70 bg-slate-900/55 text-slate-200 hover:border-slate-700 hover:bg-slate-900 cursor-grab active:cursor-grabbing'
                                  }`}
                                  title={
                                    isDepleted
                                      ? `No ${item.label} placements remaining`
                                      : `Drag onto 3D street or click to place ${item.label}`
                                  }
                                >
                                  <Icon
                                    className={`mt-0.5 h-4 w-4 shrink-0 ${
                                      isDepleted
                                        ? 'text-slate-600'
                                        : isArmed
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
                                    <div
                                      className={`text-[11px] truncate ${
                                        remaining !== null
                                          ? isDepleted
                                            ? 'font-mono-tabular text-rose-400/80'
                                            : 'font-mono-tabular text-amber-300/90'
                                          : 'text-slate-400'
                                      }`}
                                    >
                                      {remaining !== null
                                        ? `${remaining} left`
                                        : item.id === 'light'
                                          ? `${fixtures.length} placed`
                                          : item.detail}
                                    </div>
                                  </div>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ))}
                  </div>
                )}
              </div>
            )}

            {effectiveTab === 'fixtures' && (
              <div className="grid grid-cols-1 gap-4 md:grid-cols-2 md:divide-x md:divide-slate-800/75">
                {/* Light Fixtures Column */}
                <div className="flex flex-col gap-2 md:pr-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      Light Fixtures ({fixtures.length})
                    </span>
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={!activeFixture || !canAddLight}
                        onClick={() => activeFixture && onDuplicateFixture(activeFixture.id)}
                        className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800 disabled:opacity-35 whitespace-nowrap shrink-0"
                      >
                        <Copy className="h-3.5 w-3.5" />
                        <span>Duplicate</span>
                      </button>
                      <button
                        type="button"
                        disabled={!canAddLight}
                        onClick={onAddFixture}
                        className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-amber-500 px-3 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-35 whitespace-nowrap shrink-0"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        <span>
                          Add Light{lightRemaining !== null ? ` (${lightRemaining})` : ''}
                        </span>
                      </button>
                    </div>
                  </div>

                  <div className="dock-scroll divide-y divide-slate-800/50 max-h-56 overflow-y-auto pr-1">
                    {fixtures.map((f) => {
                      const isSel = activeFixture ? f.id === activeFixture.id : false;
                      return (
                        <div
                          key={f.id}
                          className={`flex min-h-[44px] items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                            isSel ? 'bg-amber-500/12' : 'hover:bg-slate-900/60'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => onSelectFixture(f.id)}
                            className="flex min-h-[36px] flex-1 items-center gap-2 text-left min-w-0"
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
                              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
                            >
                              <RotateCw className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              aria-label={f.enabled ? 'Disable light' : 'Enable light'}
                              onClick={() =>
                                onUpdateFixture(f.id, { enabled: !f.enabled })
                              }
                              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
                            >
                              {f.enabled ? (
                                <Eye className="h-4 w-4 text-amber-400" />
                              ) : (
                                <EyeOff className="h-4 w-4 text-slate-500" />
                              )}
                            </button>
                            <button
                              type="button"
                              aria-label="Remove light"
                              onClick={() => onRemoveFixture(f.id)}
                              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                      );
                    })}
                    {fixtures.length === 0 && (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No streetlights placed. Click Add Light to place one.
                      </div>
                    )}
                  </div>
                </div>

                {/* Scene Objects Column */}
                <div className="flex flex-col gap-2 md:pl-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-semibold text-slate-200">
                      Scene Objects ({targets.length})
                    </span>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {(['pedestrian', 'sedan', 'traffic-light', 'building-small'] as TargetKind[])
                        .filter((kind) => isBuilderItemAllowed(builderLimits, kind))
                        .map((kind) => {
                          const rem = getBuilderItemRemaining(builderLimits, kind);
                          const disabled = rem === 0;
                          return (
                            <button
                              key={kind}
                              type="button"
                              disabled={disabled}
                              onClick={() => onAddTarget(kind)}
                              className="min-h-[36px] rounded-md bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 disabled:opacity-35 whitespace-nowrap shrink-0"
                            >
                              + {kind === 'building-small' ? 'Building' : kind === 'pedestrian' ? 'Person' : kind === 'sedan' ? 'Sedan' : 'Signal'}
                              {rem !== null ? ` (${rem})` : ''}
                            </button>
                          );
                        })}
                      <button
                        type="button"
                        onClick={() => setActiveTab('builder')}
                        className="min-h-[36px] rounded-md bg-cyan-500/15 px-2.5 py-1.5 text-xs font-medium text-cyan-200 hover:bg-cyan-500/25 whitespace-nowrap shrink-0"
                      >
                        Builder…
                      </button>
                    </div>
                  </div>

                  <div className="dock-scroll divide-y divide-slate-800/50 max-h-56 overflow-y-auto pr-1">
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
                          className={`flex min-h-[44px] items-center justify-between gap-2 rounded-lg px-2 py-1 ${
                            isSel ? 'bg-cyan-500/12' : 'hover:bg-slate-900/60'
                          }`}
                        >
                          {editingTargetId === t.id ? (
                            <div className="flex flex-1 items-center gap-1.5 min-w-0">
                              <input
                                type="text"
                                autoFocus
                                maxLength={80}
                                value={editingTargetDraft}
                                onChange={(e) => setEditingTargetDraft(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    onRenameTarget(t.id, editingTargetDraft);
                                    setEditingTargetId(null);
                                  } else if (e.key === 'Escape') {
                                    e.stopPropagation();
                                    setEditingTargetId(null);
                                  }
                                }}
                                onBlur={() => {
                                  onRenameTarget(t.id, editingTargetDraft);
                                  setEditingTargetId(null);
                                }}
                                aria-label="Object name"
                                className="h-8 flex-1 min-w-[120px] rounded-md border border-cyan-500/60 bg-slate-950/90 px-2 text-xs font-medium text-white focus:border-cyan-400 focus:outline-none"
                              />
                            </div>
                          ) : (
                            <button
                              type="button"
                              onClick={() => onSelectTarget(t.id)}
                              className="flex min-h-[36px] flex-1 items-center gap-2 text-left min-w-0"
                            >
                              <span className={`text-xs font-medium truncate ${t.hidden ? 'text-slate-400' : 'text-slate-100'}`}>
                                {t.label}
                              </span>
                              <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                                {t.kind === 'light-sensor'
                                  ? `${computeIlluminanceAtPoint(
                                      { x: t.position.x, y: LIGHT_SENSOR_HEAD_HEIGHT, z: t.position.z },
                                      { x: 0, y: 1, z: 0 },
                                      fixtures,
                                    ).toFixed(1)} lx · `
                                  : ''}
                                {t.hidden ? 'Hidden · ' : ''}
                                {isMovableKind(t.kind) && !t.motion ? 'Static · ' : ''}
                                {t.routeId === 'Crossing' ? 'Crossing · ' : ''}
                                {bldgH ? `${bldgH.toFixed(1)}m · ` : ''}{deg}°
                              </span>
                            </button>
                          )}

                          {!targetsLocked && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              title="Rename object"
                              aria-label="Rename object"
                              onClick={() => {
                                setEditingTargetId(t.id);
                                setEditingTargetDraft(t.label);
                              }}
                              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-cyan-200"
                            >
                              <Pencil className="h-4 w-4" />
                            </button>
                            {t.kind === 'light-sensor' && (
                              <button
                                type="button"
                                title={t.hidden ? 'Show lux sensor' : 'Hide lux sensor'}
                                aria-label={t.hidden ? 'Show lux sensor' : 'Hide lux sensor'}
                                aria-pressed={Boolean(t.hidden)}
                                onClick={() => onToggleTargetHidden(t.id)}
                                className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
                                  t.hidden
                                    ? 'text-slate-500 hover:bg-slate-800 hover:text-slate-200'
                                    : 'text-cyan-300 hover:bg-cyan-500/15'
                                }`}
                              >
                                {t.hidden ? (
                                  <EyeOff className="h-4 w-4" />
                                ) : (
                                  <Eye className="h-4 w-4" />
                                )}
                              </button>
                            )}
                            {isMovableKind(t.kind) && (
                              <button
                                type="button"
                                title={
                                  t.motion
                                    ? 'Switch to Static (stop moving)'
                                    : 'Switch to Moving (walk/drive around)'
                                }
                                aria-label={
                                  t.motion ? 'Set object static' : 'Set object moving'
                                }
                                onClick={() => onToggleTargetMotion(t.id)}
                                className={`flex h-9 w-9 items-center justify-center rounded-md transition-colors ${
                                  t.motion
                                    ? 'text-emerald-400 hover:bg-emerald-500/15'
                                    : 'text-amber-300 hover:bg-amber-500/15'
                                }`}
                              >
                                {t.motion ? (
                                  <Play className="h-4 w-4" />
                                ) : (
                                  <Pin className="h-4 w-4" />
                                )}
                              </button>
                            )}
                            <button
                              type="button"
                              title="Rotate 45° (R)"
                              aria-label="Rotate target 45 degrees"
                              onClick={() => onRotateTarget(t.id)}
                              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-300 hover:bg-slate-800"
                            >
                              <RotateCw className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              title="Delete object (Del)"
                              aria-label="Remove target"
                              onClick={() => onRemoveTarget(t.id)}
                              className="flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-rose-400"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                          )}
                        </div>
                      );
                    })}
                    {targets.length === 0 && (
                      <div className="py-6 text-center text-xs text-slate-500">
                        No objects placed. Use Builder or the quick-add buttons above.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            )}

            {effectiveTab === 'presets' && (
              <div className="space-y-3">
                {/* Lighting Presets */}
                {!hidePresetsList && (
                <div className="space-y-1.5">
                  <div className="text-xs font-semibold text-slate-200">
                    Street Presets
                  </div>
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-5">
                    {SCENE_PRESETS.map((preset) => {
                      const active = preset.id === activePresetId;
                      return (
                        <button
                          key={preset.id}
                          type="button"
                          onClick={() => onApplyPreset(preset.id)}
                          className={`min-h-[56px] rounded-lg border p-2.5 text-left transition-colors ${
                            active
                              ? 'border-amber-500/80 bg-amber-500/15'
                              : 'border-slate-800/70 bg-slate-900/55 hover:border-slate-700 hover:bg-slate-900'
                          }`}
                        >
                          <div className="text-xs font-semibold text-slate-100 truncate">
                            {preset.name}
                          </div>
                          <div className="mt-0.5 text-[11px] leading-snug text-slate-400">
                            {preset.subtitle}
                          </div>
                        </button>
                      );
                    })}
                  </div>
                </div>
                )}

                {/* Camera Views & File Export */}
                {(!hideCameraViews || !hideExportImportPanel) && (
                <div
                  className={`grid grid-cols-1 gap-4 ${
                    !hidePresetsList ? 'border-t border-slate-800/80 pt-3' : ''
                  } ${
                    !hideCameraViews && !hideExportImportPanel
                      ? 'lg:grid-cols-12 lg:divide-x lg:divide-slate-800/75'
                      : ''
                  }`}
                >
                  {!hideCameraViews && (
                  <div className={`flex flex-col gap-2.5 ${!hideExportImportPanel ? 'lg:col-span-6 lg:pr-1' : ''}`}>
                    <div className="text-xs font-semibold text-slate-200">
                      Camera Views
                    </div>
                    <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 lg:grid-cols-2">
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
                          className="min-h-[40px] rounded-lg bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap"
                        >
                          {cam.label}
                        </button>
                      ))}
                    </div>
                    <p className="text-[11px] text-slate-400">
                      {formatMouseButton(controlsConfig.rotateMouseButton)} rotate ·{' '}
                      {formatMouseButton(controlsConfig.panMouseButton)} pan · Scroll zoom
                    </p>
                  </div>
                  )}

                  {/* Export / Import Scene Files */}
                  {!hideExportImportPanel && (
                  <div
                    className={`flex flex-col gap-2.5 ${
                      !hideCameraViews
                        ? 'border-t border-slate-800/75 pt-3 lg:col-span-6 lg:border-t-0 lg:pt-0 lg:pl-4'
                        : ''
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Download className="h-3.5 w-3.5 text-cyan-400 shrink-0" />
                      <span className="text-xs font-semibold text-slate-200">
                        Export{!hideImportScene ? ' & Import' : ''} Scene
                      </span>
                    </div>
                    <div className="grid grid-cols-2 gap-2">
                      <input
                        ref={dockImportRef}
                        type="file"
                        accept=".json,application/json"
                        className="hidden"
                        onChange={(e) => {
                          const file = e.target.files?.[0];
                          if (file) onImportSceneFile(file);
                          e.target.value = '';
                        }}
                      />
                      <button
                        type="button"
                        onClick={onExportSceneJson}
                        className="flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <FileJson className="h-4 w-4 text-amber-400" />
                        <span>Scene (.json)</span>
                      </button>
                      <button
                        type="button"
                        onClick={onExportPhotometricCsv}
                        className="flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <FileSpreadsheet className="h-4 w-4 text-emerald-400" />
                        <span>Report (.csv)</span>
                      </button>
                      <button
                        type="button"
                        onClick={onExportSnapshotPng}
                        className="flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-200 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <Camera className="h-4 w-4 text-cyan-400" />
                        <span>Snapshot (.png)</span>
                      </button>
                      {!hideImportScene && (
                      <button
                        type="button"
                        onClick={() => dockImportRef.current?.click()}
                        className="flex min-h-[40px] items-center gap-2 rounded-lg bg-slate-900/90 px-3 py-2 text-xs font-medium text-slate-300 transition-colors hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                      >
                        <Upload className="h-4 w-4 text-slate-300" />
                        <span>Import (.json)</span>
                      </button>
                      )}
                    </div>
                  </div>
                  )}
                </div>
                )}
              </div>
            )}

            {effectiveTab === 'settings' && (
              <SettingsTabPanel
                controlsConfig={controlsConfig}
                onUpdateControlsConfig={onUpdateControlsConfig}
                onResetControlsConfig={onResetControlsConfig}
              />
            )}

            {effectiveTab === 'controls' && (
              <ControlsTabPanel
                controlsConfig={controlsConfig}
                onUpdateControlsConfig={onUpdateControlsConfig}
                onResetControlsConfig={onResetControlsConfig}
              />
            )}
          </div>
          )}
        </section>
      )}
    </div>
  );
});
