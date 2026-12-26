import {
  AmbientMode,
  BuilderItemId,
  BuilderLimits,
  FIXTURE_MAX_X,
  FIXTURE_MAX_Z,
  LightFixture,
  MAP_HALF_X,
  MAP_HALF_Z,
  MAX_TIME_OF_DAY,
  MIN_TIME_OF_DAY,
  PhotometricStats,
  StreetTarget,
  TargetKind,
  UiElementId,
  VALID_BUILDER_TOOLS,
  VALID_UI_ELEMENTS,
  VictoryCondition,
  VictorySensorRule,
  ViewportSettings,
  WeatherMode,
} from '../types/lighting';
import { clamp } from './photometrics';

export interface ExportedSceneFile {
  format: 'luminastreet-scene';
  version: 1;
  exportedAt: string;
  activePresetId: string;
  settings: ViewportSettings;
  statsSummary: {
    peakGroundLux: number;
    footprintAreaSqM: number;
    centerThrowDistM: number | null;
    luxThreshold: number;
  };
  fixtures: LightFixture[];
  targets: StreetTarget[];
  /** Optional custom builder inventory mapping item id -> remaining count (`null` = unlimited). */
  builderLimits?: BuilderLimits;
  /** Optional list of UI element IDs to hide/disable for this map. */
  disabledUi?: UiElementId[];
  /** Optional victory screen trigger when light sensors fall within a target lux range. */
  victoryCondition?: VictoryCondition;
}

const VALID_AMBIENTS = new Set<AmbientMode>([
  'dawn',
  'morning',
  'noon',
  'sunset',
  'twilight',
  'night',
]);

const VALID_WEATHERS = new Set<WeatherMode>([
  'clear',
  'foggy',
  'rainy',
  'stormy',
  'snowing',
]);

function getTimestampSlug(): string {
  const now = new Date();
  const yyyy = now.getFullYear();
  const mm = String(now.getMonth() + 1).padStart(2, '0');
  const dd = String(now.getDate()).padStart(2, '0');
  const hh = String(now.getHours()).padStart(2, '0');
  const min = String(now.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}-${min}`;
}

export function downloadBlob(filename: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function downloadDataUrl(filename: string, dataUrl: string): void {
  const link = document.createElement('a');
  link.href = dataUrl;
  link.download = filename;
  link.style.display = 'none';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}

export function exportSceneAsJsonFile(
  fixtures: LightFixture[],
  targets: StreetTarget[],
  settings: ViewportSettings,
  stats: PhotometricStats,
  activePresetId: string,
  builderLimits?: BuilderLimits,
  disabledUi?: UiElementId[],
  victoryCondition?: VictoryCondition,
): string {
  const payload: ExportedSceneFile = {
    format: 'luminastreet-scene',
    version: 1,
    exportedAt: new Date().toISOString(),
    activePresetId,
    settings,
    statsSummary: {
      peakGroundLux: Number(stats.peakGroundLux.toFixed(2)),
      footprintAreaSqM: Math.round(stats.footprintAreaSqM),
      centerThrowDistM:
        stats.centerThrowDistM !== null
          ? Number(stats.centerThrowDistM.toFixed(2))
          : null,
      luxThreshold: settings.luxThreshold,
    },
    fixtures,
    targets,
    ...(builderLimits ? { builderLimits } : {}),
    ...(disabledUi && disabledUi.length > 0 ? { disabledUi } : {}),
    ...(victoryCondition ? { victoryCondition } : {}),
  };

  const filename = `luminastreet-scene_${getTimestampSlug()}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  downloadBlob(filename, blob);
  return filename;
}

function escapeCsvCell(value: string | number | boolean | null | undefined): string {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportPhotometricCsvFile(
  fixtures: LightFixture[],
  settings: ViewportSettings,
  stats: PhotometricStats,
): string {
  const lines: string[] = [];
  lines.push('LuminaStreet 3D Photometric Report');
  lines.push(`Exported At,${escapeCsvCell(new Date().toISOString())}`);
  lines.push(`Time Of Day,${escapeCsvCell(settings.timeOfDay.toFixed(1))}`);
  lines.push(`Ambient Mode,${escapeCsvCell(settings.ambientMode)}`);
  lines.push(`Weather,${escapeCsvCell(settings.weather)}`);
  lines.push(
    `Lux Threshold (lx),${escapeCsvCell(settings.luxThreshold <= 0 ? 'Off' : settings.luxThreshold)}`,
  );
  lines.push(`Peak Ground Lux (lx),${escapeCsvCell(stats.peakGroundLux.toFixed(2))}`);
  lines.push(`Lit Footprint Area >= Threshold (m2),${escapeCsvCell(Math.round(stats.footprintAreaSqM))}`);
  lines.push(
    `Active Beam Center Throw (m),${escapeCsvCell(
      stats.centerThrowDistM !== null ? stats.centerThrowDistM.toFixed(2) : 'Horizon+',
    )}`,
  );
  lines.push('');
  lines.push(
    [
      'ID',
      'Name',
      'Enabled',
      'X (m)',
      'Z (m)',
      'Height (m)',
      'Tilt (deg)',
      'Aim Yaw (deg)',
      'Pole Yaw (deg)',
      'Half Spread (deg)',
      'Lumens (lm)',
      'CCT (K)',
      'Custom Color Used',
      'Custom Color',
      'Shield Mask',
    ].join(','),
  );

  for (const f of fixtures) {
    lines.push(
      [
        escapeCsvCell(f.id),
        escapeCsvCell(f.name),
        escapeCsvCell(f.enabled),
        escapeCsvCell(f.position.x.toFixed(2)),
        escapeCsvCell(f.position.z.toFixed(2)),
        escapeCsvCell(f.height.toFixed(2)),
        escapeCsvCell(f.tiltAngle),
        escapeCsvCell(f.yawAngle),
        escapeCsvCell(f.poleYawAngle ?? f.yawAngle),
        escapeCsvCell(f.angleRange),
        escapeCsvCell(f.lumens),
        escapeCsvCell(f.kelvin),
        escapeCsvCell(f.useCustomColor),
        escapeCsvCell(f.customColor),
        escapeCsvCell(f.shieldSectors ?? 0),
      ].join(','),
    );
  }

  const filename = `luminastreet-photometrics_${getTimestampSlug()}.csv`;
  const blob = new Blob([lines.join('\r\n')], {
    type: 'text/csv;charset=utf-8',
  });
  downloadBlob(filename, blob);
  return filename;
}

export function exportSnapshotPngFile(dataUrl: string): string {
  const filename = `luminastreet-view_${getTimestampSlug()}.png`;
  downloadDataUrl(filename, dataUrl);
  return filename;
}

function sanitizeHexColor(raw: unknown, fallback = '#ffaa44'): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw.trim())) {
    return raw.trim();
  }
  return fallback;
}

function parseBuilderLimitAmount(value: unknown): number | null | undefined {
  if (value === null || value === 'unlimited') {
    return null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value < 0 ? null : Math.min(9999, Math.floor(value));
  }
  return undefined;
}

function parseBuilderLimits(raw: unknown): BuilderLimits | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return undefined;
  }
  const result: BuilderLimits = {};
  for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!VALID_BUILDER_TOOLS.has(key)) continue;
    const itemId = key as BuilderItemId;

    if (typeof value === 'boolean') {
      if (value) {
        result[itemId] = null;
      }
      continue;
    }

    const shorthand = parseBuilderLimitAmount(value);
    if (shorthand !== undefined) {
      result[itemId] = shorthand;
      continue;
    }

    if (value && typeof value === 'object' && !Array.isArray(value)) {
      const entry = value as Record<string, unknown>;
      if (entry.enabled === false) {
        continue;
      }
      if (entry.amount === undefined) {
        result[itemId] = null;
        continue;
      }
      const parsedAmount = parseBuilderLimitAmount(entry.amount);
      if (parsedAmount !== undefined) {
        result[itemId] = parsedAmount;
      }
    }
  }
  return result;
}

const UI_ELEMENT_ALIASES: Readonly<Record<string, UiElementId>> = {
  colortemperature: 'colorTemp',
  colortemp: 'colorTemp',
  kelvin: 'colorTemp',
  cct: 'colorTemp',
  rgb: 'customColor',
  colorpicker: 'customColor',
  swatches: 'customColor',
  luminousflux: 'lumens',
  brightness: 'lumens',
  flux: 'lumens',
  spread: 'beamSpread',
  angle: 'beamSpread',
  anglerange: 'beamSpread',
  beamheight: 'height',
  beamtilt: 'tilt',
  yaw: 'aimYaw',
  aim: 'aimYaw',
  coords: 'position',
  coordinates: 'position',
  isoline: 'luxThreshold',
  isolines: 'luxThreshold',
  isolinethreshold: 'luxThreshold',
  shield: 'shielding',
  shields: 'shielding',
  sheilding: 'shielding',
  lightshield: 'shielding',
  lightshielding: 'shielding',
  geometry: 'geometryPanel',
  output: 'outputPanel',
  objectsbutton: 'builderObjectsButton',
  nosidewalks: 'builderSidewalksButton',
  clearbutton: 'builderClearButton',
  rename: 'inspectorRename',
  dimensions: 'inspectorDimensions',
  lanes: 'inspectorLanes',
  roadlanes: 'inspectorLanes',
};

const VALID_UI_ELEMENTS_LOWER = new Map<string, UiElementId>(
  Array.from(VALID_UI_ELEMENTS).map((id) => [id.toLowerCase(), id as UiElementId]),
);

function resolveUiElementId(raw: string): UiElementId | null {
  if (VALID_UI_ELEMENTS.has(raw)) return raw as UiElementId;
  const lower = raw.trim().toLowerCase();
  return VALID_UI_ELEMENTS_LOWER.get(lower) ?? UI_ELEMENT_ALIASES[lower] ?? null;
}

function parseDisabledUi(raw: unknown): UiElementId[] | undefined {
  if (!raw) return undefined;
  const set = new Set<UiElementId>();
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (typeof item === 'string') {
        const resolved = resolveUiElementId(item);
        if (resolved) set.add(resolved);
      }
    }
  } else if (typeof raw === 'object') {
    for (const [key, value] of Object.entries(raw as Record<string, unknown>)) {
      if (value === true) {
        const resolved = resolveUiElementId(key);
        if (resolved) set.add(resolved);
      }
    }
  } else {
    return undefined;
  }
  return set.size > 0 ? Array.from(set) : undefined;
}

function parseOptionalLux(raw: unknown): number | undefined {
  if (typeof raw !== 'number' || !Number.isFinite(raw)) return undefined;
  return clamp(raw, 0, 500000);
}

function parseVictoryCondition(raw: unknown): VictoryCondition | undefined {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return undefined;
  const obj = raw as Record<string, unknown>;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : undefined;
  const title =
    typeof obj.title === 'string' && obj.title.trim()
      ? obj.title.trim().slice(0, 80)
      : undefined;
  const message =
    typeof obj.message === 'string' && obj.message.trim()
      ? obj.message.trim().slice(0, 240)
      : undefined;
  let minLux = parseOptionalLux(obj.minLux);
  let maxLux = parseOptionalLux(obj.maxLux);
  if (minLux !== undefined && maxLux !== undefined && minLux > maxLux) {
    const tmp = minLux;
    minLux = maxLux;
    maxLux = tmp;
  }

  let sensors: VictorySensorRule[] | undefined;
  if (Array.isArray(obj.sensors)) {
    const parsedRules: VictorySensorRule[] = [];
    for (const item of obj.sensors.slice(0, 120)) {
      if (!item || typeof item !== 'object' || Array.isArray(item)) continue;
      const r = item as Record<string, unknown>;
      const rawId = typeof r.sensorId === 'string' ? r.sensorId : typeof r.id === 'string' ? r.id : '';
      const sensorId = rawId.trim().slice(0, 64);
      if (!sensorId) continue;
      let rMin = parseOptionalLux(r.minLux);
      let rMax = parseOptionalLux(r.maxLux);
      if (rMin !== undefined && rMax !== undefined && rMin > rMax) {
        const tmp = rMin;
        rMin = rMax;
        rMax = tmp;
      }
      parsedRules.push({
        sensorId,
        ...(rMin !== undefined ? { minLux: rMin } : {}),
        ...(rMax !== undefined ? { maxLux: rMax } : {}),
      });
    }
    if (parsedRules.length > 0) sensors = parsedRules;
  }

  const mode = obj.mode === 'any' || obj.mode === 'all' ? obj.mode : undefined;
  const holdSeconds =
    typeof obj.holdSeconds === 'number' && Number.isFinite(obj.holdSeconds)
      ? clamp(obj.holdSeconds, 0, 30)
      : undefined;

  if (
    minLux === undefined &&
    maxLux === undefined &&
    !sensors &&
    enabled === undefined
  ) {
    return undefined;
  }

  return {
    ...(enabled !== undefined ? { enabled } : {}),
    ...(title ? { title } : {}),
    ...(message ? { message } : {}),
    ...(minLux !== undefined ? { minLux } : {}),
    ...(maxLux !== undefined ? { maxLux } : {}),
    ...(sensors ? { sensors } : {}),
    ...(mode ? { mode } : {}),
    ...(holdSeconds !== undefined ? { holdSeconds } : {}),
  };
}

export function parseImportedSceneJson(rawText: string): {
  fixtures: LightFixture[];
  targets: StreetTarget[];
  settings?: Partial<ViewportSettings>;
  activePresetId?: string;
  builderLimits?: BuilderLimits;
  disabledUi?: UiElementId[];
  victoryCondition?: VictoryCondition;
} {
  const parsed = JSON.parse(rawText) as Partial<ExportedSceneFile>;
  if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.fixtures)) {
    throw new Error('Invalid scene file: missing fixtures array.');
  }

  const fixtures: LightFixture[] = parsed.fixtures.slice(0, 120).map((raw, idx) => {
    const f = (raw ?? {}) as Partial<LightFixture>;
    const yaw = typeof f.yawAngle === 'number' && Number.isFinite(f.yawAngle)
      ? clamp(Math.round(f.yawAngle), -180, 180)
      : 0;
    const poleYaw =
      typeof f.poleYawAngle === 'number' && Number.isFinite(f.poleYawAngle)
        ? clamp(Math.round(f.poleYawAngle), -180, 180)
        : undefined;
    const sectorAngles: Record<number, number> | undefined =
      f.sectorAngles && typeof f.sectorAngles === 'object'
        ? Object.fromEntries(
            Object.entries(f.sectorAngles)
              .filter(([k, v]) => {
                const ki = Number(k);
                return Number.isInteger(ki) && ki >= 0 && ki < 24 && typeof v === 'number' && Number.isFinite(v);
              })
              .map(([k, v]) => [Number(k), clamp(Math.round(Number(v)), 0, 180)]),
          )
        : undefined;

    return {
      id: typeof f.id === 'string' && f.id.trim() ? f.id.slice(0, 64) : `imported-light-${idx + 1}`,
      name: typeof f.name === 'string' && f.name.trim() ? f.name.slice(0, 80) : `Luminaire ${idx + 1}`,
      enabled: typeof f.enabled === 'boolean' ? f.enabled : true,
      position: {
        x:
          f.position && typeof f.position.x === 'number' && Number.isFinite(f.position.x)
            ? clamp(f.position.x, -FIXTURE_MAX_X, FIXTURE_MAX_X)
            : 0,
        z:
          f.position && typeof f.position.z === 'number' && Number.isFinite(f.position.z)
            ? clamp(f.position.z, -FIXTURE_MAX_Z, FIXTURE_MAX_Z)
            : 0,
      },
      height:
        typeof f.height === 'number' && Number.isFinite(f.height)
          ? clamp(f.height, 0.5, 15)
          : 8,
      tiltAngle:
        typeof f.tiltAngle === 'number' && Number.isFinite(f.tiltAngle)
          ? clamp(Math.round(f.tiltAngle), 0, 180)
          : 25,
      yawAngle: yaw,
      ...(poleYaw !== undefined ? { poleYawAngle: poleYaw } : {}),
      angleRange:
        typeof f.angleRange === 'number' && Number.isFinite(f.angleRange)
          ? clamp(Math.round(f.angleRange), 0, 180)
          : 60,
      lumens:
        typeof f.lumens === 'number' && Number.isFinite(f.lumens)
          ? clamp(Math.round(f.lumens), 500, 30000)
          : 12000,
      kelvin:
        typeof f.kelvin === 'number' && Number.isFinite(f.kelvin)
          ? clamp(Math.round(f.kelvin), 1800, 10000)
          : 4000,
      useCustomColor: typeof f.useCustomColor === 'boolean' ? f.useCustomColor : false,
      customColor: sanitizeHexColor(f.customColor, '#ffaa44'),
      ...(typeof f.shieldSectors === 'number' && Number.isFinite(f.shieldSectors)
        ? { shieldSectors: Math.floor(f.shieldSectors) & 0xffffff }
        : {}),
      ...(sectorAngles && Object.keys(sectorAngles).length > 0 ? { sectorAngles } : {}),
    };
  });

  const rawTargets = Array.isArray(parsed.targets) ? parsed.targets : [];
  const targets: StreetTarget[] = rawTargets.slice(0, 600).map((raw, idx) => {
    const t = (raw ?? {}) as Partial<StreetTarget>;
    return {
      id: typeof t.id === 'string' && t.id.trim() ? t.id.slice(0, 64) : `imported-obj-${idx + 1}`,
      kind: (typeof t.kind === 'string' ? t.kind : 'sedan') as TargetKind,
      label: typeof t.label === 'string' && t.label.trim() ? t.label.slice(0, 80) : `Object ${idx + 1}`,
      position: {
        x:
          t.position && typeof t.position.x === 'number' && Number.isFinite(t.position.x)
            ? clamp(t.position.x, -MAP_HALF_X, MAP_HALF_X)
            : 0,
        z:
          t.position && typeof t.position.z === 'number' && Number.isFinite(t.position.z)
            ? clamp(t.position.z, -MAP_HALF_Z, MAP_HALF_Z)
            : 0,
      },
      rotationY:
        typeof t.rotationY === 'number' && Number.isFinite(t.rotationY)
          ? t.rotationY
          : 0,
      ...(typeof t.width === 'number' && Number.isFinite(t.width)
        ? { width: clamp(t.width, 1, 60) }
        : {}),
      ...(typeof t.height === 'number' && Number.isFinite(t.height)
        ? { height: clamp(t.height, 1, 120) }
        : {}),
      ...(typeof t.length === 'number' && Number.isFinite(t.length)
        ? { length: clamp(t.length, 1, 60) }
        : {}),
      ...(typeof t.lanesPerDirection === 'number' &&
      Number.isFinite(t.lanesPerDirection) &&
      Math.round(t.lanesPerDirection) > 1
        ? { lanesPerDirection: clamp(Math.round(t.lanesPerDirection), 1, 4) }
        : {}),
      ...(typeof t.junctionAngle === 'number' &&
      Number.isFinite(t.junctionAngle) &&
      Math.round(t.junctionAngle) !== 90
        ? {
            junctionAngle: clamp(
              Math.round(t.junctionAngle),
              t.kind === 'road-turn-90' ? 15 : 45,
              135,
            ),
          }
        : {}),
      ...(t.hasBikeLane === true ? { hasBikeLane: true } : {}),
      ...(Array.isArray(t.hiddenSidewalks)
        ? {
            hiddenSidewalks: t.hiddenSidewalks.filter(
              (s): s is string => typeof s === 'string',
            ),
          }
        : {}),
      ...(Array.isArray(t.hiddenCrosswalks)
        ? {
            hiddenCrosswalks: t.hiddenCrosswalks.filter(
              (s): s is string => typeof s === 'string',
            ),
          }
        : {}),
      ...(t.hidden === true ? { hidden: true } : {}),
      ...(t.motion === 'walk' || t.motion === 'drive' ? { motion: t.motion } : {}),
      ...(typeof t.routeId === 'string' ? { routeId: t.routeId } : {}),
      ...(Array.isArray(t.crossingPath) ? { crossingPath: t.crossingPath } : {}),
      ...(typeof t.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(t.color)
        ? { color: t.color }
        : {}),
    };
  });

  const nextSettings: Partial<ViewportSettings> = {};
  if (parsed.settings && typeof parsed.settings === 'object') {
    const s = parsed.settings;
    if (typeof s.showBeamEnvelope === 'boolean') nextSettings.showBeamEnvelope = s.showBeamEnvelope;
    if (typeof s.showLuxHeatmap === 'boolean') nextSettings.showLuxHeatmap = s.showLuxHeatmap;
    if (typeof s.showGrid === 'boolean') nextSettings.showGrid = s.showGrid;
    if (s.ambientMode && VALID_AMBIENTS.has(s.ambientMode)) nextSettings.ambientMode = s.ambientMode;
    if (typeof s.timeOfDay === 'number' && Number.isFinite(s.timeOfDay)) {
      nextSettings.timeOfDay = clamp(s.timeOfDay, MIN_TIME_OF_DAY, MAX_TIME_OF_DAY);
    }
    if (s.weather && VALID_WEATHERS.has(s.weather)) nextSettings.weather = s.weather;
    if (typeof s.luxThreshold === 'number' && Number.isFinite(s.luxThreshold)) {
      nextSettings.luxThreshold = clamp(s.luxThreshold, 0, 500000);
      if (nextSettings.luxThreshold <= 0) {
        nextSettings.showLuxHeatmap = false;
      }
    }
  }

  const builderLimits = parseBuilderLimits(parsed.builderLimits);
  const rawDisabledUi =
    parsed.disabledUi ?? (parsed as Record<string, unknown>).disabledui;
  const disabledUi = parseDisabledUi(rawDisabledUi);
  const rawVictoryCondition =
    parsed.victoryCondition ?? (parsed as Record<string, unknown>).victorycondition;
  const victoryCondition = parseVictoryCondition(rawVictoryCondition);

  return {
    fixtures,
    targets,
    settings: Object.keys(nextSettings).length > 0 ? nextSettings : undefined,
    activePresetId:
      typeof parsed.activePresetId === 'string' ? parsed.activePresetId : undefined,
    ...(builderLimits ? { builderLimits } : {}),
    ...(disabledUi ? { disabledUi } : {}),
    ...(victoryCondition ? { victoryCondition } : {}),
  };
}
