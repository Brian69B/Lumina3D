/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { type DragEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Bike,
  DoorOpen,
  Eye,
  EyeOff,
  Pencil,
  Pin,
  Play,
  RotateCcw,
  RotateCw,
  Trash2,
  X,
} from 'lucide-react';
import { ChallengeHud } from './components/ChallengeHud';
import { ChallengesPage } from './components/ChallengesPage';
import { ControlDock } from './components/ControlDock';
import { DevDocsPage } from './components/DevDocsPage';
import { DevModeOverlay } from './components/DevModeOverlay';
import { LoadGamePage } from './components/LoadGamePage';
import { MainMenuPage, type ImportedSceneData } from './components/MainMenuPage';
import {
  CHALLENGE_MAPS,
  type ChallengeMap,
  markChallengeCompleted,
} from './data/challenges';
import { TopTelemetryBar } from './components/TopTelemetryBar';
import { TouchMoveControls } from './components/TouchMoveControls';
import {
  evaluateVictoryCondition,
  VictoryOverlay,
} from './components/VictoryOverlay';
import { StreetSimulatorScene } from './three/StreetSimulatorScene';
import {
  BUILDING_DEFAULT_DIMENSIONS,
  BUILDING_DEFAULT_HEIGHTS,
  BuilderItemId,
  BuilderLimits,
  BuilderTool,
  CameraPresetId,
  canPlaceBuilderItem,
  DEFAULT_INPUT_CONTROLS,
  DEFAULT_JUNCTION_ANGLE,
  FIXTURE_MAX_X,
  FIXTURE_MAX_Z,
  formatKeyCode,
  getAmbientModeFromTimeOfDay,
  getBuilderItemRemaining,
  getRoadSidewalkPartKeys,
  getTimeOfDayFromAmbientMode,
  InputControlsConfig,
  isAngledJunctionKind,
  isBuildingKind,
  isMovableKind,
  isMultiLaneRoadKind,
  isRoadOrPathKind,
  isUiDisabled,
  isVehicleKind,
  JUNCTION_ANGLE_STEP,
  MAX_JUNCTION_ANGLE,
  MAX_MAX_FPS,
  MAX_SIMULATION_DISTANCE,
  MIN_JUNCTION_ANGLE,
  MIN_MAX_FPS,
  MIN_SIMULATION_DISTANCE,
  LIGHT_SENSOR_HEAD_HEIGHT,
  LightFixture,
  MAP_HALF_X,
  MAP_HALF_Z,
  MAX_MOVE_SPEED,
  MAX_ROAD_LANES_PER_DIRECTION,
  MIN_MOVE_SPEED,
  MIN_ROAD_LANES_PER_DIRECTION,
  MOVE_SPEED_PRESETS,
  normalizeJunctionAngle,
  normalizeRoadLanesPerDirection,
  PhotometricStats,
  SelectedSidewalkInfo,
  StreetTarget,
  TargetKind,
  UiElementId,
  VALID_BUILDER_TOOLS,
  VictoryCondition,
  ViewportSettings,
} from './types/lighting';
import {
  installLuminaGlobal,
  isLuminaDevEnabled,
  subscribeLuminaDevMode,
} from './utils/luminaGlobal';
import {
  clamp,
  computeIlluminanceAtPoint,
  generatePedestrianCrossingPath,
  SCENE_PRESETS,
} from './utils/photometrics';
import { autoJoinIntersection, autoJoinRoads, isLinearPathKind } from './utils/roadJunctions';
import {
  exportPhotometricCsvFile,
  exportSceneAsJsonFile,
  exportSnapshotPngFile,
  parseImportedSceneJson,
} from './utils/sceneExport';

const INITIAL_PRESET = SCENE_PRESETS[0];

const TARGET_LABELS: Record<TargetKind, string> = {
  bike: 'Bicycle',
  motorcycle: 'Motorcycle',
  sedan: 'Sedan',
  van: 'Delivery Van',
  truck: 'Box Truck',
  bus: 'City Bus',
  pedestrian: 'Pedestrian',
  bollard: 'Bollard',
  'light-sensor': 'Light Sensor',
  'traffic-light': 'Traffic Signal',
  crate: 'Cargo Crate',
  'building-kiosk': '1-Story Pavilion',
  'building-small': '2-Story Storefront',
  'building-tall': '4-Story Mid-Rise',
  'building-highrise': '8-Story Tower',
  'building-rowhouse': 'Rowhouse Terrace',
  'building-commercial': 'Retail Plaza Strip',
  'building-warehouse': 'Industrial Hall',
  'building-civic': 'Neoclassical Civic Hall',
  'building-apartments': 'L-Court Apartments',
  'building-skyscraper': 'Setback Skyscraper',
  'building-hospital': 'Medical Center Hospital',
  'building-fire-station': 'Fire Station',
  'building-school': 'Public School',
  'building-hotel': 'Boutique Hotel',
  'building-theater': 'Cinema Theater',
  'building-bank': 'Reserve Bank',
  'building-office': 'Modern Glass Office',
  'building-garage': 'Parking Garage',
  'building-cafe': 'Corner Cafe',
  'building-gas-station': 'Service Station',
  'building-library': 'Public Library',
  'building-townhouse': 'Twin Townhouses',
  'building-curtain-tower': 'Glass Curtain Tower',
  'building-supertall': 'Supertall Spire',
  'building-mixed-use': 'Mixed-Use Tower',
  tree: 'Street Tree',
  hedge: 'Hedge',
  bench: 'Park Bench',
  'bus-stop': 'Bus Stop',
  'road-2lane': 'Road',
  'road-intersection': 'Junction',
  'road-turn-90': '90° Road Turn',
  'road-curve-45': '45° Gentle Curve',
  'road-crosswalk': 'Crosswalk Road',
  'road-roundabout': 'Grand Roundabout',
  'road-culdesac': 'Mini Roundabout',
  'road-deadend': 'Cul-de-Sac End',
  'path-sidewalk': 'Concrete Path',
  'path-raised-sidewalk': 'Sidewalk',
  'path-bike': 'Bike Lane',
  'path-cobble': 'Cobble Plaza',
  'path-gravel': 'Park Trail',
  'parking-lot': 'Parking Lot',
};

const SEDAN_PAINT_PALETTE = ['#3b526b', '#8a2b32', '#1e40af', '#334155', '#0f4c5c', '#475569'];
const PEDESTRIAN_JACKET_PALETTE = [
  '#c26d38',
  '#2563eb',
  '#0d9488',
  '#b91c1c',
  '#7c3aed',
  '#ca8a04',
  '#475569',
  '#059669',
];

function cloneBuilderLimits(limits?: BuilderLimits): BuilderLimits | undefined {
  return limits ? { ...limits } : undefined;
}

function clonePresetData(presetId: string) {
  const preset = SCENE_PRESETS.find((p) => p.id === presetId) ?? SCENE_PRESETS[0];
  return {
    preset,
    fixtures: preset.fixtures.map((f) => ({ ...f, position: { ...f.position } })),
    targets: preset.targets.map((t) => ({
      ...t,
      position: { ...t.position },
      hiddenSidewalks: t.hiddenSidewalks ? [...t.hiddenSidewalks] : undefined,
      hiddenCrosswalks: t.hiddenCrosswalks ? [...t.hiddenCrosswalks] : undefined,
    })),
  };
}

function SimulatorApp({
  initialPresetId,
  initialSceneData,
  activeChallenge,
  onOpenMenu,
  onOpenChallenges,
  onSelectChallenge,
  onResetLevel,
  onRenderFpsChange,
}: {
  initialPresetId?: string;
  initialSceneData?: ImportedSceneData;
  activeChallenge?: ChallengeMap;
  onOpenMenu: () => void;
  onOpenChallenges?: () => void;
  onSelectChallenge?: (challenge: ChallengeMap) => void;
  onResetLevel?: () => void;
  onRenderFpsChange?: (fps: number | null) => void;
}) {
  const startData = useRef(clonePresetData(initialPresetId ?? INITIAL_PRESET.id)).current;
  const canvasMountRef = useRef<HTMLDivElement | null>(null);
  const sceneRef = useRef<StreetSimulatorScene | null>(null);
  const draggedToolRef = useRef<Exclude<BuilderTool, null> | null>(null);

  const [fixtures, setFixtures] = useState<LightFixture[]>(() =>
    (initialSceneData?.fixtures ?? startData.fixtures).map((f) => ({
      ...f,
      position: { ...f.position },
      sectorAngles: f.sectorAngles ? { ...f.sectorAngles } : undefined,
    })),
  );
  const [targets, setTargets] = useState<StreetTarget[]>(() =>
    (initialSceneData?.targets ?? startData.targets).map((t) => ({
      ...t,
      position: { ...t.position },
      hiddenSidewalks: t.hiddenSidewalks ? [...t.hiddenSidewalks] : undefined,
      hiddenCrosswalks: t.hiddenCrosswalks ? [...t.hiddenCrosswalks] : undefined,
    })),
  );
  const [activeFixtureId, setActiveFixtureId] = useState<string>(
    (initialSceneData?.fixtures ?? startData.fixtures)[0]?.id ?? '',
  );
  const [selectedTargetId, setSelectedTargetId] = useState<string | null>(null);
  const [selectedSidewalk, setSelectedSidewalk] = useState<SelectedSidewalkInfo | null>(null);
  const [canvasSelectedFixtureId, setCanvasSelectedFixtureId] = useState<string | null>(null);
  const [inspectorRenaming, setInspectorRenaming] = useState(false);
  const [inspectorRenameDraft, setInspectorRenameDraft] = useState('');
  const [activePresetId, setActivePresetId] = useState<string>(
    initialSceneData?.activePresetId ?? startData.preset.id,
  );
  const [dockCollapsed, setDockCollapsed] = useState<boolean>(false);
  const [builderTool, setBuilderTool] = useState<BuilderTool>(null);
  const [builderRotationY, setBuilderRotationY] = useState<number>(0);
  const [builderStaticMode, setBuilderStaticMode] = useState<boolean>(false);
  const [builderLimits, setBuilderLimits] = useState<BuilderLimits | undefined>(() =>
    cloneBuilderLimits(initialSceneData?.builderLimits),
  );
  const builderLimitsRef = useRef<BuilderLimits | undefined>(builderLimits);
  builderLimitsRef.current = builderLimits;
  const [disabledUi, setDisabledUi] = useState<UiElementId[] | undefined>(() =>
    initialSceneData?.disabledUi ? [...initialSceneData.disabledUi] : undefined,
  );
  const [devMode, setDevMode] = useState<boolean>(() => isLuminaDevEnabled());
  const disabledUiRef = useRef<UiElementId[] | undefined>(disabledUi);
  disabledUiRef.current = disabledUi;
  const targetsLocked = Boolean(activeChallenge);
  const targetsLockedRef = useRef<boolean>(targetsLocked);
  targetsLockedRef.current = targetsLocked;
  const [victoryCondition, setVictoryCondition] = useState<VictoryCondition | undefined>(
    () => initialSceneData?.victoryCondition,
  );
  const [victoryVisible, setVictoryVisible] = useState(false);
  const victoryDismissedRef = useRef(false);

  const victoryEvaluation = useMemo(
    () => evaluateVictoryCondition(victoryCondition, targets, fixtures),
    [victoryCondition, targets, fixtures],
  );

  useEffect(() => {
    if (!victoryEvaluation.active || !victoryEvaluation.met) {
      victoryDismissedRef.current = false;
      setVictoryVisible(false);
      return;
    }
    if (activeChallenge) {
      markChallengeCompleted(activeChallenge.id);
    }
    if (victoryDismissedRef.current) return;
    const delayMs = Math.max(0, Math.round((victoryCondition?.holdSeconds ?? 0.4) * 1000));
    const timer = window.setTimeout(() => {
      if (!victoryDismissedRef.current) {
        setVictoryVisible(true);
      }
    }, delayMs);
    return () => {
      window.clearTimeout(timer);
    };
  }, [activeChallenge, victoryEvaluation.active, victoryEvaluation.met, victoryCondition?.holdSeconds]);

  const nextChallenge = useMemo(() => {
    if (!activeChallenge) return undefined;
    const idx = CHALLENGE_MAPS.findIndex((c) => c.id === activeChallenge.id);
    return idx >= 0 && idx < CHALLENGE_MAPS.length - 1 ? CHALLENGE_MAPS[idx + 1] : undefined;
  }, [activeChallenge]);
  const playerPlacedIdsRef = useRef<Map<string, BuilderItemId>>(new Map());

  useEffect(() => {
    installLuminaGlobal();
    setDevMode(isLuminaDevEnabled());
    return subscribeLuminaDevMode((enabled) => {
      setDevMode(enabled);
      if (!enabled) {
        setBuilderTool((active) => (active === 'light-sensor' ? null : active));
      }
    });
  }, []);
  const [contextLost, setContextLost] = useState<boolean>(false);
  const [touchDetected, setTouchDetected] = useState<boolean>(false);
  const [touchDismissed, setTouchDismissed] = useState<boolean>(false);
  const [fileError, setFileError] = useState<string | null>(null);

  const [settings, setSettings] = useState<ViewportSettings>(() => ({
    showBeamEnvelope: true,
    showLuxHeatmap: false,
    showGrid: true,
    ambientMode: 'night',
    timeOfDay: 23.0,
    weather: 'clear',
    luxThreshold: 2.0,
    ...(initialSceneData?.settings ?? {}),
  }));

  const [controlsConfig, setControlsConfig] = useState<InputControlsConfig>(() => {
    try {
      const raw = window.localStorage.getItem('luminastreet_controls_v1');
      if (raw) {
        const parsed = JSON.parse(raw) as Partial<InputControlsConfig>;
        const rawSpeed =
          typeof parsed.moveSpeed === 'number' && Number.isFinite(parsed.moveSpeed)
            ? parsed.moveSpeed
            : DEFAULT_INPUT_CONTROLS.moveSpeed;
        const rawMaxFps =
          typeof parsed.maxFps === 'number' && Number.isFinite(parsed.maxFps)
            ? parsed.maxFps
            : DEFAULT_INPUT_CONTROLS.maxFps;
        const sanitizedMaxFps =
          rawMaxFps <= 0 ? 0 : Math.round(clamp(rawMaxFps, MIN_MAX_FPS, MAX_MAX_FPS));
        const rawSimDist =
          typeof parsed.simulationDistance === 'number' &&
          Number.isFinite(parsed.simulationDistance)
            ? parsed.simulationDistance
            : DEFAULT_INPUT_CONTROLS.simulationDistance;
        const { betterRoadBuilder: oldBetterRoadBuilder, ...restParsed } = parsed as typeof parsed & {
          betterRoadBuilder?: boolean;
          legacyRoadBuilder?: boolean;
        };
        return {
          ...DEFAULT_INPUT_CONTROLS,
          ...restParsed,
          moveSpeed: clamp(rawSpeed, MIN_MOVE_SPEED, MAX_MOVE_SPEED),
          maxFps: sanitizedMaxFps,
          simulationDistance: Math.round(
            clamp(rawSimDist, MIN_SIMULATION_DISTANCE, MAX_SIMULATION_DISTANCE),
          ),
          legacyRoadBuilder:
            typeof restParsed.legacyRoadBuilder === 'boolean'
              ? restParsed.legacyRoadBuilder
              : typeof oldBetterRoadBuilder === 'boolean'
                ? !oldBetterRoadBuilder
                : DEFAULT_INPUT_CONTROLS.legacyRoadBuilder,
          clearRemovesStreetlights: Boolean(parsed.clearRemovesStreetlights),
          keybinds: {
            ...DEFAULT_INPUT_CONTROLS.keybinds,
            ...(parsed.keybinds ?? {}),
          },
        };
      }
    } catch {
      // Ignore storage errors
    }
    const isMobileUa =
      typeof navigator !== 'undefined' &&
      (/Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(
        navigator.userAgent || '',
      ) ||
        (/Macintosh/i.test(navigator.userAgent || '') &&
          typeof navigator.maxTouchPoints === 'number' &&
          navigator.maxTouchPoints > 1));
    return {
      ...DEFAULT_INPUT_CONTROLS,
      simulationDistance: isMobileUa ? 90 : DEFAULT_INPUT_CONTROLS.simulationDistance,
      keybinds: { ...DEFAULT_INPUT_CONTROLS.keybinds },
    };
  });
  const [speedHighlighted, setSpeedHighlighted] = useState<boolean>(false);
  const speedFlashTimerRef = useRef<number | null>(null);

  const [stats, setStats] = useState<PhotometricStats>({
    cursorWorld: null,
    cursorLux: null,
    peakGroundLux: 0,
    footprintAreaSqM: 0,
    centerThrowDistM: null,
  });

  // Stable refs for callbacks inside Three.js event handlers
  const handleSelectFixtureFromScene = useCallback((id: string) => {
    setActiveFixtureId(id);
    setSelectedTargetId(null);
    setSelectedSidewalk(null);
    setCanvasSelectedFixtureId(id);
  }, []);

  const handleSelectFixtureFromDock = useCallback((id: string) => {
    setActiveFixtureId(id);
    setSelectedTargetId(null);
    setSelectedSidewalk(null);
    setCanvasSelectedFixtureId(null);
  }, []);

  const handleSelectTarget = useCallback((id: string | null) => {
    setSelectedTargetId(id);
    setSelectedSidewalk(null);
    setCanvasSelectedFixtureId(null);
  }, []);

  const handleSelectSidewalk = useCallback((info: SelectedSidewalkInfo | null) => {
    setSelectedSidewalk(info);
    setSelectedTargetId(null);
    setCanvasSelectedFixtureId(null);
  }, []);

  const handleMoveTarget = useCallback(
    (id: string, pos: { x: number; z: number; rotationY?: number }) => {
      if (targetsLockedRef.current) return;
      const nextPos = { x: pos.x, z: pos.z };
      setTargets((prev) => {
        const nextTargets = prev.map((t) =>
          t.id === id
            ? {
                ...t,
                position: nextPos,
                ...(pos.rotationY !== undefined ? { rotationY: pos.rotationY } : {}),
              }
            : t,
        );
        const moved = nextTargets.find((t) => t.id === id);
        if (!moved) return nextTargets;
        if (moved.kind === 'pedestrian' && moved.motion === 'walk') {
          const crossingPath = generatePedestrianCrossingPath(nextPos, nextTargets);
          return nextTargets.map((t) =>
            t.id === id
              ? {
                  ...t,
                  routeId: crossingPath ? 'Crossing' : undefined,
                  crossingPath: crossingPath ?? undefined,
                }
              : t,
          );
        }
        if (
          moved.kind === 'road-crosswalk' ||
          moved.kind === 'path-sidewalk' ||
          moved.kind === 'path-raised-sidewalk'
        ) {
          return nextTargets.map((t) => {
            if (t.kind !== 'pedestrian' || t.motion !== 'walk') return t;
            const crossingPath = generatePedestrianCrossingPath(
              t.position,
              nextTargets,
            );
            return {
              ...t,
              routeId: crossingPath ? 'Crossing' : undefined,
              crossingPath: crossingPath ?? undefined,
            };
          });
        }
        return nextTargets;
      });
    },
    [],
  );

  const handleMoveFixture = useCallback(
    (id: string, pos: { x: number; z: number }) => {
      setFixtures((prev) =>
        prev.map((f) =>
          f.id === id
            ? {
                ...f,
                position: {
                  x: clamp(pos.x, -FIXTURE_MAX_X, FIXTURE_MAX_X),
                  z: clamp(pos.z, -FIXTURE_MAX_Z, FIXTURE_MAX_Z),
                },
              }
            : f,
        ),
      );
    },
    [],
  );

  const handleRotateBuilderTool = useCallback(() => {
    setBuilderRotationY((r) => r + Math.PI / 4);
  }, []);

  const handleCancelBuilderTool = useCallback(() => {
    setBuilderTool(null);
  }, []);

  const consumeBuilderItem = useCallback((itemId: BuilderItemId, placedId: string): boolean => {
    const cur = builderLimitsRef.current;
    if (!cur) return true;
    if (!canPlaceBuilderItem(cur, itemId)) return false;
    playerPlacedIdsRef.current.set(placedId, itemId);
    const remaining = getBuilderItemRemaining(cur, itemId);
    if (remaining !== null) {
      const nextRemaining = Math.max(0, remaining - 1);
      const nextLimits: BuilderLimits = { ...cur, [itemId]: nextRemaining };
      builderLimitsRef.current = nextLimits;
      setBuilderLimits(nextLimits);
      if (nextRemaining === 0) {
        setBuilderTool((active) => (active === itemId ? null : active));
      }
    }
    return true;
  }, []);

  const refundPlacedItem = useCallback((placedId: string) => {
    const itemId = playerPlacedIdsRef.current.get(placedId);
    if (!itemId) return;
    playerPlacedIdsRef.current.delete(placedId);
    const cur = builderLimitsRef.current;
    if (!cur) return;
    if (!Object.prototype.hasOwnProperty.call(cur, itemId)) return;
    const val = cur[itemId];
    if (val === null || val === undefined) return;
    const nextLimits: BuilderLimits = { ...cur, [itemId]: Math.max(0, val) + 1 };
    builderLimitsRef.current = nextLimits;
    setBuilderLimits(nextLimits);
  }, []);

  const handlePlaceBuilderItem = useCallback(
    (
      tool: Exclude<BuilderTool, null>,
      pos: { x: number; z: number },
      rotationY: number,
      extraLength?: number,
    ) => {
      if (tool === 'light') {
        const newLightId = `fix-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
        if (!consumeBuilderItem('light', newLightId)) return;
        const rawDeg = Math.round((rotationY * 180) / Math.PI) % 360;
        const normalizedDeg =
          rawDeg > 180 ? rawDeg - 360 : rawDeg <= -180 ? rawDeg + 360 : rawDeg;

        setFixtures((prev) => {
          const idx = prev.length + 1;
          const newFixture: LightFixture = {
            id: newLightId,
            name: `Light ${idx}`,
            enabled: true,
            position: {
              x: clamp(pos.x, -FIXTURE_MAX_X, FIXTURE_MAX_X),
              z: clamp(pos.z, -FIXTURE_MAX_Z, FIXTURE_MAX_Z),
            },
            height: 8.0,
            tiltAngle: 22,
            yawAngle: normalizedDeg,
            poleYawAngle: normalizedDeg,
            angleRange: 48,
            lumens: 12000,
            kelvin: 4000,
            useCustomColor: false,
            customColor: '#fff2e0',
          };
          setActiveFixtureId(newFixture.id);
          return [...prev, newFixture];
        });
        return;
      }

      const newId = `tgt-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
      if (!consumeBuilderItem(tool, newId)) return;

      const motion = builderStaticMode
        ? undefined
        : tool === 'pedestrian'
          ? 'walk'
          : isVehicleKind(tool)
            ? 'drive'
            : undefined;
      const color =
        tool === 'sedan'
          ? SEDAN_PAINT_PALETTE[Math.floor(Math.random() * SEDAN_PAINT_PALETTE.length)]
          : tool === 'pedestrian'
            ? PEDESTRIAN_JACKET_PALETTE[
                Math.floor(Math.random() * PEDESTRIAN_JACKET_PALETTE.length)
              ]
            : undefined;
      const bDims = BUILDING_DEFAULT_DIMENSIONS[tool];
      const newPos = {
        x: clamp(pos.x, -MAP_HALF_X, MAP_HALF_X),
        z: clamp(pos.z, -MAP_HALF_Z, MAP_HALF_Z),
      };
      setTargets((prev) => {
        const crossingPath =
          tool === 'pedestrian' && motion === 'walk'
            ? generatePedestrianCrossingPath(newPos, prev)
            : null;
        const newTarget: StreetTarget = {
          id: newId,
          kind: tool,
          label: TARGET_LABELS[tool],
          position: newPos,
          rotationY,
          width: bDims?.width,
          length: extraLength ?? bDims?.length,
          height: BUILDING_DEFAULT_HEIGHTS[tool],
          motion,
          routeId: crossingPath ? 'Crossing' : undefined,
          crossingPath: crossingPath ?? undefined,
          color,
        };
        const updated =
          tool === 'road-2lane' || isLinearPathKind(tool)
            ? (() => {
                const stamp = Date.now();
                const joined = autoJoinRoads(
                  prev,
                  newTarget,
                  (suffix) => `tgt-${stamp}-${suffix}-${Math.floor(Math.random() * 1000)}`,
                );
                if (joined.formedJunction) {
                  const pid = joined.primaryId;
                  queueMicrotask(() => setSelectedTargetId(pid));
                }
                return joined.targets;
              })()
            : tool === 'road-intersection'
              ? autoJoinIntersection(
                  prev,
                  newTarget,
                  (suffix) => `tgt-${Date.now()}-${suffix}-${Math.floor(Math.random() * 1000)}`,
                ).targets
              : [...prev, newTarget];
        if (
          tool === 'road-crosswalk' ||
          tool === 'path-sidewalk' ||
          tool === 'path-raised-sidewalk'
        ) {
          return updated.map((t) => {
            if (t.kind !== 'pedestrian' || t.motion !== 'walk') return t;
            const cp = generatePedestrianCrossingPath(t.position, updated);
            return cp
              ? { ...t, routeId: 'Crossing', crossingPath: cp }
              : t;
          });
        }
        return updated;
      });
      setSelectedTargetId(newId);
      setSelectedSidewalk(null);
    },
    [builderStaticMode, consumeBuilderItem],
  );

  const handleAdjustTargetDimension = useCallback(
    (id: string, axis: 'width' | 'length' | 'height', deltaM: number) => {
      if (targetsLockedRef.current) return;
      setTargets((prev) =>
        prev.map((t) => {
          if (t.id !== id) return t;
          const bDims = BUILDING_DEFAULT_DIMENSIONS[t.kind];
          if (!bDims) return t;
          const baseVal = bDims[axis];
          const curVal = t[axis] ?? baseVal;
          const minV = axis === 'height' ? 2.5 : Math.max(2.4, baseVal * 0.5);
          const maxV = axis === 'height' ? 42.0 : Math.min(20.0, baseVal * 2.2);
          const nextVal = clamp(Math.round((curVal + deltaM) * 10) / 10, minV, maxV);
          return { ...t, [axis]: nextVal };
        }),
      );
    },
    [],
  );

  const handleRotateTarget = useCallback((id: string, deltaRad = Math.PI / 4) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, rotationY: t.rotationY + deltaRad } : t,
      ),
    );
  }, []);

  const handleToggleVehicleDoors = useCallback((id: string) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) => {
        if (
          t.id !== id ||
          (t.kind !== 'sedan' &&
            t.kind !== 'van' &&
            t.kind !== 'truck' &&
            t.kind !== 'bus')
        ) {
          return t;
        }
        return { ...t, doorsOpen: !t.doorsOpen };
      }),
    );
  }, []);

  const handleToggleTargetMotion = useCallback((id: string) => {
    if (targetsLockedRef.current) return;
    const livePose = sceneRef.current?.getLiveTargetPose(id);
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== id || !isMovableKind(t.kind)) return t;
        if (t.motion) {
          return {
            ...t,
            position: livePose
              ? {
                  x: clamp(livePose.x, -MAP_HALF_X, MAP_HALF_X),
                  z: clamp(livePose.z, -MAP_HALF_Z, MAP_HALF_Z),
                }
              : t.position,
            rotationY: livePose ? livePose.rotationY : t.rotationY,
            motion: undefined,
            routeId: undefined,
            crossingPath: undefined,
          };
        }
        const nextMotion: 'walk' | 'drive' =
          t.kind === 'pedestrian' ? 'walk' : 'drive';
        const crossingPath =
          t.kind === 'pedestrian'
            ? generatePedestrianCrossingPath(t.position, prev)
            : null;
        return {
          ...t,
          motion: nextMotion,
          routeId: crossingPath ? 'Crossing' : undefined,
          crossingPath: crossingPath ?? undefined,
        };
      }),
    );
  }, []);

  const handleToggleTargetHidden = useCallback((id: string) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) =>
        t.id === id ? { ...t, hidden: !t.hidden } : t,
      ),
    );
  }, []);

  const handleRenameTarget = useCallback((id: string, nextLabel: string) => {
    if (targetsLockedRef.current) return;
    const trimmed = nextLabel.trim().slice(0, 80);
    if (!trimmed) return;
    setTargets((prev) =>
      prev.map((t) => (t.id === id ? { ...t, label: trimmed } : t)),
    );
  }, []);

  const handleRemoveTarget = useCallback(
    (id: string) => {
      if (targetsLockedRef.current) return;
      refundPlacedItem(id);
      setTargets((prev) => prev.filter((t) => t.id !== id));
      if (selectedTargetId === id) setSelectedTargetId(null);
      setSelectedSidewalk((cur) => (cur?.targetId === id ? null : cur));
    },
    [refundPlacedItem, selectedTargetId],
  );

  const handleRemoveSelectedSidewalk = useCallback((info: SelectedSidewalkInfo) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== info.targetId) return t;
        const existing = t.hiddenSidewalks ?? [];
        if (existing.includes(info.partKey)) return t;
        return { ...t, hiddenSidewalks: [...existing, info.partKey] };
      }),
    );
    setSelectedSidewalk(null);
  }, []);

  const handleToggleRoadSidewalks = useCallback((id: string) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== id) return t;
        const partKeys = getRoadSidewalkPartKeys(t.kind);
        if (partKeys.length === 0) return t;
        const hasHidden = (t.hiddenSidewalks?.length ?? 0) > 0;
        return {
          ...t,
          hiddenSidewalks: hasHidden ? undefined : partKeys,
        };
      }),
    );
    setSelectedSidewalk((cur) => (cur?.targetId === id ? null : cur));
  }, []);

  const handleToggleIntersectionCrosswalk = useCallback(
    (id: string, dir: 'N' | 'E' | 'S' | 'W') => {
      if (targetsLockedRef.current) return;
      setTargets((prev) =>
        prev.map((t) => {
          if (t.id !== id || t.kind !== 'road-intersection') return t;
          const existing = new Set(t.hiddenCrosswalks ?? []);
          if (existing.has(dir)) {
            existing.delete(dir);
          } else {
            existing.add(dir);
          }
          if (existing.size === 0) {
            const { hiddenCrosswalks: _omit, ...rest } = t;
            return rest;
          }
          return { ...t, hiddenCrosswalks: Array.from(existing) };
        }),
      );
    },
    [],
  );

  const handleToggleAllIntersectionCrosswalks = useCallback((id: string) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== id || t.kind !== 'road-intersection') return t;
        const hasHidden = (t.hiddenCrosswalks?.length ?? 0) > 0;
        if (hasHidden) {
          const { hiddenCrosswalks: _omit, ...rest } = t;
          return rest;
        }
        return { ...t, hiddenCrosswalks: ['N', 'E', 'S', 'W'] };
      }),
    );
  }, []);

  const handleSetRoadLanes = useCallback((id: string, nextLanes: number) => {
    if (targetsLockedRef.current) return;
    const clamped = normalizeRoadLanesPerDirection(nextLanes);
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== id || !isMultiLaneRoadKind(t.kind)) return t;
        const current = normalizeRoadLanesPerDirection(t.lanesPerDirection);
        if (current === clamped) return t;
        if (clamped === 1) {
          const { lanesPerDirection: _omit, ...rest } = t;
          return rest;
        }
        return { ...t, lanesPerDirection: clamped };
      }),
    );
  }, []);

  const handleToggleRoadBikeLane = useCallback((id: string) => {
    if (targetsLockedRef.current) return;
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== id || !isMultiLaneRoadKind(t.kind)) return t;
        if (t.hasBikeLane) {
          const { hasBikeLane: _omit, ...rest } = t;
          return rest;
        }
        return { ...t, hasBikeLane: true };
      }),
    );
  }, []);

  const handleSetJunctionAngle = useCallback((id: string, nextAngle: number) => {
    if (targetsLockedRef.current) return;
    const clamped = normalizeJunctionAngle(nextAngle);
    setTargets((prev) =>
      prev.map((t) => {
        if (t.id !== id || !isAngledJunctionKind(t.kind)) return t;
        const current = normalizeJunctionAngle(t.junctionAngle);
        if (current === clamped) return t;
        if (clamped === DEFAULT_JUNCTION_ANGLE) {
          const { junctionAngle: _omit, ...rest } = t;
          return rest;
        }
        return { ...t, junctionAngle: clamped };
      }),
    );
  }, []);

  const handleRemoveAllSidewalks = useCallback(() => {
    if (targetsLockedRef.current) return;
    setTargets((prev) => {
      const next: StreetTarget[] = [];
      for (const t of prev) {
        if (t.kind === 'path-sidewalk' || t.kind === 'path-raised-sidewalk') {
          if (selectedTargetId === t.id) setSelectedTargetId(null);
          continue;
        }
        const partKeys = getRoadSidewalkPartKeys(t.kind);
        if (partKeys.length > 0) {
          next.push({ ...t, hiddenSidewalks: partKeys });
        } else {
          next.push(t);
        }
      }
      return next;
    });
    setSelectedSidewalk(null);
  }, [selectedTargetId]);

  const handleRotateFixtureYaw = useCallback((id: string, deltaDeg: number) => {
    const normalizeDeg = (deg: number) => {
      const raw = deg % 360;
      return raw > 180 ? raw - 360 : raw <= -180 ? raw + 360 : raw;
    };
    const armLen = 1.05;
    setFixtures((prev) =>
      prev.map((f) => {
        if (f.id !== id) return f;
        const curPole = f.poleYawAngle ?? f.yawAngle;
        const nextPoleYaw = normalizeDeg(curPole + deltaDeg);
        const curRad = (curPole * Math.PI) / 180;
        const nextRad = (nextPoleYaw * Math.PI) / 180;
        const mastX = f.position.x - Math.sin(curRad) * armLen;
        const mastZ = f.position.z - Math.cos(curRad) * armLen;
        const nextX = clamp(
          Math.round((mastX + Math.sin(nextRad) * armLen) * 1000) / 1000,
          -FIXTURE_MAX_X,
          FIXTURE_MAX_X,
        );
        const nextZ = clamp(
          Math.round((mastZ + Math.cos(nextRad) * armLen) * 1000) / 1000,
          -FIXTURE_MAX_Z,
          FIXTURE_MAX_Z,
        );
        return {
          ...f,
          poleYawAngle: nextPoleYaw,
          position: { x: nextX, z: nextZ },
        };
      }),
    );
  }, []);

  const handleRemoveFixture = useCallback(
    (id: string) => {
      refundPlacedItem(id);
      setFixtures((prev) => {
        const filtered = prev.filter((f) => f.id !== id);
        if (activeFixtureId === id) {
          setActiveFixtureId(filtered[0]?.id ?? '');
        }
        return filtered;
      });
      if (canvasSelectedFixtureId === id) {
        setCanvasSelectedFixtureId(null);
      }
    },
    [activeFixtureId, canvasSelectedFixtureId, refundPlacedItem],
  );

  const handleRotateSelected = useCallback(
    (deltaRad: number) => {
      if (selectedTargetId) {
        handleRotateTarget(selectedTargetId, deltaRad);
      } else if (canvasSelectedFixtureId) {
        const deltaDeg = Math.round((deltaRad * 180) / Math.PI);
        handleRotateFixtureYaw(canvasSelectedFixtureId, deltaDeg);
      }
    },
    [selectedTargetId, canvasSelectedFixtureId, handleRotateTarget, handleRotateFixtureYaw],
  );

  const handleDeleteSelected = useCallback(() => {
    if (selectedTargetId) {
      handleRemoveTarget(selectedTargetId);
    } else if (selectedSidewalk) {
      handleRemoveSelectedSidewalk(selectedSidewalk);
    } else if (canvasSelectedFixtureId) {
      handleRemoveFixture(canvasSelectedFixtureId);
    }
  }, [
    selectedTargetId,
    selectedSidewalk,
    canvasSelectedFixtureId,
    handleRemoveTarget,
    handleRemoveSelectedSidewalk,
    handleRemoveFixture,
  ]);

  const callbacksRef = useRef({
    onStatsUpdate: setStats,
    onSelectFixture: handleSelectFixtureFromScene,
    onSelectTarget: handleSelectTarget,
    onSelectSidewalk: handleSelectSidewalk,
    onMoveTarget: handleMoveTarget,
    onMoveFixture: handleMoveFixture,
    onPlaceBuilderItem: handlePlaceBuilderItem,
    onRotateBuilderTool: handleRotateBuilderTool,
    onCancelBuilderTool: handleCancelBuilderTool,
    onRotateSelected: handleRotateSelected,
    onDeleteSelected: handleDeleteSelected,
    onContextLostChange: setContextLost,
    onRenderFps: (fps: number | null) => onRenderFpsChange?.(fps),
  });
  callbacksRef.current = {
    onStatsUpdate: setStats,
    onSelectFixture: handleSelectFixtureFromScene,
    onSelectTarget: handleSelectTarget,
    onSelectSidewalk: handleSelectSidewalk,
    onMoveTarget: handleMoveTarget,
    onMoveFixture: handleMoveFixture,
    onPlaceBuilderItem: handlePlaceBuilderItem,
    onRotateBuilderTool: handleRotateBuilderTool,
    onCancelBuilderTool: handleCancelBuilderTool,
    onRotateSelected: handleRotateSelected,
    onDeleteSelected: handleDeleteSelected,
    onContextLostChange: setContextLost,
    onRenderFps: (fps: number | null) => onRenderFpsChange?.(fps),
  };

  // Mount Three.js scene once in isolated container
  useEffect(() => {
    const mountEl = canvasMountRef.current;
    if (!mountEl) return;

    const simScene = new StreetSimulatorScene(mountEl, {
      onStatsUpdate: (s) => callbacksRef.current.onStatsUpdate(s),
      onSelectFixture: (id) => callbacksRef.current.onSelectFixture(id),
      onSelectTarget: (id) => callbacksRef.current.onSelectTarget(id),
      onSelectSidewalk: (info) => callbacksRef.current.onSelectSidewalk(info),
      onMoveTarget: (id, pos) => callbacksRef.current.onMoveTarget(id, pos),
      onMoveFixture: (id, pos) => callbacksRef.current.onMoveFixture(id, pos),
      onPlaceBuilderItem: (tool, pos, rot, len) =>
        callbacksRef.current.onPlaceBuilderItem(tool, pos, rot, len),
      onRotateBuilderTool: () => callbacksRef.current.onRotateBuilderTool(),
      onCancelBuilderTool: () => callbacksRef.current.onCancelBuilderTool(),
      onRotateSelected: (deltaRad) => callbacksRef.current.onRotateSelected(deltaRad),
      onDeleteSelected: () => callbacksRef.current.onDeleteSelected(),
      onContextLostChange: (lost) =>
        callbacksRef.current.onContextLostChange(lost),
      onRenderFps: (fps) => callbacksRef.current.onRenderFps?.(fps),
    });

    sceneRef.current = simScene;

    return () => {
      simScene.dispose();
      sceneRef.current = null;
      callbacksRef.current.onRenderFps?.(null);
    };
  }, []);

  // Sync React state -> Three.js scene
  useEffect(() => {
    sceneRef.current?.syncState(
      fixtures,
      targets,
      activeFixtureId,
      selectedTargetId,
      settings,
      selectedSidewalk?.key ?? null,
    );
  }, [fixtures, targets, activeFixtureId, selectedTargetId, settings, selectedSidewalk?.key]);

  // Sync Builder tool & rotation -> Three.js scene
  useEffect(() => {
    sceneRef.current?.setBuilderState(builderTool, builderRotationY);
  }, [builderTool, builderRotationY]);

  // Lock scene targets during challenge maps -> Three.js scene
  useEffect(() => {
    sceneRef.current?.setTargetsLocked(targetsLocked);
  }, [targetsLocked]);

  // Sync Controls config -> Three.js scene & localStorage
  useEffect(() => {
    sceneRef.current?.setControlsConfig(controlsConfig);
    try {
      window.localStorage.setItem(
        'luminastreet_controls_v1',
        JSON.stringify(controlsConfig),
      );
    } catch {
      // Ignore storage errors
    }
  }, [controlsConfig]);

  // Keyboard shortcuts: toggle dock and number keys 1-9 for camera fly & pan speed
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (document.querySelector('[data-keybind-capture="true"]')) return;

      if (e.code === controlsConfig.keybinds.toggleDock) {
        if (
          isUiDisabled(disabledUiRef.current, 'dock') ||
          isUiDisabled(disabledUiRef.current, 'dockToggle')
        ) {
          return;
        }
        e.preventDefault();
        setDockCollapsed((c) => !c);
        return;
      }

      const digitMatch = /^(?:Digit|Numpad)([1-9])$/.exec(e.code);
      if (digitMatch) {
        const isBound = Object.values(controlsConfig.keybinds).includes(e.code);
        if (isBound) return;
        const speedIndex = parseInt(digitMatch[1], 10) - 1;
        const nextSpeed = MOVE_SPEED_PRESETS[speedIndex];
        if (nextSpeed !== undefined) {
          e.preventDefault();
          setControlsConfig((prev) => ({
            ...prev,
            moveSpeed: nextSpeed,
          }));
          setSpeedHighlighted(true);
          if (speedFlashTimerRef.current !== null) {
            window.clearTimeout(speedFlashTimerRef.current);
          }
          speedFlashTimerRef.current = window.setTimeout(() => {
            setSpeedHighlighted(false);
            speedFlashTimerRef.current = null;
          }, 1500);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (speedFlashTimerRef.current !== null) {
        window.clearTimeout(speedFlashTimerRef.current);
        speedFlashTimerRef.current = null;
      }
    };
  }, [controlsConfig.keybinds]);

  // Show touch movement buttons only while actively using touch; hide when mouse or keyboard is used
  useEffect(() => {
    let lastTouchMs = 0;

    const showForTouch = () => {
      lastTouchMs = performance.now();
      setTouchDetected((prev) => (prev ? prev : true));
      setTouchDismissed((prev) => (prev ? false : prev));
    };

    const hideForMouseOrKey = () => {
      setTouchDetected((prev) => (prev ? false : prev));
    };

    const onPointerDownOrMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') {
        showForTouch();
      } else if (
        e.pointerType === 'mouse' &&
        performance.now() - lastTouchMs > 400
      ) {
        hideForMouseOrKey();
      }
    };

    const onWheel = () => {
      if (performance.now() - lastTouchMs > 400) {
        hideForMouseOrKey();
      }
    };

    const onKeyDown = () => {
      hideForMouseOrKey();
    };

    window.addEventListener('pointerdown', onPointerDownOrMove, { capture: true, passive: true });
    window.addEventListener('pointermove', onPointerDownOrMove, { capture: true, passive: true });
    window.addEventListener('touchstart', showForTouch, { capture: true, passive: true });
    window.addEventListener('wheel', onWheel, { capture: true, passive: true });
    window.addEventListener('keydown', onKeyDown, { capture: true, passive: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDownOrMove, { capture: true });
      window.removeEventListener('pointermove', onPointerDownOrMove, { capture: true });
      window.removeEventListener('touchstart', showForTouch, { capture: true });
      window.removeEventListener('wheel', onWheel, { capture: true });
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, []);

  const handleTouchMoveChange = useCallback(
    (forward: number, right: number, up: number) => {
      sceneRef.current?.setTouchMoveInput(forward, right, up);
    },
    [],
  );

  const handleUpdateFixture = useCallback(
    (id: string, patch: Partial<LightFixture>) => {
      setFixtures((prev) =>
        prev.map((f) => {
          if (f.id !== id) return f;
          const nextPos = patch.position
            ? {
                x: clamp(patch.position.x, -FIXTURE_MAX_X, FIXTURE_MAX_X),
                z: clamp(patch.position.z, -FIXTURE_MAX_Z, FIXTURE_MAX_Z),
              }
            : f.position;
          const nextPoleYaw =
            patch.poleYawAngle !== undefined
              ? patch.poleYawAngle
              : f.poleYawAngle !== undefined
                ? f.poleYawAngle
                : patch.yawAngle !== undefined
                  ? f.yawAngle
                  : undefined;
          return {
            ...f,
            ...patch,
            ...(nextPoleYaw !== undefined ? { poleYawAngle: nextPoleYaw } : {}),
            position: nextPos,
          };
        }),
      );
    },
    [],
  );

  const handleAddFixture = useCallback(() => {
    const newId = `fix-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    if (!consumeBuilderItem('light', newId)) return;
    setFixtures((prev) => {
      const idx = prev.length + 1;
      const offsetX =
        idx === 2
          ? 6.0
          : idx === 3
            ? -8.0
            : idx === 4
              ? 0.0
              : clamp((((idx - 5) % 13) - 6) * 12, -FIXTURE_MAX_X, FIXTURE_MAX_X);
      const laneRow = Math.floor(Math.max(0, idx - 5) / 13);
      const zMag = 3.2 + (laneRow % 3) * 16.0;
      const offsetZ = clamp(idx % 2 === 0 ? zMag : -zMag, -FIXTURE_MAX_Z, FIXTURE_MAX_Z);
      const newFixture: LightFixture = {
        id: newId,
        name: `Light ${idx}`,
        enabled: true,
        position: { x: offsetX, z: offsetZ },
        height: 8.0,
        tiltAngle: 22,
        yawAngle: offsetZ > 0 ? 180 : 0,
        poleYawAngle: offsetZ > 0 ? 180 : 0,
        angleRange: 48,
        lumens: 12000,
        kelvin: 4000,
        useCustomColor: false,
        customColor: '#fff2e0',
      };
      setActiveFixtureId(newFixture.id);
      return [...prev, newFixture];
    });
  }, [consumeBuilderItem]);

  const handleDuplicateFixture = useCallback((id: string) => {
    if (!fixtures.some((f) => f.id === id)) return;
    const newId = `fix-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    if (!consumeBuilderItem('light', newId)) return;
    setFixtures((prev) => {
      const src = prev.find((f) => f.id === id);
      if (!src) return prev;
      const copy: LightFixture = {
        ...src,
        id: newId,
        name: `${src.name} Copy`,
        position: {
          x: clamp(src.position.x + 4.5, -FIXTURE_MAX_X, FIXTURE_MAX_X),
          z: src.position.z,
        },
        sectorAngles: src.sectorAngles ? { ...src.sectorAngles } : undefined,
      };
      setActiveFixtureId(copy.id);
      return [...prev, copy];
    });
  }, [consumeBuilderItem, fixtures]);

  const handleAddTarget = useCallback((kind: TargetKind) => {
    const newId = `tgt-${Date.now()}-${Math.floor(Math.random() * 1000)}`;
    if (!consumeBuilderItem(kind, newId)) return;
    const isEdgeKind =
      isBuildingKind(kind) ||
      kind === 'tree' ||
      kind === 'hedge' ||
      kind === 'bench' ||
      kind === 'bus-stop';
    const isSurface = isRoadOrPathKind(kind);
    const isVehicle = isVehicleKind(kind);
    const isWestbound = isVehicle && Math.random() < 0.5;
    const motion =
      kind === 'pedestrian'
        ? 'walk'
        : isVehicle
          ? 'drive'
          : undefined;
    const color =
      kind === 'sedan'
        ? SEDAN_PAINT_PALETTE[Math.floor(Math.random() * SEDAN_PAINT_PALETTE.length)]
        : kind === 'pedestrian'
          ? PEDESTRIAN_JACKET_PALETTE[
              Math.floor(Math.random() * PEDESTRIAN_JACKET_PALETTE.length)
            ]
          : undefined;
    const pedXOptions = [-38, -28.45, -16.5, -8.5, 4.0, 16.5, 28.45, 38];
    let quickRotationY = isWestbound ? Math.PI : 0;
    const newPos = {
      x:
        kind === 'traffic-light'
          ? -22.49
          : kind === 'pedestrian'
            ? pedXOptions[Math.floor(Math.random() * pedXOptions.length)]
            : Math.round((Math.random() * 18 - 9) * 2) / 2,
      z:
        kind === 'pedestrian'
          ? (Math.random() < 0.5 ? 5.95 : -5.95)
          : isVehicle
            ? isWestbound
              ? -2.2
              : 2.2
            : kind === 'traffic-light'
              ? 5.01
              : kind === 'bollard'
                ? -4.5
                : kind === 'light-sensor'
                  ? 0
                : isSurface
                  ? 18.0
                  : isEdgeKind
                    ? kind === 'bench' || kind === 'hedge' || kind === 'bus-stop'
                      ? kind === 'bus-stop'
                        ? 6.9
                        : 5.5
                      : -12.5
                    : Math.round((Math.random() * 4 - 2) * 2) / 2,
    };
    if (kind === 'traffic-light') {
      const cornerSlots: ReadonlyArray<[number, number, number]> = [
        [5.01, 5.01, 0],
        [-5.01, 5.01, -Math.PI / 2],
        [-5.01, -5.01, Math.PI],
        [5.01, -5.01, Math.PI / 2],
      ];
      outer: for (const inter of targets) {
        if (inter.kind !== 'road-intersection') continue;
        const cosT = Math.cos(inter.rotationY);
        const sinT = Math.sin(inter.rotationY);
        for (const [lx, lz, localRotY] of cornerSlots) {
          const sx = Math.round((inter.position.x + lx * cosT + lz * sinT) * 100) / 100;
          const sz = Math.round((inter.position.z - lx * sinT + lz * cosT) * 100) / 100;
          const occupied = targets.some(
            (other) =>
              other.kind === 'traffic-light' &&
              Math.hypot(other.position.x - sx, other.position.z - sz) < 0.9,
          );
          if (!occupied) {
            newPos.x = sx;
            newPos.z = sz;
            quickRotationY = inter.rotationY + localRotY;
            break outer;
          }
        }
      }
    }
    setTargets((prev) => {
      const crossingPath =
        kind === 'pedestrian'
          ? generatePedestrianCrossingPath(newPos, prev)
          : null;
      const newTarget: StreetTarget = {
        id: newId,
        kind,
        label: TARGET_LABELS[kind],
        position: newPos,
        rotationY: quickRotationY,
        width: BUILDING_DEFAULT_DIMENSIONS[kind]?.width,
        length: BUILDING_DEFAULT_DIMENSIONS[kind]?.length,
        height: BUILDING_DEFAULT_HEIGHTS[kind],
        motion,
        routeId: crossingPath ? 'Crossing' : undefined,
        crossingPath: crossingPath ?? undefined,
        color,
      };
      return [...prev, newTarget];
    });
    setSelectedTargetId(newId);
    setSelectedSidewalk(null);
    setCanvasSelectedFixtureId(null);
  }, [consumeBuilderItem]);

  const handleClearTargets = useCallback(() => {
    if (targetsLockedRef.current) return;
    const clearLights = controlsConfig.clearRemovesStreetlights;
    const cur = builderLimitsRef.current;
    if (cur) {
      const nextLimits: BuilderLimits = { ...cur };
      let changed = false;
      for (const [placedId, itemId] of Array.from(playerPlacedIdsRef.current.entries())) {
        if (!clearLights && itemId === 'light') continue;
        playerPlacedIdsRef.current.delete(placedId);
        if (
          Object.prototype.hasOwnProperty.call(nextLimits, itemId) &&
          typeof nextLimits[itemId] === 'number'
        ) {
          nextLimits[itemId] = Math.max(0, nextLimits[itemId]!) + 1;
          changed = true;
        }
      }
      if (changed) {
        builderLimitsRef.current = nextLimits;
        setBuilderLimits(nextLimits);
      }
    } else {
      for (const [placedId, itemId] of Array.from(playerPlacedIdsRef.current.entries())) {
        if (clearLights || itemId !== 'light') {
          playerPlacedIdsRef.current.delete(placedId);
        }
      }
    }
    setTargets([]);
    setSelectedTargetId(null);
    setSelectedSidewalk(null);
    if (clearLights) {
      setFixtures([]);
      setActiveFixtureId('');
      setCanvasSelectedFixtureId(null);
    }
  }, [controlsConfig.clearRemovesStreetlights]);

  const handleApplyPreset = useCallback((presetId: string) => {
    const data = clonePresetData(presetId);
    playerPlacedIdsRef.current.clear();
    builderLimitsRef.current = undefined;
    setBuilderLimits(undefined);
    disabledUiRef.current = undefined;
    setDisabledUi(undefined);
    victoryDismissedRef.current = false;
    setVictoryVisible(false);
    setVictoryCondition(undefined);
    setFixtures(data.fixtures);
    setTargets(data.targets);
    setActiveFixtureId(data.fixtures[0].id);
    setSelectedTargetId(null);
    setSelectedSidewalk(null);
    setActivePresetId(data.preset.id);
    if (data.preset.cameraPreset) {
      sceneRef.current?.setCameraPreset(data.preset.cameraPreset);
    }
  }, []);

  const handleCameraPreset = useCallback((preset: CameraPresetId) => {
    sceneRef.current?.setCameraPreset(preset);
  }, []);

  const handleUpdateSettings = useCallback((patch: Partial<ViewportSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      if (patch.timeOfDay !== undefined && patch.ambientMode === undefined) {
        next.ambientMode = getAmbientModeFromTimeOfDay(patch.timeOfDay);
      } else if (patch.ambientMode !== undefined && patch.timeOfDay === undefined) {
        next.timeOfDay = getTimeOfDayFromAmbientMode(patch.ambientMode);
      }
      return next;
    });
  }, []);

  const activeFixture =
    fixtures.find((f) => f.id === activeFixtureId) ?? fixtures[0];

  const selectedTarget = selectedTargetId
    ? targets.find((t) => t.id === selectedTargetId) ?? null
    : null;

  const canvasSelectedFixture =
    !selectedTarget && canvasSelectedFixtureId
      ? fixtures.find((f) => f.id === canvasSelectedFixtureId) ?? null
      : null;

  const selectedTargetDeg = selectedTarget
    ? ((Math.round((selectedTarget.rotationY * 180) / Math.PI) % 360) + 360) % 360
    : 0;

  const handleToggleDock = useCallback(() => {
    setDockCollapsed((c) => !c);
  }, []);

  const handleResetControlsConfig = useCallback(() => {
    setControlsConfig({
      ...DEFAULT_INPUT_CONTROLS,
      keybinds: { ...DEFAULT_INPUT_CONTROLS.keybinds },
    });
  }, []);

  const handleExportSceneJson = useCallback(() => {
    setFileError(null);
    exportSceneAsJsonFile(
      fixtures,
      targets,
      settings,
      stats,
      activePresetId,
      builderLimits,
      disabledUi,
      victoryCondition,
    );
  }, [fixtures, targets, settings, stats, activePresetId, builderLimits, disabledUi, victoryCondition]);

  const handleExportPhotometricCsv = useCallback(() => {
    setFileError(null);
    exportPhotometricCsvFile(fixtures, settings, stats);
  }, [fixtures, settings, stats]);

  const handleExportSnapshotPng = useCallback(() => {
    setFileError(null);
    const dataUrl = sceneRef.current?.captureSnapshotDataUrl();
    if (!dataUrl) {
      setFileError('Unable to capture 3D viewport snapshot right now.');
      return;
    }
    exportSnapshotPngFile(dataUrl);
  }, []);

  const handleImportSceneFile = useCallback((file: File) => {
    setFileError(null);
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const text = typeof reader.result === 'string' ? reader.result : '';
        const imported = parseImportedSceneJson(text);
        const nextLimits = cloneBuilderLimits(imported.builderLimits);
        const nextDisabledUi = imported.disabledUi
          ? [...imported.disabledUi]
          : undefined;
        playerPlacedIdsRef.current.clear();
        builderLimitsRef.current = nextLimits;
        setBuilderLimits(nextLimits);
        disabledUiRef.current = nextDisabledUi;
        setDisabledUi(nextDisabledUi);
        victoryDismissedRef.current = false;
        setVictoryVisible(false);
        setVictoryCondition(imported.victoryCondition);
        const builderBlocked =
          isUiDisabled(nextDisabledUi, 'dock') ||
          isUiDisabled(nextDisabledUi, 'tabBuilder');
        setBuilderTool((active) =>
          active && (builderBlocked || !canPlaceBuilderItem(nextLimits, active))
            ? null
            : active,
        );
        setFixtures(imported.fixtures);
        setTargets(imported.targets);
        if (imported.fixtures.length > 0) {
          setActiveFixtureId(imported.fixtures[0].id);
        } else {
          setActiveFixtureId('');
        }
        setSelectedTargetId(null);
        setSelectedSidewalk(null);
        setCanvasSelectedFixtureId(null);
        if (imported.activePresetId) {
          setActivePresetId(imported.activePresetId);
        }
        if (imported.settings) {
          setSettings((prev) => ({ ...prev, ...imported.settings }));
        }
      } catch (err) {
        setFileError(
          err instanceof Error ? err.message : 'Could not import scene file.',
        );
      }
    };
    reader.onerror = () => {
      setFileError('Failed to read the selected file.');
    };
    reader.readAsText(file);
  }, []);

  const handleDragStartBuilderTool = useCallback(
    (tool: Exclude<BuilderTool, null>) => {
      draggedToolRef.current = tool;
    },
    [],
  );

  const handleDragEndBuilderTool = useCallback(() => {
    draggedToolRef.current = null;
    sceneRef.current?.clearBuilderDragPreview();
  }, []);

  const builderRotationYRef = useRef(builderRotationY);
  builderRotationYRef.current = builderRotationY;

  const handleDragOverCanvas = useCallback((e: DragEvent<HTMLElement>) => {
    const tool = draggedToolRef.current;
    const hasTransfer = e.dataTransfer.types.includes(
      'application/x-luminastreet-builder',
    );
    if (!tool && !hasTransfer) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (tool) {
      sceneRef.current?.previewBuilderDragAt(
        tool,
        e.clientX,
        e.clientY,
        builderRotationYRef.current,
      );
    }
  }, []);

  const handleDragLeaveCanvas = useCallback((e: DragEvent<HTMLElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
      sceneRef.current?.clearBuilderDragPreview();
    }
  }, []);

  const handleDropCanvas = useCallback((e: DragEvent<HTMLElement>) => {
    const raw =
      e.dataTransfer.getData('application/x-luminastreet-builder') ||
      e.dataTransfer.getData('text/plain');
    const tool = VALID_BUILDER_TOOLS.has(raw)
      ? (raw as Exclude<BuilderTool, null>)
      : draggedToolRef.current;
    if (!tool || !canPlaceBuilderItem(builderLimitsRef.current, tool)) return;
    e.preventDefault();
    sceneRef.current?.dropBuilderAt(
      tool,
      e.clientX,
      e.clientY,
      builderRotationYRef.current,
    );
    draggedToolRef.current = null;
  }, []);

  return (
    <div className="relative flex h-screen w-screen flex-col overflow-hidden bg-[#07090e]">
      {!isUiDisabled(disabledUi, 'topBar') && (
        <TopTelemetryBar
          activeFixture={activeFixture}
          fixtureCount={fixtures.length}
          stats={stats}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          showLuxHeatmap={settings.showLuxHeatmap}
          luxThreshold={settings.luxThreshold}
          moveSpeed={controlsConfig.moveSpeed}
          speedHighlighted={speedHighlighted}
          onExportSceneJson={handleExportSceneJson}
          onExportPhotometricCsv={handleExportPhotometricCsv}
          onExportSnapshotPng={handleExportSnapshotPng}
          onImportSceneFile={handleImportSceneFile}
          onOpenMenu={onOpenMenu}
          disabledUi={disabledUi}
        />
      )}

      {/* Dedicated Isolated WebGL Viewport Container */}
      <main
        className="relative flex-1 w-full overflow-hidden"
        onDragOver={handleDragOverCanvas}
        onDragLeave={handleDragLeaveCanvas}
        onDrop={handleDropCanvas}
      >
        <div
          ref={canvasMountRef}
          className="h-full w-full"
          aria-label="Interactive 3D street lighting simulator canvas"
        />

        {/* Floating Selection Inspector HUD for clicked objects, sidewalks, or light poles */}
        {fileError && (
          <div className="pointer-events-auto absolute top-3 right-3 z-30 flex items-center gap-2 rounded-lg border border-rose-500/60 bg-[#0b0e17]/95 px-3 py-1.5 text-xs text-rose-200 shadow-xl">
            <span>{fileError}</span>
            <button
              type="button"
              onClick={() => setFileError(null)}
              className="flex h-8 w-8 items-center justify-center rounded-md text-rose-300 hover:bg-rose-500/20"
              aria-label="Dismiss file error"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        )}
        {!isUiDisabled(disabledUi, 'selectionInspector') &&
          builderTool === null &&
          (selectedTarget || selectedSidewalk || canvasSelectedFixture) && (
          <div className="pointer-events-auto absolute top-3 left-1/2 z-20 flex max-w-[calc(100vw-24px)] -translate-x-1/2 flex-wrap items-center gap-2 rounded-xl border border-white/10 bg-[#0b0e17]/92 px-3 py-2 text-xs shadow-2xl">
            <div className="flex items-center gap-1.5 min-w-0">
              {(selectedTarget || canvasSelectedFixture) && inspectorRenaming && !(targetsLocked && (selectedTarget || selectedSidewalk)) && !isUiDisabled(disabledUi, 'inspectorRename') ? (
                <input
                  type="text"
                  autoFocus
                  maxLength={80}
                  value={inspectorRenameDraft}
                  onChange={(e) => setInspectorRenameDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const trimmed = inspectorRenameDraft.trim().slice(0, 80);
                      if (trimmed) {
                        if (selectedTarget) {
                          handleRenameTarget(selectedTarget.id, trimmed);
                        } else if (canvasSelectedFixture) {
                          handleUpdateFixture(canvasSelectedFixture.id, { name: trimmed });
                        }
                      }
                      setInspectorRenaming(false);
                    } else if (e.key === 'Escape') {
                      e.stopPropagation();
                      setInspectorRenaming(false);
                    }
                  }}
                  onBlur={() => {
                    const trimmed = inspectorRenameDraft.trim().slice(0, 80);
                    if (trimmed) {
                      if (selectedTarget) {
                        handleRenameTarget(selectedTarget.id, trimmed);
                      } else if (canvasSelectedFixture) {
                        handleUpdateFixture(canvasSelectedFixture.id, { name: trimmed });
                      }
                    }
                    setInspectorRenaming(false);
                  }}
                  aria-label="Object name"
                  className="h-7 w-40 rounded-md border border-cyan-500/60 bg-slate-950/90 px-2 text-xs font-semibold text-white focus:border-cyan-400 focus:outline-none"
                />
              ) : (selectedTarget || canvasSelectedFixture) && !(targetsLocked && (selectedTarget || selectedSidewalk)) && !isUiDisabled(disabledUi, 'inspectorRename') ? (
                <button
                  type="button"
                  onClick={() => {
                    setInspectorRenameDraft(
                      selectedTarget
                        ? selectedTarget.label
                        : canvasSelectedFixture!.name,
                    );
                    setInspectorRenaming(true);
                  }}
                  title="Rename object"
                  className="group flex items-center gap-1.5 rounded-md px-1 py-0.5 text-left hover:bg-slate-800/80"
                >
                  <span className="font-semibold text-slate-100 whitespace-nowrap">
                    {selectedTarget
                      ? selectedTarget.label
                      : canvasSelectedFixture!.name}
                  </span>
                  <Pencil className="h-3 w-3 text-slate-500 transition-colors group-hover:text-cyan-300" />
                </button>
              ) : (
                <span className="font-semibold text-slate-100 whitespace-nowrap">
                  {selectedTarget
                    ? selectedTarget.label
                    : selectedSidewalk
                      ? selectedSidewalk.label
                      : canvasSelectedFixture?.name}
                </span>
              )}
              <span className="font-mono-tabular text-[11px] text-slate-400 whitespace-nowrap">
                {selectedTarget
                  ? selectedTarget.kind === 'light-sensor'
                    ? `${computeIlluminanceAtPoint(
                        {
                          x: selectedTarget.position.x,
                          y: LIGHT_SENSOR_HEAD_HEIGHT,
                          z: selectedTarget.position.z,
                        },
                        { x: 0, y: 1, z: 0 },
                        fixtures,
                      ).toFixed(2)} lx · ${selectedTargetDeg}°`
                    : `${selectedTargetDeg}°`
                  : selectedSidewalk
                    ? 'Sidewalk'
                    : `Pole ${canvasSelectedFixture!.poleYawAngle ?? canvasSelectedFixture!.yawAngle}° · Aim ${canvasSelectedFixture!.yawAngle}°`}
              </span>
            </div>

            {!targetsLocked && !isUiDisabled(disabledUi, 'inspectorDimensions') && selectedTarget && isBuildingKind(selectedTarget.kind) && (() => {
              const bDims = BUILDING_DEFAULT_DIMENSIONS[selectedTarget.kind] ?? {
                width: 5,
                length: 5,
                height: 6,
              };
              const curW = selectedTarget.width ?? bDims.width;
              const curL = selectedTarget.length ?? bDims.length;
              const curH = selectedTarget.height ?? bDims.height;
              return (
                <div className="flex flex-wrap items-center gap-y-1 divide-x divide-slate-800/80 border-l border-slate-800/80 pl-2">
                  {(
                    [
                      { axis: 'width', label: 'W', val: curW, step: 1 },
                      { axis: 'length', label: 'L', val: curL, step: 1 },
                      { axis: 'height', label: 'H', val: curH, step: 2 },
                    ] as const
                  ).map((dim, idx) => (
                    <div
                      key={dim.axis}
                      className={`flex items-center gap-1 ${idx > 0 ? 'pl-2' : ''} pr-2 last:pr-0`}
                    >
                      <button
                        type="button"
                        onClick={() => handleAdjustTargetDimension(selectedTarget.id, dim.axis, -dim.step)}
                        className="flex h-8 min-w-[32px] items-center justify-center rounded-md bg-slate-900/90 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                        title={`Decrease ${dim.axis} by ${dim.step}m`}
                      >
                        −
                      </button>
                      <span className="px-0.5 font-mono-tabular text-xs text-cyan-300 whitespace-nowrap">
                        {dim.label} {dim.val.toFixed(1)}m
                      </span>
                      <button
                        type="button"
                        onClick={() => handleAdjustTargetDimension(selectedTarget.id, dim.axis, dim.step)}
                        className="flex h-8 min-w-[32px] items-center justify-center rounded-md bg-slate-900/90 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white"
                        title={`Increase ${dim.axis} by ${dim.step}m`}
                      >
                        +
                      </button>
                    </div>
                  ))}
                </div>
              );
            })()}

            {!targetsLocked && !isUiDisabled(disabledUi, 'inspectorLanes') &&
              selectedTarget &&
              isMultiLaneRoadKind(selectedTarget.kind) && (() => {
                const lanes = normalizeRoadLanesPerDirection(selectedTarget.lanesPerDirection);
                const totalLanes = lanes * 2;
                return (
                  <div
                    className="flex items-center gap-1 border-l border-slate-800/80 pl-2"
                    title="Lanes per direction (1 = 2 total lanes, 2 = 4 total lanes, 3 = 6 total lanes, 4 = 8 total lanes)"
                  >
                    <span className="text-[11px] font-medium text-slate-400 pr-0.5 whitespace-nowrap">
                      Lanes
                    </span>
                    <button
                      type="button"
                      disabled={lanes <= MIN_ROAD_LANES_PER_DIRECTION}
                      onClick={() => handleSetRoadLanes(selectedTarget.id, lanes - 1)}
                      className="flex h-8 min-w-[30px] items-center justify-center rounded-md bg-slate-900/90 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      title="Decrease lanes per direction"
                    >
                      −
                    </button>
                    <span className="px-1 font-mono-tabular text-xs text-cyan-300 whitespace-nowrap">
                      {lanes} · {totalLanes}L
                    </span>
                    <button
                      type="button"
                      disabled={lanes >= MAX_ROAD_LANES_PER_DIRECTION}
                      onClick={() => handleSetRoadLanes(selectedTarget.id, lanes + 1)}
                      className="flex h-8 min-w-[30px] items-center justify-center rounded-md bg-slate-900/90 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      title="Increase lanes per direction"
                    >
                      +
                    </button>
                    <button
                      type="button"
                      aria-pressed={Boolean(selectedTarget.hasBikeLane)}
                      onClick={() => handleToggleRoadBikeLane(selectedTarget.id)}
                      className={`ml-1 flex h-8 items-center gap-1 rounded-md px-2.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                        selectedTarget.hasBikeLane
                          ? 'bg-emerald-500/20 text-emerald-200 ring-1 ring-inset ring-emerald-400/50 hover:bg-emerald-500/30'
                          : 'bg-slate-900/90 text-slate-300 hover:bg-slate-800 hover:text-white'
                      }`}
                      title="Toggle dedicated green bike lanes that bikes prioritize over normal roads"
                    >
                      <Bike className="h-3.5 w-3.5" />
                      <span>Bike Lane</span>
                    </button>
                  </div>
                );
              })()}

            {!targetsLocked &&
              selectedTarget &&
              isAngledJunctionKind(selectedTarget.kind) && (() => {
                const angleDeg = normalizeJunctionAngle(selectedTarget.junctionAngle);
                return (
                  <div
                    className="flex items-center gap-1 border-l border-slate-800/80 pl-2"
                    title="Adjust the angle between the main road and the crossing/branch road (45° to 135°)"
                  >
                    <span className="text-[11px] font-medium text-slate-400 pr-0.5 whitespace-nowrap">
                      Angle
                    </span>
                    <button
                      type="button"
                      disabled={angleDeg <= MIN_JUNCTION_ANGLE}
                      onClick={() =>
                        handleSetJunctionAngle(selectedTarget.id, angleDeg - JUNCTION_ANGLE_STEP)
                      }
                      className="flex h-8 min-w-[30px] items-center justify-center rounded-md bg-slate-900/90 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      title={`Decrease angle by ${JUNCTION_ANGLE_STEP}°`}
                    >
                      −
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        handleSetJunctionAngle(selectedTarget.id, DEFAULT_JUNCTION_ANGLE)
                      }
                      className="flex h-8 items-center justify-center rounded-md px-1.5 font-mono-tabular text-xs text-cyan-300 hover:bg-slate-800/80 whitespace-nowrap"
                      title="Click to reset angle to 90°"
                    >
                      {angleDeg}°
                    </button>
                    <button
                      type="button"
                      disabled={angleDeg >= MAX_JUNCTION_ANGLE}
                      onClick={() =>
                        handleSetJunctionAngle(selectedTarget.id, angleDeg + JUNCTION_ANGLE_STEP)
                      }
                      className="flex h-8 min-w-[30px] items-center justify-center rounded-md bg-slate-900/90 text-xs font-semibold text-slate-300 hover:bg-slate-800 hover:text-white disabled:cursor-not-allowed disabled:opacity-40"
                      title={`Increase angle by ${JUNCTION_ANGLE_STEP}°`}
                    >
                      +
                    </button>
                  </div>
                );
              })()}

            {!targetsLocked && selectedTarget && getRoadSidewalkPartKeys(selectedTarget.kind).length > 0 && (
              <div className="flex items-center border-l border-slate-800/80 pl-2">
                <button
                  type="button"
                  onClick={() => handleToggleRoadSidewalks(selectedTarget.id)}
                  className="min-h-[36px] rounded-md bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                  title="Toggle attached sidewalks on this road segment"
                >
                  {(selectedTarget.hiddenSidewalks?.length ?? 0) > 0
                    ? 'Restore Sidewalks'
                    : 'Remove Sidewalks'}
                </button>
              </div>
            )}

            {!targetsLocked && selectedTarget && selectedTarget.kind === 'road-intersection' && (
              <div className="flex items-center gap-1 border-l border-slate-800/80 pl-2">
                <span className="hidden sm:inline pr-1 text-[10px] font-medium uppercase tracking-wide text-slate-400">
                  Crosswalks
                </span>
                {(['N', 'E', 'S', 'W'] as const).map((dir) => {
                  const isHidden = (selectedTarget.hiddenCrosswalks ?? []).includes(dir);
                  return (
                    <button
                      key={dir}
                      type="button"
                      aria-pressed={!isHidden}
                      onClick={() => handleToggleIntersectionCrosswalk(selectedTarget.id, dir)}
                      className={`flex h-8 min-w-[26px] items-center justify-center rounded-md px-1.5 text-[11px] font-semibold transition-colors ${
                        isHidden
                          ? 'bg-slate-900/60 text-slate-500 line-through hover:bg-slate-800 hover:text-slate-300'
                          : 'bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-500/45 hover:bg-cyan-500/25'
                      }`}
                      title={isHidden ? `Restore ${dir} crosswalk` : `Remove ${dir} crosswalk`}
                    >
                      {dir}
                    </button>
                  );
                })}
                <button
                  type="button"
                  onClick={() => handleToggleAllIntersectionCrosswalks(selectedTarget.id)}
                  className="min-h-[32px] rounded-md bg-slate-900/90 px-2 py-1 text-[11px] font-medium text-slate-200 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                  title="Toggle all crosswalks on this junction"
                >
                  {(selectedTarget.hiddenCrosswalks?.length ?? 0) > 0 ? 'Restore All' : 'Remove All'}
                </button>
              </div>
            )}

            {!targetsLocked && selectedTarget && selectedTarget.kind === 'light-sensor' && (
              <div className="flex items-center border-l border-slate-800/80 pl-2">
                <button
                  type="button"
                  onClick={() => handleToggleTargetHidden(selectedTarget.id)}
                  aria-pressed={Boolean(selectedTarget.hidden)}
                  className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedTarget.hidden
                      ? 'bg-slate-800/90 text-slate-300 ring-1 ring-inset ring-slate-600/60 hover:bg-slate-700/90 hover:text-white'
                      : 'bg-cyan-500/15 text-cyan-200 ring-1 ring-inset ring-cyan-500/45 hover:bg-cyan-500/25'
                  }`}
                  title={
                    selectedTarget.hidden
                      ? 'Show this lux sensor in the scene'
                      : 'Hide this lux sensor in the scene'
                  }
                >
                  {selectedTarget.hidden ? (
                    <EyeOff className="h-3.5 w-3.5" />
                  ) : (
                    <Eye className="h-3.5 w-3.5" />
                  )}
                  <span>{selectedTarget.hidden ? 'Hidden' : 'Hide'}</span>
                </button>
              </div>
            )}

            {!targetsLocked && selectedTarget && isMovableKind(selectedTarget.kind) && (
              <div className="flex items-center border-l border-slate-800/80 pl-2">
                <button
                  type="button"
                  onClick={() => handleToggleTargetMotion(selectedTarget.id)}
                  className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                    selectedTarget.motion
                      ? 'bg-emerald-500/15 text-emerald-200 ring-1 ring-inset ring-emerald-500/45 hover:bg-emerald-500/25'
                      : 'bg-amber-500/15 text-amber-200 ring-1 ring-inset ring-amber-500/45 hover:bg-amber-500/25'
                  }`}
                  title={
                    selectedTarget.motion
                      ? 'Set object to Static (stops moving in place)'
                      : 'Set object to Moving (walks or drives around)'
                  }
                >
                  {selectedTarget.motion ? (
                    <Play className="h-3.5 w-3.5" />
                  ) : (
                    <Pin className="h-3.5 w-3.5" />
                  )}
                  <span>{selectedTarget.motion ? 'Moving' : 'Static'}</span>
                </button>
              </div>
            )}

            {!targetsLocked && selectedTarget &&
              (selectedTarget.kind === 'sedan' ||
                selectedTarget.kind === 'van' ||
                selectedTarget.kind === 'truck' ||
                selectedTarget.kind === 'bus') && (
                <div className="flex items-center border-l border-slate-800/80 pl-2">
                  <button
                    type="button"
                    onClick={() => handleToggleVehicleDoors(selectedTarget.id)}
                    className={`flex min-h-[36px] items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium transition-colors whitespace-nowrap shrink-0 ${
                      selectedTarget.doorsOpen
                        ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-inset ring-cyan-400/50 hover:bg-cyan-500/30'
                        : 'bg-slate-900/90 text-slate-200 hover:bg-slate-800 hover:text-white'
                    }`}
                    title={
                      selectedTarget.doorsOpen
                        ? 'Close vehicle doors'
                        : 'Open vehicle doors'
                    }
                  >
                    <DoorOpen className="h-3.5 w-3.5" />
                    <span>{selectedTarget.doorsOpen ? 'Close Doors' : 'Open Doors'}</span>
                  </button>
                </div>
              )}

            <div className="flex items-center gap-1.5 border-l border-slate-800/80 pl-2">
              {targetsLocked && (selectedTarget || selectedSidewalk) && (
                <span className="px-1 text-[11px] font-medium text-slate-400 whitespace-nowrap">
                  Locked
                </span>
              )}
              {!selectedSidewalk && !(targetsLocked && selectedTarget) && !isUiDisabled(disabledUi, 'inspectorRotate') && (
                <>
                  <button
                    type="button"
                    onClick={() => handleRotateSelected(-Math.PI / 4)}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                    title="Rotate -45° (Shift+R)"
                  >
                    <RotateCcw className="h-3.5 w-3.5 text-cyan-400" />
                    <span>−45°</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleRotateSelected(Math.PI / 4)}
                    className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-slate-200 hover:bg-slate-800 hover:text-white whitespace-nowrap shrink-0"
                    title={`Rotate +45° (${formatKeyCode(controlsConfig.keybinds.rotate)})`}
                  >
                    <RotateCw className="h-3.5 w-3.5 text-cyan-400" />
                    <span>+45°</span>
                  </button>
                </>
              )}
              {!(targetsLocked && (selectedTarget || selectedSidewalk)) && !isUiDisabled(disabledUi, 'inspectorDelete') && (
              <button
                type="button"
                onClick={handleDeleteSelected}
                className="flex min-h-[36px] items-center gap-1.5 rounded-md bg-slate-900/90 px-2.5 py-1.5 text-xs font-medium text-rose-300 hover:bg-rose-500/20 disabled:opacity-35 whitespace-nowrap shrink-0"
                title={`Delete selected (${formatKeyCode(controlsConfig.keybinds.delete)})`}
              >
                <Trash2 className="h-3.5 w-3.5" />
                <span>Delete</span>
              </button>
              )}
              <button
                type="button"
                aria-label="Deselect"
                onClick={() => handleSelectTarget(null)}
                className="flex h-9 w-9 items-center justify-center rounded-md text-slate-400 hover:bg-slate-800 hover:text-slate-100 shrink-0"
                title="Deselect (Esc)"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>
        )}

        {!isUiDisabled(disabledUi, 'touchControls') &&
          touchDetected &&
          !touchDismissed && (
            <TouchMoveControls
              dockCollapsed={dockCollapsed}
              onMoveChange={handleTouchMoveChange}
              onDismiss={() => setTouchDismissed(true)}
            />
          )}

        {contextLost && (
          <div className="absolute inset-0 z-30 flex items-center justify-center bg-[#07090e]/90 p-6 text-center">
            <div className="max-w-sm rounded-xl border border-slate-800 bg-slate-900 p-5">
              <p className="text-sm font-semibold text-slate-100">
                WebGL Context Suspended
              </p>
              <p className="mt-1.5 text-xs text-slate-400">
                The 3D graphics context was temporarily paused by the browser and will resume automatically.
              </p>
            </div>
          </div>
        )}
      </main>

      {!isUiDisabled(disabledUi, 'dock') && (
        <ControlDock
          collapsed={dockCollapsed}
          onToggleCollapse={handleToggleDock}
          fixtures={fixtures}
          activeFixtureId={activeFixture?.id ?? ''}
          onSelectFixture={handleSelectFixtureFromDock}
          onUpdateFixture={handleUpdateFixture}
          onRotateFixture={handleRotateFixtureYaw}
          onAddFixture={handleAddFixture}
          onDuplicateFixture={handleDuplicateFixture}
          onRemoveFixture={handleRemoveFixture}
          targets={targets}
          selectedTargetId={selectedTargetId}
          onSelectTarget={handleSelectTarget}
          onAddTarget={handleAddTarget}
          onRotateTarget={handleRotateTarget}
          onToggleTargetMotion={handleToggleTargetMotion}
          onToggleTargetHidden={handleToggleTargetHidden}
          onRenameTarget={handleRenameTarget}
          onRemoveTarget={handleRemoveTarget}
          onClearTargets={handleClearTargets}
          onRemoveAllSidewalks={handleRemoveAllSidewalks}
          builderTool={builderTool}
          builderRotationY={builderRotationY}
          builderLimits={builderLimits}
          builderStaticMode={builderStaticMode}
          onToggleBuilderStaticMode={() => setBuilderStaticMode((prev) => !prev)}
          onSelectBuilderTool={setBuilderTool}
          onRotateBuilderTool={handleRotateBuilderTool}
          onDragStartBuilderTool={handleDragStartBuilderTool}
          onDragEndBuilderTool={handleDragEndBuilderTool}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          stats={stats}
          activePresetId={activePresetId}
          onApplyPreset={handleApplyPreset}
          onCameraPreset={handleCameraPreset}
          controlsConfig={controlsConfig}
          onUpdateControlsConfig={setControlsConfig}
          onResetControlsConfig={handleResetControlsConfig}
          onExportSceneJson={handleExportSceneJson}
          onExportPhotometricCsv={handleExportPhotometricCsv}
          onExportSnapshotPng={handleExportSnapshotPng}
          onImportSceneFile={handleImportSceneFile}
          disabledUi={disabledUi}
          devMode={devMode}
          targetsLocked={targetsLocked}
        />
      )}

      {victoryCondition && victoryEvaluation.active && !victoryVisible && (
        <ChallengeHud
          title={activeChallenge?.title ?? victoryCondition.title ?? 'Lighting Objective'}
          tip={activeChallenge?.tip}
          evaluation={victoryEvaluation}
          onBackToChallenges={activeChallenge ? onOpenChallenges : undefined}
          onResetLevel={onResetLevel}
        />
      )}

      {victoryVisible && victoryCondition && victoryEvaluation.active && (
        <VictoryOverlay
          condition={victoryCondition}
          evaluation={victoryEvaluation}
          onContinue={() => {
            victoryDismissedRef.current = true;
            setVictoryVisible(false);
          }}
          onMainMenu={onOpenMenu}
          onBackToChallenges={activeChallenge ? onOpenChallenges : undefined}
          onNextChallenge={
            nextChallenge && onSelectChallenge
              ? () => onSelectChallenge(nextChallenge)
              : undefined
          }
          nextChallengeLabel={
            nextChallenge ? `Next: ${nextChallenge.title}` : undefined
          }
          onResetLevel={onResetLevel}
        />
      )}
    </div>
  );
}

type AppPage = 'menu' | 'game' | 'load' | 'challenges' | 'dev';

function getNormalizedRoute(): { page: AppPage; presetId?: string } {
  if (typeof window === 'undefined') {
    return { page: 'menu' };
  }
  const path = window.location.pathname.replace(/\/+$/, '') || '/';
  const params = new URLSearchParams(window.location.search);
  const rawPreset = params.get('preset') ?? undefined;
  const page: AppPage =
    path === '/game'
      ? 'game'
      : path === '/load'
        ? 'load'
        : path === '/challenges'
          ? 'challenges'
          : path === '/dev'
            ? 'dev'
            : 'menu';
  return {
    page,
    presetId: rawPreset,
  };
}

export default function App() {
  const [route, setRoute] = useState<{ page: AppPage; presetId?: string }>(() =>
    getNormalizedRoute(),
  );
  const [loadedScene, setLoadedScene] = useState<{
    key: number;
    data: ImportedSceneData;
    challenge?: ChallengeMap;
  } | null>(null);
  const [devMode, setDevMode] = useState<boolean>(() => isLuminaDevEnabled());

  useEffect(() => {
    installLuminaGlobal();
    setDevMode(isLuminaDevEnabled());
    const unsubDev = subscribeLuminaDevMode(setDevMode);
    const handlePopState = () => setRoute(getNormalizedRoute());
    window.addEventListener('popstate', handlePopState);
    return () => {
      unsubDev();
      window.removeEventListener('popstate', handlePopState);
    };
  }, []);

  const navigate = useCallback((url: string) => {
    window.history.pushState(null, '', url);
    setRoute(getNormalizedRoute());
  }, []);

  const handleLaunchChallenge = useCallback(
    (challenge: ChallengeMap) => {
      setLoadedScene({
        key: Date.now(),
        data: challenge.scene,
        challenge,
      });
      navigate('/game');
    },
    [navigate],
  );

  const handleResetLoadedScene = useCallback(() => {
    setLoadedScene((prev) =>
      prev ? { ...prev, key: Math.max(Date.now(), prev.key + 1) } : prev,
    );
  }, []);

  const [renderFps, setRenderFps] = useState<number | null>(null);

  const overlayTopClass =
    route.page === 'game'
      ? 'top-14'
      : route.page === 'dev'
        ? 'top-[76px]'
        : 'top-3';

  return (
    <>
      {route.page === 'game' ? (
        <SimulatorApp
          key={loadedScene ? `loaded-${loadedScene.key}` : (route.presetId ?? 'default')}
          initialPresetId={route.presetId}
          initialSceneData={loadedScene?.data}
          activeChallenge={loadedScene?.challenge}
          onRenderFpsChange={setRenderFps}
          onOpenMenu={() => {
            setLoadedScene(null);
            navigate('/');
          }}
          onOpenChallenges={() => {
            setLoadedScene(null);
            navigate('/challenges');
          }}
          onSelectChallenge={handleLaunchChallenge}
          onResetLevel={loadedScene ? handleResetLoadedScene : undefined}
        />
      ) : route.page === 'load' ? (
        <LoadGamePage
          onBackToMenu={() => navigate('/')}
          onSelectPreset={(presetId) => {
            setLoadedScene(null);
            navigate(`/game?preset=${encodeURIComponent(presetId)}`);
          }}
          onLoadScene={(scene) => {
            setLoadedScene({ key: Date.now(), data: scene });
            navigate('/game');
          }}
        />
      ) : route.page === 'challenges' ? (
        <ChallengesPage
          onBackToMenu={() => navigate('/')}
          onSelectChallenge={handleLaunchChallenge}
        />
      ) : route.page === 'dev' ? (
        <DevDocsPage
          onBackToMenu={() => navigate('/')}
          onLaunchGame={() => {
            setLoadedScene(null);
            navigate('/game');
          }}
        />
      ) : (
        <MainMenuPage
          onLaunchGame={() => {
            setLoadedScene(null);
            navigate('/game');
          }}
          onOpenLoad={() => navigate('/load')}
          onOpenChallenges={() => navigate('/challenges')}
          onOpenDev={() => navigate('/dev')}
        />
      )}
      <DevModeOverlay
        enabled={devMode}
        topOffsetClass={overlayTopClass}
        renderFps={route.page === 'game' ? renderFps : null}
      />
    </>
  );
}

