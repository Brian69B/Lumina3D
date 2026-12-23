export const SHIELD_SECTORS = 24; // 15 deg per sector around full 360 deg azimuth
export const MAP_HALF_X = 88;
export const MAP_HALF_Z = 60;
export const FIXTURE_MAX_X = 86;
export const FIXTURE_MAX_Z = 58;
export const LIGHT_SENSOR_HEAD_HEIGHT = 1.55;

export interface LightFixture {
  id: string;
  name: string;
  enabled: boolean;
  position: { x: number; z: number };
  height: number; // Mounting height above ground (meters, 0.5 - 15.0)
  tiltAngle: number; // Pitch from straight down nadir (0 = straight down, 90 = horizontal, 180 = straight up)
  yawAngle: number; // Light luminaire aim azimuth around Y axis (-180 to 180 deg, 0 = across street +Z)
  poleYawAngle?: number; // Mast & cantilever arm azimuth around Y axis (-180 to 180 deg); defaults to yawAngle
  angleRange: number; // Half-angle beam spread (0 = straight collimated beam, 90 = hemisphere, 180 = full 360° sphere)
  lumens: number; // Luminous flux (500 - 30000 lm)
  kelvin: number; // Correlated color temperature (1800 - 10000 K)
  useCustomColor: boolean;
  customColor: string;
  shieldSectors?: number; // 24-bit mask (bit k = 15 deg slice [k*15, (k+1)*15) clockwise from North -Z is shielded)
  sectorAngles?: Record<number, number>; // Optional per-sector beam half-angle overrides (0..180 deg) for each of the 24 shield parts
}

export type TargetKind =
  | 'sedan'
  | 'bike'
  | 'motorcycle'
  | 'van'
  | 'truck'
  | 'bus'
  | 'pedestrian'
  | 'bollard'
  | 'light-sensor'
  | 'crate'
  | 'traffic-light'
  | 'building-kiosk'
  | 'building-small'
  | 'building-tall'
  | 'building-highrise'
  | 'building-rowhouse'
  | 'building-commercial'
  | 'building-warehouse'
  | 'building-civic'
  | 'building-apartments'
  | 'building-skyscraper'
  | 'building-hospital'
  | 'building-fire-station'
  | 'building-school'
  | 'building-hotel'
  | 'building-theater'
  | 'building-bank'
  | 'building-office'
  | 'building-garage'
  | 'building-cafe'
  | 'building-gas-station'
  | 'building-library'
  | 'building-townhouse'
  | 'building-curtain-tower'
  | 'building-supertall'
  | 'building-mixed-use'
  | 'tree'
  | 'hedge'
  | 'bench'
  | 'bus-stop'
  | 'road-2lane'
  | 'road-intersection'
  | 'road-t-junction'
  | 'road-turn-90'
  | 'road-curve-45'
  | 'road-crosswalk'
  | 'road-roundabout'
  | 'road-culdesac'
  | 'road-deadend'
  | 'path-sidewalk'
  | 'path-raised-sidewalk'
  | 'path-bike'
  | 'path-cobble'
  | 'path-gravel'
  | 'parking-lot';

export type BuilderItemId = TargetKind | 'light';
export type BuilderTool = BuilderItemId | null;

/**
 * Optional per-map inventory defining which builder items are allowed and how many
 * placements remain. When omitted, all items are unlimited.
 * A non-negative integer limits remaining placements; `null` means unlimited.
 */
export type BuilderLimits = Partial<Record<BuilderItemId, number | null>>;

export const VALID_BUILDER_TOOLS: ReadonlySet<string> = new Set<BuilderItemId>([
  'bike',
  'motorcycle',
  'sedan',
  'van',
  'truck',
  'bus',
  'pedestrian',
  'bollard',
  'light-sensor',
  'traffic-light',
  'crate',
  'building-kiosk',
  'building-small',
  'building-tall',
  'building-highrise',
  'building-rowhouse',
  'building-commercial',
  'building-warehouse',
  'building-civic',
  'building-apartments',
  'building-skyscraper',
  'building-hospital',
  'building-fire-station',
  'building-school',
  'building-hotel',
  'building-theater',
  'building-bank',
  'building-office',
  'building-garage',
  'building-cafe',
  'building-gas-station',
  'building-library',
  'building-townhouse',
  'building-curtain-tower',
  'building-supertall',
  'building-mixed-use',
  'tree',
  'hedge',
  'bench',
  'bus-stop',
  'road-2lane',
  'road-intersection',
  'road-t-junction',
  'road-turn-90',
  'road-curve-45',
  'road-crosswalk',
  'road-roundabout',
  'road-culdesac',
  'road-deadend',
  'path-sidewalk',
  'path-raised-sidewalk',
  'path-bike',
  'path-cobble',
  'path-gravel',
  'parking-lot',
  'light',
]);

export function isBuilderItemAllowed(
  limits: BuilderLimits | undefined,
  itemId: BuilderItemId,
): boolean {
  if (!limits) return true;
  return Object.prototype.hasOwnProperty.call(limits, itemId);
}

/** Returns remaining count, `null` for unlimited, or `0` if disallowed/exhausted. */
export function getBuilderItemRemaining(
  limits: BuilderLimits | undefined,
  itemId: BuilderItemId,
): number | null {
  if (!limits) return null;
  if (!Object.prototype.hasOwnProperty.call(limits, itemId)) return 0;
  const val = limits[itemId];
  return val === null || val === undefined ? null : Math.max(0, Math.floor(val));
}

export function canPlaceBuilderItem(
  limits: BuilderLimits | undefined,
  itemId: BuilderItemId,
): boolean {
  const remaining = getBuilderItemRemaining(limits, itemId);
  return remaining === null || remaining > 0;
}

export type UiElementId =
  | 'topBar'
  | 'telemetry'
  | 'timeWeather'
  | 'exportMenu'
  | 'importScene'
  | 'dock'
  | 'dockToggle'
  | 'tabBeam'
  | 'tabBuilder'
  | 'tabScene'
  | 'tabPresets'
  | 'tabSettings'
  | 'tabControls'
  | 'fixtureSwitcher'
  | 'geometryPanel'
  | 'height'
  | 'tilt'
  | 'beamSpread'
  | 'aimYaw'
  | 'position'
  | 'outputPanel'
  | 'colorMode'
  | 'lumens'
  | 'colorTemp'
  | 'customColor'
  | 'luxThreshold'
  | 'shielding'
  | 'overlays'
  | 'overlayBeamShell'
  | 'overlayLuxIsolines'
  | 'overlayGrid'
  | 'builderStaticToggle'
  | 'builderObjectsButton'
  | 'builderSidewalksButton'
  | 'builderClearButton'
  | 'presetsList'
  | 'cameraViews'
  | 'exportImportPanel'
  | 'selectionInspector'
  | 'inspectorRename'
  | 'inspectorDimensions'
  | 'inspectorLanes'
  | 'inspectorRotate'
  | 'inspectorDelete'
  | 'touchControls';

export const VALID_UI_ELEMENTS: ReadonlySet<string> = new Set<UiElementId>([
  'topBar',
  'telemetry',
  'timeWeather',
  'exportMenu',
  'importScene',
  'dock',
  'dockToggle',
  'tabBeam',
  'tabBuilder',
  'tabScene',
  'tabPresets',
  'tabSettings',
  'tabControls',
  'fixtureSwitcher',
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
  'selectionInspector',
  'inspectorRename',
  'inspectorDimensions',
  'inspectorLanes',
  'inspectorRotate',
  'inspectorDelete',
  'touchControls',
]);

export function isUiDisabled(
  disabledUi: ReadonlyArray<UiElementId> | undefined,
  id: UiElementId,
): boolean {
  return !!disabledUi && disabledUi.includes(id);
}

export interface BuildingDimensions {
  width: number;
  length: number;
  height: number;
}

export const BUILDING_DEFAULT_DIMENSIONS: Partial<Record<TargetKind, BuildingDimensions>> = {
  'building-kiosk': { width: 3.8, length: 3.8, height: 3.8 },
  'building-small': { width: 4.4, length: 4.4, height: 6.3 },
  'building-tall': { width: 5.2, length: 5.2, height: 11.6 },
  'building-highrise': { width: 5.6, length: 5.6, height: 22.0 },
  'building-rowhouse': { width: 9.4, length: 4.6, height: 8.2 },
  'building-commercial': { width: 10.6, length: 4.8, height: 4.8 },
  'building-warehouse': { width: 10.2, length: 6.4, height: 7.4 },
  'building-civic': { width: 10.4, length: 6.8, height: 10.4 },
  'building-apartments': { width: 9.0, length: 7.0, height: 15.2 },
  'building-skyscraper': { width: 7.8, length: 6.2, height: 30.0 },
  'building-hospital': { width: 9.6, length: 6.4, height: 15.8 },
  'building-fire-station': { width: 8.6, length: 6.0, height: 7.6 },
  'building-school': { width: 10.2, length: 6.0, height: 8.8 },
  'building-hotel': { width: 7.4, length: 5.8, height: 19.5 },
  'building-theater': { width: 8.4, length: 6.2, height: 9.6 },
  'building-bank': { width: 8.8, length: 6.0, height: 9.2 },
  'building-office': { width: 7.8, length: 5.6, height: 13.8 },
  'building-garage': { width: 9.6, length: 6.4, height: 9.8 },
  'building-cafe': { width: 4.8, length: 4.4, height: 4.6 },
  'building-gas-station': { width: 11.4, length: 7.8, height: 5.0 },
  'building-library': { width: 9.2, length: 5.8, height: 7.4 },
  'building-townhouse': { width: 6.8, length: 4.8, height: 8.8 },
  'building-curtain-tower': { width: 7.0, length: 6.0, height: 26.5 },
  'building-supertall': { width: 7.6, length: 6.4, height: 38.0 },
  'building-mixed-use': { width: 8.0, length: 6.4, height: 24.0 },
};

export const BUILDING_DEFAULT_HEIGHTS: Partial<Record<TargetKind, number>> = {
  'building-kiosk': 3.8,
  'building-small': 6.3,
  'building-tall': 11.6,
  'building-highrise': 22.0,
  'building-rowhouse': 8.2,
  'building-commercial': 4.8,
  'building-warehouse': 7.4,
  'building-civic': 10.4,
  'building-apartments': 15.2,
  'building-skyscraper': 30.0,
  'building-hospital': 15.8,
  'building-fire-station': 7.6,
  'building-school': 8.8,
  'building-hotel': 19.5,
  'building-theater': 9.6,
  'building-bank': 9.2,
  'building-office': 13.8,
  'building-garage': 9.8,
  'building-cafe': 4.6,
  'building-gas-station': 5.0,
  'building-library': 7.4,
  'building-townhouse': 8.8,
  'building-curtain-tower': 26.5,
  'building-supertall': 38.0,
  'building-mixed-use': 24.0,
};

export function isBuildingKind(kind: TargetKind): boolean {
  return kind in BUILDING_DEFAULT_HEIGHTS;
}

export function isRoadOrPathKind(kind: TargetKind): boolean {
  return kind.startsWith('road-') || kind.startsWith('path-') || kind === 'parking-lot';
}

export const MIN_ROAD_LANES_PER_DIRECTION = 1;
export const MAX_ROAD_LANES_PER_DIRECTION = 4;

export function isMultiLaneRoadKind(kind: TargetKind): boolean {
  return kind === 'road-2lane' || kind === 'road-crosswalk';
}

export function normalizeRoadLanesPerDirection(lanes?: number): number {
  if (typeof lanes !== 'number' || !Number.isFinite(lanes)) return 1;
  return Math.min(
    MAX_ROAD_LANES_PER_DIRECTION,
    Math.max(MIN_ROAD_LANES_PER_DIRECTION, Math.round(lanes)),
  );
}

/**
 * Total straight-road asphalt width (meters) for N lanes per direction.
 * Default 1 lane/dir = 2 total lanes = 9.0m (matches existing presets exactly).
 * Each additional lane per direction adds 3.5m per side (7.0m total).
 */
export function getStraightRoadWidth(lanesPerDirection?: number): number {
  const n = normalizeRoadLanesPerDirection(lanesPerDirection);
  return 9.0 + (n - 1) * 7.0;
}

export function isVehicleKind(kind: TargetKind): boolean {
  return (
    kind === 'bike' ||
    kind === 'motorcycle' ||
    kind === 'sedan' ||
    kind === 'van' ||
    kind === 'truck' ||
    kind === 'bus'
  );
}

export function isMovableKind(kind: TargetKind): boolean {
  return kind === 'pedestrian' || isVehicleKind(kind);
}

export function getRoadSidewalkPartKeys(kind: TargetKind): string[] {
  switch (kind) {
    case 'road-2lane':
    case 'road-crosswalk':
      return ['north', 'south'];
    case 'road-intersection':
      return ['nw', 'ne', 'sw', 'se'];
    case 'road-t-junction':
      return ['back', 'sw', 'se'];
    case 'road-turn-90':
    case 'road-curve-45':
      return ['inner', 'outer'];
    case 'road-roundabout':
      return ['nw', 'ne', 'sw', 'se', 'cap-E', 'cap-N', 'cap-W', 'cap-S'];
    case 'road-culdesac':
    case 'road-deadend':
      return ['ring'];
    default:
      return [];
  }
}

export type StreetRouteId =
  | 'Crossing'
  | 'north-loop'
  | 'roundabout-cw'
  | 'south-shuttle'
  | 'ped-south';

export interface CrossingWaypoint {
  x: number;
  z: number;
  action: 'walk' | 'pause-at-curb' | 'cross';
  pauseSec?: number;
}

export interface StreetTarget {
  id: string;
  kind: TargetKind;
  label: string;
  position: { x: number; z: number };
  rotationY: number; // Radians
  width?: number; // Custom width (X) in meters for building targets
  height?: number; // Custom height (Y) in meters for building targets
  length?: number; // Custom depth (Z) for buildings or segment length (X) for modular roads/paths
  junctionType?: 'cross' | 'tee' | 'corner'; // Square junction variant for modular paths/sidewalks
  lanesPerDirection?: number; // Straight road lanes per direction (1=2 lanes, 2=4 lanes, 3=6 lanes, 4=8 lanes)
  hasBikeLane?: boolean; // Dedicated curb-side green bike lanes on both sides of straight/crosswalk roads
  hiddenSidewalks?: string[]; // Removed attached sidewalk part keys for road targets
  hidden?: boolean; // Per-object visibility toggle (e.g. light sensors)
  motion?: 'walk' | 'drive';
  routeId?: StreetRouteId;
  crossingPath?: CrossingWaypoint[];
  color?: string;
  doorsOpen?: boolean;
}

export interface SelectedSidewalkInfo {
  key: string;
  targetId: string;
  partKey: string;
  label: string;
  position: { x: number; z: number };
}

export type CameraPresetId = 'perspective' | 'top' | 'side' | 'closeup';
export type CameraControlMode = 'orbit' | 'pan';
export type AmbientMode =
  | 'dawn'
  | 'morning'
  | 'noon'
  | 'sunset'
  | 'twilight'
  | 'night';

export const MIN_TIME_OF_DAY = 6.0; // 06:00 Dawn
export const MAX_TIME_OF_DAY = 24.0; // 00:00 Night

export const TIME_OF_DAY_OPTIONS: ReadonlyArray<{
  id: AmbientMode;
  label: string;
  timeLabel: string;
  hour: number;
}> = [
  { id: 'dawn', label: 'Dawn', timeLabel: '06:00', hour: 6.0 },
  { id: 'morning', label: 'Morning', timeLabel: '09:30', hour: 9.5 },
  { id: 'noon', label: 'Midday', timeLabel: '13:00', hour: 13.0 },
  { id: 'sunset', label: 'Sunset', timeLabel: '18:30', hour: 18.5 },
  { id: 'twilight', label: 'Twilight', timeLabel: '20:00', hour: 20.0 },
  { id: 'night', label: 'Night', timeLabel: '23:00', hour: 23.0 },
];

export function formatTimeOfDay(hours: number): string {
  const clamped = Math.min(MAX_TIME_OF_DAY, Math.max(MIN_TIME_OF_DAY, hours));
  const totalMinutes = Math.round(clamped * 60) % (24 * 60);
  const hh = Math.floor(totalMinutes / 60);
  const mm = totalMinutes % 60;
  return `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
}

export function getAmbientModeFromTimeOfDay(hours: number): AmbientMode {
  if (hours < 7.5) return 'dawn';
  if (hours < 11.2) return 'morning';
  if (hours < 16.5) return 'noon';
  if (hours < 19.3) return 'sunset';
  if (hours < 21.2) return 'twilight';
  return 'night';
}

export function getTimeOfDayPhaseLabel(hours: number): string {
  if (hours < 7.5) return 'Dawn';
  if (hours < 11.2) return 'Morning';
  if (hours < 16.5) return 'Daylight';
  if (hours < 19.3) return 'Sunset';
  if (hours < 21.2) return 'Twilight';
  return 'Night';
}

export function getTimeOfDayFromAmbientMode(mode: AmbientMode): number {
  const match = TIME_OF_DAY_OPTIONS.find((opt) => opt.id === mode);
  return match ? match.hour : 23.0;
}

export function getTimeOfDayKelvin(hours: number): number {
  const stops: ReadonlyArray<[number, number]> = [
    [6.0, 3000],
    [9.5, 5200],
    [13.0, 6500],
    [16.8, 4300],
    [18.5, 2400],
    [20.0, 7600],
    [23.0, 9000],
    [24.0, 9200],
  ];
  const h = Math.min(MAX_TIME_OF_DAY, Math.max(MIN_TIME_OF_DAY, hours));
  for (let i = 0; i < stops.length - 1; i++) {
    const [h0, k0] = stops[i];
    const [h1, k1] = stops[i + 1];
    if (h >= h0 && h <= h1) {
      const t = (h - h0) / Math.max(0.0001, h1 - h0);
      return Math.round(k0 + (k1 - k0) * t);
    }
  }
  return 9000;
}

export type WeatherMode = 'clear' | 'foggy' | 'rainy' | 'stormy' | 'snowing';

export const WEATHER_OPTIONS: ReadonlyArray<{
  id: WeatherMode;
  label: string;
}> = [
  { id: 'clear', label: 'Clear' },
  { id: 'foggy', label: 'Foggy' },
  { id: 'rainy', label: 'Rainy' },
  { id: 'stormy', label: 'Stormy' },
  { id: 'snowing', label: 'Snowing' },
];

export interface ViewportSettings {
  showBeamEnvelope: boolean;
  showLuxHeatmap: boolean;
  showGrid: boolean;
  ambientMode: AmbientMode;
  timeOfDay: number;
  weather: WeatherMode;
  luxThreshold: number;
}

export interface PhotometricStats {
  cursorWorld: { x: number; y: number; z: number } | null;
  cursorLux: number | null;
  peakGroundLux: number;
  footprintAreaSqM: number;
  centerThrowDistM: number | null;
}

export interface ScenePreset {
  id: string;
  name: string;
  subtitle: string;
  fixtures: LightFixture[];
  targets: StreetTarget[];
  cameraPreset?: CameraPresetId;
}

export interface VictorySensorRule {
  sensorId: string;
  minLux?: number;
  maxLux?: number;
}

export interface VictoryCondition {
  enabled?: boolean;
  title?: string;
  message?: string;
  minLux?: number;
  maxLux?: number;
  sensors?: VictorySensorRule[];
  mode?: 'all' | 'any';
  holdSeconds?: number;
}

export type MouseDragButton = 'left' | 'right' | 'middle';

export type KeybindAction =
  | 'moveForward'
  | 'moveBackward'
  | 'moveLeft'
  | 'moveRight'
  | 'moveUp'
  | 'moveDown'
  | 'rotate'
  | 'delete'
  | 'toggleDock';

export interface InputControlsConfig {
  rotateMouseButton: MouseDragButton;
  panMouseButton: MouseDragButton;
  moveSpeed: number;
  rotateSensitivity: number;
  zoomSensitivity: number;
  maxFps: number;
  betterRoadBuilder: boolean;
  keybinds: Record<KeybindAction, string>;
}

export const MIN_MOVE_SPEED = 0.4;
export const MAX_MOVE_SPEED = 4.0;
export const MOVE_SPEED_PRESETS: readonly number[] = [
  0.4, 0.7, 1.0, 1.4, 1.8, 2.3, 2.8, 3.4, 4.0,
];

export const MIN_MAX_FPS = 15;
export const MAX_MAX_FPS = 240;
export const MAX_FPS_PRESETS: readonly number[] = [30, 45, 60, 90, 120, 0];

export const DEFAULT_INPUT_CONTROLS: InputControlsConfig = {
  rotateMouseButton: 'right',
  panMouseButton: 'left',
  moveSpeed: 1.0,
  rotateSensitivity: 1.0,
  zoomSensitivity: 1.0,
  maxFps: 0,
  betterRoadBuilder: false,
  keybinds: {
    moveForward: 'KeyW',
    moveBackward: 'KeyS',
    moveLeft: 'KeyA',
    moveRight: 'KeyD',
    moveUp: 'Space',
    moveDown: 'ShiftLeft',
    rotate: 'KeyR',
    delete: 'Delete',
    toggleDock: 'KeyH',
  },
};

export function formatMouseButton(button: MouseDragButton): string {
  switch (button) {
    case 'left':
      return 'Left-Drag';
    case 'middle':
      return 'Middle-Drag';
    case 'right':
      return 'Right-Drag';
  }
}

export function formatKeyCode(code: string): string {
  if (code.startsWith('Key')) return code.slice(3);
  if (code.startsWith('Digit')) return code.slice(5);
  if (code.startsWith('Numpad')) return `Num ${code.slice(6)}`;
  switch (code) {
    case 'Space':
      return 'Space';
    case 'ShiftLeft':
    case 'ShiftRight':
      return 'Shift';
    case 'ControlLeft':
    case 'ControlRight':
      return 'Ctrl';
    case 'AltLeft':
    case 'AltRight':
      return 'Alt';
    case 'Delete':
      return 'Del';
    case 'Backspace':
      return 'Backspace';
    case 'Enter':
      return 'Enter';
    case 'Tab':
      return 'Tab';
    case 'ArrowUp':
      return '↑';
    case 'ArrowDown':
      return '↓';
    case 'ArrowLeft':
      return '←';
    case 'ArrowRight':
      return '→';
    case 'Minus':
      return '-';
    case 'Equal':
      return '=';
    case 'BracketLeft':
      return '[';
    case 'BracketRight':
      return ']';
    default:
      return code;
  }
}

