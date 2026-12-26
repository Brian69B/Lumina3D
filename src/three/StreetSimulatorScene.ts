import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {
  AmbientMode,
  BUILDING_DEFAULT_DIMENSIONS,
  BUILDING_DEFAULT_HEIGHTS,
  BuilderTool,
  CameraControlMode,
  CameraPresetId,
  CrossingWaypoint,
  DEFAULT_INPUT_CONTROLS,
  FIXTURE_MAX_X,
  FIXTURE_MAX_Z,
  getStraightRoadWidth,
  getTimeOfDayFromAmbientMode,
  getTimeOfDayKelvin,
  InputControlsConfig,
  isBuildingKind,
  DEFAULT_JUNCTION_ANGLE,
  getAdaptiveTurnMetrics,
  getJunctionGeometryMetrics,
  isAngledJunctionKind,
  normalizeTurnAngle,
  isMultiLaneRoadKind,
  isRoadOrPathKind,
  isVehicleKind,
  LIGHT_SENSOR_HEAD_HEIGHT,
  LightFixture,
  MAP_HALF_X,
  MAP_HALF_Z,
  MAX_TIME_OF_DAY,
  MIN_TIME_OF_DAY,
  MouseDragButton,
  normalizeJunctionAngle,
  normalizeRoadLanesPerDirection,
  PhotometricStats,
  SelectedSidewalkInfo,
  StreetRouteId,
  StreetTarget,
  TargetKind,
  ViewportSettings,
  WeatherMode,
} from '../types/lighting';
import {
  clamp,
  computeAngularFactorFromDeg,
  computeIlluminanceAtPoint,
  computePeakCandela,
  computeScenePhotometrics,
  degToRad,
  generatePedestrianCrossingPath,
  getAimDirection,
  getEffectiveAngleAtDeg,
  getEffectiveHalfAngleRad,
  getFixtureHex,
  getMaxEffectiveAngle,
  getNadirEffectiveAngle,
  getSectorAnglesSignature,
  hasCustomSectorAngles,
  kelvinToRgb,
} from '../utils/photometrics';
import {
  attachLuxOverlayToMaterial,
  attachLuxOverlayToObject,
  createLuxOverlayUniformState,
  disposeLuxOverlayState,
  LuxOverlayUniformState,
  updateLuxOverlayUniforms,
} from './luxHeatmapShader';
import {
  BikeRiderRefs,
  createBuilderGhostGroup,
  createStreetPoleRig,
  createStreetTargetGroup,
  disposeObject3DResources,
  getParkingLotOpenStalls,
  LightSensorRefs,
  MotoRiderRefs,
  ParkingStallSpec,
  PedestrianRigRefs,
  PoleVisualRefs,
  poseBikeRiderPedaling,
  setRoadSurfaceWetness,
  TrafficSignalMaterials,
  updateLightSensorBadge,
  updateStreetPoleRig,
  VehicleDoorRefs,
} from './proceduralModels';
import {
  createAsphaltTexture,
  createContactShadowTexture,
  createSidewalkTexture,
  disposeCachedRoadTextures,
  getRoadPathTexture,
  getTrafficCountdownTexture,
} from './textures';
import {
  getShieldTransmittanceAtDeg,
  isPointOnSidewalkSegment,
} from '../utils/photometrics';
import { SHIELD_SECTORS } from '../types/lighting';

interface LightRigEntry {
  spotLight: THREE.SpotLight;
  spotTarget: THREE.Object3D;
  pointLight: THREE.PointLight;
  poleRefs: PoleVisualRefs;
  goboTex: THREE.DataTexture | null;
  goboSignature: string;
}

type SignalAspect = 'green' | 'yellow' | 'red';

interface TrafficController {
  targetId: string;
  cx: number;
  cz: number;
  axisZX: number;
  axisZZ: number;
  axisXX: number;
  axisXZ: number;
  stopBarDist: number;
  cycleOffset: number;
}

interface TrafficSignalVisualBinding {
  targetId: string;
  controller: TrafficController;
  axis: 'axisZ' | 'axisX';
  lastAspect?: SignalAspect;
  lastCountdown?: number;
}

type VehicleParkingPhase =
  | 'approaching-lot'
  | 'entering-lot'
  | 'parked'
  | 'reversing-out'
  | 'exiting-lot';

type VehicleGasPhase =
  | 'approaching-station'
  | 'entering-station'
  | 'fueling'
  | 'reversing-out'
  | 'exiting-station';

type BuildingVisitPhase =
  | 'approaching-building'
  | 'entering-door'
  | 'inside'
  | 'exiting-door';

interface BuildingEntranceSpec {
  buildingId: string;
  buildingPos: { x: number; z: number; rotY: number };
  doorPos: { x: number; z: number };
  insidePos: { x: number; z: number };
  sidewalkPos: { x: number; z: number };
  nx: number;
  nz: number;
  walkNodeId: number;
}

interface AnimatedActorState {
  motion: 'walk' | 'drive';
  kind: TargetKind;
  routeId?: StreetRouteId;
  x: number;
  z: number;
  rotationY: number;
  phase: number;
  strideBlend: number;
  waypointIdx: number;
  halfLen: number;
  speed: number;
  currentSpeed: number;
  isYielding: boolean;
  lastPropPos: { x: number; z: number };
  lastPropRotY: number;
  graphNodeId?: number;
  subPath?: Array<{ x: number; z: number }>;
  subPathIdx?: number;
  roundaboutSteps?: number;
  roundaboutTargetSteps?: number;
  speedDriftTimer?: number;
  driverAggression?: number;
  driverCaution?: number;
  speedNoisePhase?: number;
  speedNoiseFreq?: number;
  driveReactionTimer?: number;
  driveWasStopped?: boolean;
  isBraking?: boolean;
  offGraphTurnRate?: number;
  offGraphTimer?: number;
  seekingRoad?: boolean;
  seekingSidewalk?: boolean;
  walkCurrNodeId?: number;
  walkPrevNodeId?: number;
  walkGoalX?: number;
  walkGoalZ?: number;
  walkIsCrosswalk?: boolean;
  crosswalkCommitted?: boolean;
  walkPauseTimer?: number;
  walkReactionTimer?: number;
  walkWasYielding?: boolean;
  walkIdleTime?: number;
  walkSeed?: number;
  walkLookYaw?: number;
  walkLookPitch?: number;
  walkProgressTimer?: number;
  walkProgressAnchorX?: number;
  walkProgressAnchorZ?: number;
  walkArcDist?: number;
  steerDirX?: number;
  steerDirZ?: number;
  walkJustWrapped?: boolean;
  crossingWaypoints?: CrossingWaypoint[];
  crossingStepIdx?: number;
  crossingCurbPaused?: boolean;
  lastCrossingPathRef?: CrossingWaypoint[];
  buildingVisitTimer?: number;
  buildingVisitPhase?: BuildingVisitPhase;
  visitBuildingId?: string;
  visitBuildingPose?: { x: number; z: number; rotationY: number };
  visitDoorPos?: { x: number; z: number };
  visitInsidePos?: { x: number; z: number };
  visitSidewalkPos?: { x: number; z: number };
  visitRouteNodes?: number[];
  visitStepIdx?: number;
  visitDwellTimer?: number;
  visitStuckCount?: number;
  parkingPhase?: VehicleParkingPhase;
  parkingLotId?: string;
  parkingStallIdx?: number;
  parkingStallYaw?: number;
  parkingExitAisleYaw?: number;
  parkingDwellTimer?: number;
  parkingPlannedEdges?: RoadGraphEdge[];
  parkingApproachTrimmedPoints?: Array<{ x: number; z: number }>;
  parkingOnFinalEdge?: boolean;
  parkingEntryWaypoints?: Array<{ x: number; z: number }>;
  parkingReverseWaypoints?: Array<{ x: number; z: number }>;
  parkingReverseIdx?: number;
  parkingReverseSegDist?: number;
  parkingReverseStartYaw?: number;
  parkingExitRejoinSubIdx?: number;
  parkingLotPose?: { x: number; z: number; rotationY: number };
  parkingTripTimer?: number;
  lastParkedAt?: number;
  gasPhase?: VehicleGasPhase;
  gasStationId?: string;
  gasStationBayYaw?: number;
  gasExitLaneYaw?: number;
  gasDwellTimer?: number;
  gasPlannedEdges?: RoadGraphEdge[];
  gasApproachTrimmedPoints?: Array<{ x: number; z: number }>;
  gasOnFinalEdge?: boolean;
  gasEntryWaypoints?: Array<{ x: number; z: number }>;
  gasReverseWaypoints?: Array<{ x: number; z: number }>;
  gasReverseIdx?: number;
  gasReverseSegDist?: number;
  gasReverseStartYaw?: number;
  gasExitRejoinSubIdx?: number;
  gasStationPose?: { x: number; z: number; rotationY: number; width: number; length: number };
  gasTripTimer?: number;
  lastRefueledAt?: number;
  busStopPhase?: 'stopped';
  busStopId?: string;
  busStopDwellTimer?: number;
  busStopCooldown?: number;
  lastBusStopId?: string;
  busBayOffset?: number;
  busBaySteerYaw?: number;
  busExitDist?: number;
  busExitStartOffset?: number;
  busDoorProgress?: number;
  busApproachStopId?: string;
  busPassengersTriggered?: boolean;
}

interface ParkedCarTimerState {
  timer: number;
  spawned: boolean;
  lotId: string;
  x: number;
  z: number;
  rotY: number;
}

interface SpawnedLotPedestrian {
  id: string;
  group: THREE.Group;
  pedRefs?: PedestrianRigRefs;
  ownerVehicleId: string;
  ownerLotId: string;
  x: number;
  z: number;
  rotationY: number;
  speed: number;
  currentSpeed: number;
  walkCycle: number;
  strideBlend: number;
  idleTime: number;
  walkSeed: number;
  phase:
    | 'stepping-out'
    | 'lot-exit'
    | 'to-building-graph'
    | 'to-building-sidewalk'
    | 'entering-building'
    | 'inside-building'
    | 'exiting-building'
    | 'to-car-graph'
    | 'to-car-lot'
    | 'entering-car'
    | 'walk-graph'
    | 'strolling'
    | 'fading-out';
  stepDirX: number;
  stepDirZ: number;
  stepTimer: number;
  goalX: number;
  goalZ: number;
  graphCurrNodeId?: number;
  graphPrevNodeId?: number;
  targetBuildingId?: string;
  targetRouteNodes?: number[];
  targetRouteIdx?: number;
  targetSidewalkPos?: { x: number; z: number };
  targetDoorPos?: { x: number; z: number };
  targetInsidePos?: { x: number; z: number };
  buildingsVisited?: number;
  returnDoorSide?: 'left' | 'right' | 'cargo';
  returnCarEntryPos?: { x: number; z: number };
  returnCarDoorPos?: { x: number; z: number };
  dwellTimer?: number;
  stallTimer?: number;
  steerDirX?: number;
  steerDirZ?: number;
  lifeTimer: number;
  spawnAge: number;
  fadeTimer: number;
}

export interface SceneCallbacks {
  onStatsUpdate: (stats: PhotometricStats) => void;
  onSelectFixture: (id: string) => void;
  onSelectTarget: (id: string | null) => void;
  onSelectSidewalk?: (info: SelectedSidewalkInfo | null) => void;
  onMoveTarget: (
    id: string,
    pos: { x: number; z: number; rotationY?: number },
  ) => void;
  onMoveFixture: (id: string, pos: { x: number; z: number }) => void;
  onPlaceBuilderItem: (
    tool: Exclude<BuilderTool, null>,
    pos: { x: number; z: number },
    rotationY: number,
    length?: number,
  ) => void;
  onRotateBuilderTool: () => void;
  onCancelBuilderTool: () => void;
  onRotateSelected?: (deltaRad: number) => void;
  onDeleteSelected?: () => void;
  onContextLostChange?: (lost: boolean) => void;
  onRenderFps?: (fps: number) => void;
}

// Module-level reusable math helpers (zero GC churn inside render loop)
const _vec3A = new THREE.Vector3();
const _vec3B = new THREE.Vector3();
const _vec3C = new THREE.Vector3();
const _quatA = new THREE.Quaternion();
const _mat4 = new THREE.Matrix4();
const _colorA = new THREE.Color();
const _euler = new THREE.Euler(0, 0, 0, 'YXZ');
const _spherical = new THREE.Spherical();
const _mouse = new THREE.Vector2();
const _groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);
const _dragHit = new THREE.Vector3();
const _pedMove = { x: 0, z: 0 };

function steerPedestrianAroundObb(
  out: { x: number; z: number },
  actorX: number,
  actorZ: number,
  dirX: number,
  dirZ: number,
  goalX: number,
  goalZ: number,
  cx: number,
  cz: number,
  rotY: number,
  hw: number,
  hl: number,
  steerPad: number,
  lookAhead: number,
  sideBias = 1,
): void {
  const ew = hw + steerPad;
  const el = hl + steerPad;
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);

  const rx = actorX - cx;
  const rz = actorZ - cz;
  const lx = rx * cosR - rz * sinR;
  const lz = rx * sinR + rz * cosR;

  const ax2 = actorX + dirX * lookAhead;
  const az2 = actorZ + dirZ * lookAhead;
  const rx2 = ax2 - cx;
  const rz2 = az2 - cz;
  const lx2 = rx2 * cosR - rz2 * sinR;
  const lz2 = rx2 * sinR + rz2 * cosR;

  if (
    Math.min(lx, lx2) > ew ||
    Math.max(lx, lx2) < -ew ||
    Math.min(lz, lz2) > el ||
    Math.max(lz, lz2) < -el
  ) {
    return;
  }

  let tMin = 0;
  let tMax = 1;
  const dlx = lx2 - lx;
  const dlz = lz2 - lz;
  if (Math.abs(dlx) < 1e-6) {
    if (lx < -ew || lx > ew) return;
  } else {
    const inv = 1 / dlx;
    let t1 = (-ew - lx) * inv;
    let t2 = (ew - lx) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return;
  }
  if (Math.abs(dlz) < 1e-6) {
    if (lz < -el || lz > el) return;
  } else {
    const inv = 1 / dlz;
    let t1 = (-el - lz) * inv;
    let t2 = (el - lz) * inv;
    if (t1 > t2) {
      const tmp = t1;
      t1 = t2;
      t2 = tmp;
    }
    tMin = Math.max(tMin, t1);
    tMax = Math.min(tMax, t2);
    if (tMin > tMax) return;
  }

  const insideNow = Math.abs(lx) < ew && Math.abs(lz) < el;
  const refLx = insideNow ? lx : lx + dlx * tMin;
  const refLz = insideNow ? lz : lz + dlz * tMin;
  const penX = ew - Math.abs(refLx);
  const penZ = el - Math.abs(refLz);

  const gdx = goalX - cx;
  const gdz = goalZ - cz;
  const glx = gdx * cosR - gdz * sinR;
  const glz = gdx * sinR + gdz * cosR;

  let nLocalX = 0;
  let nLocalZ = 0;
  let tLocalX = 0;
  let tLocalZ = 0;
  let pen = 0;
  if (penX < penZ) {
    nLocalX = refLx >= 0 ? 1 : -1;
    pen = penX;
    const sumZ = refLz + glz;
    tLocalZ = Math.abs(sumZ) < 0.28 ? sideBias : sumZ >= 0 ? 1 : -1;
  } else {
    nLocalZ = refLz >= 0 ? 1 : -1;
    pen = penZ;
    const sumX = refLx + glx;
    tLocalX = Math.abs(sumX) < 0.28 ? sideBias : sumX >= 0 ? 1 : -1;
  }

  const nx = nLocalX * cosR + nLocalZ * sinR;
  const nz = -nLocalX * sinR + nLocalZ * cosR;
  const tx = tLocalX * cosR + tLocalZ * sinR;
  const tz = -tLocalX * sinR + tLocalZ * cosR;

  const urgency = insideNow ? 1.0 : clamp(1.05 - tMin * 0.8, 0.25, 0.95);
  const cancelScale = insideNow ? 1.0 : clamp(1.15 - tMin * 1.1, 0.2, 1.0);
  const mDotN = out.x * nx + out.z * nz;
  if (mDotN < 0) {
    out.x -= nx * mDotN * cancelScale;
    out.z -= nz * mDotN * cancelScale;
  }
  if (insideNow && pen > steerPad * 0.35) {
    const outBias = Math.min(0.45, ((pen - steerPad * 0.35) / Math.max(steerPad, 0.1)) * 0.45);
    out.x += nx * outBias;
    out.z += nz * outBias;
  }
  const goalInsidePad = Math.abs(glx) < ew && Math.abs(glz) < el;
  const minTangential = (goalInsidePad ? 0.18 : 0.56) * urgency;
  const mDotT = out.x * tx + out.z * tz;
  if (mDotT < minTangential) {
    out.x += tx * (minTangential - mDotT);
    out.z += tz * (minTangential - mDotT);
  }
}

function steerPedestrianAroundCircle(
  out: { x: number; z: number },
  actorX: number,
  actorZ: number,
  dirX: number,
  dirZ: number,
  cx: number,
  cz: number,
  steerR: number,
  lookAhead: number,
  goalX?: number,
  goalZ?: number,
  sideBias = 1,
): void {
  const toObsX = cx - actorX;
  const toObsZ = cz - actorZ;
  const dNow = Math.hypot(toObsX, toObsZ);
  if (dNow > lookAhead + steerR) return;

  const proj = toObsX * dirX + toObsZ * dirZ;
  if (proj < -steerR * 0.4 && dNow >= steerR) return;

  const tClamped = clamp(proj, 0, lookAhead);
  const perpX = actorX + dirX * tClamped - cx;
  const perpZ = actorZ + dirZ * tClamped - cz;
  const dClosest = Math.hypot(perpX, perpZ);
  if (dClosest >= steerR && dNow >= steerR) return;

  const goalInsideCircle =
    goalX !== undefined &&
    goalZ !== undefined &&
    Math.hypot(goalX - cx, goalZ - cz) < steerR;
  const fallbackTx = -dirZ * sideBias;
  const fallbackTz = dirX * sideBias;
  const tx = dClosest > 0.14 ? perpX / dClosest : fallbackTx;
  const tz = dClosest > 0.14 ? perpZ / dClosest : fallbackTz;

  if (dNow < steerR) {
    const nx = dNow > 1e-3 ? (actorX - cx) / dNow : tx;
    const nz = dNow > 1e-3 ? (actorZ - cz) / dNow : tz;
    const mDotN = out.x * nx + out.z * nz;
    if (mDotN < 0) {
      out.x -= nx * mDotN;
      out.z -= nz * mDotN;
    }
    const inwardness = mDotN < 0 ? Math.min(1, -mDotN) : 0;
    const outPush = ((steerR - dNow) / steerR) * (0.28 + 0.42 * inwardness);
    const tangBias = goalInsideCircle ? 0.16 : 0.56;
    out.x += nx * outPush + tx * tangBias;
    out.z += nz * outPush + tz * tangBias;
  } else {
    const distFactor = clamp(1 - tClamped / (lookAhead + 0.1), 0.25, 1.0);
    const overlapFactor = clamp((steerR - dClosest) / steerR + 0.3, 0.2, 1.0);
    const steerAmt = distFactor * overlapFactor * (goalInsideCircle ? 0.35 : 0.92);
    out.x += tx * steerAmt;
    out.z += tz * steerAmt;
  }
}

function clampActorOutsideObb(
  actor: { x: number; z: number },
  cx: number,
  cz: number,
  rotY: number,
  hw: number,
  hl: number,
): void {
  const rx = actor.x - cx;
  const rz = actor.z - cz;
  if (Math.abs(rx) > hw + hl + 1.0 || Math.abs(rz) > hw + hl + 1.0) return;
  const cosR = Math.cos(rotY);
  const sinR = Math.sin(rotY);
  const lx = rx * cosR - rz * sinR;
  const lz = rx * sinR + rz * cosR;
  if (Math.abs(lx) < hw && Math.abs(lz) < hl) {
    const penX = hw - Math.abs(lx);
    const penZ = hl - Math.abs(lz);
    const clampedLX = penX <= penZ ? (lx >= 0 ? hw : -hw) : lx;
    const clampedLZ = penX <= penZ ? lz : (lz >= 0 ? hl : -hl);
    actor.x = cx + clampedLX * cosR + clampedLZ * sinR;
    actor.z = cz - clampedLX * sinR + clampedLZ * cosR;
  }
}

function clampActorOutsideCircle(
  actor: { x: number; z: number },
  cx: number,
  cz: number,
  minR: number,
): void {
  const ox = actor.x - cx;
  const oz = actor.z - cz;
  const dSq = ox * ox + oz * oz;
  if (dSq >= minR * minR) return;
  const d = Math.sqrt(dSq);
  if (d > 1e-4) {
    actor.x = cx + (ox / d) * minR;
    actor.z = cz + (oz / d) * minR;
  } else {
    actor.x = cx + minR;
  }
}

interface WalkGraphNode {
  id: number;
  x: number;
  z: number;
  roadId: string;
  isCorner: boolean;
  isSidewalkPath?: boolean;
  isPerimeter?: boolean;
  isStraightRoad?: boolean;
  outDirX?: number;
  outDirZ?: number;
}

interface WalkGraphEdge {
  toNodeId: number;
  isCrosswalk: boolean;
  isWrap?: boolean;
}

interface WalkGraph {
  nodes: WalkGraphNode[];
  edges: WalkGraphEdge[][];
}

interface RoadGraphNode {
  id: number;
  x: number;
  z: number;
  dirX: number;
  dirZ: number;
  roadId: string;
  isPerimeter: boolean;
}

interface RoadGraphEdge {
  toNodeId: number;
  points: Array<{ x: number; z: number }>;
  bikePoints?: Array<{ x: number; z: number }>;
  hasBikeLane?: boolean;
  isWrap?: boolean;
  isUTurn?: boolean;
  isRoundaboutStay?: boolean;
  isRoundaboutExit?: boolean;
  weight: number;
}

interface RoadLaneGraph {
  nodes: RoadGraphNode[];
  edges: RoadGraphEdge[][];
}

const ROAD_LANE_OFFSET = 2.15;

function buildRoadLaneGraph(roadEntries: RoadSpatialEntry[]): RoadLaneGraph {
  const nodes: RoadGraphNode[] = [];
  const edges: RoadGraphEdge[][] = [];

  interface PortBinding {
    roadId: string;
    inId: number;
    outId: number;
    px: number;
    pz: number;
    outDirX: number;
    outDirZ: number;
    isStraightRoad: boolean;
    connectedOut: boolean;
    connectedIn: boolean;
  }

  const portsList: PortBinding[] = [];

  const createNode = (
    wx: number,
    wz: number,
    wdx: number,
    wdz: number,
    roadId: string,
    isPerimeter = false,
  ): number => {
    const id = nodes.length;
    nodes.push({ id, x: wx, z: wz, dirX: wdx, dirZ: wdz, roadId, isPerimeter });
    edges.push([]);
    return id;
  };

  const pushWorldEdge = (
    fromId: number,
    toId: number,
    points: Array<{ x: number; z: number }>,
    opts: Partial<Omit<RoadGraphEdge, 'toNodeId' | 'points'>> = {},
  ) => {
    edges[fromId].push({
      toNodeId: toId,
      points,
      bikePoints: opts.bikePoints,
      hasBikeLane: opts.hasBikeLane,
      weight: opts.weight ?? 1.0,
      isWrap: opts.isWrap,
      isUTurn: opts.isUTurn,
      isRoundaboutStay: opts.isRoundaboutStay,
      isRoundaboutExit: opts.isRoundaboutExit,
    });
  };

  for (const entry of roadEntries) {
    const { target, cos, sin } = entry;
    const tx = target.position.x;
    const tz = target.position.z;
    const kind = target.kind;

    const toW = (lx: number, lz: number) => ({
      x: tx + lx * cos + lz * sin,
      z: tz - lx * sin + lz * cos,
    });
    const toD = (dx: number, dz: number) => ({
      x: dx * cos + dz * sin,
      z: -dx * sin + dz * cos,
    });

    const addLocalPort = (
      lx: number,
      lz: number,
      nx: number,
      nz: number,
      isStraightRoad = false,
    ): PortBinding => {
      const rx = -nz;
      const rz = nx;
      // Right-Hand Traffic: entering (-nx, -nz) uses left of outward normal (-rx, -rz);
      // exiting (+nx, +nz) uses right of outward normal (+rx, +rz).
      const wIn = toW(lx - rx * ROAD_LANE_OFFSET, lz - rz * ROAD_LANE_OFFSET);
      const wInDir = toD(-nx, -nz);
      const wOut = toW(lx + rx * ROAD_LANE_OFFSET, lz + rz * ROAD_LANE_OFFSET);
      const wOutDir = toD(nx, nz);
      const wPort = toW(lx, lz);
      const isPerim =
        Math.abs(wPort.x) >= MAP_HALF_X - 2.0 ||
        Math.abs(wPort.z) >= MAP_HALF_Z - 2.0;

      const inId = createNode(wIn.x, wIn.z, wInDir.x, wInDir.z, target.id, isPerim);
      const outId = createNode(wOut.x, wOut.z, wOutDir.x, wOutDir.z, target.id, isPerim);
      const binding: PortBinding = {
        roadId: target.id,
        inId,
        outId,
        px: wPort.x,
        pz: wPort.z,
        outDirX: wOutDir.x,
        outDirZ: wOutDir.z,
        isStraightRoad,
        connectedOut: false,
        connectedIn: false,
      };
      portsList.push(binding);
      return binding;
    };

    if (kind === 'road-2lane' || kind === 'road-crosswalk') {
      const halfL =
        kind === 'road-2lane' && target.length && target.length > 0
          ? target.length * 0.5
          : kind === 'road-crosswalk'
            ? 3.0
            : 4.0;
      const pE = addLocalPort(halfL, 0, 1, 0, true);
      const pW = addLocalPort(-halfL, 0, -1, 0, true);
      const hasBike = Boolean(target.hasBikeLane);
      if (hasBike) {
        const bikeOff = getStraightRoadWidth(target.lanesPerDirection) * 0.5 - 0.76;
        // Eastbound (+X) uses local +Z; Westbound (-X) uses local -Z
        const eStart = toW(-halfL, bikeOff);
        const eEnd = toW(halfL, bikeOff);
        const wStart = toW(halfL, -bikeOff);
        const wEnd = toW(-halfL, -bikeOff);
        pushWorldEdge(
          pW.inId,
          pE.outId,
          [{ x: nodes[pE.outId].x, z: nodes[pE.outId].z }],
          {
            hasBikeLane: true,
            bikePoints: [eStart, eEnd, { x: nodes[pE.outId].x, z: nodes[pE.outId].z }],
          },
        );
        pushWorldEdge(
          pE.inId,
          pW.outId,
          [{ x: nodes[pW.outId].x, z: nodes[pW.outId].z }],
          {
            hasBikeLane: true,
            bikePoints: [wStart, wEnd, { x: nodes[pW.outId].x, z: nodes[pW.outId].z }],
          },
        );
      } else {
        pushWorldEdge(pW.inId, pE.outId, [{ x: nodes[pE.outId].x, z: nodes[pE.outId].z }]);
        pushWorldEdge(pE.inId, pW.outId, [{ x: nodes[pW.outId].x, z: nodes[pW.outId].z }]);
      }
    } else if (kind === 'road-intersection') {
      const metrics = getJunctionGeometryMetrics(target.junctionAngle, 4.5);
      const d = metrics.armDist;
      const portSpecs: Array<[number, number, number, number]> = [
        [d, 0, 1, 0],
        [-metrics.ux * d, -metrics.uz * d, -metrics.ux, -metrics.uz],
        [-d, 0, -1, 0],
        [metrics.ux * d, metrics.uz * d, metrics.ux, metrics.uz],
      ];
      const localPorts = portSpecs.map(([lx, lz, nx, nz]) => addLocalPort(lx, lz, nx, nz));
      for (let i = 0; i < localPorts.length; i++) {
        for (let j = 0; j < localPorts.length; j++) {
          if (i === j) continue;
          const inNode = nodes[localPorts[i].inId];
          const outNode = nodes[localPorts[j].outId];
          const dot = inNode.dirX * outNode.dirX + inNode.dirZ * outNode.dirZ;
          if (dot > 0.9) {
            pushWorldEdge(inNode.id, outNode.id, [{ x: outNode.x, z: outNode.z }]);
          } else {
            const cross = inNode.dirX * outNode.dirZ - inNode.dirZ * outNode.dirX;
            const tProj =
              (outNode.x - inNode.x) * inNode.dirX + (outNode.z - inNode.z) * inNode.dirZ;
            const pts: Array<{ x: number; z: number }> = [];
            if (cross > 0.5 && tProj > 0.5 && tProj < 4.0) {
              // Right turn: swing tangent handles slightly deeper into the box so long buses/trucks clear the corner curb & signal pole cleanly
              const handle = Math.min(3.15, tProj + 0.58);
              const c1x = inNode.x + inNode.dirX * handle;
              const c1z = inNode.z + inNode.dirZ * handle;
              const c2x = outNode.x - outNode.dirX * handle;
              const c2z = outNode.z - outNode.dirZ * handle;
              for (let s = 1; s <= 10; s++) {
                const u = s / 10;
                const omt = 1 - u;
                const omt2 = omt * omt;
                const u2 = u * u;
                pts.push({
                  x: omt2 * omt * inNode.x + 3 * omt2 * u * c1x + 3 * omt * u2 * c2x + u2 * u * outNode.x,
                  z: omt2 * omt * inNode.z + 3 * omt2 * u * c1z + 3 * omt * u2 * c2z + u2 * u * outNode.z,
                });
              }
            } else {
              const ctrlX = inNode.x + inNode.dirX * tProj;
              const ctrlZ = inNode.z + inNode.dirZ * tProj;
              for (let s = 1; s <= 8; s++) {
                const u = s / 8;
                const omt = 1 - u;
                pts.push({
                  x: omt * omt * inNode.x + 2 * omt * u * ctrlX + u * u * outNode.x,
                  z: omt * omt * inNode.z + 2 * omt * u * ctrlZ + u * u * outNode.z,
                });
              }
            }
            pushWorldEdge(inNode.id, outNode.id, pts);
          }
        }
      }
    } else if (kind === 'road-turn-90') {
      const tm = getAdaptiveTurnMetrics(target.junctionAngle);
      const pW = addLocalPort(-tm.trimDist, 0, -1, 0);
      const pS = addLocalPort(tm.portBx, tm.portBz, tm.normBx, tm.normBz);
      const steps = Math.max(4, Math.round(6 * (tm.bendDeg / 90)));

      const innerPts: Array<{ x: number; z: number }> = [];
      const rInner = tm.radius - ROAD_LANE_OFFSET;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const ang = tm.endAng - u * tm.phi;
        innerPts.push(toW(tm.pivotX + rInner * Math.cos(ang), tm.pivotZ - rInner * Math.sin(ang)));
      }
      pushWorldEdge(pW.inId, pS.outId, innerPts);

      const outerPts: Array<{ x: number; z: number }> = [];
      const rOuter = tm.radius + ROAD_LANE_OFFSET;
      for (let i = 1; i <= steps; i++) {
        const u = i / steps;
        const ang = tm.startAng + u * tm.phi;
        outerPts.push(toW(tm.pivotX + rOuter * Math.cos(ang), tm.pivotZ - rOuter * Math.sin(ang)));
      }
      pushWorldEdge(pS.inId, pW.outId, outerPts);
    } else if (kind === 'road-curve-45') {
      const p0 = addLocalPort(-4.95, -2.05, -1, 0);
      const p1 = addLocalPort(
        -4.95 + 14.0 * Math.SQRT1_2,
        11.95 - 14.0 * Math.SQRT1_2,
        Math.SQRT1_2,
        -Math.SQRT1_2,
      );
      const rInner = 14.0 - ROAD_LANE_OFFSET;
      const fwdPts: Array<{ x: number; z: number }> = [];
      for (const u of [0.25, 0.5, 0.75, 1.0]) {
        const ang = Math.PI / 2 - u * (Math.PI / 4);
        fwdPts.push(toW(-4.95 + rInner * Math.cos(ang), 11.95 - rInner * Math.sin(ang)));
      }
      pushWorldEdge(p0.inId, p1.outId, fwdPts);

      const rOuter = 14.0 + ROAD_LANE_OFFSET;
      const revPts: Array<{ x: number; z: number }> = [];
      for (const u of [0.25, 0.5, 0.75, 1.0]) {
        const ang = Math.PI / 4 + u * (Math.PI / 4);
        revPts.push(toW(-4.95 + rOuter * Math.cos(ang), 11.95 - rOuter * Math.sin(ang)));
      }
      pushWorldEdge(p1.inId, p0.outId, revPts);
    } else if (kind === 'road-roundabout') {
      const armMask = entry.armMask ?? 15;
      const ringR = 6.75;
      const ringNodeIds: number[] = [];
      for (let k = 0; k < 8; k++) {
        const ang = (k * Math.PI) / 4;
        const wp = toW(Math.sin(ang) * ringR, Math.cos(ang) * ringR);
        const wd = toD(Math.cos(ang), -Math.sin(ang));
        ringNodeIds.push(createNode(wp.x, wp.z, wd.x, wd.z, target.id));
      }
      for (let k = 0; k < 8; k++) {
        const nextK = (k + 1) % 8;
        const midAng = ((k + 0.5) * Math.PI) / 4;
        const midW = toW(Math.sin(midAng) * ringR, Math.cos(midAng) * ringR);
        const nextNode = nodes[ringNodeIds[nextK]];
        pushWorldEdge(
          ringNodeIds[k],
          nextNode.id,
          [midW, { x: nextNode.x, z: nextNode.z }],
          { isRoundaboutStay: true, weight: 0.5 },
        );
      }

      const armDefs: Array<[number, number]> = [
        [8, 0], // South
        [1, 2], // East
        [2, 4], // North
        [4, 6], // West
      ];
      for (const [bit, armIdx] of armDefs) {
        if ((armMask & bit) === 0) continue;
        const ang = (armIdx * Math.PI) / 4;
        const radX = Math.sin(ang);
        const radZ = Math.cos(ang);
        const tanX = Math.cos(ang);
        const tanZ = -Math.sin(ang);
        const port = addLocalPort(10.0 * radX, 10.0 * radZ, radX, radZ);

        const nextRing = nodes[ringNodeIds[(armIdx + 1) % 8]];
        const mergeIn = toW(7.2 * radX + 3.2 * tanX, 7.2 * radZ + 3.2 * tanZ);
        pushWorldEdge(
          port.inId,
          nextRing.id,
          [mergeIn, { x: nextRing.x, z: nextRing.z }],
        );

        const prevRingId = ringNodeIds[(armIdx + 7) % 8];
        const mergeOut = toW(7.2 * radX - 3.2 * tanX, 7.2 * radZ - 3.2 * tanZ);
        const outNode = nodes[port.outId];
        pushWorldEdge(
          prevRingId,
          outNode.id,
          [mergeOut, { x: outNode.x, z: outNode.z }],
          { isRoundaboutExit: true, weight: 0.5 },
        );
      }
    } else if (kind === 'road-culdesac') {
      const ringR = 3.8;
      const ringNodeIds: number[] = [];
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2;
        const wp = toW(Math.sin(ang) * ringR, Math.cos(ang) * ringR);
        const wd = toD(Math.cos(ang), -Math.sin(ang));
        ringNodeIds.push(createNode(wp.x, wp.z, wd.x, wd.z, target.id));
      }
      for (let k = 0; k < 4; k++) {
        const nextK = (k + 1) % 4;
        const midAng = ((k + 0.5) * Math.PI) / 2;
        const midW = toW(Math.sin(midAng) * ringR, Math.cos(midAng) * ringR);
        const nextNode = nodes[ringNodeIds[nextK]];
        pushWorldEdge(
          ringNodeIds[k],
          nextNode.id,
          [midW, { x: nextNode.x, z: nextNode.z }],
          { isRoundaboutStay: true, weight: 0.55 },
        );
      }
      for (let k = 0; k < 4; k++) {
        const ang = (k * Math.PI) / 2;
        const radX = Math.sin(ang);
        const radZ = Math.cos(ang);
        const port = addLocalPort(6.0 * radX, 6.0 * radZ, radX, radZ);
        const nextRing = nodes[ringNodeIds[(k + 1) % 4]];
        pushWorldEdge(port.inId, nextRing.id, [{ x: nextRing.x, z: nextRing.z }]);
        const outNode = nodes[port.outId];
        pushWorldEdge(
          ringNodeIds[k],
          outNode.id,
          [{ x: outNode.x, z: outNode.z }],
          { isRoundaboutExit: true, weight: 0.45 },
        );
      }
    } else if (kind === 'road-deadend') {
      const pW = addLocalPort(-6.0, 0, -1, 0);
      const pts = [
        toW(-1.5, ROAD_LANE_OFFSET),
        toW(1.8, 2.8),
        toW(3.4, 0),
        toW(1.8, -2.8),
        toW(-1.5, -ROAD_LANE_OFFSET),
        { x: nodes[pW.outId].x, z: nodes[pW.outId].z },
      ];
      pushWorldEdge(pW.inId, pW.outId, pts);
    }
  }

  // Stitch flush-connected ports across distinct road targets
  for (let i = 0; i < portsList.length; i++) {
    const pA = portsList[i];
    for (let j = 0; j < portsList.length; j++) {
      if (i === j) continue;
      const pB = portsList[j];
      if (pA.roadId === pB.roadId) continue;
      if (Math.hypot(pA.px - pB.px, pA.pz - pB.pz) > 0.85) continue;
      if (pA.outDirX * pB.outDirX + pA.outDirZ * pB.outDirZ > -0.7) continue;

      const outA = nodes[pA.outId];
      const inB = nodes[pB.inId];
      const gap = Math.hypot(outA.x - inB.x, outA.z - inB.z);
      pushWorldEdge(
        outA.id,
        inB.id,
        gap > 0.15 ? [{ x: inB.x, z: inB.z }] : [],
      );
      pA.connectedOut = true;
      pB.connectedIn = true;
    }
  }

  // Pair open straight-road & perimeter ends to teleport vehicles straight to the opposite end of the street
  for (const pA of portsList) {
    if (pA.connectedOut) continue;
    const outNode = nodes[pA.outId];
    const inNode = nodes[pA.inId];

    let bestWrap: PortBinding | null = null;
    let bestPerpDist = Infinity;
    let bestSpanDist = -Infinity;
    for (const pB of portsList) {
      if (pB === pA || pB.connectedIn) continue;
      const inBNode = nodes[pB.inId];
      const bothPerimeter = outNode.isPerimeter && inBNode.isPerimeter;
      const bothStraight = pA.isStraightRoad && pB.isStraightRoad;
      if (!bothPerimeter && !bothStraight) continue;
      // Same travel direction (pB outward points opposite to pA outward)
      if (pA.outDirX * -pB.outDirX + pA.outDirZ * -pB.outDirZ < 0.85) continue;
      const dx = pB.px - pA.px;
      const dz = pB.pz - pA.pz;
      const fwd = dx * pA.outDirX + dz * pA.outDirZ;
      if (fwd > -14) continue;
      const perp = Math.abs(dx * -pA.outDirZ + dz * pA.outDirX);
      const span = -fwd;
      if (
        perp <= 3.2 &&
        (perp + 0.45 < bestPerpDist ||
          (Math.abs(perp - bestPerpDist) <= 0.45 && span > bestSpanDist))
      ) {
        bestPerpDist = perp;
        bestSpanDist = span;
        bestWrap = pB;
      }
    }
    if (bestWrap) {
      const dest = nodes[bestWrap.inId];
      pushWorldEdge(outNode.id, dest.id, [{ x: dest.x, z: dest.z }], {
        isWrap: true,
        weight: 1.0,
      });
      continue;
    }

    // Smooth in-road turnaround so cars never drive onto grass when a road ends mid-block
    const rightVecX = -pA.outDirZ;
    const rightVecZ = pA.outDirX;
    const outMid = {
      x: pA.px - pA.outDirX * 0.25 + rightVecX * (ROAD_LANE_OFFSET * 0.48),
      z: pA.pz - pA.outDirZ * 0.25 + rightVecZ * (ROAD_LANE_OFFSET * 0.48),
    };
    const apex = {
      x: pA.px - pA.outDirX * 0.55,
      z: pA.pz - pA.outDirZ * 0.55,
    };
    const inMid = {
      x: pA.px - pA.outDirX * 0.85 - rightVecX * (ROAD_LANE_OFFSET * 0.55),
      z: pA.pz - pA.outDirZ * 0.85 - rightVecZ * (ROAD_LANE_OFFSET * 0.55),
    };
    const inLaneTarget = {
      x: inNode.x + inNode.dirX * 1.25,
      z: inNode.z + inNode.dirZ * 1.25,
    };
    const inOutEdges = edges[inNode.id];
    if (inOutEdges.length > 0) {
      for (const nextEdge of inOutEdges) {
        if (nextEdge.isWrap || nextEdge.isUTurn) continue;
        pushWorldEdge(
          outNode.id,
          nextEdge.toNodeId,
          [outMid, apex, inMid, inLaneTarget, ...nextEdge.points],
          {
            isUTurn: true,
            weight: (outNode.isPerimeter ? 0.34 : 1.0) * nextEdge.weight,
          },
        );
      }
    } else {
      pushWorldEdge(outNode.id, inNode.id, [outMid, apex, inMid, inLaneTarget], {
        isUTurn: true,
        weight: outNode.isPerimeter ? 0.34 : 1.0,
      });
    }
  }

  return { nodes, edges };
}

function buildWalkGraph(
  roadEntries: RoadSpatialEntry[],
  allTargets: StreetTarget[] = [],
): WalkGraph {
  const nodes: WalkGraphNode[] = [];
  const edges: WalkGraphEdge[][] = [];

  const addNode = (
    wx: number,
    wz: number,
    roadId: string,
    isCorner = false,
    isSidewalkPath = false,
    isStraightRoad = false,
    outDirX?: number,
    outDirZ?: number,
  ): number => {
    const id = nodes.length;
    const isPerimeter =
      Math.abs(wx) >= MAP_HALF_X - 2.0 || Math.abs(wz) >= MAP_HALF_Z - 2.0;
    nodes.push({
      id,
      x: wx,
      z: wz,
      roadId,
      isCorner,
      isSidewalkPath,
      isPerimeter,
      isStraightRoad,
      outDirX,
      outDirZ,
    });
    edges.push([]);
    return id;
  };

  const addEdge = (a: number, b: number, isCrosswalk = false) => {
    if (a === b) return;
    if (!edges[a].some((e) => e.toNodeId === b)) {
      edges[a].push({ toNodeId: b, isCrosswalk });
    }
    if (!edges[b].some((e) => e.toNodeId === a)) {
      edges[b].push({ toNodeId: a, isCrosswalk });
    }
  };

  for (const entry of roadEntries) {
    const { target, cos, sin, hiddenSet } = entry;
    const tx = target.position.x;
    const tz = target.position.z;
    const kind = target.kind;
    const isStraightRoad = kind === 'road-2lane' || kind === 'road-crosswalk';
    const toW = (lx: number, lz: number) => ({
      x: tx + lx * cos + lz * sin,
      z: tz - lx * sin + lz * cos,
    });
    const toD = (dx: number, dz: number) => ({
      x: dx * cos + dz * sin,
      z: -dx * sin + dz * cos,
    });
    const addLocal = (
      lx: number,
      lz: number,
      isCorner = false,
      localOutX?: number,
      localOutZ?: number,
    ): number => {
      const p = toW(lx, lz);
      if (localOutX !== undefined && localOutZ !== undefined) {
        const wOut = toD(localOutX, localOutZ);
        return addNode(p.x, p.z, target.id, isCorner, false, isStraightRoad, wOut.x, wOut.z);
      }
      return addNode(p.x, p.z, target.id, isCorner, false, isStraightRoad);
    };

    if (kind === 'road-2lane' || kind === 'road-crosswalk') {
      const halfL =
        kind === 'road-2lane' && target.length && target.length > 0
          ? target.length * 0.5
          : kind === 'road-crosswalk'
            ? 3.0
            : 4.0;
      const halfW = getStraightRoadWidth(target.lanesPerDirection) * 0.5;
      const walkOff = halfW + 1.45;
      const nMid = !hiddenSet.has('north') ? addLocal(0, -walkOff) : -1;
      const sMid = !hiddenSet.has('south') ? addLocal(0, walkOff) : -1;
      if (nMid >= 0) {
        const nW = addLocal(-halfL, -walkOff, false, -1, 0);
        const nE = addLocal(halfL, -walkOff, false, 1, 0);
        addEdge(nW, nMid, false);
        addEdge(nMid, nE, false);
      }
      if (sMid >= 0) {
        const sW = addLocal(-halfL, walkOff, false, -1, 0);
        const sE = addLocal(halfL, walkOff, false, 1, 0);
        addEdge(sW, sMid, false);
        addEdge(sMid, sE, false);
      }
      if (kind === 'road-crosswalk' && nMid >= 0 && sMid >= 0) {
        addEdge(nMid, sMid, true);
      }
    } else if (kind === 'road-intersection') {
      const armMask = entry.armMask ?? 0;
      const hiddenCrosswalks = new Set(entry.target.hiddenCrosswalks ?? []);
      const corners: Record<'nw' | 'ne' | 'sw' | 'se', number> = {
        nw: -1,
        ne: -1,
        sw: -1,
        se: -1,
      };
      const specs: Array<['nw' | 'ne' | 'sw' | 'se', number, number, number]> = [
        ['nw', -5.95, -5.95, 2 | 8],
        ['ne', 5.95, -5.95, 1 | 8],
        ['sw', -5.95, 5.95, 2 | 4],
        ['se', 5.95, 5.95, 1 | 4],
      ];
      for (const [key, lx, lz, adjMask] of specs) {
        if (hiddenSet.has(key) || (armMask & adjMask) === 0) continue;
        const cId = addLocal(lx, lz, true);
        corners[key] = cId;
        const sx = Math.sign(lx);
        const sz = Math.sign(lz);
        addEdge(cId, addLocal(sx * 4.5, lz, false, sx, 0), false);
        addEdge(cId, addLocal(lx, sz * 4.5, false, 0, sz), false);
      }
      if (corners.nw >= 0 && corners.ne >= 0 && (armMask & 8) !== 0 && !hiddenCrosswalks.has('N')) {
        addEdge(corners.nw, corners.ne, true);
      }
      if (corners.sw >= 0 && corners.se >= 0 && (armMask & 4) !== 0 && !hiddenCrosswalks.has('S')) {
        addEdge(corners.sw, corners.se, true);
      }
      if (corners.nw >= 0 && corners.sw >= 0 && (armMask & 2) !== 0 && !hiddenCrosswalks.has('W')) {
        addEdge(corners.nw, corners.sw, true);
      }
      if (corners.ne >= 0 && corners.se >= 0 && (armMask & 1) !== 0 && !hiddenCrosswalks.has('E')) {
        addEdge(corners.ne, corners.se, true);
      }
    } else if (kind === 'road-roundabout') {
      const armMask = entry.armMask ?? 15;
      const openE = (armMask & 1) !== 0;
      const openN = (armMask & 2) !== 0;
      const openW = (armMask & 4) !== 0;
      const openS = (armMask & 8) !== 0;

      const q: Record<'nw' | 'ne' | 'sw' | 'se', number> = {
        nw: !hiddenSet.has('nw') ? addLocal(-7.85, -7.85, true) : -1,
        ne: !hiddenSet.has('ne') ? addLocal(7.85, -7.85, true) : -1,
        sw: !hiddenSet.has('sw') ? addLocal(-7.85, 7.85, true) : -1,
        se: !hiddenSet.has('se') ? addLocal(7.85, 7.85, true) : -1,
      };
      if (openE) {
        const neE = q.ne >= 0 ? addLocal(10.0, -5.95, false, 1, 0) : -1;
        const seE = q.se >= 0 ? addLocal(10.0, 5.95, false, 1, 0) : -1;
        if (neE >= 0) addEdge(q.ne, neE, false);
        if (seE >= 0) addEdge(q.se, seE, false);
      } else if (!hiddenSet.has('cap-E') && q.ne >= 0 && q.se >= 0) {
        const capE = addLocal(11.1, 0, true);
        addEdge(q.ne, capE, false);
        addEdge(capE, q.se, false);
      }
      if (openW) {
        const nwW = q.nw >= 0 ? addLocal(-10.0, -5.95, false, -1, 0) : -1;
        const swW = q.sw >= 0 ? addLocal(-10.0, 5.95, false, -1, 0) : -1;
        if (nwW >= 0) addEdge(q.nw, nwW, false);
        if (swW >= 0) addEdge(q.sw, swW, false);
      } else if (!hiddenSet.has('cap-W') && q.nw >= 0 && q.sw >= 0) {
        const capW = addLocal(-11.1, 0, true);
        addEdge(q.nw, capW, false);
        addEdge(capW, q.sw, false);
      }
      if (openN) {
        const nwN = q.nw >= 0 ? addLocal(-5.95, -10.0, false, 0, -1) : -1;
        const neN = q.ne >= 0 ? addLocal(5.95, -10.0, false, 0, -1) : -1;
        if (nwN >= 0) addEdge(q.nw, nwN, false);
        if (neN >= 0) addEdge(q.ne, neN, false);
      } else if (!hiddenSet.has('cap-N') && q.nw >= 0 && q.ne >= 0) {
        const capN = addLocal(0, -11.1, true);
        addEdge(q.nw, capN, false);
        addEdge(capN, q.ne, false);
      }
      if (openS) {
        const swS = q.sw >= 0 ? addLocal(-5.95, 10.0, false, 0, 1) : -1;
        const seS = q.se >= 0 ? addLocal(5.95, 10.0, false, 0, 1) : -1;
        if (swS >= 0) addEdge(q.sw, swS, false);
        if (seS >= 0) addEdge(q.se, seS, false);
      } else if (!hiddenSet.has('cap-S') && q.sw >= 0 && q.se >= 0) {
        const capS = addLocal(0, 11.1, true);
        addEdge(q.sw, capS, false);
        addEdge(capS, q.se, false);
      }
    } else if (kind === 'road-turn-90') {
      if (!hiddenSet.has('outer')) {
        const tm = getAdaptiveTurnMetrics(entry.target.junctionAngle);
        const r = tm.rOuter + 1.5;
        const midAng = (tm.startAng + tm.endAng) * 0.5;
        const a = addLocal(
          tm.pivotX + r * Math.cos(tm.endAng),
          tm.pivotZ - r * Math.sin(tm.endAng),
          false,
          -1,
          0,
        );
        const m = addLocal(tm.pivotX + r * Math.cos(midAng), tm.pivotZ - r * Math.sin(midAng), true);
        const b = addLocal(
          tm.pivotX + r * Math.cos(tm.startAng),
          tm.pivotZ - r * Math.sin(tm.startAng),
          false,
          tm.normBx,
          tm.normBz,
        );
        addEdge(a, m, false);
        addEdge(m, b, false);
      }
    } else if (kind === 'road-curve-45') {
      for (const [key, r] of [
        ['outer', 20.0],
        ['inner', 8.0],
      ] as const) {
        if (hiddenSet.has(key)) continue;
        const a = addLocal(
          -4.95 + r * Math.cos(Math.PI / 2),
          11.95 - r * Math.sin(Math.PI / 2),
          false,
          -1,
          0,
        );
        const m = addLocal(
          -4.95 + r * Math.cos(Math.PI * 0.375),
          11.95 - r * Math.sin(Math.PI * 0.375),
          true,
        );
        const b = addLocal(
          -4.95 + r * Math.cos(Math.PI / 4),
          11.95 - r * Math.sin(Math.PI / 4),
          false,
          Math.SQRT1_2,
          -Math.SQRT1_2,
        );
        addEdge(a, m, false);
        addEdge(m, b, false);
      }
    } else if (kind === 'road-deadend' && !hiddenSet.has('ring')) {
      const nW = addLocal(-6.0, -5.95, false, -1, 0);
      const sW = addLocal(-6.0, 5.95, false, -1, 0);
      const nArc = addLocal(2.0, -7.2);
      const eArc = addLocal(7.4, 0, true);
      const sArc = addLocal(2.0, 7.2);
      addEdge(nW, nArc, false);
      addEdge(nArc, eArc, false);
      addEdge(eArc, sArc, false);
      addEdge(sArc, sW, false);
    }
  }

  // Include standalone path-sidewalk & raised sidewalk segments in the pedestrian walk graph
  for (const target of allTargets) {
    if (target.kind !== 'path-sidewalk' && target.kind !== 'path-raised-sidewalk') continue;
    const cos = Math.cos(target.rotationY);
    const sin = Math.sin(target.rotationY);
    const toSW = (lx: number, lz: number) => ({
      x: target.position.x + lx * cos + lz * sin,
      z: target.position.z - lx * sin + lz * cos,
    });
    if (target.junctionType) {
      const pM = toSW(0, 0);
      addNode(pM.x, pM.z, target.id, false, true);
      continue;
    }
    const halfL = (target.length && target.length > 0 ? target.length : 8.0) * 0.5;
    const reach = Math.max(0, halfL - 0.8);
    const pM = toSW(0, 0);
    const idM = addNode(pM.x, pM.z, target.id, false, true);
    if (reach >= 0.6) {
      const pW = toSW(-reach, 0);
      const pE = toSW(reach, 0);
      const idW = addNode(pW.x, pW.z, target.id, false, true);
      const idE = addNode(pE.x, pE.z, target.id, false, true);
      addEdge(idW, idM, false);
      addEdge(idM, idE, false);
    }
  }

  // Stitch adjacent sidewalk nodes across distinct road pieces (avoiding roadway crossings)
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i];
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j];
      if (a.roadId === b.roadId) continue;
      const stitchDist = a.isSidewalkPath || b.isSidewalkPath ? 1.85 : 1.05;
      if (Math.hypot(a.x - b.x, a.z - b.z) > stitchDist) continue;
      const mx = (a.x + b.x) * 0.5;
      const mz = (a.z + b.z) * 0.5;
      if (isPointInsideModularRoadway(mx, mz, roadEntries)) continue;
      addEdge(a.id, b.id, false);
    }
  }

  // Pair open street-end sidewalk terminals so pedestrians teleport smoothly to the opposite end of the street
  const openTerminals = nodes.filter(
    (n) =>
      !n.isSidewalkPath &&
      n.outDirX !== undefined &&
      n.outDirZ !== undefined &&
      edges[n.id].length === 1 &&
      !edges[n.id][0].isCrosswalk,
  );
  for (const nA of openTerminals) {
    const outAX = nA.outDirX!;
    const outAZ = nA.outDirZ!;
    let bestWrap: WalkGraphNode | null = null;
    let bestPerpDist = Infinity;
    let bestSpanDist = -Infinity;

    for (const nB of openTerminals) {
      if (nB.id === nA.id) continue;
      const bothPerimeter = Boolean(nA.isPerimeter && nB.isPerimeter);
      const bothStraight = Boolean(nA.isStraightRoad && nB.isStraightRoad);
      if (!bothPerimeter && !bothStraight) continue;
      const outBX = nB.outDirX!;
      const outBZ = nB.outDirZ!;
      // Matching travel direction across the corridor (nB outward points opposite to nA outward)
      if (outAX * -outBX + outAZ * -outBZ < 0.85) continue;
      const dx = nB.x - nA.x;
      const dz = nB.z - nA.z;
      const fwd = dx * outAX + dz * outAZ;
      if (fwd > -14) continue;
      const perp = Math.abs(dx * -outAZ + dz * outAX);
      const span = -fwd;
      if (
        perp <= 2.2 &&
        (perp + 0.45 < bestPerpDist ||
          (Math.abs(perp - bestPerpDist) <= 0.45 && span > bestSpanDist))
      ) {
        bestPerpDist = perp;
        bestSpanDist = span;
        bestWrap = nB;
      }
    }

    if (bestWrap && !edges[nA.id].some((e) => e.toNodeId === bestWrap!.id)) {
      edges[nA.id].push({
        toNodeId: bestWrap.id,
        isCrosswalk: false,
        isWrap: true,
      });
    }
  }

  return { nodes, edges };
}

function getActorHalfLength(kind: TargetKind): number {
  switch (kind) {
    case 'bike':
      return 0.9;
    case 'motorcycle':
      return 1.1;
    case 'sedan':
      return 2.25;
    case 'van':
      return 2.6;
    case 'truck':
      return 3.45;
    case 'bus':
      return 4.65;
    default:
      return 0.5;
  }
}

function getActorHalfWidth(kind: TargetKind): number {
  switch (kind) {
    case 'bike':
      return 0.35;
    case 'motorcycle':
      return 0.45;
    case 'sedan':
      return 0.95;
    case 'van':
      return 1.05;
    case 'truck':
      return 1.18;
    case 'bus':
      return 1.22;
    default:
      return 0.85;
  }
}

function getActorBaseSpeed(kind: TargetKind, rotY: number): number {
  switch (kind) {
    case 'pedestrian':
      return 1.55;
    case 'bike':
      return 3.9;
    case 'motorcycle':
      return 14.5;
    case 'sedan':
      return Math.cos(rotY) >= 0 ? 12.2 : 13.4;
    case 'van':
      return 11.0;
    case 'truck':
      return 9.5;
    case 'bus':
      return 9.0;
    default:
      return 0;
  }
}

const ROAD_PORT_DIMS: Partial<Record<TargetKind, { halfL: number; halfW: number }>> = {
  'road-2lane': { halfL: 4.0, halfW: 4.5 },
  'road-intersection': { halfL: 4.5, halfW: 4.5 },
  'road-turn-90': { halfL: 6.0, halfW: 6.0 },
  'road-curve-45': { halfL: 7.5, halfW: 5.5 },
  'road-crosswalk': { halfL: 3.0, halfW: 4.5 },
  'road-roundabout': { halfL: 10.0, halfW: 10.0 },
  'road-culdesac': { halfL: 6.0, halfW: 6.0 },
  'road-deadend': { halfL: 6.0, halfW: 6.0 },
  'path-sidewalk': { halfL: 4.0, halfW: 1.5 },
  'path-raised-sidewalk': { halfL: 4.0, halfW: 1.25 },
  'path-bike': { halfL: 4.0, halfW: 1.2 },
  'path-cobble': { halfL: 3.0, halfW: 3.0 },
  'path-gravel': { halfL: 4.0, halfW: 1.1 },
};

interface SegmentPort {
  ox: number;
  oz: number;
  nx: number;
  nz: number;
}

function getSegmentLocalPorts(
  kind: TargetKind,
  rotY: number,
  length?: number,
  junctionType?: 'cross' | 'tee' | 'corner',
  junctionAngle?: number,
): SegmentPort[] {
  const dims = ROAD_PORT_DIMS[kind];
  if (!dims) return [];
  const cos = Math.cos(rotY);
  const sin = Math.sin(rotY);
  const isCustomLenKind =
    kind === 'road-2lane' ||
    kind === 'path-sidewalk' ||
    kind === 'path-raised-sidewalk' ||
    kind === 'path-bike' ||
    kind === 'path-gravel';
  const halfL = isCustomLenKind && length && length > 0 ? length * 0.5 : dims.halfL;

  let raw: Array<[number, number, number, number]>;
  if (kind === 'road-intersection') {
    const m = getJunctionGeometryMetrics(junctionAngle, 4.5);
    const d = m.armDist;
    raw = [
      [d, 0, 1, 0],
      [-d, 0, -1, 0],
      [m.ux * d, m.uz * d, m.ux, m.uz],
      [-m.ux * d, -m.uz * d, -m.ux, -m.uz],
    ];
  } else if (kind === 'road-turn-90') {
    const tm = getAdaptiveTurnMetrics(junctionAngle);
    raw = [
      [-tm.trimDist, 0, -1, 0],
      [tm.portBx, tm.portBz, tm.normBx, tm.normBz],
    ];
  } else if (kind === 'road-curve-45') {
    raw = [
      [-4.95, -2.05, -1, 0],
      [4.95, 2.05, Math.SQRT1_2, Math.SQRT1_2],
    ];
  } else if (kind === 'road-deadend') {
    raw = [[-6.0, 0, -1, 0]];
  } else if (junctionType === 'tee') {
    raw = [
      [dims.halfW, 0, 1, 0],
      [-dims.halfW, 0, -1, 0],
      [0, dims.halfW, 0, 1],
    ];
  } else if (junctionType === 'corner') {
    raw = [
      [-dims.halfW, 0, -1, 0],
      [0, dims.halfW, 0, 1],
    ];
  } else if (junctionType === 'cross') {
    raw = [
      [dims.halfW, 0, 1, 0],
      [-dims.halfW, 0, -1, 0],
      [0, dims.halfW, 0, 1],
      [0, -dims.halfW, 0, -1],
    ];
  } else {
    raw = [
      [halfL, 0, 1, 0],
      [-halfL, 0, -1, 0],
      [0, dims.halfW, 0, 1],
      [0, -dims.halfW, 0, -1],
    ];
  }

  return raw.map(([lx, lz, lnx, lnz]) => ({
    ox: lx * cos + lz * sin,
    oz: -lx * sin + lz * cos,
    nx: lnx * cos + lnz * sin,
    nz: -lnx * sin + lnz * cos,
  }));
}

interface RoadSpatialEntry {
  target: StreetTarget;
  cos: number;
  sin: number;
  maxRadiusSq: number;
  armMask?: number;
  intersectionLegYaws?: Partial<Record<'E' | 'W' | 'S' | 'N', number>>;
  hiddenSet: Set<string>;
}

function getRoundaboutArmMask(rbTarget: StreetTarget, allTargets: StreetTarget[]): number {
  const cos = Math.cos(rbTarget.rotationY);
  const sin = Math.sin(rbTarget.rotationY);
  const armSpecs: Array<[number, number, number, number, number]> = [
    [1, 10, 0, 1, 0],
    [2, 0, -10, 0, -1],
    [4, -10, 0, -1, 0],
    [8, 0, 10, 0, 1],
  ];

  let mask = 0;
  let connectedCount = 0;

  for (const [bit, lx, lz, lnx, lnz] of armSpecs) {
    const px = rbTarget.position.x + lx * cos + lz * sin;
    const pz = rbTarget.position.z - lx * sin + lz * cos;
    const nx = lnx * cos + lnz * sin;
    const nz = -lnx * sin + lnz * cos;

    let connected = false;
    for (const other of allTargets) {
      if (other.id === rbTarget.id || !ROAD_PORT_DIMS[other.kind]) continue;
      const otherPorts = getSegmentLocalPorts(
        other.kind,
        other.rotationY,
        other.length,
        other.junctionType,
        other.junctionAngle,
      );
      for (const tp of otherPorts) {
        if (tp.nx * nx + tp.nz * nz > -0.7) continue;
        const ox = other.position.x + tp.ox;
        const oz = other.position.z + tp.oz;
        if (Math.hypot(ox - px, oz - pz) <= 0.65) {
          connected = true;
          break;
        }
      }
      if (connected) break;
    }

    if (connected) {
      mask |= bit;
      connectedCount++;
    }
  }

  return connectedCount >= 2 ? mask : 15;
}

function getIntersectionConnectionInfo(
  intTarget: StreetTarget,
  allTargets: StreetTarget[],
): { armMask: number; legYaws: Partial<Record<'E' | 'W' | 'S' | 'N', number>> } {
  const m = getJunctionGeometryMetrics(intTarget.junctionAngle, 4.5);
  const d = m.armDist;
  const cos = Math.cos(intTarget.rotationY);
  const sin = Math.sin(intTarget.rotationY);
  const armSpecs: Array<[number, 'E' | 'W' | 'S' | 'N', number, number, number, number]> = [
    [1, 'E', d, 0, 1, 0],
    [2, 'W', -d, 0, -1, 0],
    [4, 'S', m.ux * d, m.uz * d, m.ux, m.uz],
    [8, 'N', -m.ux * d, -m.uz * d, -m.ux, -m.uz],
  ];

  let armMask = 0;
  const legYaws: Partial<Record<'E' | 'W' | 'S' | 'N', number>> = {};
  for (const [bit, dir, lx, lz, lnx, lnz] of armSpecs) {
    const px = intTarget.position.x + lx * cos + lz * sin;
    const pz = intTarget.position.z - lx * sin + lz * cos;
    const nx = lnx * cos + lnz * sin;
    const nz = -lnx * sin + lnz * cos;

    let bestDist = Infinity;
    let bestYaw: number | undefined;
    for (const other of allTargets) {
      if (other.id === intTarget.id || !other.kind.startsWith('road-') || !ROAD_PORT_DIMS[other.kind]) {
        continue;
      }
      const otherPorts = getSegmentLocalPorts(
        other.kind,
        other.rotationY,
        other.length,
        other.junctionType,
        other.junctionAngle,
      );
      for (const tp of otherPorts) {
        if (tp.nx * nx + tp.nz * nz > -0.7) continue;
        const ox = other.position.x + tp.ox;
        const oz = other.position.z + tp.oz;
        const dist = Math.hypot(ox - px, oz - pz);
        if (dist <= 0.9 && dist < bestDist) {
          bestDist = dist;
          // Convert connected road's outward direction (-tp.nx, -tp.nz) into junction local space
          const outX = -tp.nx;
          const outZ = -tp.nz;
          const ldx = outX * cos - outZ * sin;
          const ldz = outX * sin + outZ * cos;
          bestYaw = Math.atan2(ldx, ldz);
        }
      }
    }

    if (bestYaw !== undefined) {
      armMask |= bit;
      legYaws[dir] = bestYaw;
    }
  }

  return { armMask, legYaws };
}

function getRoadSpatialRadius(
  kind: TargetKind,
  length?: number,
  lanesPerDirection?: number,
  junctionAngle?: number,
): number {
  switch (kind) {
    case 'road-2lane': {
      const halfW = getStraightRoadWidth(lanesPerDirection) * 0.5;
      return Math.hypot((length && length > 0 ? length * 0.5 : 4.0) + 1.0, halfW + 3.0) + 1.5;
    }
    case 'road-crosswalk': {
      const halfW = getStraightRoadWidth(lanesPerDirection) * 0.5;
      return Math.hypot(4.0, halfW + 3.0) + 1.5;
    }
    case 'road-roundabout':
      return 15.0;
    case 'road-curve-45':
      return 18.0;
    case 'road-turn-90': {
      const tm = getAdaptiveTurnMetrics(junctionAngle);
      return Math.max(15.0, tm.trimDist + 9.0);
    }
    case 'road-deadend':
    case 'road-culdesac':
      return 11.5;
    default:
      return 10.5;
  }
}

function toRoadLocal(
  wx: number,
  wz: number,
  entry: RoadSpatialEntry,
): { lx: number; lz: number } {
  const dx = wx - entry.target.position.x;
  const dz = wz - entry.target.position.z;
  return {
    lx: dx * entry.cos - dz * entry.sin,
    lz: dx * entry.sin + dz * entry.cos,
  };
}

function isPointInsideRoadTargetLocal(
  kind: TargetKind,
  lx: number,
  lz: number,
  armMask = 15,
  length?: number,
  lanesPerDirection?: number,
  junctionAngle?: number,
): boolean {
  switch (kind) {
    case 'road-2lane': {
      const halfL = length && length > 0 ? length * 0.5 : 4.0;
      const halfW = getStraightRoadWidth(lanesPerDirection) * 0.5;
      return Math.abs(lx) <= halfL + 0.04 && Math.abs(lz) <= halfW + 0.04;
    }
    case 'road-intersection': {
      if (normalizeJunctionAngle(junctionAngle) === DEFAULT_JUNCTION_ANGLE) {
        return (
          Math.hypot(lx, lz) <= 4.54 ||
          ((armMask & 1) !== 0 && lx >= 0 && lx <= 7.92 && Math.abs(lz) <= 4.54) ||
          ((armMask & 2) !== 0 && lx <= 0 && lx >= -7.92 && Math.abs(lz) <= 4.54) ||
          ((armMask & 4) !== 0 && lz >= 0 && lz <= 7.92 && Math.abs(lx) <= 4.54) ||
          ((armMask & 8) !== 0 && lz <= 0 && lz >= -7.92 && Math.abs(lx) <= 4.54)
        );
      }
      const m = getJunctionGeometryMetrics(junctionAngle, 4.5);
      const maxArm = m.armDist + 0.04;
      const along = lx * m.ux + lz * m.uz;
      const across = Math.abs(lx * m.uz - lz * m.ux);
      return (
        Math.hypot(lx, lz) <= 4.54 ||
        ((armMask & 1) !== 0 && lx >= 0 && lx <= maxArm && Math.abs(lz) <= 4.54) ||
        ((armMask & 2) !== 0 && lx <= 0 && lx >= -maxArm && Math.abs(lz) <= 4.54) ||
        ((armMask & 4) !== 0 && along >= 0 && along <= maxArm && across <= 4.54) ||
        ((armMask & 8) !== 0 && along <= 0 && along >= -maxArm && across <= 4.54)
      );
    }
    case 'road-crosswalk': {
      const halfW = getStraightRoadWidth(lanesPerDirection) * 0.5;
      return Math.abs(lx) <= 3.04 && Math.abs(lz) <= halfW + 0.04;
    }
    case 'road-turn-90': {
      const tm = getAdaptiveTurnMetrics(junctionAngle);
      const dx = lx - tm.pivotX;
      const dz = -(lz - tm.pivotZ);
      const r = Math.hypot(dx, dz);
      if (r < tm.rInner - 0.04 || r > tm.rOuter + 0.04) return false;
      const ang = Math.atan2(dz, dx);
      return ang >= tm.startAng - 0.02 && ang <= tm.endAng + 0.02;
    }
    case 'road-curve-45': {
      const dx = lx + 4.95;
      const dz = -(lz - 11.95);
      const r = Math.hypot(dx, dz);
      if (r < 9.46 || r > 18.54) return false;
      const ang = Math.atan2(dz, dx);
      return ang >= Math.PI / 4 - 0.02 && ang <= Math.PI / 2 + 0.02;
    }
    case 'road-roundabout':
      if (Math.hypot(lx, lz) <= 9.68) return true;
      if ((armMask & 1) !== 0 && lx >= 0 && lx <= 10.04 && Math.abs(lz) <= 4.54) return true;
      if ((armMask & 2) !== 0 && lz <= 0 && lz >= -10.04 && Math.abs(lx) <= 4.54) return true;
      if ((armMask & 4) !== 0 && lx <= 0 && lx >= -10.04 && Math.abs(lz) <= 4.54) return true;
      if ((armMask & 8) !== 0 && lz >= 0 && lz <= 10.04 && Math.abs(lx) <= 4.54) return true;
      return false;
    case 'road-culdesac':
      return Math.hypot(lx, lz) <= 6.06;
    case 'road-deadend':
      return (
        Math.hypot(lx, lz) <= 6.06 ||
        (lx >= -6.04 && lx <= 0 && Math.abs(lz) <= 4.54)
      );
    default:
      return false;
  }
}

function getSidewalkPartKeyLocal(
  kind: TargetKind,
  lx: number,
  lz: number,
  armMask = 15,
  length?: number,
  lanesPerDirection?: number,
  junctionAngle?: number,
): string | null {
  const ax = Math.abs(lx);
  const az = Math.abs(lz);
  switch (kind) {
    case 'road-2lane': {
      const halfL = length && length > 0 ? length * 0.5 : 4.0;
      const halfW = getStraightRoadWidth(lanesPerDirection) * 0.5;
      if (ax > halfL || az < halfW + 0.24 || az > halfW + 2.74) return null;
      return lz < 0 ? 'north' : 'south';
    }
    case 'road-crosswalk': {
      const halfW = getStraightRoadWidth(lanesPerDirection) * 0.5;
      if (ax > 3.0 || az < halfW + 0.24 || az > halfW + 2.74) return null;
      return lz < 0 ? 'north' : 'south';
    }
    case 'road-intersection':
      if (ax >= 4.5 && ax <= 7.24 && az >= 4.5 && az <= 7.24 && !(ax < 4.74 && az < 4.74)) {
        const adjMask = (lx < 0 ? 2 : 1) | (lz < 0 ? 8 : 4);
        if ((armMask & adjMask) === 0) return null;
        return `${lz < 0 ? 'n' : 's'}${lx < 0 ? 'w' : 'e'}`;
      }
      return null;
    case 'road-turn-90': {
      const tm = getAdaptiveTurnMetrics(junctionAngle);
      const dx = lx - tm.pivotX;
      const dz = -(lz - tm.pivotZ);
      const r = Math.hypot(dx, dz);
      const ang = Math.atan2(dz, dx);
      if (ang < tm.startAng || ang > tm.endAng) return null;
      if (r >= tm.rOuter + 0.24 && r <= tm.rOuter + 2.74) return 'outer';
      if (r >= Math.max(0, tm.rInner - 2.74) && r <= tm.rInner - 0.24) return 'inner';
      return null;
    }
    case 'road-curve-45': {
      const dx = lx + 4.95;
      const dz = -(lz - 11.95);
      const r = Math.hypot(dx, dz);
      const ang = Math.atan2(dz, dx);
      if (ang < Math.PI / 4 || ang > Math.PI / 2) return null;
      if (r >= 6.76 && r <= 9.26) return 'inner';
      if (r >= 18.74 && r <= 21.24) return 'outer';
      return null;
    }
    case 'road-roundabout': {
      const r = Math.hypot(lx, lz);
      if (r < 9.85 || r > 12.35) return null;
      const openE = (armMask & 1) !== 0;
      const openN = (armMask & 2) !== 0;
      const openW = (armMask & 4) !== 0;
      const openS = (armMask & 8) !== 0;
      if (az < 4.74) {
        if (lx > 0) return openE ? null : 'cap-E';
        if (lx < 0) return openW ? null : 'cap-W';
        return null;
      }
      if (ax < 4.74) {
        if (lz < 0) return openN ? null : 'cap-N';
        if (lz > 0) return openS ? null : 'cap-S';
        return null;
      }
      if ((lx > 10.0 && openE) || (lx < -10.0 && openW)) return null;
      if ((lz < -10.0 && openN) || (lz > 10.0 && openS)) return null;
      return `${lz < 0 ? 'n' : 's'}${lx < 0 ? 'w' : 'e'}`;
    }
    case 'road-culdesac': {
      const r = Math.hypot(lx, lz);
      return r >= 6.19 && r <= 8.69 ? 'ring' : null;
    }
    case 'road-deadend': {
      if (lx >= -6.0 && lx <= -3.96 && az >= 4.74 && az <= 7.24) return 'ring';
      if (lx < -3.96) return null;
      const r = Math.hypot(lx, lz);
      if (r < 6.18 || r > 8.68) return null;
      const thetaNeck = Math.asin(4.74 / 6.18);
      return Math.abs(Math.atan2(lz, lx)) <= Math.PI - thetaNeck + 0.01 ? 'ring' : null;
    }
    default:
      return null;
  }
}

function isPointInsideTargetSidewalkLocal(
  kind: TargetKind,
  lx: number,
  lz: number,
  armMask = 15,
  length?: number,
  hiddenSet?: Set<string>,
  lanesPerDirection?: number,
  junctionAngle?: number,
): boolean {
  const partKey = getSidewalkPartKeyLocal(
    kind,
    lx,
    lz,
    armMask,
    length,
    lanesPerDirection,
    junctionAngle,
  );
  if (!partKey) return false;
  return !hiddenSet || !hiddenSet.has(partKey);
}

interface RoadConnectorEntry {
  ownerId: string;
  kind: 'parking-driveway' | 'gas-station-driveway';
  startX: number;
  startZ: number;
  endX: number;
  endZ: number;
  dirX: number;
  dirZ: number;
  perpX: number;
  perpZ: number;
  halfWidth: number;
  length: number;
  corners: Array<{ x: number; z: number }>;
}

function isPointInsideModularRoadway(
  wx: number,
  wz: number,
  roadEntries: RoadSpatialEntry[],
): boolean {
  for (let i = 0; i < roadEntries.length; i++) {
    const entry = roadEntries[i];
    const dx = wx - entry.target.position.x;
    const dz = wz - entry.target.position.z;
    if (dx * dx + dz * dz > entry.maxRadiusSq) continue;
    const { lx, lz } = toRoadLocal(wx, wz, entry);
    if (
      isPointInsideRoadTargetLocal(
        entry.target.kind,
        lx,
        lz,
        entry.armMask,
        entry.target.length,
        entry.target.lanesPerDirection,
        entry.target.junctionAngle,
      )
    ) {
      return true;
    }
  }
  return false;
}

function isPointInsideParkingLotPad(
  wx: number,
  wz: number,
  targets: StreetTarget[],
): boolean {
  for (let i = 0; i < targets.length; i++) {
    const t = targets[i];
    if (t.kind !== 'parking-lot') continue;
    const dx = wx - t.position.x;
    const dz = wz - t.position.z;
    if (dx * dx + dz * dz > 225) continue;
    const cos = Math.cos(t.rotationY);
    const sin = Math.sin(t.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (Math.abs(lx) <= 12.3 && lz >= -6.1 && lz <= 6.1) {
      return true;
    }
    if (Math.abs(lx) <= 2.62 && lz >= 5.85 && lz <= 9.2) {
      return true;
    }
  }
  return false;
}

function isPointInsideRoadConnector(
  wx: number,
  wz: number,
  connectors: RoadConnectorEntry[],
): boolean {
  for (let i = 0; i < connectors.length; i++) {
    const c = connectors[i];
    const dx = wx - c.startX;
    const dz = wz - c.startZ;
    const along = dx * c.dirX + dz * c.dirZ;
    if (along < -0.05 || along > c.length + 0.05) continue;
    const across = Math.abs(dx * c.perpX + dz * c.perpZ);
    if (across <= c.halfWidth + 0.06) {
      return true;
    }
  }
  return false;
}

const BUS_BAY_HALF_INNER = 6.6;
const BUS_BAY_HALF_OUTER = 9.2;
const BUS_BAY_BACK_Z = 0.64;
const BUS_BAY_ROAD_Z = 3.95;
const BUS_BAY_PULL_OUT_OFFSET = 3.4;
const BUS_DOOR_LOCAL_X = 3.9;

function isPointInsideBusStopBay(
  wx: number,
  wz: number,
  targets: StreetTarget[],
): boolean {
  for (const t of targets) {
    if (t.kind !== 'bus-stop') continue;
    const dx = wx - t.position.x;
    const dz = wz - t.position.z;
    if (dx * dx + dz * dz > 135) continue;
    const cos = Math.cos(t.rotationY);
    const sin = Math.sin(t.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    if (lz < BUS_BAY_BACK_Z || lz > BUS_BAY_ROAD_Z) continue;
    const tRamp = clamp((lz - BUS_BAY_BACK_Z) / (3.65 - BUS_BAY_BACK_Z), 0, 1);
    const maxHalfX = BUS_BAY_HALF_INNER + (BUS_BAY_HALF_OUTER - BUS_BAY_HALF_INNER) * tRamp;
    if (Math.abs(lx) <= maxHalfX) return true;
  }
  return false;
}

function isBusTuckedInBay(otherAnim: AnimatedActorState | undefined): boolean {
  return (
    otherAnim?.kind === 'bus' &&
    (otherAnim.busBayOffset ?? 0) >= BUS_BAY_PULL_OUT_OFFSET * 0.9 &&
    Math.abs(otherAnim.busBaySteerYaw ?? 0) < 0.08
  );
}

function getActorVisualXZ(
  anim: AnimatedActorState | undefined,
  fallbackX: number,
  fallbackZ: number,
): { x: number; z: number } {
  if (!anim) return { x: fallbackX, z: fallbackZ };
  if (anim.kind === 'bus' && (anim.busBayOffset ?? 0) > 0.001) {
    const off = anim.busBayOffset ?? 0;
    return {
      x: anim.x + Math.sin(anim.rotationY) * off,
      z: anim.z + Math.cos(anim.rotationY) * off,
    };
  }
  return { x: anim.x, z: anim.z };
}

function isPointInsideAnyRoadway(
  wx: number,
  wz: number,
  roadEntries: RoadSpatialEntry[],
  targets: StreetTarget[] = [],
  connectors: RoadConnectorEntry[] = [],
): boolean {
  if (isPointInsideModularRoadway(wx, wz, roadEntries)) return true;
  if (targets.length > 0 && isPointInsideParkingLotPad(wx, wz, targets)) return true;
  if (connectors.length > 0 && isPointInsideRoadConnector(wx, wz, connectors)) return true;
  return false;
}

interface BuildingDoorWorldAnchor {
  wx: number;
  wz: number;
  nx: number;
  nz: number;
  width: number;
}

function getBuildingDoorWorldAnchors(t: StreetTarget): BuildingDoorWorldAnchor[] {
  const bDims = BUILDING_DEFAULT_DIMENSIONS[t.kind];
  if (!bDims) return [];

  const wScale =
    t.width !== undefined ? clamp(t.width / bDims.width, 0.45, 2.8) : 1;
  const lScale =
    t.length !== undefined ? clamp(t.length / bDims.length, 0.45, 2.8) : 1;
  const cosR = Math.cos(t.rotationY);
  const sinR = Math.sin(t.rotationY);

  const raw: Array<[number, number, number, number, number]> = [];
  switch (t.kind) {
    case 'building-kiosk':
      raw.push([0.88, 1.8, 0, 1, 1.15]);
      break;
    case 'building-small':
      raw.push([1.08, 2.12, 0, 1, 1.15]);
      break;
    case 'building-tall':
      raw.push([0, 2.55, 0, 1, 2.2]);
      break;
    case 'building-highrise':
      raw.push([0, 2.82, 0, 1, 2.5]);
      break;
    case 'building-rowhouse':
      raw.push([-0.65, 2.68, 0, 1, 1.24]);
      break;
    case 'building-commercial':
      raw.push([0, 2.25, 0, 1, 2.1]);
      break;
    case 'building-warehouse':
      raw.push([3.1, 3.05, 0, 1, 1.24]);
      break;
    case 'building-civic':
      raw.push([0, 3.22, 0, 1, 2.3]);
      break;
    case 'building-apartments':
      raw.push([1.9, 3.28, 0, 1, 2.2]);
      break;
    case 'building-skyscraper':
      raw.push([0, 2.98, 0, 1, 2.7]);
      break;
    case 'building-hospital':
      raw.push([0, 3.16, 0, 1, 2.3]);
      break;
    case 'building-fire-station':
      raw.push([2.75, 2.86, 0, 1, 1.15]);
      break;
    case 'building-school':
      raw.push([0, 3.0, 0, 1, 2.1]);
      break;
    case 'building-hotel':
      raw.push([0, 2.9, 0, 1, 2.25]);
      break;
    case 'building-theater':
      raw.push([0, 3.03, 0, 1, 2.35]);
      break;
    case 'building-bank':
      raw.push([0, 2.41, 0, 1, 1.85]);
      break;
    case 'building-office':
      raw.push([0, 2.59, 0, 1, 2.2]);
      break;
    case 'building-garage':
      raw.push([3.55, 3.26, 0, 1, 1.15]);
      break;
    case 'building-cafe':
      raw.push([1.05, 2.2, 0, 1, 1.04]);
      break;
    case 'building-gas-station':
      raw.push([1.35, -1.22, 0, 1, 1.25]);
      break;
    case 'building-library':
      raw.push([0, 2.49, 0, 1, 2.1]);
      break;
    case 'building-townhouse':
      raw.push([-2.5, 2.27, 0, 1, 0.98]);
      break;
    case 'building-curtain-tower':
      raw.push([0, 3.15, 0, 1, 2.4]);
      break;
    case 'building-supertall':
      raw.push([0, 3.35, 0, 1, 2.6]);
      break;
    case 'building-mixed-use':
      raw.push([-1.45, 3.35, 0, 1, 2.15]);
      break;
    default:
      return [];
  }

  return raw.map(([lx, lz, lnx, lnz, width]) => {
    const sx = lx * wScale;
    const sz = lz * lScale;
    const wx = t.position.x + sx * cosR + sz * sinR;
    const wz = t.position.z - sx * sinR + sz * cosR;
    const rawNx = lnx * cosR + lnz * sinR;
    const rawNz = -lnx * sinR + lnz * cosR;
    const nLen = Math.hypot(rawNx, rawNz) || 1;
    const perpScale = Math.abs(lnx) > 0.5 ? lScale : wScale;
    return {
      wx,
      wz,
      nx: rawNx / nLen,
      nz: rawNz / nLen,
      width: clamp(width * clamp(perpScale, 0.7, 1.8), 0.9, 3.6),
    };
  });
}

function classifySidewalkAtPoint(
  wx: number,
  wz: number,
  roadEntries: RoadSpatialEntry[],
  pathSidewalks: Array<{
    x: number;
    z: number;
    cos: number;
    sin: number;
    halfL?: number;
    halfW?: number;
  }>,
): 'road' | 'path' | null {
  for (let i = 0; i < roadEntries.length; i++) {
    const entry = roadEntries[i];
    const dx = wx - entry.target.position.x;
    const dz = wz - entry.target.position.z;
    if (dx * dx + dz * dz > entry.maxRadiusSq) continue;
    const { lx, lz } = toRoadLocal(wx, wz, entry);
    if (
      isPointInsideTargetSidewalkLocal(
        entry.target.kind,
        lx,
        lz,
        entry.armMask,
        entry.target.length,
        entry.hiddenSet,
        entry.target.lanesPerDirection,
        entry.target.junctionAngle,
      )
    ) {
      return 'road';
    }
  }
  for (let i = 0; i < pathSidewalks.length; i++) {
    const p = pathSidewalks[i];
    const hl = p.halfL ?? 4.0;
    const hw = p.halfW ?? 1.5;
    const dx = wx - p.x;
    const dz = wz - p.z;
    const maxR = Math.hypot(hl, hw) + 0.5;
    if (dx * dx + dz * dz > maxR * maxR) continue;
    const lx = dx * p.cos - dz * p.sin;
    const lz = dx * p.sin + dz * p.cos;
    if (Math.abs(lx) <= hl && Math.abs(lz) <= hw) {
      return 'path';
    }
  }
  return null;
}

function formatCompassSideLabel(dx: number, dz: number, roadLabel: string): string {
  if (Math.hypot(dx, dz) < 0.25) return `Sidewalk · ${roadLabel}`;
  const angle = Math.atan2(dz, dx); // +X=0 (East), +Z=PI/2 (South), -X=PI (West), -Z=-PI/2 (North)
  const dirs = ['East', 'SE', 'South', 'SW', 'West', 'NW', 'North', 'NE'];
  const idx = ((Math.round((angle / (Math.PI * 2)) * 8) % 8) + 8) % 8;
  return `${dirs[idx]} Sidewalk · ${roadLabel}`;
}

interface SolarEphemeris {
  dirX: number; // +X = East, -X = West
  dirY: number; // +Y = Zenith
  dirZ: number; // +Z = South, -Z = North
  trueAltDeg: number;
  apparentAltDeg: number;
}

/**
 * Computes unit solar direction vector using Northern mid-latitude spherical astronomy
 * (lat 36.5° N, solar declination +5.0°, solar noon 12:15) aligned with world compass:
 * +X = East, -X = West, +Z = South, -Z = North, +Y = Up.
 * Sunrise occurs ~06:00 in the East, peaks at ~58.5° due South at 12:15, sets ~18:30 in the West.
 */
function computeSolarEphemeris(timeOfDayHours: number): SolarEphemeris {
  const latRad = degToRad(36.5);
  const decRad = degToRad(5.0);
  const solarNoon = 12.25;
  const hourAngle = ((timeOfDayHours - solarNoon) / 24) * Math.PI * 2;

  const sinLat = Math.sin(latRad);
  const cosLat = Math.cos(latRad);
  const sinDec = Math.sin(decRad);
  const cosDec = Math.cos(decRad);
  const sinH = Math.sin(hourAngle);
  const cosH = Math.cos(hourAngle);

  const eastX = -cosDec * sinH;
  const trueUpY = clamp(sinLat * sinDec + cosLat * cosDec * cosH, -1, 1);
  const southZ = sinLat * cosDec * cosH - cosLat * sinDec;

  const trueAltDeg = (Math.asin(trueUpY) * 180) / Math.PI;
  let dirX = eastX;
  let dirY = trueUpY;
  let dirZ = southZ;
  let apparentAltDeg = trueAltDeg;

  if (trueAltDeg > -4.5) {
    const refractionDeg = 0.65 * Math.exp(-Math.max(trueAltDeg + 0.5, 0) / 5.5);
    apparentAltDeg = clamp(trueAltDeg + refractionDeg, -89.9, 89.9);
    const appAltRad = degToRad(apparentAltDeg);
    const appCosAlt = Math.cos(appAltRad);
    const horizLen = Math.hypot(eastX, southZ);
    if (horizLen > 0.0001) {
      const scale = appCosAlt / horizLen;
      dirX = eastX * scale;
      dirZ = southZ * scale;
    }
    dirY = Math.sin(appAltRad);
  }

  return { dirX, dirY, dirZ, trueAltDeg, apparentAltDeg };
}

function detectSoftwareGl(): boolean {
  try {
    const probeCanvas = document.createElement('canvas');
    const gl = probeCanvas.getContext('webgl2');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) || '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return true;
  }
}

function detectMobileDevice(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  const isTouchMac =
    /Macintosh/i.test(ua) &&
    typeof navigator.maxTouchPoints === 'number' &&
    navigator.maxTouchPoints > 1;
  return (
    /Android|webOS|iPhone|iPad|iPod|BlackBerry|IEMobile|Opera Mini/i.test(ua) ||
    isTouchMac
  );
}

export class StreetSimulatorScene {
  private container: HTMLElement;
  private callbacks: SceneCallbacks;
  private isSoftwareGl: boolean;
  private isMobile: boolean;
  private contextLost = false;
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private controls: OrbitControls;

  private hemiLight: THREE.HemisphereLight;
  private moonLight: THREE.DirectionalLight;
  private gridHelper: THREE.GridHelper;
  private luxOverlayState: LuxOverlayUniformState;
  private cursorProbeMesh: THREE.Mesh;

  private lightEntries = new Map<string, LightRigEntry>();
  private targetGroups = new Map<string, THREE.Group>();
  private animatedActors = new Map<string, AnimatedActorState>();
  private parkedCarTimers = new Map<string, ParkedCarTimerState>();
  private vehicleDoorStates = new Map<
    string,
    {
      left: number;
      right: number;
      cargo: number;
      leftHold: number;
      rightHold: number;
      cargoHold: number;
      cargoCycleTimer: number;
      gasOpenDone?: boolean;
      gasCloseDone?: boolean;
    }
  >();
  private spawnedLotPedestrians: SpawnedLotPedestrian[] = [];
  private lotPedestrianSeq = 0;
  private busStopWaitingRiders = new Map<
    string,
    Array<{
      id: string;
      group: THREE.Group;
      pedRefs?: PedestrianRigRefs;
      stopId: string;
      slotIdx: number;
      x: number;
      z: number;
      rotationY: number;
      idleTime: number;
      seed: number;
      state: 'waiting' | 'boarding';
      targetBusId?: string;
      targetX: number;
      targetZ: number;
      speed: number;
      walkCycle: number;
      fadeTimer: number;
      spawnAge: number;
    }>
  >();
  private busStopRefillTimers = new Map<string, number>();
  private busStopRiderSeq = 0;
  private contactShadowTex: THREE.CanvasTexture;
  private asphaltTex: THREE.CanvasTexture;
  private sidewalkTex: THREE.CanvasTexture;
  private curbMat: THREE.MeshStandardMaterial;
  private sidewalkMat: THREE.MeshStandardMaterial;
  private sidewalkPickerMat: THREE.MeshBasicMaterial;
  private selectedSidewalkMat: THREE.MeshStandardMaterial;
  private gasStationRoadMat: THREE.MeshStandardMaterial;
  private sidewalkMaskCanvas: HTMLCanvasElement;
  private sidewalkMaskCtx: CanvasRenderingContext2D | null;
  private sidewalkMaskTex: THREE.CanvasTexture;
  private concretePlane: THREE.Mesh | null = null;
  private roadSidewalkQuads: number[] = [];
  private gasStationSidewalkQuads: number[] = [];
  private doorConnectorSidewalkQuads: number[] = [];
  private sidewalkGroup = new THREE.Group();
  private sidewalkCurbMesh: THREE.Mesh | null = null;
  private sidewalkMeshes: THREE.Mesh[] = [];
  private gasStationConnectorMesh: THREE.Mesh | null = null;
  private gasStationConnectorCurbMesh: THREE.Mesh | null = null;
  private gasStationSidewalkMesh: THREE.Mesh | null = null;
  private gasStationSidewalkIds = new Set<string>();
  private hiddenGasStationSideCurbs = new Map<string, Set<number>>();
  private roadConnectorEntries: RoadConnectorEntry[] = [];
  private doorConnectorMesh: THREE.Mesh | null = null;
  private doorConnectorCurbMesh: THREE.Mesh | null = null;
  private doorConnectorBoxes: Array<{
    ox: number;
    oz: number;
    nx: number;
    nz: number;
    tx: number;
    tz: number;
    halfW: number;
    len: number;
  }> = [];
  private buildingEntrances: BuildingEntranceSpec[] = [];
  private baseGroundMeshes: THREE.Object3D[] = [];
  private modularRoadEntries: RoadSpatialEntry[] = [];
  private roundaboutEntries: Array<{
    idx: number;
    entry: RoadSpatialEntry;
    isMini: boolean;
    ringZoneR: number;
    yieldLineR: number;
    approachMaxR: number;
  }> = [];
  private intersectionEntries: Array<{ x: number; z: number; stopBarDist: number }> = [];
  private crosswalkEntries: Array<{
    x: number;
    z: number;
    cos: number;
    sin: number;
    halfL: number;
    halfW: number;
  }> = [];
  private roadGraph: RoadLaneGraph = { nodes: [], edges: [] };
  private walkGraph: WalkGraph = { nodes: [], edges: [] };
  private trafficControllers: TrafficController[] = [];
  private trafficSignalVisuals: TrafficSignalVisualBinding[] = [];
  private trafficSignalClock = 0;
  private simElapsedSeconds = 0;
  private lastRoadSignature = '__init__';
  private lastDoorLayoutSignature = '__init__';

  private raycaster = new THREE.Raycaster();
  private pickables: THREE.Object3D[] = [];
  private groundPickMeshes: THREE.Object3D[] = [];
  private lastGroundCursorHit: THREE.Vector3 | null = null;
  private lastCursorProbePoint: { x: number; y: number; z: number } | null = null;

  private currentFixtures: LightFixture[] = [];
  private currentTargets: StreetTarget[] = [];
  private vehicleTargets: StreetTarget[] = [];
  private pedestrianTargets: StreetTarget[] = [];
  private prevFixturesProp: LightFixture[] | null = null;
  private prevTargetsProp: StreetTarget[] | null = null;
  private prevSelectedFixtureId: string | null = null;
  private prevSelectedTargetId: string | null = null;
  private prevShowBeamEnvelope: boolean | null = null;
  private prevAmbientMode: AmbientMode | null = null;
  private prevTimeOfDay: number | null = null;
  private prevWeather: WeatherMode | null = null;
  private currentWeather: WeatherMode = 'clear';
  private terrainMat: THREE.MeshStandardMaterial | null = null;
  private starField: THREE.Points | null = null;
  private sunGroup: THREE.Group | null = null;
  private sunCoreSprite: THREE.Sprite | null = null;
  private sunCoronaSprite: THREE.Sprite | null = null;
  private sunCoreTex: THREE.CanvasTexture | null = null;
  private sunCoronaTex: THREE.CanvasTexture | null = null;
  private sunDir = new THREE.Vector3(0, 0.85, 0.52);
  private sunSkyActive = false;
  private rainLines: THREE.LineSegments | null = null;
  private rainOffsets: Float32Array | null = null;
  private rainSpeeds: Float32Array | null = null;
  private rainRipples: THREE.InstancedMesh | null = null;
  private rainRippleData: Array<{
    x: number;
    z: number;
    y: number;
    age: number;
    duration: number;
  }> = [];
  private fogWispsGroup: THREE.Group | null = null;
  private fogMistTex: THREE.CanvasTexture | null = null;
  private fogWispData: Array<{
    sprite: THREE.Sprite;
    vx: number;
    vz: number;
    baseOpacity: number;
    phase: number;
  }> = [];
  private snowPoints: THREE.Points | null = null;
  private snowTex: THREE.CanvasTexture | null = null;
  private snowOffsets: Float32Array | null = null;
  private snowSpeeds: Float32Array | null = null;
  private snowSwaySeeds: Float32Array | null = null;
  private stormLightningLight: THREE.DirectionalLight | null = null;
  private stormFlashTimer = 1.2;
  private stormFlashIntensity = 0;
  private baseSkyColor = new THREE.Color(0x070a12);
  private baseFogColor = new THREE.Color(0x070a12);
  private baseFogDensity = 0.0075;
  private baseExposure = 1.15;
  private prevShowLuxHeatmap: boolean | null = null;
  private prevLuxThreshold: number | null = null;
  private currentLuxThreshold = 2.0;
  private pickablesDirty = true;

  private lastPhotometricsKey = '';
  private cachedPhotometrics: {
    peakGroundLux: number;
    footprintAreaSqM: number;
    centerThrowDistM: number | null;
  } = {
    peakGroundLux: 0,
    footprintAreaSqM: 0,
    centerThrowDistM: null,
  };
  private lastEmittedStatsKey = '';

  private selectedFixtureId: string | null = null;
  private selectedTargetId: string | null = null;
  private selectedSidewalkKey: string | null = null;
  private pendingSidewalkClick: SelectedSidewalkInfo | null = null;
  private draggingTargetId: string | null = null;
  private draggingFixtureId: string | null = null;
  private targetsLocked = false;
  private targetDragActivated = false;
  private targetDragStartClient = { x: 0, y: 0 };
  private pointerDownHitPickable = false;
  private dragOffset = new THREE.Vector2();
  private lastHoverProbeTime = 0;
  private lastPointerClient: { x: number; y: number } | null = null;
  private builderTool: BuilderTool = null;
  private builderRotationY = 0;
  private builderGhostGroup: THREE.Group | null = null;
  private roadLinkAnchor: { x: number; z: number } | null = null;
  private roadLinkAnchorMesh: THREE.Mesh | null = null;
  private dragPreviewTool: BuilderTool = null;
  private dragGhostGroup: THREE.Group | null = null;
  private pointerDownClient = { x: 0, y: 0, button: -1 };
  private controlsConfig: InputControlsConfig = {
    ...DEFAULT_INPUT_CONTROLS,
    keybinds: { ...DEFAULT_INPUT_CONTROLS.keybinds },
  };

  // Smooth camera transition state
  private cameraTransition: {
    active: boolean;
    targetPos: THREE.Vector3;
    targetLookAt: THREE.Vector3;
  } = {
    active: false,
    targetPos: new THREE.Vector3(),
    targetLookAt: new THREE.Vector3(),
  };

  // Coalesced on-demand rendering state
  private frameId = 0;
  private fpsTimerId = 0;
  private renderBusy = false;
  private renderDirty = false;
  private lastTickTime = performance.now();
  private lastRenderTime = 0;
  private fpsFrames = 0;
  private fpsSampleStart = performance.now();
  private disposed = false;
  private pressedKeys = new Set<string>();
  private touchMoveInput = { forward: 0, right: 0, up: 0 };
  private cameraControlMode: CameraControlMode = 'orbit';
  private isFreeLooking = false;
  private isFreePanning = false;
  private lastLookPointer = { x: 0, y: 0 };
  private freeYaw = 0;
  private freePitch = 0;
  private savedOrbitDistance = 18;
  private orbitGroundLift = 0;
  private activeTouchPointers = new Map<number, { x: number; y: number }>();
  private draggingPointerId: number | null = null;
  private isTouchRotating = false;
  private lastTouchRotateMid = { x: 0, y: 0 };
  private suppressTouchUntilZero = false;
  private touchHoldTimer: number | null = null;
  private touchHoldPointerId: number | null = null;
  private touchDownClient = { x: 0, y: 0 };
  private lastTouchDragPos = { x: 0, y: 0 };
  private touchDraggingCamera = false;
  private touchHoldTriggered = false;

  constructor(container: HTMLElement, callbacks: SceneCallbacks) {
    this.container = container;
    this.callbacks = callbacks;
    this.isSoftwareGl = detectSoftwareGl();
    this.isMobile = detectMobileDevice();

    this.renderer = new THREE.WebGLRenderer({
      antialias: !this.isSoftwareGl && !this.isMobile,
      powerPreference: this.isMobile ? 'default' : 'high-performance',
    });
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.setPixelRatio(
      this.isSoftwareGl || this.isMobile ? 1 : Math.min(window.devicePixelRatio, 1.25),
    );
    this.renderer.shadowMap.enabled = !this.isSoftwareGl;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;

    const rect = container.getBoundingClientRect();
    const width = Math.max(rect.width, 320);
    const height = Math.max(rect.height, 240);
    this.renderer.setSize(width, height);
    this.renderer.domElement.style.display = 'block';
    this.renderer.domElement.style.width = '100%';
    this.renderer.domElement.style.height = '100%';
    this.renderer.domElement.style.touchAction = 'none';
    this.renderer.domElement.style.userSelect = 'none';
    this.renderer.domElement.addEventListener('webglcontextlost', this.handleWebGLContextLost);
    this.renderer.domElement.addEventListener(
      'webglcontextrestored',
      this.handleWebGLContextRestored,
    );
    container.appendChild(this.renderer.domElement);

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color(0x070a12);
    this.scene.fog = new THREE.Fog(0x070a12, 140, 250);

    // Procedural Studio Environment Map for metallic & clearcoat reflections
    const pmremGenerator = new THREE.PMREMGenerator(this.renderer);
    this.scene.environment = pmremGenerator.fromScene(new RoomEnvironment(), 0.04).texture;
    this.scene.environmentIntensity = 0.25;
    pmremGenerator.dispose();

    this.camera = new THREE.PerspectiveCamera(46, width / height, 0.1, 680);
    this.camera.position.set(16.5, 12.5, 21.5);
    this.camera.layers.mask = (1 << 0) | (1 << 2);

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.target.set(0, 1.5, 0);
    this.controls.enableDamping = !this.isSoftwareGl;
    this.controls.dampingFactor = 0.07;
    this.controls.enablePan = true;
    this.controls.screenSpacePanning = false;
    this.controls.panSpeed = 1.35;
    this.controls.maxPolarAngle = Math.PI * 0.94;
    this.controls.minDistance = 0.6;
    this.controls.maxDistance = 210.0;
    this.controls.mouseButtons.LEFT = THREE.MOUSE.PAN;
    this.controls.mouseButtons.RIGHT = THREE.MOUSE.ROTATE;
    this.controls.touches.ONE = null;
    this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
    this.camera.lookAt(this.controls.target);
    this.applyControlsConfig();
    this.setCameraControlMode('pan');

    this.controls.addEventListener('start', () => {
      // Cancel scripted camera glide immediately on user drag
      this.cameraTransition.active = false;
    });
    this.controls.addEventListener('change', () => {
      this.enforceOrbitGroundClearance();
      if (this.lastPointerClient) {
        this.updateCursorProbe(false);
      }
      this.requestRender();
    });

    // Ambient sky hemisphere + directional sun/moon key
    this.hemiLight = new THREE.HemisphereLight(0x385178, 0x10141c, 0.42);
    this.scene.add(this.hemiLight);

    this.moonLight = new THREE.DirectionalLight(0x9ab8e8, 0.26);
    this.moonLight.position.set(-16, 22, 14);
    this.moonLight.castShadow = false;
    const moonShadowSize = this.isMobile ? 512 : 1024;
    this.moonLight.shadow.mapSize.set(moonShadowSize, moonShadowSize);
    this.moonLight.shadow.camera.near = 1;
    this.moonLight.shadow.camera.far = 160;
    this.moonLight.shadow.camera.left = -48;
    this.moonLight.shadow.camera.right = 48;
    this.moonLight.shadow.camera.top = 48;
    this.moonLight.shadow.camera.bottom = -48;
    this.moonLight.shadow.bias = -0.0007;
    this.moonLight.shadow.normalBias = 0.03;
    this.scene.add(this.moonLight);

    // Procedural textures & shared sidewalk materials
    const maxAniso = this.getMaxAnisotropy();
    this.asphaltTex = createAsphaltTexture(maxAniso);
    this.sidewalkTex = createSidewalkTexture(maxAniso);
    this.sidewalkTex.repeat.set(1, 1);
    this.contactShadowTex = createContactShadowTexture();

    this.luxOverlayState = createLuxOverlayUniformState();

    const maskW = this.isMobile || this.isSoftwareGl ? 1024 : 2048;
    const maskH = this.isMobile || this.isSoftwareGl ? 704 : 1408;
    this.sidewalkMaskCanvas = document.createElement('canvas');
    this.sidewalkMaskCanvas.width = maskW;
    this.sidewalkMaskCanvas.height = maskH;
    this.sidewalkMaskCtx = this.sidewalkMaskCanvas.getContext('2d');
    if (this.sidewalkMaskCtx) {
      this.sidewalkMaskCtx.fillStyle = '#000000';
      this.sidewalkMaskCtx.fillRect(0, 0, maskW, maskH);
    }
    this.sidewalkMaskTex = new THREE.CanvasTexture(this.sidewalkMaskCanvas);
    this.sidewalkMaskTex.colorSpace = THREE.NoColorSpace;
    this.sidewalkMaskTex.wrapS = THREE.ClampToEdgeWrapping;
    this.sidewalkMaskTex.wrapT = THREE.ClampToEdgeWrapping;
    this.sidewalkMaskTex.minFilter = THREE.LinearFilter;
    this.sidewalkMaskTex.magFilter = THREE.LinearFilter;
    this.sidewalkMaskTex.generateMipmaps = false;
    this.sidewalkMaskTex.channel = 1;
    this.sidewalkMaskTex.needsUpdate = true;

    this.curbMat = new THREE.MeshStandardMaterial({
      color: 0x475569,
      roughness: 0.78,
      metalness: 0.04,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      map: this.sidewalkTex,
      alphaMap: this.sidewalkMaskTex,
      alphaTest: 0.5,
      roughness: 0.88,
      metalness: 0.02,
    });
    this.sidewalkPickerMat = new THREE.MeshBasicMaterial({
      colorWrite: false,
      depthWrite: false,
      fog: false,
    });
    this.selectedSidewalkMat = new THREE.MeshStandardMaterial({
      map: this.sidewalkTex,
      color: 0x99f6e4,
      emissive: 0x0891b2,
      emissiveIntensity: 0.45,
      roughness: 0.84,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.gasStationRoadMat = new THREE.MeshStandardMaterial({
      map: getRoadPathTexture('asphalt-plain', maxAniso),
      color: 0xffffff,
      roughness: 0.84,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    attachLuxOverlayToMaterial(this.curbMat, this.luxOverlayState);
    attachLuxOverlayToMaterial(this.sidewalkMat, this.luxOverlayState);
    attachLuxOverlayToMaterial(this.selectedSidewalkMat, this.luxOverlayState);
    attachLuxOverlayToMaterial(this.gasStationRoadMat, this.luxOverlayState);

    this.buildStreetEnvironment();
    this.buildWeatherAtmosphereSystems();

    // Coordinate reference grid (2m cells across 176m x 176m)
    this.gridHelper = new THREE.GridHelper(176, 88, 0x334155, 0x1e293b);
    this.gridHelper.position.y = 0.018;
    const gridMats = Array.isArray(this.gridHelper.material)
      ? this.gridHelper.material
      : [this.gridHelper.material];
    for (const m of gridMats) {
      m.transparent = true;
      m.opacity = 0.4;
      m.depthWrite = false;
    }
    this.scene.add(this.gridHelper);

    // Live cursor lux probe reticle (always rendered visibly on top of all surfaces on Layer 2)
    this.cursorProbeMesh = new THREE.Mesh(
      new THREE.RingGeometry(0.17, 0.25, 28),
      new THREE.MeshBasicMaterial({
        color: 0x06b6d4,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
        depthWrite: false,
        fog: false,
      }),
    );
    this.cursorProbeMesh.rotation.x = -Math.PI / 2;
    this.cursorProbeMesh.position.set(0, 0.05, 0);
    this.cursorProbeMesh.renderOrder = 999;
    this.cursorProbeMesh.layers.set(2);

    const cursorCenterDot = new THREE.Mesh(
      new THREE.CircleGeometry(0.095, 24),
      new THREE.MeshBasicMaterial({
        color: 0x38bdf8,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.98,
        depthTest: false,
        depthWrite: false,
        fog: false,
      }),
    );
    cursorCenterDot.renderOrder = 1000;
    cursorCenterDot.layers.set(2);
    this.cursorProbeMesh.add(cursorCenterDot);
    this.cursorProbeMesh.visible = false;
    this.scene.add(this.cursorProbeMesh);

    this.bindEvents();

    if (!this.isSoftwareGl) {
      this.renderer.compile(this.scene, this.camera);
    }
    this.requestRender();
  }

  private buildStreetEnvironment(): void {
    // Extended dark earth base beyond corridor
    const terrainMat = new THREE.MeshStandardMaterial({
      color: 0x0b0f17,
      roughness: 0.95,
      metalness: 0.0,
    });
    this.terrainMat = terrainMat;
    attachLuxOverlayToMaterial(terrainMat, this.luxOverlayState);
    const terrain = new THREE.Mesh(new THREE.PlaneGeometry(760, 760), terrainMat);
    terrain.rotation.x = -Math.PI / 2;
    terrain.position.y = -0.02;
    terrain.receiveShadow = true;
    this.scene.add(terrain);
    this.baseGroundMeshes.push(terrain);

    const swW = MAP_HALF_X * 2;
    const swD = MAP_HALF_Z * 2;
    const concreteGeo = new THREE.PlaneGeometry(swW, swD, 1, 1);
    const baseUv = concreteGeo.getAttribute('uv');
    const maskUvArr = new Float32Array(baseUv.count * 2);
    const posAttr = concreteGeo.getAttribute('position');
    const uScale = 36 / swW;
    const vScale = 3 / 6.2;
    for (let i = 0; i < baseUv.count; i++) {
      maskUvArr[i * 2] = baseUv.getX(i);
      maskUvArr[i * 2 + 1] = baseUv.getY(i);
      const wx = posAttr.getX(i);
      const wz = -posAttr.getY(i);
      baseUv.setXY(i, (wx + MAP_HALF_X) * uScale, (wz - 4.76) * vScale);
    }
    baseUv.needsUpdate = true;
    concreteGeo.setAttribute('uv1', new THREE.BufferAttribute(maskUvArr, 2));
    this.concretePlane = new THREE.Mesh(concreteGeo, this.sidewalkMat);
    this.concretePlane.rotation.x = -Math.PI / 2;
    this.concretePlane.position.y = 0.12;
    this.concretePlane.receiveShadow = true;
    this.concretePlane.visible = false;
    this.scene.add(this.concretePlane);

    this.scene.add(this.sidewalkGroup);
    this.rebuildSidewalks([]);
  }

  private updateConcreteMask(): void {
    const ctx = this.sidewalkMaskCtx;
    if (!ctx) return;
    const w = this.sidewalkMaskCanvas.width;
    const h = this.sidewalkMaskCanvas.height;
    ctx.fillStyle = '#000000';
    ctx.fillRect(0, 0, w, h);

    const invW = w / (MAP_HALF_X * 2);
    const invH = h / (MAP_HALF_Z * 2);
    const sources = [
      this.roadSidewalkQuads,
      this.gasStationSidewalkQuads,
      this.doorConnectorSidewalkQuads,
    ];
    let hasAny = false;
    ctx.beginPath();
    for (const quads of sources) {
      if (quads.length === 0) continue;
      hasAny = true;
      for (let i = 0; i < quads.length; i += 8) {
        const x0 = (quads[i] + MAP_HALF_X) * invW;
        const y0 = (quads[i + 1] + MAP_HALF_Z) * invH;
        const x1 = (quads[i + 2] + MAP_HALF_X) * invW;
        const y1 = (quads[i + 3] + MAP_HALF_Z) * invH;
        const x2 = (quads[i + 4] + MAP_HALF_X) * invW;
        const y2 = (quads[i + 5] + MAP_HALF_Z) * invH;
        const x3 = (quads[i + 6] + MAP_HALF_X) * invW;
        const y3 = (quads[i + 7] + MAP_HALF_Z) * invH;
        const area2 =
          (x1 - x0) * (y2 - y0) -
          (y1 - y0) * (x2 - x0) +
          (x2 - x0) * (y3 - y0) -
          (y2 - y0) * (x3 - x0);
        ctx.moveTo(x0, y0);
        if (area2 >= 0) {
          ctx.lineTo(x1, y1);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x3, y3);
        } else {
          ctx.lineTo(x3, y3);
          ctx.lineTo(x2, y2);
          ctx.lineTo(x1, y1);
        }
        ctx.closePath();
      }
    }
    if (hasAny) {
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.strokeStyle = '#ffffff';
      ctx.lineWidth = 0.45;
      ctx.lineJoin = 'round';
      ctx.stroke();
    }
    this.sidewalkMaskTex.needsUpdate = true;
    if (this.concretePlane) {
      this.concretePlane.visible = hasAny;
    }
  }

  private buildWeatherAtmosphereSystems(): void {
    // 1. Clear-night starfield dome
    const starCount = this.isSoftwareGl || this.isMobile ? 180 : 420;
    const starPos = new Float32Array(starCount * 3);
    for (let i = 0; i < starCount; i++) {
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(0.14 + Math.random() * 0.86);
      const r = 175 + Math.random() * 25;
      starPos[i * 3] = r * Math.sin(phi) * Math.cos(theta);
      starPos[i * 3 + 1] = r * Math.cos(phi);
      starPos[i * 3 + 2] = r * Math.sin(phi) * Math.sin(theta);
    }
    const starGeo = new THREE.BufferGeometry();
    starGeo.setAttribute('position', new THREE.BufferAttribute(starPos, 3));
    const starMat = new THREE.PointsMaterial({
      color: 0xdbeafe,
      size: 1.15,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.72,
      depthWrite: false,
      fog: false,
    });
    this.starField = new THREE.Points(starGeo, starMat);
    this.starField.frustumCulled = false;
    this.starField.visible = true;
    this.scene.add(this.starField);

    // 1b. Daytime solar photosphere disc + atmospheric scattering corona
    const sunCoreCanvas = document.createElement('canvas');
    sunCoreCanvas.width = 256;
    sunCoreCanvas.height = 256;
    const scCtx = sunCoreCanvas.getContext('2d');
    if (scCtx) {
      const grad = scCtx.createRadialGradient(128, 128, 0, 128, 128, 128);
      grad.addColorStop(0.0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.3, 'rgba(255, 252, 240, 1)');
      grad.addColorStop(0.35, 'rgba(255, 240, 200, 0.94)');
      grad.addColorStop(0.41, 'rgba(255, 222, 148, 0.42)');
      grad.addColorStop(0.58, 'rgba(255, 204, 118, 0.1)');
      grad.addColorStop(1.0, 'rgba(255, 185, 90, 0)');
      scCtx.fillStyle = grad;
      scCtx.fillRect(0, 0, 256, 256);
    }
    this.sunCoreTex = new THREE.CanvasTexture(sunCoreCanvas);
    this.sunCoreTex.colorSpace = THREE.SRGBColorSpace;

    const sunCoronaCanvas = document.createElement('canvas');
    sunCoronaCanvas.width = 256;
    sunCoronaCanvas.height = 256;
    const shCtx = sunCoronaCanvas.getContext('2d');
    if (shCtx) {
      const grad = shCtx.createRadialGradient(128, 128, 4, 128, 128, 128);
      grad.addColorStop(0.0, 'rgba(255, 246, 222, 0.72)');
      grad.addColorStop(0.2, 'rgba(255, 214, 142, 0.36)');
      grad.addColorStop(0.48, 'rgba(255, 168, 86, 0.12)');
      grad.addColorStop(0.78, 'rgba(255, 132, 60, 0.03)');
      grad.addColorStop(1.0, 'rgba(255, 110, 42, 0)');
      shCtx.fillStyle = grad;
      shCtx.fillRect(0, 0, 256, 256);
    }
    this.sunCoronaTex = new THREE.CanvasTexture(sunCoronaCanvas);
    this.sunCoronaTex.colorSpace = THREE.SRGBColorSpace;

    const sunCoreMat = new THREE.SpriteMaterial({
      map: this.sunCoreTex,
      color: 0xfffcf0,
      transparent: true,
      opacity: 1.0,
      depthTest: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.sunCoreSprite = new THREE.Sprite(sunCoreMat);
    this.sunCoreSprite.scale.set(46, 46, 1);
    this.sunCoreSprite.renderOrder = -1;
    this.sunCoreSprite.frustumCulled = false;

    const sunCoronaMat = new THREE.SpriteMaterial({
      map: this.sunCoronaTex,
      color: 0xffdf99,
      transparent: true,
      blending: THREE.AdditiveBlending,
      opacity: 0.72,
      depthTest: true,
      depthWrite: false,
      fog: false,
      toneMapped: false,
    });
    this.sunCoronaSprite = new THREE.Sprite(sunCoronaMat);
    this.sunCoronaSprite.scale.set(165, 165, 1);
    this.sunCoronaSprite.renderOrder = -2;
    this.sunCoronaSprite.frustumCulled = false;

    this.sunGroup = new THREE.Group();
    this.sunGroup.visible = false;
    this.sunGroup.add(this.sunCoronaSprite, this.sunCoreSprite);
    this.scene.add(this.sunGroup);

    // 2. Camera-centered falling rain streaks
    const rainCount = this.isSoftwareGl || this.isMobile ? 420 : 1200;
    const positions = new Float32Array(rainCount * 6);
    const offsets = new Float32Array(rainCount * 3);
    const speeds = new Float32Array(rainCount);
    for (let i = 0; i < rainCount; i++) {
      offsets[i * 3] = (Math.random() - 0.5) * 56;
      offsets[i * 3 + 1] = Math.random() * 26;
      offsets[i * 3 + 2] = (Math.random() - 0.5) * 56;
      speeds[i] = 19 + Math.random() * 6.5;
    }
    const rainGeo = new THREE.BufferGeometry();
    rainGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    const rainMat = new THREE.LineBasicMaterial({
      color: 0xa5c9f2,
      transparent: true,
      opacity: 0.38,
      depthWrite: false,
      fog: true,
    });
    this.rainLines = new THREE.LineSegments(rainGeo, rainMat);
    this.rainLines.frustumCulled = false;
    this.rainLines.visible = false;
    this.rainOffsets = offsets;
    this.rainSpeeds = speeds;
    this.scene.add(this.rainLines);

    // 3. Expanding rain splash ripples on wet pavement
    const rippleCount = this.isSoftwareGl || this.isMobile ? 16 : 36;
    const rippleGeo = new THREE.RingGeometry(0.11, 0.145, 16);
    rippleGeo.rotateX(-Math.PI / 2);
    const rippleMat = new THREE.MeshBasicMaterial({
      color: 0x93c5fd,
      transparent: true,
      opacity: 0.32,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    this.rainRipples = new THREE.InstancedMesh(rippleGeo, rippleMat, rippleCount);
    this.rainRipples.frustumCulled = false;
    this.rainRipples.visible = false;
    const zeroMat = new THREE.Matrix4().makeScale(0.0001, 0.0001, 0.0001);
    this.rainRippleData = [];
    for (let i = 0; i < rippleCount; i++) {
      const rx = (Math.random() - 0.5) * 44;
      const rz = (Math.random() - 0.5) * 44;
      const duration = 0.42 + Math.random() * 0.28;
      this.rainRippleData.push({
        x: rx,
        z: rz,
        y: 0.025,
        age: Math.random() * duration,
        duration,
      });
      this.rainRipples.setMatrixAt(i, zeroMat);
    }
    this.rainRipples.instanceMatrix.needsUpdate = true;
    this.scene.add(this.rainRipples);

    // 4. Drifting low-altitude evening mist wisps
    const mistCanvas = document.createElement('canvas');
    mistCanvas.width = 64;
    mistCanvas.height = 64;
    const mCtx = mistCanvas.getContext('2d');
    if (mCtx) {
      const grad = mCtx.createRadialGradient(32, 32, 2, 32, 32, 32);
      grad.addColorStop(0, 'rgba(220, 232, 250, 0.9)');
      grad.addColorStop(0.45, 'rgba(185, 202, 228, 0.42)');
      grad.addColorStop(1, 'rgba(150, 170, 205, 0)');
      mCtx.fillStyle = grad;
      mCtx.fillRect(0, 0, 64, 64);
    }
    this.fogMistTex = new THREE.CanvasTexture(mistCanvas);
    this.fogWispsGroup = new THREE.Group();
    this.fogWispsGroup.visible = false;
    const wispCount = this.isSoftwareGl || this.isMobile ? 8 : 16;
    this.fogWispData = [];
    for (let i = 0; i < wispCount; i++) {
      const baseOpacity = 0.08 + Math.random() * 0.06;
      const mat = new THREE.SpriteMaterial({
        map: this.fogMistTex,
        color: 0x6f82a4,
        transparent: true,
        opacity: baseOpacity,
        depthWrite: false,
        fog: true,
      });
      const sprite = new THREE.Sprite(mat);
      const sx = 20 + Math.random() * 14;
      const sy = 5 + Math.random() * 3.5;
      sprite.scale.set(sx, sy, 1);
      sprite.position.set(
        (Math.random() - 0.5) * 160,
        1.8 + Math.random() * 3.4,
        (Math.random() - 0.5) * 110,
      );
      this.fogWispsGroup.add(sprite);
      this.fogWispData.push({
        sprite,
        vx: 0.75 + Math.random() * 0.95,
        vz: (Math.random() - 0.5) * 0.45,
        baseOpacity,
        phase: Math.random() * Math.PI * 2,
      });
    }
    this.scene.add(this.fogWispsGroup);

    // 5. Camera-centered falling snowflakes with soft circular crystal sprite
    const snowCanvas = document.createElement('canvas');
    snowCanvas.width = 32;
    snowCanvas.height = 32;
    const sCtx = snowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(16, 16, 1, 16, 16, 15);
      grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
      grad.addColorStop(0.45, 'rgba(230, 242, 255, 0.72)');
      grad.addColorStop(1, 'rgba(210, 230, 255, 0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 32, 32);
    }
    this.snowTex = new THREE.CanvasTexture(snowCanvas);
    const snowCount = this.isSoftwareGl || this.isMobile ? 320 : 1000;
    const snowPos = new Float32Array(snowCount * 3);
    const snowOffsets = new Float32Array(snowCount * 3);
    const snowSpeeds = new Float32Array(snowCount);
    const snowSwaySeeds = new Float32Array(snowCount);
    for (let i = 0; i < snowCount; i++) {
      snowOffsets[i * 3] = (Math.random() - 0.5) * 58;
      snowOffsets[i * 3 + 1] = Math.random() * 24;
      snowOffsets[i * 3 + 2] = (Math.random() - 0.5) * 58;
      snowSpeeds[i] = 1.65 + Math.random() * 1.45;
      snowSwaySeeds[i] = Math.random() * Math.PI * 2;
    }
    const snowGeo = new THREE.BufferGeometry();
    snowGeo.setAttribute('position', new THREE.BufferAttribute(snowPos, 3));
    const snowMat = new THREE.PointsMaterial({
      map: this.snowTex,
      color: 0xeef6ff,
      size: 0.28,
      sizeAttenuation: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
      fog: true,
    });
    this.snowPoints = new THREE.Points(snowGeo, snowMat);
    this.snowPoints.frustumCulled = false;
    this.snowPoints.visible = false;
    this.snowOffsets = snowOffsets;
    this.snowSpeeds = snowSpeeds;
    this.snowSwaySeeds = snowSwaySeeds;
    this.scene.add(this.snowPoints);

    // 6. Storm lightning flash fill light (non-shadow-casting to preserve shadow rig budget)
    this.stormLightningLight = new THREE.DirectionalLight(0xd4e6ff, 0);
    this.stormLightningLight.position.set(28, 42, -24);
    this.stormLightningLight.castShadow = false;
    this.scene.add(this.stormLightningLight);
  }

  private buildSidewalkPartGeometry(
    entry: RoadSpatialEntry,
    ownerIdx: number,
    roadEntries: RoadSpatialEntry[],
    allTargets: StreetTarget[],
    patches: Array<{
      uVals: number[];
      vVals: number[];
      localPoint: (u: number, v: number) => [number, number];
    }>,
    skirtPositions: number[],
    skirtNormals: number[],
    skirtIndices: number[],
    topQuads: number[],
  ): { geometry: THREE.BufferGeometry; centerX: number; centerZ: number } {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const uScale = 36 / (MAP_HALF_X * 2);
    const vScale = 3 / 6.2;
    const topY = 0.12;
    let sumX = 0;
    let sumZ = 0;
    let activeCount = 0;

    const pushTopQuad = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      x3: number,
      z3: number,
    ) => {
      const base = positions.length / 3;
      const pts: [number, number][] = [
        [x0, z0],
        [x1, z1],
        [x2, z2],
        [x3, z3],
      ];
      for (const [wx, wz] of pts) {
        positions.push(wx, topY, wz);
        normals.push(0, 1, 0);
        uvs.push((wx + MAP_HALF_X) * uScale, (wz - 4.76) * vScale);
      }
      const crossY = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
      if (crossY >= 0) {
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      } else {
        indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
      topQuads.push(x0, z0, x1, z1, x2, z2, x3, z3);
    };

    const pushSkirtQuad = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      insideX: number,
      insideZ: number,
    ) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-4) return;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      let p0x = ax;
      let p0z = az;
      let p1x = bx;
      let p1z = bz;
      const nx = bz - az;
      const nz = -(bx - ax);
      if (nx * (insideX - mx) + nz * (insideZ - mz) > 0) {
        p0x = bx;
        p0z = bz;
        p1x = ax;
        p1z = az;
      }
      const unx = (p1z - p0z) / len;
      const unz = -(p1x - p0x) / len;
      const base = skirtPositions.length / 3;
      skirtPositions.push(
        p0x, topY, p0z,
        p1x, topY, p1z,
        p1x, 0, p1z,
        p0x, 0, p0z,
      );
      for (let k = 0; k < 4; k++) skirtNormals.push(unx, 0, unz);
      skirtIndices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    const isClaimedEarlier = (wx: number, wz: number): boolean => {
      for (let k = 0; k < ownerIdx; k++) {
        const prev = roadEntries[k];
        const dx = wx - prev.target.position.x;
        const dz = wz - prev.target.position.z;
        if (dx * dx + dz * dz > prev.maxRadiusSq) continue;
        const { lx, lz } = toRoadLocal(wx, wz, prev);
        if (
          isPointInsideTargetSidewalkLocal(
            prev.target.kind,
            lx,
            lz,
            prev.armMask,
            prev.target.length,
            prev.hiddenSet,
            prev.target.lanesPerDirection,
            prev.target.junctionAngle,
          )
        ) {
          return true;
        }
      }
      return false;
    };

    const tx = entry.target.position.x;
    const tz = entry.target.position.z;
    const cos = entry.cos;
    const sin = entry.sin;

    for (const { uVals, vVals, localPoint } of patches) {
      const cols = uVals.length - 1;
      const rows = vVals.length - 1;

      const gridX = new Float32Array((cols + 1) * (rows + 1));
      const gridZ = new Float32Array((cols + 1) * (rows + 1));
      for (let i = 0; i <= cols; i++) {
        for (let j = 0; j <= rows; j++) {
          const [lx, lz] = localPoint(uVals[i], vVals[j]);
          const idx = i * (rows + 1) + j;
          gridX[idx] = tx + lx * cos + lz * sin;
          gridZ[idx] = tz - lx * sin + lz * cos;
        }
      }

      const active = new Uint8Array(cols * rows);
      const cellCenterX = new Float32Array(cols * rows);
      const cellCenterZ = new Float32Array(cols * rows);

      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const uMid = (uVals[i] + uVals[i + 1]) * 0.5;
          const vMid = (vVals[j] + vVals[j + 1]) * 0.5;
          const [lx, lz] = localPoint(uMid, vMid);
          const cx = tx + lx * cos + lz * sin;
          const cz = tz - lx * sin + lz * cos;
          const cIdx = i * rows + j;
          cellCenterX[cIdx] = cx;
          cellCenterZ[cIdx] = cz;

          if (Math.abs(cx) > MAP_HALF_X + 1.5 || Math.abs(cz) > MAP_HALF_Z + 1.5) continue;
          if (
            isPointInsideAnyRoadway(
              cx,
              cz,
              roadEntries,
              allTargets,
              this.roadConnectorEntries,
            )
          ) {
            continue;
          }
          const p00 = i * (rows + 1) + j;
          const p10 = (i + 1) * (rows + 1) + j;
          const p11 = (i + 1) * (rows + 1) + (j + 1);
          const p01 = i * (rows + 1) + (j + 1);
          if (
            isPointInsideBusStopBay(cx, cz, allTargets) ||
            isPointInsideBusStopBay(gridX[p00], gridZ[p00], allTargets) ||
            isPointInsideBusStopBay(gridX[p10], gridZ[p10], allTargets) ||
            isPointInsideBusStopBay(gridX[p11], gridZ[p11], allTargets) ||
            isPointInsideBusStopBay(gridX[p01], gridZ[p01], allTargets)
          ) {
            continue;
          }
          if (isClaimedEarlier(cx, cz)) continue;
          active[cIdx] = 1;
          sumX += cx;
          sumZ += cz;
          activeCount++;
        }
      }

      for (let i = 0; i < cols; i++) {
        for (let j = 0; j < rows; j++) {
          const cIdx = i * rows + j;
          if (!active[cIdx]) continue;
          const p00 = i * (rows + 1) + j;
          const p10 = (i + 1) * (rows + 1) + j;
          const p11 = (i + 1) * (rows + 1) + (j + 1);
          const p01 = i * (rows + 1) + (j + 1);

          const x00 = gridX[p00];
          const z00 = gridZ[p00];
          const x10 = gridX[p10];
          const z10 = gridZ[p10];
          const x11 = gridX[p11];
          const z11 = gridZ[p11];
          const x01 = gridX[p01];
          const z01 = gridZ[p01];

          pushTopQuad(x00, z00, x10, z10, x11, z11, x01, z01);

          const cx = cellCenterX[cIdx];
          const cz = cellCenterZ[cIdx];
          if (i === 0 || !active[(i - 1) * rows + j]) pushSkirtQuad(x00, z00, x01, z01, cx, cz);
          if (i === cols - 1 || !active[(i + 1) * rows + j]) pushSkirtQuad(x10, z10, x11, z11, cx, cz);
          if (j === 0 || !active[i * rows + (j - 1)]) pushSkirtQuad(x00, z00, x10, z10, cx, cz);
          if (j === rows - 1 || !active[i * rows + (j + 1)]) pushSkirtQuad(x01, z01, x11, z11, cx, cz);
        }
      }
    }

    const geo = new THREE.BufferGeometry();
    if (indices.length > 0) {
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeBoundingSphere();
    }
    return {
      geometry: geo,
      centerX: activeCount > 0 ? sumX / activeCount : tx,
      centerZ: activeCount > 0 ? sumZ / activeCount : tz,
    };
  }

  private rebuildSidewalks(targets: StreetTarget[]): void {
    const roadEntries: RoadSpatialEntry[] = [];
    for (const t of targets) {
      if (!t.kind.startsWith('road-')) continue;
      const r = getRoadSpatialRadius(t.kind, t.length, t.lanesPerDirection, t.junctionAngle);
      const interInfo =
        t.kind === 'road-intersection' ? getIntersectionConnectionInfo(t, targets) : undefined;
      const armMask =
        t.kind === 'road-roundabout'
          ? getRoundaboutArmMask(t, targets)
          : interInfo?.armMask;
      roadEntries.push({
        target: t,
        cos: Math.cos(t.rotationY),
        sin: Math.sin(t.rotationY),
        maxRadiusSq: r * r,
        armMask,
        intersectionLegYaws: interInfo?.legYaws,
        hiddenSet: new Set(t.hiddenSidewalks ?? []),
      });
    }

    for (const child of [...this.sidewalkGroup.children]) {
      this.sidewalkGroup.remove(child);
      const mesh = child as THREE.Mesh;
      if (mesh.geometry) mesh.geometry.dispose();
    }
    this.sidewalkCurbMesh = null;
    this.sidewalkMeshes = [];
    this.roadSidewalkQuads = [];
    this.modularRoadEntries = roadEntries;
    this.rebuildRoadConnectors(roadEntries, targets);
    this.roundaboutEntries = [];
    this.intersectionEntries = [];
    this.crosswalkEntries = [];
    for (let i = 0; i < roadEntries.length; i++) {
      const entry = roadEntries[i];
      if (entry.target.kind === 'road-roundabout' || entry.target.kind === 'road-culdesac') {
        const isMini = entry.target.kind === 'road-culdesac';
        this.roundaboutEntries.push({
          idx: i,
          entry,
          isMini,
          ringZoneR: isMini ? 5.25 : 8.55,
          yieldLineR: isMini ? 6.25 : 10.1,
          approachMaxR: isMini ? 16.0 : 23.5,
        });
      } else if (entry.target.kind === 'road-intersection') {
        this.intersectionEntries.push({
          x: entry.target.position.x,
          z: entry.target.position.z,
          stopBarDist: 7.72,
        });
      } else if (entry.target.kind === 'road-crosswalk') {
        this.crosswalkEntries.push({
          x: entry.target.position.x,
          z: entry.target.position.z,
          cos: entry.cos,
          sin: entry.sin,
          halfL: 3.0,
          halfW: getStraightRoadWidth(entry.target.lanesPerDirection) * 0.5,
        });
      }
    }
    this.roadGraph = buildRoadLaneGraph(roadEntries);
    this.walkGraph = buildWalkGraph(roadEntries, targets);
    this.pickablesDirty = true;
    for (const actor of this.animatedActors.values()) {
      if (actor.motion === 'drive') {
        if (
          actor.parkingPhase === 'entering-lot' ||
          actor.parkingPhase === 'parked' ||
          actor.parkingPhase === 'reversing-out'
        ) {
          continue;
        }
        this.clearActorParkingState(actor);
        actor.graphNodeId = undefined;
        actor.subPath = undefined;
        actor.subPathIdx = 0;
        actor.roundaboutSteps = 0;
      } else if (actor.motion === 'walk') {
        if (
          actor.buildingVisitPhase === 'entering-door' ||
          actor.buildingVisitPhase === 'inside' ||
          actor.buildingVisitPhase === 'exiting-door'
        ) {
          continue;
        }
        this.clearActorBuildingVisit(actor);
        this.initPedestrianWalk(actor);
      }
    }

    if (roadEntries.length === 0) {
      this.updateConcreteMask();
      this.refreshGroundPickMeshes();
      return;
    }

    const skirtPositions: number[] = [];
    const skirtNormals: number[] = [];
    const skirtIndices: number[] = [];
    const roadTopQuads: number[] = [];

    const lin = (a: number, b: number, segs: number): number[] => {
      const arr: number[] = [];
      for (let i = 0; i <= segs; i++) arr.push(a + ((b - a) * i) / segs);
      return arr;
    };

    const mergeSortedAngles = (a: number, b: number, baseSegs: number, critical: number[]): number[] => {
      const set = new Set<number>(lin(a, b, baseSegs));
      for (const c of critical) {
        if (c > a + 1e-4 && c < b - 1e-4) set.add(c);
      }
      return Array.from(set).sort((x, y) => x - y);
    };

    const emitSidewalkPart = (
      entry: RoadSpatialEntry,
      ownerIdx: number,
      partKey: string,
      patches: Array<{
        uVals: number[];
        vVals: number[];
        localPoint: (u: number, v: number) => [number, number];
      }>,
    ) => {
      if (entry.hiddenSet.has(partKey)) return;
      const { geometry, centerX, centerZ } = this.buildSidewalkPartGeometry(
        entry,
        ownerIdx,
        roadEntries,
        targets,
        patches,
        skirtPositions,
        skirtNormals,
        skirtIndices,
        roadTopQuads,
      );
      if (!geometry.index || geometry.index.count === 0) {
        geometry.dispose();
        return;
      }

      const key = `${entry.target.id}::${partKey}`;
      const info: SelectedSidewalkInfo = {
        key,
        targetId: entry.target.id,
        partKey,
        label: formatCompassSideLabel(
          centerX - entry.target.position.x,
          centerZ - entry.target.position.z,
          entry.target.label,
        ),
        position: {
          x: Math.round(centerX * 10) / 10,
          z: Math.round(centerZ * 10) / 10,
        },
      };
      const isSelected = key === this.selectedSidewalkKey;
      const mesh = new THREE.Mesh(
        geometry,
        isSelected ? this.selectedSidewalkMat : this.sidewalkPickerMat,
      );
      mesh.position.y = isSelected ? 0.002 : 0;
      mesh.receiveShadow = true;
      mesh.userData.selectSidewalkKey = key;
      mesh.userData.sidewalkInfo = info;
      mesh.layers.enable(1);

      this.sidewalkGroup.add(mesh);
      this.sidewalkMeshes.push(mesh);
    };

    for (let idx = 0; idx < roadEntries.length; idx++) {
      const entry = roadEntries[idx];
      const kind = entry.target.kind;

      if (kind === 'road-2lane') {
        const halfL =
          entry.target.length && entry.target.length > 0 ? entry.target.length * 0.5 : 4.0;
        const halfW = getStraightRoadWidth(entry.target.lanesPerDirection) * 0.5;
        const swIn = halfW + 0.24;
        const swOut = halfW + 2.74;
        const uSegs = Math.max(8, Math.round(halfL * 4));
        emitSidewalkPart(entry, idx, 'north', [
          { uVals: lin(-halfL, halfL, uSegs), vVals: lin(-swOut, -swIn, 4), localPoint: (lx, lz) => [lx, lz] },
        ]);
        emitSidewalkPart(entry, idx, 'south', [
          { uVals: lin(-halfL, halfL, uSegs), vVals: lin(swIn, swOut, 4), localPoint: (lx, lz) => [lx, lz] },
        ]);
      } else if (kind === 'road-crosswalk') {
        const halfW = getStraightRoadWidth(entry.target.lanesPerDirection) * 0.5;
        const swIn = halfW + 0.24;
        const swOut = halfW + 2.74;
        emitSidewalkPart(entry, idx, 'north', [
          { uVals: lin(-3, 3, 12), vVals: lin(-swOut, -swIn, 4), localPoint: (lx, lz) => [lx, lz] },
        ]);
        emitSidewalkPart(entry, idx, 'south', [
          { uVals: lin(-3, 3, 12), vVals: lin(swIn, swOut, 4), localPoint: (lx, lz) => [lx, lz] },
        ]);
      } else if (kind === 'road-intersection') {
        const armMask = entry.armMask ?? 0;
        const angleDeg = normalizeJunctionAngle(entry.target.junctionAngle);
        if (angleDeg === DEFAULT_JUNCTION_ANGLE) {
          for (const sx of [-1, 1]) {
            for (const sz of [-1, 1]) {
              const adjMask = (sx < 0 ? 2 : 1) | (sz < 0 ? 8 : 4);
              if ((armMask & adjMask) === 0) continue;
              const partKey = `${sz < 0 ? 'n' : 's'}${sx < 0 ? 'w' : 'e'}`;
              const ax0 = sx < 0 ? sx * 4.74 : sx * 4.5;
              const ax1 = sx < 0 ? sx * 4.5 : sx * 4.74;
              const bx0 = sx < 0 ? sx * 7.24 : sx * 4.74;
              const bx1 = sx < 0 ? sx * 4.74 : sx * 7.24;
              const az0 = sz < 0 ? sz * 7.24 : sz * 4.74;
              const az1 = sz < 0 ? sz * 4.74 : sz * 7.24;
              const bz0 = sz < 0 ? sz * 7.24 : sz * 4.5;
              const bz1 = sz < 0 ? sz * 4.5 : sz * 7.24;
              emitSidewalkPart(entry, idx, partKey, [
                { uVals: [ax0, ax1], vVals: lin(az0, az1, 4), localPoint: (lx, lz) => [lx, lz] },
                { uVals: lin(bx0, bx1, 5), vVals: lin(bz0, bz1, 5), localPoint: (lx, lz) => [lx, lz] },
              ]);
            }
          }
        } else {
          const m = getJunctionGeometryMetrics(angleDeg, 4.5);
          const mIn = getJunctionGeometryMetrics(angleDeg, 4.74);
          const mOut = getJunctionGeometryMetrics(angleDeg, 7.24);
          const bPerpX = m.uz;
          const bPerpZ = -m.ux;
          const cornerSpecs: Array<{
            key: 'nw' | 'ne' | 'sw' | 'se';
            adjMask: number;
            hSign: 1 | -1;
            bSign: 1 | -1;
            hPerp: -1 | 1;
            bPerp: -1 | 1;
          }> = [
            { key: 'nw', adjMask: 2 | 8, hSign: -1, bSign: -1, hPerp: -1, bPerp: -1 },
            { key: 'ne', adjMask: 1 | 8, hSign: 1, bSign: -1, hPerp: -1, bPerp: 1 },
            { key: 'sw', adjMask: 2 | 4, hSign: -1, bSign: 1, hPerp: 1, bPerp: -1 },
            { key: 'se', adjMask: 1 | 4, hSign: 1, bSign: 1, hPerp: 1, bPerp: 1 },
          ];
          for (const cs of cornerSpecs) {
            if ((armMask & cs.adjMask) === 0) continue;
            const cIn = mIn.corners[cs.key];
            const cOut = mOut.corners[cs.key];
            const hBit = cs.hSign > 0 ? 1 : 2;
            const bBit = cs.bSign > 0 ? 4 : 8;
            const patches: Array<{
              uVals: number[];
              vVals: number[];
              localPoint: (u: number, v: number) => [number, number];
            }> = [];
            if ((armMask & hBit) !== 0 && cs.hSign * (m.armDist * cs.hSign - cIn[0]) > 0.05) {
              const xEnd = cs.hSign * m.armDist;
              const u0 = Math.min(cIn[0], xEnd);
              const u1 = Math.max(cIn[0], xEnd);
              const z0 = cs.hPerp > 0 ? 4.74 : -7.24;
              const z1 = cs.hPerp > 0 ? 7.24 : -4.74;
              patches.push({
                uVals: lin(u0, u1, 6),
                vVals: lin(z0, z1, 4),
                localPoint: (u, v) => [u, v],
              });
            }
            if ((armMask & bBit) !== 0) {
              const cAlong = cIn[0] * (m.ux * cs.bSign) + cIn[1] * (m.uz * cs.bSign);
              const gap = m.armDist - cAlong;
              if (gap > 0.05) {
                const bx = m.ux * cs.bSign;
                const bz = m.uz * cs.bSign;
                const px = bPerpX * cs.bPerp;
                const pz = bPerpZ * cs.bPerp;
                patches.push({
                  uVals: lin(cAlong, m.armDist, 6),
                  vVals: lin(4.74, 7.24, 4),
                  localPoint: (u, v) => [bx * u + px * v, bz * u + pz * v],
                });
              }
            }
            if ((armMask & cs.adjMask) === cs.adjMask) {
              patches.push({
                uVals: lin(0, 1, 3),
                vVals: lin(0, 1, 3),
                localPoint: (u, v) => {
                  const p0x = cIn[0] + (cOut[0] - cIn[0]) * v;
                  const p0z = cIn[1] + (cOut[1] - cIn[1]) * v;
                  const xEdge = cs.hSign * Math.max(Math.abs(cIn[0]), Math.abs(cOut[0]));
                  const p1x = xEdge;
                  const p1z = cIn[1] + (cOut[1] - cIn[1]) * v;
                  return [p0x + (p1x - p0x) * u, p0z + (p1z - p0z) * u];
                },
              });
            }
            if (patches.length > 0) {
              emitSidewalkPart(entry, idx, cs.key, patches);
            }
          }
        }
      } else if (kind === 'road-turn-90') {
        const tm = getAdaptiveTurnMetrics(entry.target.junctionAngle);
        const outerSegs = Math.max(12, Math.round(24 * (tm.bendDeg / 90)));
        const innerSegs = Math.max(10, Math.round(14 * (tm.bendDeg / 90)));
        emitSidewalkPart(entry, idx, 'outer', [
          {
            uVals: lin(tm.startAng, tm.endAng, outerSegs),
            vVals: lin(tm.rOuter + 0.24, tm.rOuter + 2.74, 4),
            localPoint: (ang, r) => [
              tm.pivotX + r * Math.cos(ang),
              tm.pivotZ - r * Math.sin(ang),
            ],
          },
        ]);
        emitSidewalkPart(entry, idx, 'inner', [
          {
            uVals: lin(tm.startAng, tm.endAng, innerSegs),
            vVals: lin(Math.max(0.02, tm.rInner - 2.74), tm.rInner - 0.24, 3),
            localPoint: (ang, r) => [
              tm.pivotX + r * Math.cos(ang),
              tm.pivotZ - r * Math.sin(ang),
            ],
          },
        ]);
      } else if (kind === 'road-curve-45') {
        emitSidewalkPart(entry, idx, 'inner', [
          {
            uVals: lin(Math.PI / 4, Math.PI / 2, 18),
            vVals: lin(6.76, 9.26, 4),
            localPoint: (ang, r) => [-4.95 + r * Math.cos(ang), 11.95 - r * Math.sin(ang)],
          },
        ]);
        emitSidewalkPart(entry, idx, 'outer', [
          {
            uVals: lin(Math.PI / 4, Math.PI / 2, 24),
            vVals: lin(18.74, 21.24, 4),
            localPoint: (ang, r) => [-4.95 + r * Math.cos(ang), 11.95 - r * Math.sin(ang)],
          },
        ]);
      } else if (kind === 'road-roundabout') {
        const armMask = entry.armMask ?? 15;
        const openE = (armMask & 1) !== 0;
        const openN = (armMask & 2) !== 0;
        const openW = (armMask & 4) !== 0;
        const openS = (armMask & 8) !== 0;

        for (const sx of [-1, 1]) {
          for (const sz of [-1, 1]) {
            const openX = sx > 0 ? openE : openW;
            const openZ = sz > 0 ? openS : openN;
            const aMin = openX ? Math.atan2(4.74, 10.0) : Math.asin(4.74 / 12.35);
            const aMax = openZ ? Math.atan2(10.0, 4.74) : Math.acos(4.74 / 12.35);
            const thetas = mergeSortedAngles(aMin, aMax, 24, [
              Math.asin(4.74 / 9.85),
              Math.atan2(7.24, 10.0),
              Math.atan2(10.0, 7.24),
              Math.acos(4.74 / 9.85),
            ]);
            const partKey = `${sz < 0 ? 'n' : 's'}${sx < 0 ? 'w' : 'e'}`;
            emitSidewalkPart(entry, idx, partKey, [
              {
                uVals: thetas,
                vVals: lin(0, 1, 4),
                localPoint: (th, t) => {
                  const c = Math.cos(th);
                  const s = Math.sin(th);
                  const rIn = Math.max(9.85, 4.74 / s, 4.74 / c);
                  const rOut = Math.min(12.35, openX ? 10.0 / c : 12.35, openZ ? 10.0 / s : 12.35);
                  const r = rIn + (Math.max(rIn, rOut) - rIn) * t;
                  return [sx * r * c, sz * r * s];
                },
              },
            ]);
          }
        }

        // Continuous curved sidewalk across any sealed roundabout arms
        for (const [bit, capName, cosD, sinD] of [
          [1, 'cap-E', 1, 0],
          [2, 'cap-N', 0, -1],
          [4, 'cap-W', -1, 0],
          [8, 'cap-S', 0, 1],
        ] as const) {
          if ((armMask & bit) !== 0) continue;
          emitSidewalkPart(entry, idx, capName, [
            {
              uVals: lin(-4.74, 4.74, 20),
              vVals: lin(0, 1, 4),
              localPoint: (v, t) => {
                const uIn = Math.sqrt(9.85 * 9.85 - v * v);
                const uOut = Math.sqrt(12.35 * 12.35 - v * v);
                const u = uIn + (uOut - uIn) * t;
                return [u * cosD - v * sinD, u * sinD + v * cosD];
              },
            },
          ]);
        }
      } else if (kind === 'road-culdesac') {
        emitSidewalkPart(entry, idx, 'ring', [
          {
            uVals: lin(0, Math.PI * 2, 36),
            vVals: lin(6.19, 8.69, 4),
            localPoint: (ang, r) => [r * Math.cos(ang), r * Math.sin(ang)],
          },
        ]);
      } else if (kind === 'road-deadend') {
        const thetaNeck = Math.asin(4.74 / 6.18);
        const aEnd = Math.PI - thetaNeck;
        const critFlare = Math.acos(-3.96 / 8.68);
        const thetas = mergeSortedAngles(-aEnd, aEnd, 32, [-critFlare, critFlare]);
        emitSidewalkPart(entry, idx, 'ring', [
          { uVals: lin(-6.0, -3.96, 4), vVals: lin(-7.24, -4.74, 4), localPoint: (lx, lz) => [lx, lz] },
          { uVals: lin(-6.0, -3.96, 4), vVals: lin(4.74, 7.24, 4), localPoint: (lx, lz) => [lx, lz] },
          {
            uVals: thetas,
            vVals: lin(0, 1, 4),
            localPoint: (ang, t) => {
              const c = Math.cos(ang);
              const s = Math.sin(ang);
              const rIn = 6.18;
              const rOut = c < -3.96 / 8.68 ? Math.min(8.68, Math.max(rIn, -3.96 / c)) : 8.68;
              const r = rIn + (rOut - rIn) * t;
              return [r * c, r * s];
            },
          },
        ]);
      }
    }

    if (skirtIndices.length > 0) {
      const curbGeo = new THREE.BufferGeometry();
      curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPositions, 3));
      curbGeo.setAttribute('normal', new THREE.Float32BufferAttribute(skirtNormals, 3));
      curbGeo.setIndex(skirtIndices);
      curbGeo.computeBoundingSphere();
      const curbMesh = new THREE.Mesh(curbGeo, this.curbMat);
      curbMesh.receiveShadow = true;
      this.sidewalkGroup.add(curbMesh);
      this.sidewalkCurbMesh = curbMesh;
    }

    this.roadSidewalkQuads = roadTopQuads;
    this.updateConcreteMask();
    this.refreshGroundPickMeshes();
  }

  private rebuildRoadConnectors(
    roadEntries: RoadSpatialEntry[],
    targets: StreetTarget[],
  ): void {
    if (this.gasStationConnectorMesh) {
      this.scene.remove(this.gasStationConnectorMesh);
      this.gasStationConnectorMesh.geometry.dispose();
      this.gasStationConnectorMesh = null;
    }
    if (this.gasStationConnectorCurbMesh) {
      this.scene.remove(this.gasStationConnectorCurbMesh);
      this.gasStationConnectorCurbMesh.geometry.dispose();
      this.gasStationConnectorCurbMesh = null;
    }
    if (this.gasStationSidewalkMesh) {
      this.scene.remove(this.gasStationSidewalkMesh);
      this.gasStationSidewalkMesh.geometry.dispose();
      this.gasStationSidewalkMesh = null;
    }
    this.gasStationSidewalkIds.clear();
    this.gasStationSidewalkQuads = [];
    this.hiddenGasStationSideCurbs.clear();

    const nextConnectors: RoadConnectorEntry[] = [];

    for (const lot of targets) {
      if (lot.kind !== 'parking-lot') continue;
      const sinL = Math.sin(lot.rotationY);
      const cosL = Math.cos(lot.rotationY);
      const start = this.toLotWorld(lot, 0, 5.9);
      const end = this.toLotWorld(lot, 0, 9.1);
      nextConnectors.push({
        ownerId: lot.id,
        kind: 'parking-driveway',
        startX: start.x,
        startZ: start.z,
        endX: end.x,
        endZ: end.z,
        dirX: sinL,
        dirZ: cosL,
        perpX: cosL,
        perpZ: -sinL,
        halfWidth: 2.52,
        length: 3.2,
        corners: [
          this.toLotWorld(lot, -2.52, 5.9),
          this.toLotWorld(lot, 2.52, 5.9),
          this.toLotWorld(lot, 2.52, 9.1),
          this.toLotWorld(lot, -2.52, 9.1),
        ],
      });
    }

    const gasStations = targets.filter((t) => t.kind === 'building-gas-station');
    if (gasStations.length > 0 && roadEntries.length > 0) {
      const pathSidewalks = targets
        .filter((t) => t.kind === 'path-sidewalk' || t.kind === 'path-raised-sidewalk')
        .map((t) => {
          const halfW = t.kind === 'path-raised-sidewalk' ? 1.25 : 1.5;
          return {
            x: t.position.x,
            z: t.position.z,
            cos: Math.cos(t.rotationY),
            sin: Math.sin(t.rotationY),
            halfL: t.junctionType
              ? halfW
              : (t.length && t.length > 0 ? t.length : 8.0) * 0.5,
            halfW,
          };
        });
      const probeSidewalkDist = (
        ox: number,
        oz: number,
        dx: number,
        dz: number,
        maxDist: number,
      ): number => {
        for (let d = 0.04; d <= maxDist; d += 0.08) {
          if (classifySidewalkAtPoint(ox + dx * d, oz + dz * d, roadEntries, pathSidewalks)) {
            let lo = Math.max(0, d - 0.08);
            let hi = d;
            for (let it = 0; it < 7; it++) {
              const mid = (lo + hi) * 0.5;
              if (
                classifySidewalkAtPoint(ox + dx * mid, oz + dz * mid, roadEntries, pathSidewalks)
              ) {
                hi = mid;
              } else {
                lo = mid;
              }
            }
            return hi;
          }
        }
        return -1;
      };
      const solidObstacles: Array<{
        id: string;
        x: number;
        z: number;
        cos: number;
        sin: number;
        hw: number;
        hl: number;
        maxRSq: number;
      }> = [];
      for (const obTarget of targets) {
        if (obTarget.motion || isRoadOrPathKind(obTarget.kind) || obTarget.kind === 'traffic-light') {
          continue;
        }
        const dims = BUILDING_DEFAULT_DIMENSIONS[obTarget.kind];
        if (!dims) continue;
        const hw = (obTarget.width ?? dims.width) * 0.5 - 0.05;
        const hl = (obTarget.length ?? dims.length) * 0.5 - 0.05;
        solidObstacles.push({
          id: obTarget.id,
          x: obTarget.position.x,
          z: obTarget.position.z,
          cos: Math.cos(obTarget.rotationY),
          sin: Math.sin(obTarget.rotationY),
          hw: Math.max(0.2, hw),
          hl: Math.max(0.2, hl),
          maxRSq: (hw + 0.6) * (hw + 0.6) + (hl + 0.6) * (hl + 0.6),
        });
      }

      const isObstructed = (wx: number, wz: number, ownerId: string): boolean => {
        if (Math.abs(wx) > MAP_HALF_X + 1.2 || Math.abs(wz) > MAP_HALF_Z + 1.2) return true;
        if (isPointInsideParkingLotPad(wx, wz, targets)) return true;
        for (let i = 0; i < solidObstacles.length; i++) {
          const ob = solidObstacles[i];
          if (ob.id === ownerId) continue;
          const dx = wx - ob.x;
          const dz = wz - ob.z;
          if (dx * dx + dz * dz > ob.maxRSq) continue;
          const lx = dx * ob.cos - dz * ob.sin;
          const lz = dx * ob.sin + dz * ob.cos;
          if (Math.abs(lx) < ob.hw && Math.abs(lz) < ob.hl) return true;
        }
        return false;
      };

      const roadPositions: number[] = [];
      const roadNormals: number[] = [];
      const roadUvs: number[] = [];
      const roadIndices: number[] = [];

      const curbPositions: number[] = [];
      const curbNormals: number[] = [];
      const curbIndices: number[] = [];

      const swPositions: number[] = [];
      const swNormals: number[] = [];
      const swUvs: number[] = [];
      const swIndices: number[] = [];
      const swUScale = 36 / (MAP_HALF_X * 2);
      const swVScale = 3 / 6.2;

      const pushQuad = (
        posArr: number[],
        normArr: number[],
        idxArr: number[],
        x0: number,
        y0: number,
        z0: number,
        x1: number,
        y1: number,
        z1: number,
        x2: number,
        y2: number,
        z2: number,
        x3: number,
        y3: number,
        z3: number,
        nx: number,
        ny: number,
        nz: number,
        uvArr?: number[],
      ) => {
        const base = posArr.length / 3;
        posArr.push(x0, y0, z0, x1, y1, z1, x2, y2, z2, x3, y3, z3);
        for (let k = 0; k < 4; k++) normArr.push(nx, ny, nz);
        if (uvArr) {
          uvArr.push(
            x0 / 9.0, z0 / 9.0,
            x1 / 9.0, z1 / 9.0,
            x2 / 9.0, z2 / 9.0,
            x3 / 9.0, z3 / 9.0,
          );
        }
        const ax = x1 - x0;
        const ay = y1 - y0;
        const az = z1 - z0;
        const bx = x2 - x0;
        const by = y2 - y0;
        const bz = z2 - z0;
        const cx = ay * bz - az * by;
        const cy = az * bx - ax * bz;
        const cz = ax * by - ay * bx;
        if (cx * nx + cy * ny + cz * nz >= 0) {
          idxArr.push(base, base + 1, base + 2, base, base + 2, base + 3);
        } else {
          idxArr.push(base, base + 2, base + 1, base, base + 3, base + 2);
        }
      };

      const pushBox = (
        cx: number,
        cy: number,
        cz: number,
        dirX: number,
        dirZ: number,
        perpX: number,
        perpZ: number,
        halfW: number,
        halfH: number,
        halfL: number,
      ) => {
        const pt = (u: number, v: number, y: number): [number, number, number] => [
          cx + dirX * v + perpX * u,
          cy + y,
          cz + dirZ * v + perpZ * u,
        ];
        const p001 = pt(-halfW, -halfL, halfH);
        const p101 = pt(halfW, -halfL, halfH);
        const p111 = pt(halfW, halfL, halfH);
        const p011 = pt(-halfW, halfL, halfH);
        const p000 = pt(-halfW, -halfL, -halfH);
        const p100 = pt(halfW, -halfL, -halfH);
        const p110 = pt(halfW, halfL, -halfH);
        const p010 = pt(-halfW, halfL, -halfH);

        pushQuad(
          curbPositions, curbNormals, curbIndices,
          p001[0], p001[1], p001[2],
          p101[0], p101[1], p101[2],
          p111[0], p111[1], p111[2],
          p011[0], p011[1], p011[2],
          0, 1, 0,
        );
        pushQuad(
          curbPositions, curbNormals, curbIndices,
          p000[0], p000[1], p000[2],
          p001[0], p001[1], p001[2],
          p011[0], p011[1], p011[2],
          p010[0], p010[1], p010[2],
          -perpX, 0, -perpZ,
        );
        pushQuad(
          curbPositions, curbNormals, curbIndices,
          p100[0], p100[1], p100[2],
          p110[0], p110[1], p110[2],
          p111[0], p111[1], p111[2],
          p101[0], p101[1], p101[2],
          perpX, 0, perpZ,
        );
        pushQuad(
          curbPositions, curbNormals, curbIndices,
          p000[0], p000[1], p000[2],
          p100[0], p100[1], p100[2],
          p101[0], p101[1], p101[2],
          p001[0], p001[1], p001[2],
          -dirX, 0, -dirZ,
        );
        pushQuad(
          curbPositions, curbNormals, curbIndices,
          p010[0], p010[1], p010[2],
          p011[0], p011[1], p011[2],
          p111[0], p111[1], p111[2],
          p110[0], p110[1], p110[2],
          dirX, 0, dirZ,
        );
      };

      const MAX_DRIVEWAY_DIST = 12.0;
      const RAY_STEP = 0.2;

      for (const station of gasStations) {
        const w = station.width ?? 11.4;
        const l = station.length ?? 7.8;
        const h = station.height ?? 5.0;
        const halfW = w * 0.5;
        const halfL = l * 0.5;
        const cosR = Math.cos(station.rotationY);
        const sinR = Math.sin(station.rotationY);
        const toWorld = (lx: number, lz: number) => ({
          x: station.position.x + lx * cosR + lz * sinR,
          z: station.position.z - lx * sinR + lz * cosR,
        });

        // Prefer the open front pump apron (+Z), fall back to side/rear if placed perpendicular/reversed
        const candidateEdges: Array<{
          ox: number;
          oz: number;
          dirX: number;
          dirZ: number;
          perpX: number;
          perpZ: number;
          connHalfW: number;
        }> = [
          {
            ...(() => {
              const p = toWorld(0, halfL);
              return { ox: p.x, oz: p.z };
            })(),
            dirX: sinR,
            dirZ: cosR,
            perpX: cosR,
            perpZ: -sinR,
            connHalfW: clamp(w * 0.34, 2.2, 3.2),
          },
          {
            ...(() => {
              const p = toWorld(halfW, 0);
              return { ox: p.x, oz: p.z };
            })(),
            dirX: cosR,
            dirZ: -sinR,
            perpX: -sinR,
            perpZ: -cosR,
            connHalfW: clamp(l * 0.3, 1.95, 2.6),
          },
          {
            ...(() => {
              const p = toWorld(-halfW, 0);
              return { ox: p.x, oz: p.z };
            })(),
            dirX: -cosR,
            dirZ: sinR,
            perpX: sinR,
            perpZ: cosR,
            connHalfW: clamp(l * 0.3, 1.95, 2.6),
          },
          {
            ...(() => {
              const p = toWorld(0, -halfL);
              return { ox: p.x, oz: p.z };
            })(),
            dirX: -sinR,
            dirZ: -cosR,
            perpX: -cosR,
            perpZ: sinR,
            connHalfW: clamp(w * 0.34, 2.2, 3.2),
          },
        ];

        let chosen: {
          edge: (typeof candidateEdges)[number];
          hitDist: number;
        } | null = null;

        for (let cIdx = 0; cIdx < candidateEdges.length; cIdx++) {
          const edge = candidateEdges[cIdx];
          let hitDist = -1;
          let obstructed = false;
          for (let d = RAY_STEP; d <= MAX_DRIVEWAY_DIST; d += RAY_STEP) {
            const px = edge.ox + edge.dirX * d;
            const pz = edge.oz + edge.dirZ * d;
            if (isPointInsideModularRoadway(px, pz, roadEntries)) {
              let lo = Math.max(0, d - RAY_STEP);
              let hi = d;
              for (let it = 0; it < 6; it++) {
                const mid = (lo + hi) * 0.5;
                if (
                  isPointInsideModularRoadway(
                    edge.ox + edge.dirX * mid,
                    edge.oz + edge.dirZ * mid,
                    roadEntries,
                  )
                ) {
                  hi = mid;
                } else {
                  lo = mid;
                }
              }
              hitDist = hi;
              break;
            }
            if (d > 0.35) {
              for (const u of [0, -edge.connHalfW * 0.65, edge.connHalfW * 0.65]) {
                if (isObstructed(px + edge.perpX * u, pz + edge.perpZ * u, station.id)) {
                  obstructed = true;
                  break;
                }
              }
              if (obstructed) break;
            }
          }
          if (!obstructed && hitDist >= 0.1) {
            if (cIdx === 0) {
              chosen = { edge, hitDist };
              break;
            }
            if (!chosen || hitDist < chosen.hitDist) {
              chosen = { edge, hitDist };
            }
          }
        }

        if (!chosen) continue;

        const { edge, hitDist } = chosen;
        const startShift = -0.06;
        const endDist = hitDist + 0.04;
        const startX = edge.ox + edge.dirX * startShift;
        const startZ = edge.oz + edge.dirZ * startShift;
        const endX = edge.ox + edge.dirX * endDist;
        const endZ = edge.oz + edge.dirZ * endDist;
        const connLen = endDist - startShift;
        const hw = edge.connHalfW;

        nextConnectors.push({
          ownerId: station.id,
          kind: 'gas-station-driveway',
          startX,
          startZ,
          endX,
          endZ,
          dirX: edge.dirX,
          dirZ: edge.dirZ,
          perpX: edge.perpX,
          perpZ: edge.perpZ,
          halfWidth: hw,
          length: connLen,
          corners: [
            { x: startX - edge.perpX * hw, z: startZ - edge.perpZ * hw },
            { x: startX + edge.perpX * hw, z: startZ + edge.perpZ * hw },
            { x: endX + edge.perpX * hw, z: endZ + edge.perpZ * hw },
            { x: endX - edge.perpX * hw, z: endZ - edge.perpZ * hw },
          ],
        });

        // Join flush onto the asphalt pump forecourt (or gently ramp from rear plinth if attached behind)
        const roadY = 0.014;
        const padLipY =
          edge === candidateEdges[3] ? clamp(0.175 * (h / 5.0), 0.04, 0.24) : 0.015;
        const rampEndDist = Math.min(0.42, endDist * 0.45);
        const rStartX = startX;
        const rStartZ = startZ;
        const rMidX = edge.ox + edge.dirX * rampEndDist;
        const rMidZ = edge.oz + edge.dirZ * rampEndDist;

        // Extend asphalt slightly under flanking curbs & carved sidewalk edges so no dark terrain slit appears
        const asphaltHw = hw + 0.36;
        pushQuad(
          roadPositions, roadNormals, roadIndices,
          rStartX - edge.perpX * asphaltHw, padLipY, rStartZ - edge.perpZ * asphaltHw,
          rStartX + edge.perpX * asphaltHw, padLipY, rStartZ + edge.perpZ * asphaltHw,
          rMidX + edge.perpX * asphaltHw, roadY, rMidZ + edge.perpZ * asphaltHw,
          rMidX - edge.perpX * asphaltHw, roadY, rMidZ - edge.perpZ * asphaltHw,
          0, 1, 0,
          roadUvs,
        );
        pushQuad(
          roadPositions, roadNormals, roadIndices,
          rMidX - edge.perpX * asphaltHw, roadY, rMidZ - edge.perpZ * asphaltHw,
          rMidX + edge.perpX * asphaltHw, roadY, rMidZ + edge.perpZ * asphaltHw,
          endX + edge.perpX * asphaltHw, roadY, endZ + edge.perpZ * asphaltHw,
          endX - edge.perpX * asphaltHw, roadY, endZ - edge.perpZ * asphaltHw,
          0, 1, 0,
          roadUvs,
        );

        const hasFrontDriveway = edge === candidateEdges[0];
        if (hasFrontDriveway) {
          const lScale = clamp(l / 7.8, 0.45, 2.8);
          const forecourtDepth = 4.8 * lScale;
          const scWidth = clamp(w / 11.4, 0.45, 2.8) * 0.28;
          const scHalfW = scWidth * 0.5;

          for (const side of [-1, 1]) {
            const sideDirX = side * edge.perpX;
            const sideDirZ = side * edge.perpZ;
            const sideBaseX = edge.ox + sideDirX * halfW;
            const sideBaseZ = edge.oz + sideDirZ * halfW;

            let sideExtend = 0;
            const sideMidHit = probeSidewalkDist(
              sideBaseX - edge.dirX * (forecourtDepth * 0.5),
              sideBaseZ - edge.dirZ * (forecourtDepth * 0.5),
              sideDirX,
              sideDirZ,
              1.4,
            );
            if (sideMidHit > 0.02 && sideMidHit <= 1.4) {
              const probeLat = sideMidHit + 0.12;
              const backOk = classifySidewalkAtPoint(
                sideBaseX - edge.dirX * Math.max(0.35, forecourtDepth - 0.35) + sideDirX * probeLat,
                sideBaseZ - edge.dirZ * Math.max(0.35, forecourtDepth - 0.35) + sideDirZ * probeLat,
                roadEntries,
                pathSidewalks,
              );
              const frontOk = classifySidewalkAtPoint(
                sideBaseX - edge.dirX * 0.35 + sideDirX * probeLat,
                sideBaseZ - edge.dirZ * 0.35 + sideDirZ * probeLat,
                roadEntries,
                pathSidewalks,
              );
              if (backOk && frontOk) {
                sideExtend = sideMidHit;
                let hiddenSet = this.hiddenGasStationSideCurbs.get(station.id);
                if (!hiddenSet) {
                  hiddenSet = new Set<number>();
                  this.hiddenGasStationSideCurbs.set(station.id, hiddenSet);
                }
                hiddenSet.add(side);
              }
            }

            const wingStartLat = hw + 0.25;
            const wingEndLat = Math.max(wingStartLat, halfW + sideExtend - 0.15);
            const dInner = probeSidewalkDist(
              edge.ox + sideDirX * wingStartLat,
              edge.oz + sideDirZ * wingStartLat,
              edge.dirX,
              edge.dirZ,
              1.65,
            );
            const dOuter = probeSidewalkDist(
              edge.ox + sideDirX * wingEndLat,
              edge.oz + sideDirZ * wingEndLat,
              edge.dirX,
              edge.dirZ,
              1.65,
            );
            let frontExtend = 0;
            if (
              dInner > 0.02 &&
              dInner <= 1.65 &&
              dOuter > 0.02 &&
              dOuter <= 1.65 &&
              Math.abs(dInner - dOuter) <= 0.15
            ) {
              frontExtend = Math.min(dInner, dOuter);
            } else if (dInner > 0.02 && dInner <= 1.65) {
              frontExtend = dInner;
            }
            if (frontExtend >= hitDist - 0.28) {
              frontExtend = 0;
            }

            // Extend forecourt asphalt seamlessly to the sidewalk curb edges
            if (sideExtend > 0.02) {
              const aMinLat = halfW - 0.06;
              const aMaxLat = halfW + sideExtend + 0.02;
              const d0 = -forecourtDepth;
              const d1 = 0.02;
              pushQuad(
                roadPositions, roadNormals, roadIndices,
                edge.ox + edge.dirX * d0 + sideDirX * aMinLat, 0.0145, edge.oz + edge.dirZ * d0 + sideDirZ * aMinLat,
                edge.ox + edge.dirX * d0 + sideDirX * aMaxLat, 0.0145, edge.oz + edge.dirZ * d0 + sideDirZ * aMaxLat,
                edge.ox + edge.dirX * d1 + sideDirX * aMaxLat, 0.0145, edge.oz + edge.dirZ * d1 + sideDirZ * aMaxLat,
                edge.ox + edge.dirX * d1 + sideDirX * aMinLat, 0.0145, edge.oz + edge.dirZ * d1 + sideDirZ * aMinLat,
                0, 1, 0,
                roadUvs,
              );
            }
            if (frontExtend > 0.02) {
              const aMinLat = hw + 0.08;
              const aMaxLat = halfW + sideExtend + 0.02;
              const d0 = -0.04;
              const d1 = frontExtend + 0.02;
              pushQuad(
                roadPositions, roadNormals, roadIndices,
                edge.ox + edge.dirX * d0 + sideDirX * aMinLat, 0.0145, edge.oz + edge.dirZ * d0 + sideDirZ * aMinLat,
                edge.ox + edge.dirX * d0 + sideDirX * aMaxLat, 0.0145, edge.oz + edge.dirZ * d0 + sideDirZ * aMaxLat,
                edge.ox + edge.dirX * d1 + sideDirX * aMaxLat, 0.0145, edge.oz + edge.dirZ * d1 + sideDirZ * aMaxLat,
                edge.ox + edge.dirX * d1 + sideDirX * aMinLat, 0.0145, edge.oz + edge.dirZ * d1 + sideDirZ * aMinLat,
                0, 1, 0,
                roadUvs,
              );
            }

            // Driveway edge curb (from front wing curb out to road curb)
            const sCurbStart = frontExtend - 0.24;
            const sCurbEnd = Math.max(sCurbStart + 0.25, hitDist - 0.14);
            const sCurbLen = sCurbEnd - sCurbStart;
            if (sCurbLen > 0.2) {
              const sCurbMid = (sCurbStart + sCurbEnd) * 0.5;
              const lat = side * (hw + 0.12);
              pushBox(
                edge.ox + edge.dirX * sCurbMid + edge.perpX * lat,
                0.061,
                edge.oz + edge.dirZ * sCurbMid + edge.perpZ * lat,
                edge.dirX,
                edge.dirZ,
                edge.perpX,
                edge.perpZ,
                0.12,
                0.061,
                sCurbLen * 0.5,
              );
            }

            // Front wing curb following the street sidewalk edge
            const totalHalfW = halfW + sideExtend;
            if (totalHalfW > hw + 0.28) {
              const innerLat = hw + 0.02;
              const wingHalfW = (totalHalfW - innerLat) * 0.5;
              const wingLatCenter = side * (innerLat + wingHalfW);
              const wingDir = frontExtend - 0.12;
              pushBox(
                edge.ox + edge.dirX * wingDir + edge.perpX * wingLatCenter,
                0.061,
                edge.oz + edge.dirZ * wingDir + edge.perpZ * wingLatCenter,
                edge.dirX,
                edge.dirZ,
                edge.perpX,
                edge.perpZ,
                wingHalfW,
                0.061,
                0.12,
              );
            }

            // Tiled pedestrian sidewalk along the +X side of the forecourt
            if (side === 1) {
              const swOuterLat = totalHalfW - (sideExtend > 0.02 ? 0.24 : scWidth);
              const swInnerLat = (4.54 / 11.4) * w;
              if (swOuterLat > swInnerLat + 0.2) {
                const swEndDir = frontExtend - 0.24;
                const swStartDir = -forecourtDepth;
                const x00 = edge.ox + edge.dirX * swStartDir + sideDirX * swInnerLat;
                const z00 = edge.oz + edge.dirZ * swStartDir + sideDirZ * swInnerLat;
                const x10 = edge.ox + edge.dirX * swStartDir + sideDirX * swOuterLat;
                const z10 = edge.oz + edge.dirZ * swStartDir + sideDirZ * swOuterLat;
                const x11 = edge.ox + edge.dirX * swEndDir + sideDirX * swOuterLat;
                const z11 = edge.oz + edge.dirZ * swEndDir + sideDirZ * swOuterLat;
                const x01 = edge.ox + edge.dirX * swEndDir + sideDirX * swInnerLat;
                const z01 = edge.oz + edge.dirZ * swEndDir + sideDirZ * swInnerLat;
                const swBase = swPositions.length / 3;
                for (const [wx, wz] of [
                  [x00, z00],
                  [x10, z10],
                  [x11, z11],
                  [x01, z01],
                ]) {
                  swPositions.push(wx, 0.12, wz);
                  swNormals.push(0, 1, 0);
                  swUvs.push((wx + MAP_HALF_X) * swUScale, (wz - 4.76) * swVScale);
                }
                const crossY = (z10 - z00) * (x11 - x00) - (x10 - x00) * (z11 - z00);
                if (crossY >= 0) {
                  swIndices.push(swBase, swBase + 1, swBase + 2, swBase, swBase + 2, swBase + 3);
                } else {
                  swIndices.push(swBase, swBase + 2, swBase + 1, swBase, swBase + 3, swBase + 2);
                }
                this.gasStationSidewalkQuads.push(x00, z00, x10, z10, x11, z11, x01, z01);

                // Inner curb lip separating the side sidewalk from the asphalt forecourt
                const innerCurbLen = swEndDir - swStartDir;
                const innerCurbMid = (swStartDir + swEndDir) * 0.5;
                const innerCurbLat = swInnerLat - 0.055;
                pushBox(
                  edge.ox + edge.dirX * innerCurbMid + sideDirX * innerCurbLat,
                  0.061,
                  edge.oz + edge.dirZ * innerCurbMid + sideDirZ * innerCurbLat,
                  edge.dirX,
                  edge.dirZ,
                  edge.perpX,
                  edge.perpZ,
                  0.055,
                  0.061,
                  innerCurbLen * 0.5,
                );
                this.gasStationSidewalkIds.add(station.id);
              }
            }

            // Side curb following side sidewalk (or returning built-in sideCurb forward to front wing)
            if (sideExtend > 0.02) {
              const sideLen = forecourtDepth + frontExtend;
              const sideMidDir = (frontExtend - forecourtDepth) * 0.5;
              const sideLat = side * (totalHalfW - 0.12);
              pushBox(
                edge.ox + edge.dirX * sideMidDir + edge.perpX * sideLat,
                0.061,
                edge.oz + edge.dirZ * sideMidDir + edge.perpZ * sideLat,
                edge.dirX,
                edge.dirZ,
                edge.perpX,
                edge.perpZ,
                0.12,
                0.061,
                sideLen * 0.5,
              );
            } else if (frontExtend > 0.02) {
              const retMidDir = frontExtend * 0.5;
              const retLat = side * (halfW - scHalfW);
              pushBox(
                edge.ox + edge.dirX * retMidDir + edge.perpX * retLat,
                0.061,
                edge.oz + edge.dirZ * retMidDir + edge.perpZ * retLat,
                edge.dirX,
                edge.dirZ,
                edge.perpX,
                edge.perpZ,
                scHalfW,
                0.061,
                frontExtend * 0.5,
              );
            }
          }
        } else {
          const curbStart = 0.0;
          const curbEnd = Math.max(0.25, hitDist - 0.14);
          const curbLen = curbEnd - curbStart;
          if (curbLen > 0.2) {
            const curbMidDist = (curbStart + curbEnd) * 0.5;
            const curbCenterX = edge.ox + edge.dirX * curbMidDist;
            const curbCenterZ = edge.oz + edge.dirZ * curbMidDist;
            for (const side of [-1, 1]) {
              const lat = side * (hw + 0.12);
              pushBox(
                curbCenterX + edge.perpX * lat,
                0.061,
                curbCenterZ + edge.perpZ * lat,
                edge.dirX,
                edge.dirZ,
                edge.perpX,
                edge.perpZ,
                0.12,
                0.061,
                curbLen * 0.5,
              );
            }
          }
        }
      }

      if (roadIndices.length > 0) {
        const roadGeo = new THREE.BufferGeometry();
        roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPositions, 3));
        roadGeo.setAttribute('normal', new THREE.Float32BufferAttribute(roadNormals, 3));
        roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUvs, 2));
        roadGeo.setIndex(roadIndices);
        roadGeo.computeVertexNormals();
        roadGeo.computeBoundingSphere();
        const mesh = new THREE.Mesh(roadGeo, this.gasStationRoadMat);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.gasStationConnectorMesh = mesh;
      }

      if (curbIndices.length > 0) {
        const curbGeo = new THREE.BufferGeometry();
        curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(curbPositions, 3));
        curbGeo.setAttribute('normal', new THREE.Float32BufferAttribute(curbNormals, 3));
        curbGeo.setIndex(curbIndices);
        curbGeo.computeBoundingSphere();
        const mesh = new THREE.Mesh(curbGeo, this.curbMat);
        mesh.receiveShadow = true;
        this.scene.add(mesh);
        this.gasStationConnectorCurbMesh = mesh;
      }

      if (swIndices.length > 0) {
        const swGeo = new THREE.BufferGeometry();
        swGeo.setAttribute('position', new THREE.Float32BufferAttribute(swPositions, 3));
        swGeo.setAttribute('normal', new THREE.Float32BufferAttribute(swNormals, 3));
        swGeo.setAttribute('uv', new THREE.Float32BufferAttribute(swUvs, 2));
        swGeo.setIndex(swIndices);
        swGeo.computeBoundingSphere();
        const mesh = new THREE.Mesh(swGeo, this.sidewalkPickerMat);
        mesh.receiveShadow = false;
        this.scene.add(mesh);
        this.gasStationSidewalkMesh = mesh;
      }
    }

    this.roadConnectorEntries = nextConnectors;
  }

  private isPointInsideAnyRoadOrConnector(wx: number, wz: number): boolean {
    return isPointInsideAnyRoadway(
      wx,
      wz,
      this.modularRoadEntries,
      this.currentTargets,
      this.roadConnectorEntries,
    );
  }

  private refreshGroundPickMeshes(): void {
    const next: THREE.Object3D[] = [...this.baseGroundMeshes, ...this.sidewalkMeshes];
    if (this.gasStationConnectorMesh) {
      next.push(this.gasStationConnectorMesh);
    }
    if (this.gasStationSidewalkMesh) {
      next.push(this.gasStationSidewalkMesh);
    }
    if (this.doorConnectorMesh) {
      next.push(this.doorConnectorMesh);
    }
    this.groundPickMeshes = next;
  }

  private rebuildDoorConnectors(targets: StreetTarget[]): void {
    if (this.doorConnectorMesh) {
      this.scene.remove(this.doorConnectorMesh);
      this.doorConnectorMesh.geometry.dispose();
      this.doorConnectorMesh = null;
    }
    if (this.doorConnectorCurbMesh) {
      this.scene.remove(this.doorConnectorCurbMesh);
      this.doorConnectorCurbMesh.geometry.dispose();
      this.doorConnectorCurbMesh = null;
    }
    this.doorConnectorSidewalkQuads = [];
    this.doorConnectorBoxes = [];
    this.buildingEntrances = [];

    const roadEntries = this.modularRoadEntries;
    const pathSidewalks = targets
      .filter((t) => t.kind === 'path-sidewalk' || t.kind === 'path-raised-sidewalk')
      .map((t) => {
        const halfW = t.kind === 'path-raised-sidewalk' ? 1.25 : 1.5;
        return {
          x: t.position.x,
          z: t.position.z,
          cos: Math.cos(t.rotationY),
          sin: Math.sin(t.rotationY),
          halfL: t.junctionType
            ? halfW
            : (t.length && t.length > 0 ? t.length : 8.0) * 0.5,
          halfW,
        };
      });

    if (roadEntries.length === 0 && pathSidewalks.length === 0) {
      this.updateConcreteMask();
      this.refreshGroundPickMeshes();
      return;
    }

    const solidObstacles: Array<{
      id: string;
      x: number;
      z: number;
      cos: number;
      sin: number;
      hw: number;
      hl: number;
      maxRSq: number;
    }> = [];
    const pointObstacles: Array<{ x: number; z: number; radSq: number }> = [];

    for (const t of targets) {
      if (t.motion) continue;
      if (t.kind === 'tree' || t.kind === 'traffic-light') {
        pointObstacles.push({ x: t.position.x, z: t.position.z, radSq: 0.42 * 0.42 });
        continue;
      }
      const dims =
        t.kind === 'parking-lot'
          ? { width: 24.6, length: 12.2 }
          : BUILDING_DEFAULT_DIMENSIONS[t.kind];
      if (!dims) continue;
      const hw = (t.width ?? dims.width) * 0.5 - 0.04;
      const hl = (t.length ?? dims.length) * 0.5 - 0.04;
      solidObstacles.push({
        id: t.id,
        x: t.position.x,
        z: t.position.z,
        cos: Math.cos(t.rotationY),
        sin: Math.sin(t.rotationY),
        hw: Math.max(0.2, hw),
        hl: Math.max(0.2, hl),
        maxRSq: (hw + 0.5) * (hw + 0.5) + (hl + 0.5) * (hl + 0.5),
      });
    }

    const isBlockedOutsideOwner = (
      wx: number,
      wz: number,
      ownerId: string,
      checkBuildings: boolean,
      checkPointObs: boolean,
    ): boolean => {
      if (Math.abs(wx) > MAP_HALF_X + 1.2 || Math.abs(wz) > MAP_HALF_Z + 1.2) return true;
      if (isPointInsideAnyRoadway(wx, wz, roadEntries, targets, this.roadConnectorEntries)) {
        return true;
      }
      if (checkBuildings) {
        for (let i = 0; i < solidObstacles.length; i++) {
          const ob = solidObstacles[i];
          if (ob.id === ownerId) continue;
          const dx = wx - ob.x;
          const dz = wz - ob.z;
          if (dx * dx + dz * dz > ob.maxRSq) continue;
          const lx = dx * ob.cos - dz * ob.sin;
          const lz = dx * ob.sin + dz * ob.cos;
          if (Math.abs(lx) < ob.hw && Math.abs(lz) < ob.hl) return true;
        }
      }
      if (checkPointObs) {
        for (let i = 0; i < pointObstacles.length; i++) {
          const po = pointObstacles[i];
          const dx = wx - po.x;
          const dz = wz - po.z;
          if (dx * dx + dz * dz < po.radSq) return true;
        }
      }
      return false;
    };

    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];
    const skirtPositions: number[] = [];
    const skirtNormals: number[] = [];
    const skirtIndices: number[] = [];
    const doorTopQuads: number[] = [];
    const uScale = 36 / (MAP_HALF_X * 2);
    const vScale = 3 / 6.2;
    const topY = 0.12;

    const pushTopQuad = (
      x0: number,
      z0: number,
      x1: number,
      z1: number,
      x2: number,
      z2: number,
      x3: number,
      z3: number,
    ) => {
      const base = positions.length / 3;
      const pts: [number, number][] = [
        [x0, z0],
        [x1, z1],
        [x2, z2],
        [x3, z3],
      ];
      for (const [wx, wz] of pts) {
        positions.push(wx, topY, wz);
        normals.push(0, 1, 0);
        uvs.push((wx + MAP_HALF_X) * uScale, (wz - 4.76) * vScale);
      }
      const crossY = (z1 - z0) * (x2 - x0) - (x1 - x0) * (z2 - z0);
      if (crossY >= 0) {
        indices.push(base, base + 1, base + 2, base, base + 2, base + 3);
      } else {
        indices.push(base, base + 2, base + 1, base, base + 3, base + 2);
      }
      doorTopQuads.push(x0, z0, x1, z1, x2, z2, x3, z3);
    };

    const pushSkirtQuad = (
      ax: number,
      az: number,
      bx: number,
      bz: number,
      insideX: number,
      insideZ: number,
    ) => {
      const len = Math.hypot(bx - ax, bz - az);
      if (len < 1e-4) return;
      const mx = (ax + bx) * 0.5;
      const mz = (az + bz) * 0.5;
      let p0x = ax;
      let p0z = az;
      let p1x = bx;
      let p1z = bz;
      const nx = bz - az;
      const nz = -(bx - ax);
      if (nx * (insideX - mx) + nz * (insideZ - mz) > 0) {
        p0x = bx;
        p0z = bz;
        p1x = ax;
        p1z = az;
      }
      const unx = (p1z - p0z) / len;
      const unz = -(p1x - p0x) / len;
      const base = skirtPositions.length / 3;
      skirtPositions.push(
        p0x, topY, p0z,
        p1x, topY, p1z,
        p1x, 0, p1z,
        p0x, 0, p0z,
      );
      for (let k = 0; k < 4; k++) skirtNormals.push(unx, 0, unz);
      skirtIndices.push(base, base + 1, base + 2, base, base + 2, base + 3);
    };

    const MAX_WALKWAY_DIST = 11.0;
    const STEP = 0.2;
    const LATERAL_SUBDIVS = 4;

    const registerBuildingEntrance = (
      target: StreetTarget,
      anchor: BuildingDoorWorldAnchor,
      swDist: number,
    ) => {
      const sidewalkX = anchor.wx + anchor.nx * (swDist + 0.55);
      const sidewalkZ = anchor.wz + anchor.nz * (swDist + 0.55);
      const doorX = anchor.wx + anchor.nx * 0.28;
      const doorZ = anchor.wz + anchor.nz * 0.28;
      const insideX = anchor.wx - anchor.nx * 1.15;
      const insideZ = anchor.wz - anchor.nz * 1.15;

      let bestNodeId = -1;
      let bestScore = Infinity;
      const nodes = this.walkGraph.nodes;
      for (let i = 0; i < nodes.length; i++) {
        if (this.walkGraph.edges[i].length === 0) continue;
        const n = nodes[i];
        const d = Math.hypot(n.x - sidewalkX, n.z - sidewalkZ);
        if (d > 22) continue;
        let roadPen = 0;
        for (const u of [0.25, 0.5, 0.75]) {
          const mx = sidewalkX + (n.x - sidewalkX) * u;
          const mz = sidewalkZ + (n.z - sidewalkZ) * u;
          if (isPointInsideAnyRoadway(mx, mz, roadEntries, targets, this.roadConnectorEntries)) {
            roadPen = 80;
            break;
          }
        }
        let bldgPen = 0;
        for (let k = 0; k < solidObstacles.length; k++) {
          const ob = solidObstacles[k];
          if (ob.id === target.id) continue;
          const mx = (sidewalkX + n.x) * 0.5;
          const mz = (sidewalkZ + n.z) * 0.5;
          const dx = mx - ob.x;
          const dz = mz - ob.z;
          if (dx * dx + dz * dz > ob.maxRSq) continue;
          const lx = dx * ob.cos - dz * ob.sin;
          const lz = dx * ob.sin + dz * ob.cos;
          if (Math.abs(lx) < ob.hw + 0.2 && Math.abs(lz) < ob.hl + 0.2) {
            bldgPen = 60;
            break;
          }
        }
        const score = d + roadPen + bldgPen;
        if (score < bestScore) {
          bestScore = score;
          bestNodeId = n.id;
        }
      }
      if (bestNodeId < 0) return;

      this.buildingEntrances.push({
        buildingId: target.id,
        buildingPos: {
          x: target.position.x,
          z: target.position.z,
          rotY: target.rotationY,
        },
        doorPos: { x: doorX, z: doorZ },
        insidePos: { x: insideX, z: insideZ },
        sidewalkPos: { x: sidewalkX, z: sidewalkZ },
        nx: anchor.nx,
        nz: anchor.nz,
        walkNodeId: bestNodeId,
      });
    };

    for (const target of targets) {
      if (!isBuildingKind(target.kind)) continue;
      const isGasStation = target.kind === 'building-gas-station';
      let anchors: Array<BuildingDoorWorldAnchor & { allowVisit?: boolean }>;
      if (isGasStation) {
        const w = target.width ?? 11.4;
        const l = target.length ?? 7.8;
        const halfW = w * 0.5;
        const halfL = l * 0.5;
        const lScale = clamp(l / 7.8, 0.45, 2.8);
        const cosR = Math.cos(target.rotationY);
        const sinR = Math.sin(target.rotationY);
        const toAnchor = (
          lx: number,
          lz: number,
          lnx: number,
          lnz: number,
          width: number,
          allowVisit = false,
        ): BuildingDoorWorldAnchor & { allowVisit: boolean } => ({
          wx: target.position.x + lx * cosR + lz * sinR,
          wz: target.position.z - lx * sinR + lz * cosR,
          nx: lnx * cosR + lnz * sinR,
          nz: -lnx * sinR + lnz * cosR,
          width,
          allowVisit,
        });

        const driveway = this.roadConnectorEntries.find(
          (c) => c.ownerId === target.id && c.kind === 'gas-station-driveway',
        );
        let driveLX = 0;
        let driveLZ = 0;
        if (driveway) {
          driveLX = driveway.dirX * cosR - driveway.dirZ * sinR;
          driveLZ = driveway.dirX * sinR + driveway.dirZ * cosR;
        }

        anchors = [];
        if (!(driveway && driveLZ > 0.7)) {
          anchors.push(toAnchor(0, halfL, 0, 1, clamp(w * 0.26, 1.2, 2.4), false));
        }

        const sideWalkW = clamp(3.0 * lScale, 1.1, 4.0);
        const shopMidZ = -2.4 * lScale;
        if (!(driveway && driveLX > 0.7)) {
          anchors.push(toAnchor(halfW, shopMidZ, 1, 0, sideWalkW, false));
        }
        if (!(driveway && driveLX < -0.7)) {
          anchors.push(toAnchor(-halfW, shopMidZ, -1, 0, sideWalkW, false));
        }
        if (!(driveway && driveLZ < -0.7)) {
          anchors.push(toAnchor(0, -halfL, 0, -1, clamp(w * 0.24, 1.2, 2.2), true));
        }
      } else {
        anchors = getBuildingDoorWorldAnchors(target);
      }

      for (const anchor of anchors) {
        const allowVisit = anchor.allowVisit ?? true;
        const tx = -anchor.nz;
        const tz = anchor.nx;
        const halfW = anchor.width * 0.5;

        const startKind = classifySidewalkAtPoint(anchor.wx, anchor.wz, roadEntries, pathSidewalks);
        if (startKind === 'road') {
          const checkOut = classifySidewalkAtPoint(
            anchor.wx + anchor.nx * 0.28,
            anchor.wz + anchor.nz * 0.28,
            roadEntries,
            pathSidewalks,
          );
          if (checkOut === 'road') {
            if (allowVisit) {
              registerBuildingEntrance(target, anchor, 0.2);
            }
            continue;
          }
        }

        let centerHitDist = -1;
        let hitKind: 'road' | 'path' | null = null;
        let obstructed = false;

        for (let d = STEP; d <= MAX_WALKWAY_DIST; d += STEP) {
          const cx = anchor.wx + anchor.nx * d;
          const cz = anchor.wz + anchor.nz * d;
          const swKind = classifySidewalkAtPoint(cx, cz, roadEntries, pathSidewalks);
          if (swKind) {
            let lo = Math.max(0, d - STEP);
            let hi = d;
            for (let it = 0; it < 7; it++) {
              const mid = (lo + hi) * 0.5;
              const mx = anchor.wx + anchor.nx * mid;
              const mz = anchor.wz + anchor.nz * mid;
              if (classifySidewalkAtPoint(mx, mz, roadEntries, pathSidewalks)) {
                hi = mid;
              } else {
                lo = mid;
              }
            }
            centerHitDist = hi;
            hitKind = swKind;
            break;
          }

          if (d > 0.3) {
            if (isBlockedOutsideOwner(cx, cz, target.id, d >= 0.45, true)) {
              obstructed = true;
              break;
            }
            for (const vOff of [-halfW * 0.65, halfW * 0.65]) {
              const sx = cx + tx * vOff;
              const sz = cz + tz * vOff;
              if (
                isPointInsideAnyRoadway(sx, sz, roadEntries, targets, this.roadConnectorEntries)
              ) {
                obstructed = true;
                break;
              }
              for (let i = 0; i < pointObstacles.length; i++) {
                const po = pointObstacles[i];
                const pdx = sx - po.x;
                const pdz = sz - po.z;
                if (pdx * pdx + pdz * pdz < po.radSq) {
                  obstructed = true;
                  break;
                }
              }
              if (obstructed) break;
            }
            if (obstructed) break;
          }
        }

        if (obstructed || hitKind === null || centerHitDist < 0.04) continue;

        const vVals: number[] = [];
        const dEnds: number[] = [];
        const dMinSearch = Math.max(0, centerHitDist - 0.85);
        const dMaxSearch = Math.min(MAX_WALKWAY_DIST, centerHitDist + 0.85);

        for (let j = 0; j <= LATERAL_SUBDIVS; j++) {
          const v = -halfW + (anchor.width * j) / LATERAL_SUBDIVS;
          vVals.push(v);
          const ox = anchor.wx + tx * v;
          const oz = anchor.wz + tz * v;

          let rayHit = -1;
          let rayKind: 'road' | 'path' | null = null;
          for (let s = dMinSearch; s <= dMaxSearch; s += 0.12) {
            const sk = classifySidewalkAtPoint(
              ox + anchor.nx * s,
              oz + anchor.nz * s,
              roadEntries,
              pathSidewalks,
            );
            if (sk) {
              let lo = Math.max(0, s - 0.12);
              let hi = s;
              for (let it = 0; it < 6; it++) {
                const mid = (lo + hi) * 0.5;
                if (
                  classifySidewalkAtPoint(
                    ox + anchor.nx * mid,
                    oz + anchor.nz * mid,
                    roadEntries,
                    pathSidewalks,
                  )
                ) {
                  hi = mid;
                } else {
                  lo = mid;
                }
              }
              rayHit = hi;
              rayKind = sk;
              break;
            }
          }

          if (rayHit < 0) {
            rayHit = centerHitDist;
            rayKind = hitKind;
          }
          dEnds.push(rayKind === 'path' ? rayHit + 0.16 : rayHit + 0.002);
        }

        const maxDEnd = Math.max(...dEnds);
        if (maxDEnd < 0.05) continue;

        const endPx = anchor.wx + tx * vVals[0] + anchor.nx * dEnds[0];
        const endPz = anchor.wz + tz * vVals[0] + anchor.nz * dEnds[0];
        const endQx = anchor.wx + tx * vVals[LATERAL_SUBDIVS] + anchor.nx * dEnds[LATERAL_SUBDIVS];
        const endQz = anchor.wz + tz * vVals[LATERAL_SUBDIVS] + anchor.nz * dEnds[LATERAL_SUBDIVS];
        if (
          isPointInsideAnyRoadway(endPx, endPz, roadEntries, targets, this.roadConnectorEntries) ||
          isPointInsideAnyRoadway(endQx, endQz, roadEntries, targets, this.roadConnectorEntries)
        ) {
          continue;
        }

        const nL = Math.max(1, Math.ceil(maxDEnd / 0.75));
        const gridX: number[][] = [];
        const gridZ: number[][] = [];
        for (let i = 0; i <= nL; i++) {
          const frac = i / nL;
          const rowX: number[] = [];
          const rowZ: number[] = [];
          for (let j = 0; j <= LATERAL_SUBDIVS; j++) {
            const d = dEnds[j] * frac;
            rowX.push(anchor.wx + tx * vVals[j] + anchor.nx * d);
            rowZ.push(anchor.wz + tz * vVals[j] + anchor.nz * d);
          }
          gridX.push(rowX);
          gridZ.push(rowZ);
        }

        for (let i = 0; i < nL; i++) {
          for (let j = 0; j < LATERAL_SUBDIVS; j++) {
            pushTopQuad(
              gridX[i][j],
              gridZ[i][j],
              gridX[i + 1][j],
              gridZ[i + 1][j],
              gridX[i + 1][j + 1],
              gridZ[i + 1][j + 1],
              gridX[i][j + 1],
              gridZ[i][j + 1],
            );
          }
          const insideX = anchor.wx + anchor.nx * ((dEnds[0] * (i + 0.5)) / nL);
          const insideZ = anchor.wz + anchor.nz * ((dEnds[0] * (i + 0.5)) / nL);
          pushSkirtQuad(
            gridX[i][0],
            gridZ[i][0],
            gridX[i + 1][0],
            gridZ[i + 1][0],
            insideX,
            insideZ,
          );
          const insideRX = anchor.wx + anchor.nx * ((dEnds[LATERAL_SUBDIVS] * (i + 0.5)) / nL);
          const insideRZ = anchor.wz + anchor.nz * ((dEnds[LATERAL_SUBDIVS] * (i + 0.5)) / nL);
          pushSkirtQuad(
            gridX[i][LATERAL_SUBDIVS],
            gridZ[i][LATERAL_SUBDIVS],
            gridX[i + 1][LATERAL_SUBDIVS],
            gridZ[i + 1][LATERAL_SUBDIVS],
            insideRX,
            insideRZ,
          );
        }

        if (hitKind === 'path') {
          for (let j = 0; j < LATERAL_SUBDIVS; j++) {
            const insideX = anchor.wx + tx * ((vVals[j] + vVals[j + 1]) * 0.5);
            const insideZ = anchor.wz + tz * ((vVals[j] + vVals[j + 1]) * 0.5);
            pushSkirtQuad(
              gridX[nL][j],
              gridZ[nL][j],
              gridX[nL][j + 1],
              gridZ[nL][j + 1],
              insideX,
              insideZ,
            );
          }
        }

        this.doorConnectorBoxes.push({
          ox: anchor.wx,
          oz: anchor.wz,
          nx: anchor.nx,
          nz: anchor.nz,
          tx,
          tz,
          halfW,
          len: maxDEnd,
        });
        if (allowVisit) {
          registerBuildingEntrance(target, anchor, centerHitDist);
        }
      }
    }

    if (indices.length > 0) {
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
      geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
      geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
      geo.setIndex(indices);
      geo.computeBoundingSphere();

      const mesh = new THREE.Mesh(geo, this.sidewalkPickerMat);
      mesh.receiveShadow = false;
      this.scene.add(mesh);
      this.doorConnectorMesh = mesh;
    }

    if (skirtIndices.length > 0) {
      const curbGeo = new THREE.BufferGeometry();
      curbGeo.setAttribute('position', new THREE.Float32BufferAttribute(skirtPositions, 3));
      curbGeo.setAttribute('normal', new THREE.Float32BufferAttribute(skirtNormals, 3));
      curbGeo.setIndex(skirtIndices);
      curbGeo.computeBoundingSphere();
      const curbMesh = new THREE.Mesh(curbGeo, this.curbMat);
      curbMesh.receiveShadow = true;
      this.scene.add(curbMesh);
      this.doorConnectorCurbMesh = curbMesh;
    }

    this.doorConnectorSidewalkQuads = doorTopQuads;
    this.updateConcreteMask();
    this.refreshGroundPickMeshes();
  }

  private bindEvents(): void {
    const dom = this.renderer.domElement;
    dom.addEventListener('pointerdown', this.onPointerDown, { capture: true });
    dom.addEventListener('wheel', this.onCanvasWheel, { passive: false });
    dom.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    window.addEventListener('pointercancel', this.onPointerUp);
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    window.addEventListener('blur', this.onWindowBlur);
    window.addEventListener('resize', this.onResize);
    dom.addEventListener('webglcontextlost', this.onContextLost);
    dom.addEventListener('webglcontextrestored', this.onContextRestored);
  }

  private unbindEvents(): void {
    this.clearTouchHoldTimer();
    const dom = this.renderer.domElement;
    dom.removeEventListener('pointerdown', this.onPointerDown, { capture: true });
    dom.removeEventListener('wheel', this.onCanvasWheel);
    dom.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    window.removeEventListener('pointercancel', this.onPointerUp);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
    window.removeEventListener('blur', this.onWindowBlur);
    window.removeEventListener('resize', this.onResize);
    dom.removeEventListener('webglcontextlost', this.onContextLost);
    dom.removeEventListener('webglcontextrestored', this.onContextRestored);
  }

  private mouseButtonToIndex(btn: MouseDragButton): number {
    if (btn === 'left') return 0;
    if (btn === 'middle') return 1;
    return 2;
  }

  private isAnyActionBoundTo(code: string): boolean {
    const kb = this.controlsConfig.keybinds;
    return (
      kb.moveForward === code ||
      kb.moveBackward === code ||
      kb.moveLeft === code ||
      kb.moveRight === code ||
      kb.moveUp === code ||
      kb.moveDown === code ||
      kb.rotate === code ||
      kb.delete === code ||
      kb.toggleDock === code
    );
  }

  private applyControlsConfig(): void {
    const mapAction = (btn: MouseDragButton): THREE.MOUSE | null => {
      if (this.controlsConfig.rotateMouseButton === btn) return THREE.MOUSE.ROTATE;
      if (this.controlsConfig.panMouseButton === btn) return THREE.MOUSE.PAN;
      return btn === 'middle' ? THREE.MOUSE.DOLLY : null;
    };
    this.controls.mouseButtons.LEFT = mapAction('left');
    this.controls.mouseButtons.MIDDLE = mapAction('middle');
    this.controls.mouseButtons.RIGHT = mapAction('right');
    this.controls.rotateSpeed = this.controlsConfig.rotateSensitivity;
    this.controls.zoomSpeed = this.controlsConfig.zoomSensitivity;
    this.controls.panSpeed = 1.35 * this.controlsConfig.moveSpeed;
  }

  public setControlsConfig(config: InputControlsConfig): void {
    const prevMaxFps = this.controlsConfig.maxFps;
    this.controlsConfig = {
      ...config,
      keybinds: { ...config.keybinds },
    };
    this.applyControlsConfig();
    this.controls.update();
    if (config.legacyRoadBuilder) {
      this.clearRoadLinkAnchor();
    }
    if (prevMaxFps !== config.maxFps && this.fpsTimerId) {
      clearTimeout(this.fpsTimerId);
      this.fpsTimerId = 0;
      this.renderBusy = false;
    }
    this.requestRender();
  }

  private isMoveKey(code: string): boolean {
    const kb = this.controlsConfig.keybinds;
    if (
      code === kb.moveForward ||
      code === kb.moveBackward ||
      code === kb.moveLeft ||
      code === kb.moveRight ||
      code === kb.moveUp ||
      code === kb.moveDown
    ) {
      return true;
    }
    // Keep Arrow keys / Q / E as secondary aliases only if not rebound to another action
    if (!this.isAnyActionBoundTo(code)) {
      return (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'KeyE' ||
        code === 'KeyQ' ||
        code === 'ShiftRight'
      );
    }
    return false;
  }

  private onKeyDown = (e: KeyboardEvent) => {
    if (e.defaultPrevented) return;
    const tag = (e.target as HTMLElement | null)?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (document.querySelector('[data-keybind-capture="true"]')) return;

    const kb = this.controlsConfig.keybinds;

    if (this.builderTool !== null) {
      if (e.code === kb.rotate) {
        e.preventDefault();
        this.callbacks.onRotateBuilderTool();
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        if (this.roadLinkAnchor !== null) {
          this.clearRoadLinkAnchor();
          if (this.builderGhostGroup) this.builderGhostGroup.visible = false;
          this.requestRender();
          return;
        }
        this.callbacks.onCancelBuilderTool();
        return;
      }
    } else {
      if (e.code === kb.rotate) {
        e.preventDefault();
        this.callbacks.onRotateSelected?.(e.shiftKey ? -Math.PI / 4 : Math.PI / 4);
        return;
      }
      if (
        e.code === kb.delete ||
        (kb.delete === 'Delete' && e.code === 'Backspace' && !this.isAnyActionBoundTo('Backspace'))
      ) {
        e.preventDefault();
        this.callbacks.onDeleteSelected?.();
        return;
      }
      if (e.code === 'Escape') {
        e.preventDefault();
        this.callbacks.onSelectTarget(null);
        return;
      }
    }

    if (!this.isMoveKey(e.code)) return;

    if (
      e.code === 'Space' ||
      e.code === kb.moveUp ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }

    const hadKey = this.pressedKeys.has(e.code);
    this.pressedKeys.add(e.code);
    if (!hadKey) {
      this.cameraTransition.active = false;
      this.requestRender();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.pressedKeys.delete(e.code);
  };

  private onWindowBlur = () => {
    this.pressedKeys.clear();
    this.touchMoveInput.forward = 0;
    this.touchMoveInput.right = 0;
    this.touchMoveInput.up = 0;
    this.clearTouchHoldTimer();
    this.activeTouchPointers.clear();
    this.draggingTargetId = null;
    this.draggingFixtureId = null;
    this.draggingPointerId = null;
    this.targetDragActivated = false;
    this.touchHoldPointerId = null;
    this.touchDraggingCamera = false;
    this.touchHoldTriggered = false;
    this.isTouchRotating = false;
    this.suppressTouchUntilZero = false;
    this.isFreeLooking = false;
    this.isFreePanning = false;
  };

  public setTouchMoveInput(forward: number, right: number, up: number): void {
    this.touchMoveInput.forward = clamp(forward, -1, 1);
    this.touchMoveInput.right = clamp(right, -1, 1);
    this.touchMoveInput.up = clamp(up, -1, 1);
    if (
      this.touchMoveInput.forward !== 0 ||
      this.touchMoveInput.right !== 0 ||
      this.touchMoveInput.up !== 0
    ) {
      this.cameraTransition.active = false;
      this.requestRender();
    }
  }

  private onContextMenu = (e: MouseEvent) => {
    e.preventDefault();
  };

  private onCanvasWheel = (e: WheelEvent) => {
    if (this.cameraControlMode !== 'pan') return;
    e.preventDefault();
    this.cameraTransition.active = false;
    this.camera.getWorldDirection(_vec3A);
    const altScale = 1 + Math.max(0, this.camera.position.y - 4) * 0.045;
    const step = clamp(
      -e.deltaY * 0.012 * altScale * this.controlsConfig.zoomSensitivity,
      -8,
      8,
    );
    this.camera.position.addScaledVector(_vec3A, step);
    this.camera.position.x = clamp(this.camera.position.x, -110, 110);
    this.camera.position.y = clamp(this.camera.position.y, 0.45, 75);
    this.camera.position.z = clamp(this.camera.position.z, -110, 110);
    this.controls.target
      .copy(this.camera.position)
      .addScaledVector(_vec3A, this.savedOrbitDistance);
    if (this.lastPointerClient) {
      this.updateCursorProbe(false);
    }
    this.requestRender();
  };

  private enforceOrbitGroundClearance(): void {
    if (this.cameraControlMode !== 'orbit') return;
    const minCamY = 0.45;
    if (this.camera.position.y < minCamY) {
      const lift = minCamY - this.camera.position.y;
      this.camera.position.y += lift;
      this.controls.target.y += lift;
      this.orbitGroundLift += lift;
    } else if (this.orbitGroundLift > 0 && this.camera.position.y > minCamY) {
      const relax = Math.min(this.orbitGroundLift, this.camera.position.y - minCamY);
      this.camera.position.y -= relax;
      this.controls.target.y -= relax;
      this.orbitGroundLift -= relax;
    }
  }

  public setCameraControlMode(mode: CameraControlMode): void {
    if (mode === this.cameraControlMode) return;
    this.cameraControlMode = mode;
    this.isFreeLooking = false;
    this.isFreePanning = false;
    this.orbitGroundLift = 0;

    if (mode === 'pan') {
      // Save current orbit distance and switch to free-look + move mode
      this.savedOrbitDistance = clamp(
        this.camera.position.distanceTo(this.controls.target),
        3,
        40,
      );
      _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
      this.freePitch = _euler.x;
      this.freeYaw = _euler.y;
      this.controls.enabled = false;
      this.renderer.domElement.style.cursor = 'grab';
    } else {
      // Sync orbit target ahead of camera and restore OrbitControls
      this.camera.getWorldDirection(_vec3A);
      this.controls.target
        .copy(this.camera.position)
        .addScaledVector(_vec3A, this.savedOrbitDistance);
      this.controls.target.y = clamp(this.controls.target.y, -80, 140);
      this.controls.enabled = true;
      this.applyControlsConfig();
      this.controls.touches.ONE = null;
      this.controls.touches.TWO = THREE.TOUCH.DOLLY_ROTATE;
      this.controls.update();
      this.renderer.domElement.style.cursor = 'crosshair';
    }
    this.requestRender();
  }

  public getLiveTargetPose(
    id: string,
  ): { x: number; z: number; rotationY: number } | null {
    const actor = this.animatedActors.get(id);
    if (actor) {
      return { x: actor.x, z: actor.z, rotationY: actor.rotationY };
    }
    const group = this.targetGroups.get(id);
    if (group) {
      return {
        x: group.position.x,
        z: group.position.z,
        rotationY: group.rotation.y,
      };
    }
    return null;
  }

  public setBuilderState(tool: BuilderTool, rotationY: number): void {
    const toolChanged = tool !== this.builderTool;
    this.builderTool = tool;
    this.builderRotationY = rotationY;

    if (toolChanged) {
      this.clearRoadLinkAnchor();
      if (this.builderGhostGroup) {
        this.scene.remove(this.builderGhostGroup);
        disposeObject3DResources(this.builderGhostGroup);
        this.builderGhostGroup = null;
      }

      if (tool !== null) {
        this.builderGhostGroup = createBuilderGhostGroup(tool);
        this.builderGhostGroup.traverse((obj) => obj.layers.set(2));
        this.builderGhostGroup.visible = false;
        this.scene.add(this.builderGhostGroup);
      }
    } else if (!this.isTwoPointRoadTool(tool)) {
      this.clearRoadLinkAnchor();
    }

    if (this.builderGhostGroup && !this.roadLinkAnchor) {
      this.builderGhostGroup.rotation.y = rotationY;
    }

    this.renderer.domElement.style.cursor =
      tool !== null
        ? 'copy'
        : this.cameraControlMode === 'pan'
          ? 'grab'
          : 'crosshair';
    this.requestRender();
  }

  private isTwoPointRoadTool(tool: BuilderTool): boolean {
    if (this.controlsConfig.legacyRoadBuilder) return false;
    return (
      tool === 'road-2lane' ||
      tool === 'path-sidewalk' ||
      tool === 'path-raised-sidewalk' ||
      tool === 'path-bike' ||
      tool === 'path-gravel'
    );
  }

  private ensureRoadLinkAnchorMesh(): THREE.Mesh {
    if (!this.roadLinkAnchorMesh) {
      const geo = new THREE.RingGeometry(0.45, 0.72, 32);
      geo.rotateX(-Math.PI / 2);
      const mat = new THREE.MeshBasicMaterial({
        color: 0xfbbf24,
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.92,
        depthTest: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      mesh.layers.set(2);
      mesh.renderOrder = 20;
      mesh.visible = false;
      this.scene.add(mesh);
      this.roadLinkAnchorMesh = mesh;
    }
    return this.roadLinkAnchorMesh;
  }

  private clearRoadLinkAnchor(): void {
    this.roadLinkAnchor = null;
    if (this.roadLinkAnchorMesh) {
      this.roadLinkAnchorMesh.visible = false;
    }
    if (this.builderGhostGroup) {
      this.builderGhostGroup.scale.set(1, 1, 1);
    }
  }

  private snapRoadLinkPoint(rawX: number, rawZ: number): { x: number; z: number } {
    const snapThreshold = 3.2;
    let bestDist = Infinity;
    let bestX = rawX;
    let bestZ = rawZ;

    for (const target of this.currentTargets) {
      const isRoad = target.kind.startsWith('road-');
      const isPath =
        target.kind === 'path-sidewalk' ||
        target.kind === 'path-raised-sidewalk' ||
        target.kind === 'path-bike' ||
        target.kind === 'path-gravel';
      if ((!isRoad && !isPath) || !ROAD_PORT_DIMS[target.kind]) continue;
      const tPorts = getSegmentLocalPorts(
        target.kind,
        target.rotationY,
        target.length,
        target.junctionType,
        target.junctionAngle,
      );
      const dirX = Math.cos(target.rotationY);
      const dirZ = -Math.sin(target.rotationY);
      const isStraight =
        !target.junctionType &&
        (target.kind === 'road-2lane' ||
          target.kind === 'road-crosswalk' ||
          isPath);
      for (const tp of tPorts) {
        if (isStraight && Math.abs(tp.nx * dirX + tp.nz * dirZ) < 0.7) continue;
        const px = target.position.x + tp.ox;
        const pz = target.position.z + tp.oz;
        const d = Math.hypot(px - rawX, pz - rawZ);
        if (d <= snapThreshold && d < bestDist) {
          bestDist = d;
          bestX = px;
          bestZ = pz;
        }
      }
    }

    if (bestDist < Infinity) {
      return {
        x: clamp(Math.round(bestX * 100) / 100, -MAP_HALF_X, MAP_HALF_X),
        z: clamp(Math.round(bestZ * 100) / 100, -MAP_HALF_Z, MAP_HALF_Z),
      };
    }

    return {
      x: clamp(this.snapCoordinate(rawX), -MAP_HALF_X, MAP_HALF_X),
      z: clamp(this.snapCoordinate(rawZ), -MAP_HALF_Z, MAP_HALF_Z),
    };
  }

  private disposeGhostGroup(group: THREE.Group | null): void {
    if (!group) return;
    this.scene.remove(group);
    disposeObject3DResources(group);
  }

  private snapRoadOrPathPosition(
    kind: TargetKind,
    rawX: number,
    rawZ: number,
    rotationY: number,
    excludeTargetId?: string,
    length?: number,
  ): { x: number; z: number } {
    if (kind === 'parking-lot') {
      const outX = Math.sin(rotationY);
      const outZ = Math.cos(rotationY);
      let bestDist = Infinity;
      let bestX = rawX;
      let bestZ = rawZ;

      for (const target of this.currentTargets) {
        if (target.id === excludeTargetId) continue;
        if (target.kind !== 'road-2lane' && target.kind !== 'road-crosswalk') continue;
        const rCos = Math.cos(target.rotationY);
        const rSin = Math.sin(target.rotationY);
        const tx = rCos;
        const tz = -rSin;
        const nx = rSin;
        const nz = rCos;
        const sideDot = nx * -outX + nz * -outZ;
        if (Math.abs(sideDot) <= 0.7) continue;
        const side = sideDot > 0 ? 1 : -1;
        const dx = rawX - target.position.x;
        const dz = rawZ - target.position.z;
        const u = dx * tx + dz * tz;
        const v = dx * (side * nx) + dz * (side * nz);
        const halfL =
          target.kind === 'road-2lane' && target.length && target.length > 0
            ? target.length * 0.5
            : target.kind === 'road-crosswalk'
              ? 3.0
              : 4.0;
        const targetDist = getStraightRoadWidth(target.lanesPerDirection) * 0.5 + 8.9;
        if (Math.abs(u) > halfL + 1.5 || Math.abs(v - targetDist) > 3.6) continue;
        const uSnapped = clamp(Math.round(u * 2) / 2, -halfL, halfL);
        const cx = target.position.x + uSnapped * tx + targetDist * side * nx;
        const cz = target.position.z + uSnapped * tz + targetDist * side * nz;
        const d = Math.hypot(cx - rawX, cz - rawZ);
        if (d < bestDist) {
          bestDist = d;
          bestX = cx;
          bestZ = cz;
        }
      }

      if (bestDist < Infinity) {
        return {
          x: clamp(Math.round(bestX * 100) / 100, -MAP_HALF_X, MAP_HALF_X),
          z: clamp(Math.round(bestZ * 100) / 100, -MAP_HALF_Z, MAP_HALF_Z),
        };
      }
      return {
        x: clamp(this.snapCoordinate(rawX), -MAP_HALF_X, MAP_HALF_X),
        z: clamp(this.snapCoordinate(rawZ), -MAP_HALF_Z, MAP_HALF_Z),
      };
    }

    const ports = getSegmentLocalPorts(kind, rotationY, length);
    if (ports.length === 0) {
      return {
        x: clamp(this.snapCoordinate(rawX), -MAP_HALF_X, MAP_HALF_X),
        z: clamp(this.snapCoordinate(rawZ), -MAP_HALF_Z, MAP_HALF_Z),
      };
    }

    const snapThreshold = 3.2;
    let bestDist = Infinity;
    let bestX = rawX;
    let bestZ = rawZ;

    // Snap flush to existing placed roads & paths via opposing outward ports
    for (const target of this.currentTargets) {
      if (target.id === excludeTargetId) continue;
      if (!ROAD_PORT_DIMS[target.kind]) continue;
      const tPorts = getSegmentLocalPorts(
        target.kind,
        target.rotationY,
        target.length,
        target.junctionType,
        target.junctionAngle,
      );
      for (const tp of tPorts) {
        const px = target.position.x + tp.ox;
        const pz = target.position.z + tp.oz;
        for (const mp of ports) {
          if (tp.nx * mp.nx + tp.nz * mp.nz > -0.7) continue;
          const cx = px - mp.ox;
          const cz = pz - mp.oz;
          const d = Math.hypot(cx - rawX, cz - rawZ);
          if (d <= snapThreshold && d < bestDist) {
            bestDist = d;
            bestX = cx;
            bestZ = cz;
          }
        }
      }
    }

    const gridX = this.snapCoordinate(rawX);
    if (bestDist === Infinity) {
      return {
        x: clamp(gridX, -MAP_HALF_X, MAP_HALF_X),
        z: clamp(this.snapCoordinate(rawZ), -MAP_HALF_Z, MAP_HALF_Z),
      };
    }

    return {
      x: clamp(Math.round(bestX * 100) / 100, -MAP_HALF_X, MAP_HALF_X),
      z: clamp(Math.round(bestZ * 100) / 100, -MAP_HALF_Z, MAP_HALF_Z),
    };
  }

  private resolvePlacementCoords(
    clientX: number,
    clientY: number,
    tool?: Exclude<BuilderTool, null>,
    rotationY = 0,
  ): { x: number; y: number; z: number; rotationY: number } | null {
    if (!this.updateNormalizedPointer(clientX, clientY)) return null;
    this.raycaster.setFromCamera(_mouse, this.camera);
    const kind = tool && tool !== 'light' ? tool : undefined;
    const groundHits = this.raycaster.intersectObjects(this.groundPickMeshes, false);
    const pt =
      groundHits.length > 0
        ? groundHits[0].point
        : this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)
          ? _dragHit
          : null;
    if (!pt) return null;

    if (kind && isRoadOrPathKind(kind)) {
      const snapped = this.snapRoadOrPathPosition(kind, pt.x, pt.z, rotationY);
      return {
        x: snapped.x,
        y: this.getGroundPlacementHeight(snapped.x, snapped.z, kind),
        z: snapped.z,
        rotationY,
      };
    }

    if (kind === 'traffic-light') {
      const snapped = this.snapTrafficLightPosition(pt.x, pt.z, rotationY);
      return {
        x: snapped.x,
        y: this.getGroundPlacementHeight(snapped.x, snapped.z, kind),
        z: snapped.z,
        rotationY: snapped.rotationY,
      };
    }

    const sx = clamp(this.snapCoordinate(pt.x), -MAP_HALF_X, MAP_HALF_X);
    const sz = clamp(this.snapCoordinate(pt.z), -MAP_HALF_Z, MAP_HALF_Z);
    return { x: sx, y: this.getGroundPlacementHeight(sx, sz, kind), z: sz, rotationY };
  }

  private snapTrafficLightPosition(
    rawX: number,
    rawZ: number,
    fallbackRotationY: number,
    excludeTargetId?: string,
  ): { x: number; z: number; rotationY: number; snapped: boolean } {
    // 4 flush corner slots in intersection / T-junction local space
    const cornerSlots: ReadonlyArray<[number, number, number]> = [
      [5.01, 5.01, 0],
      [-5.01, 5.01, -Math.PI / 2],
      [-5.01, -5.01, Math.PI],
      [5.01, -5.01, Math.PI / 2],
    ];
    const snapRadius = 4.6;
    let bestScore = Infinity;
    let bestX = rawX;
    let bestZ = rawZ;
    let bestRotY = fallbackRotationY;
    let foundSnap = false;

    for (const target of this.currentTargets) {
      if (target.kind !== 'road-intersection') {
        continue;
      }
      const cosT = Math.cos(target.rotationY);
      const sinT = Math.sin(target.rotationY);

      for (const [lx, lz, localRotY] of cornerSlots) {
        const sx = target.position.x + lx * cosT + lz * sinT;
        const sz = target.position.z - lx * sinT + lz * cosT;
        const d = Math.hypot(rawX - sx, rawZ - sz);
        if (d > snapRadius) continue;

        let occupied = false;
        for (const other of this.currentTargets) {
          if (other.id === excludeTargetId || other.kind !== 'traffic-light') continue;
          if (Math.hypot(other.position.x - sx, other.position.z - sz) < 0.9) {
            occupied = true;
            break;
          }
        }
        const score = d + (occupied ? 1.5 : 0);
        if (score < bestScore) {
          bestScore = score;
          bestX = sx;
          bestZ = sz;
          bestRotY = target.rotationY + localRotY;
          foundSnap = true;
        }
      }
    }

    if (foundSnap) {
      return {
        x: clamp(Math.round(bestX * 100) / 100, -MAP_HALF_X, MAP_HALF_X),
        z: clamp(Math.round(bestZ * 100) / 100, -MAP_HALF_Z, MAP_HALF_Z),
        rotationY: bestRotY,
        snapped: true,
      };
    }

    return {
      x: clamp(this.snapCoordinate(rawX), -MAP_HALF_X, MAP_HALF_X),
      z: clamp(this.snapCoordinate(rawZ), -MAP_HALF_Z, MAP_HALF_Z),
      rotationY: fallbackRotationY,
      snapped: false,
    };
  }

  public previewBuilderDragAt(
    tool: Exclude<BuilderTool, null>,
    clientX: number,
    clientY: number,
    rotationY: number,
  ): void {
    if (this.dragPreviewTool !== tool || !this.dragGhostGroup) {
      this.disposeGhostGroup(this.dragGhostGroup);
      this.dragGhostGroup = createBuilderGhostGroup(tool);
      this.dragGhostGroup.traverse((obj) => obj.layers.set(2));
      this.dragPreviewTool = tool;
      this.scene.add(this.dragGhostGroup);
    }

    const coords = this.resolvePlacementCoords(clientX, clientY, tool, rotationY);
    if (coords) {
      this.dragGhostGroup.position.set(coords.x, coords.y, coords.z);
      this.dragGhostGroup.rotation.y = coords.rotationY;
      this.dragGhostGroup.visible = true;
    } else {
      this.dragGhostGroup.visible = false;
    }
    this.requestRender();
  }

  public clearBuilderDragPreview(): void {
    if (!this.dragGhostGroup) return;
    this.disposeGhostGroup(this.dragGhostGroup);
    this.dragGhostGroup = null;
    this.dragPreviewTool = null;
    this.requestRender();
  }

  public dropBuilderAt(
    tool: Exclude<BuilderTool, null>,
    clientX: number,
    clientY: number,
    rotationY: number,
  ): void {
    const coords = this.resolvePlacementCoords(clientX, clientY, tool, rotationY);
    this.clearBuilderDragPreview();
    if (coords) {
      this.callbacks.onPlaceBuilderItem(
        tool,
        { x: coords.x, z: coords.z },
        coords.rotationY,
      );
    }
  }

  private snapCoordinate(val: number): number {
    return Math.round(val * 2) / 2;
  }

  private isPointOnAnySidewalk(x: number, z: number, includeDoorConnectors = true): boolean {
    if (this.isPointInsideAnyRoadOrConnector(x, z)) return false;
    for (let i = 0; i < this.modularRoadEntries.length; i++) {
      const entry = this.modularRoadEntries[i];
      const dx = x - entry.target.position.x;
      const dz = z - entry.target.position.z;
      if (dx * dx + dz * dz > entry.maxRadiusSq) continue;
      const { lx, lz } = toRoadLocal(x, z, entry);
      if (
        isPointInsideTargetSidewalkLocal(
          entry.target.kind,
          lx,
          lz,
          entry.armMask,
          entry.target.length,
          entry.hiddenSet,
          entry.target.lanesPerDirection,
          entry.target.junctionAngle,
        )
      ) {
        return true;
      }
    }
    if (includeDoorConnectors) {
      for (let i = 0; i < this.doorConnectorBoxes.length; i++) {
        const b = this.doorConnectorBoxes[i];
        const dx = x - b.ox;
        const dz = z - b.oz;
        const along = dx * b.nx + dz * b.nz;
        if (along < 0 || along > b.len) continue;
        const across = Math.abs(dx * b.tx + dz * b.tz);
        if (across <= b.halfW) return true;
      }
    }
    return false;
  }

  private getGroundPlacementHeight(x: number, z: number, kind?: TargetKind): number {
    if (kind?.startsWith('road-') || kind?.startsWith('path-') || kind === 'parking-lot') return 0;
    if (kind === 'bus-stop') return 0.12;
    const includeDoorConnectors = !kind || !isBuildingKind(kind);
    return this.isPointOnAnySidewalk(x, z, includeDoorConnectors) ? 0.12 : 0;
  }

  private onContextLost = (e: Event) => {
    e.preventDefault();
    this.callbacks.onContextLostChange?.(true);
  };

  private onContextRestored = () => {
    this.callbacks.onContextLostChange?.(false);
    this.requestRender();
  };

  private updateNormalizedPointer(clientX: number, clientY: number): boolean {
    const rect = this.renderer.domElement.getBoundingClientRect();
    if (
      clientX < rect.left ||
      clientX > rect.right ||
      clientY < rect.top ||
      clientY > rect.bottom
    ) {
      return false;
    }
    _mouse.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    _mouse.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    return true;
  }

  private findPickableHitAtClient(
    clientX: number,
    clientY: number,
    isTouch: boolean,
  ): THREE.Intersection | null {
    if (!this.updateNormalizedPointer(clientX, clientY)) return null;
    this.raycaster.layers.set(1);
    this.raycaster.setFromCamera(_mouse, this.camera);
    const isVisibleHit = (hit: THREE.Intersection): boolean => {
      const targetId = hit.object.userData.selectTargetId;
      if (targetId === undefined) return true;
      const tgt = this.currentTargets.find((t) => t.id === String(targetId));
      return !tgt?.hidden;
    };
    const exactHits = this.raycaster
      .intersectObjects(this.pickables, true)
      .filter(isVisibleHit);
    if (exactHits.length > 0) {
      this.raycaster.layers.set(0);
      return exactHits[0];
    }

    if (isTouch) {
      const touchOffsets = [
        [0, -14],
        [0, 14],
        [-14, 0],
        [14, 0],
      ];
      for (const [ox, oy] of touchOffsets) {
        if (!this.updateNormalizedPointer(clientX + ox, clientY + oy)) continue;
        this.raycaster.setFromCamera(_mouse, this.camera);
        const nearHits = this.raycaster
          .intersectObjects(this.pickables, true)
          .filter(isVisibleHit);
        for (const hit of nearHits) {
          if (hit.object.userData.selectFixtureId) {
            this.raycaster.layers.set(0);
            this.updateNormalizedPointer(clientX, clientY);
            return hit;
          }
          if (hit.object.userData.selectTargetId) {
            const tgt = this.currentTargets.find(
              (t) => t.id === String(hit.object.userData.selectTargetId),
            );
            if (tgt && !isRoadOrPathKind(tgt.kind) && !isBuildingKind(tgt.kind)) {
              this.raycaster.layers.set(0);
              this.updateNormalizedPointer(clientX, clientY);
              return hit;
            }
          }
        }
      }
      this.updateNormalizedPointer(clientX, clientY);
    }

    this.raycaster.layers.set(0);
    return null;
  }

  private getFirstTwoTouchMid(): { x: number; y: number } | null {
    if (this.activeTouchPointers.size < 2) return null;
    const iter = this.activeTouchPointers.values();
    const p0 = iter.next().value;
    const p1 = iter.next().value;
    if (!p0 || !p1) return null;
    return {
      x: (p0.x + p1.x) * 0.5,
      y: (p0.y + p1.y) * 0.5,
    };
  }

  private clearTouchHoldTimer(): void {
    if (this.touchHoldTimer !== null) {
      window.clearTimeout(this.touchHoldTimer);
      this.touchHoldTimer = null;
    }
  }

  private applyTouchCameraRotationDelta(dx: number, dy: number): void {
    this.cameraTransition.active = false;
    if (this.cameraControlMode === 'pan') {
      const lookSens = 0.0046 * this.controlsConfig.rotateSensitivity;
      this.freeYaw -= dx * lookSens;
      this.freePitch = clamp(
        this.freePitch - dy * lookSens,
        -Math.PI * 0.49,
        Math.PI * 0.49,
      );
      _euler.set(this.freePitch, this.freeYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);

      this.camera.getWorldDirection(_vec3A);
      this.controls.target
        .copy(this.camera.position)
        .addScaledVector(_vec3A, this.savedOrbitDistance);
    } else {
      const h = Math.max(240, this.renderer.domElement.clientHeight || 600);
      const angleScale = ((2 * Math.PI) / h) * this.controlsConfig.rotateSensitivity;
      _vec3A.copy(this.camera.position).sub(this.controls.target);
      _spherical.setFromVector3(_vec3A);
      _spherical.theta -= dx * angleScale;
      _spherical.phi = clamp(
        _spherical.phi - dy * angleScale,
        0.04,
        this.controls.maxPolarAngle,
      );
      _spherical.makeSafe();
      _vec3A.setFromSpherical(_spherical);
      this.camera.position.copy(this.controls.target).add(_vec3A);
      this.enforceOrbitGroundClearance();
      this.camera.lookAt(this.controls.target);
      this.controls.update();
    }
    this.updateCursorProbe(false);
    this.requestRender();
  }

  private handleTouchHoldSelect(pointerId: number, clientX: number, clientY: number): void {
    this.touchHoldTriggered = true;
    if (!this.updateNormalizedPointer(clientX, clientY)) return;
    this.cameraTransition.active = false;
    this.lastPointerClient = { x: clientX, y: clientY };

    const hit = this.findPickableHitAtClient(clientX, clientY, true);
    if (hit) {
      const hitObj = hit.object;
      this.updateNormalizedPointer(clientX, clientY);
      if (hitObj.userData.selectTargetId) {
        const targetId = String(hitObj.userData.selectTargetId);
        this.pointerDownHitPickable = true;
        this.callbacks.onSelectTarget(targetId);
        if (this.targetsLocked) {
          this.updateCursorProbe(true);
          this.requestRender();
          return;
        }
        this.draggingTargetId = targetId;
        this.draggingPointerId = pointerId;
        this.targetDragActivated = false;
        this.targetDragStartClient = { x: clientX, y: clientY };
        this.controls.enabled = false;

        this.raycaster.setFromCamera(_mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)) {
          const group = this.targetGroups.get(targetId);
          if (group) {
            this.dragOffset.set(group.position.x - _dragHit.x, group.position.z - _dragHit.z);
          }
        }
        this.renderer.domElement.style.cursor = 'grab';
        this.updateCursorProbe(true);
        this.requestRender();
        return;
      }

      if (hitObj.userData.selectFixtureId) {
        const fixtureId = String(hitObj.userData.selectFixtureId);
        this.pointerDownHitPickable = true;
        this.callbacks.onSelectFixture(fixtureId);
        this.draggingFixtureId = fixtureId;
        this.draggingPointerId = pointerId;
        this.targetDragActivated = false;
        this.targetDragStartClient = { x: clientX, y: clientY };
        this.controls.enabled = false;

        this.raycaster.setFromCamera(_mouse, this.camera);
        if (this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)) {
          const entry = this.lightEntries.get(fixtureId);
          if (entry) {
            this.dragOffset.set(
              entry.poleRefs.root.position.x - _dragHit.x,
              entry.poleRefs.root.position.z - _dragHit.z,
            );
          }
        }
        this.renderer.domElement.style.cursor = 'grab';
        this.updateCursorProbe(true);
        this.requestRender();
        return;
      }

      if (hitObj.userData.selectSidewalkKey && hitObj.userData.sidewalkInfo) {
        this.pointerDownHitPickable = true;
        this.callbacks.onSelectSidewalk?.(hitObj.userData.sidewalkInfo as SelectedSidewalkInfo);
        this.updateCursorProbe(true);
        this.requestRender();
        return;
      }
    }

    this.callbacks.onSelectTarget(null);
    this.updateCursorProbe(true);
    this.requestRender();
  }

  private onPointerDown = (event: PointerEvent) => {
    const isTouch = event.pointerType === 'touch';
    if (isTouch) {
      this.activeTouchPointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      // 2+ fingers cancel single-finger hold/drag and switch to 2-finger pinch/rotate
      if (this.activeTouchPointers.size >= 2) {
        this.clearTouchHoldTimer();
        this.touchHoldPointerId = null;
        this.touchDraggingCamera = false;
        this.touchHoldTriggered = false;
        this.draggingTargetId = null;
        this.draggingFixtureId = null;
        this.draggingPointerId = null;
        this.targetDragActivated = false;
        this.pendingSidewalkClick = null;
        this.pointerDownHitPickable = false;
        this.isFreeLooking = false;
        this.isFreePanning = false;
        this.suppressTouchUntilZero = true;
        this.controls.enabled = this.cameraControlMode === 'orbit';

        if (this.cameraControlMode === 'pan') {
          const mid = this.getFirstTwoTouchMid();
          if (mid) {
            this.cameraTransition.active = false;
            _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
            this.freePitch = _euler.x;
            this.freeYaw = _euler.y;
            this.isTouchRotating = true;
            this.lastTouchRotateMid.x = mid.x;
            this.lastTouchRotateMid.y = mid.y;
            this.renderer.domElement.style.cursor = 'grabbing';
          }
        }
        return;
      }

      // 1-finger touch: dragging rotates the camera; holding selects the object under the finger
      this.clearTouchHoldTimer();
      this.touchHoldPointerId = event.pointerId;
      this.touchDownClient = { x: event.clientX, y: event.clientY };
      this.lastTouchDragPos = { x: event.clientX, y: event.clientY };
      this.touchDraggingCamera = false;
      this.touchHoldTriggered = false;
      this.pointerDownClient = { x: event.clientX, y: event.clientY, button: event.button };
      this.pointerDownHitPickable = false;
      this.pendingSidewalkClick = null;
      if (this.cameraControlMode === 'pan') {
        _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.freePitch = _euler.x;
        this.freeYaw = _euler.y;
      }

      if (this.builderTool === null && !this.suppressTouchUntilZero) {
        const holdPointerId = event.pointerId;
        this.touchHoldTimer = window.setTimeout(() => {
          this.touchHoldTimer = null;
          if (
            this.disposed ||
            this.touchHoldPointerId !== holdPointerId ||
            this.activeTouchPointers.size !== 1 ||
            this.touchDraggingCamera ||
            this.builderTool !== null ||
            this.suppressTouchUntilZero
          ) {
            return;
          }
          const cur = this.activeTouchPointers.get(holdPointerId) ?? this.touchDownClient;
          if (Math.hypot(cur.x - this.touchDownClient.x, cur.y - this.touchDownClient.y) > 10) {
            return;
          }
          this.handleTouchHoldSelect(holdPointerId, cur.x, cur.y);
        }, 320);
      }
      return;
    }

    this.pointerDownClient = { x: event.clientX, y: event.clientY, button: event.button };
    this.pointerDownHitPickable = false;
    this.pendingSidewalkClick = null;
    if (!this.updateNormalizedPointer(event.clientX, event.clientY)) return;

    if (event.button === 0 && this.builderTool === null) {
      const hit = this.findPickableHitAtClient(event.clientX, event.clientY, false);
      if (hit) {
        const hitObj = hit.object;
        if (hitObj.userData.selectTargetId) {
          const targetId = String(hitObj.userData.selectTargetId);
          this.pointerDownHitPickable = true;
          this.callbacks.onSelectTarget(targetId);
          if (this.targetsLocked) {
            return;
          }
          event.stopImmediatePropagation();
          this.controls.enabled = false;
          this.draggingTargetId = targetId;
          this.draggingPointerId = event.pointerId;
          this.targetDragActivated = false;
          this.targetDragStartClient = { x: event.clientX, y: event.clientY };

          this.raycaster.setFromCamera(_mouse, this.camera);
          if (this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)) {
            const group = this.targetGroups.get(targetId);
            if (group) {
              this.dragOffset.set(group.position.x - _dragHit.x, group.position.z - _dragHit.z);
            }
          }
          this.renderer.domElement.style.cursor = 'grab';
          return;
        }

        if (hitObj.userData.selectFixtureId) {
          event.stopImmediatePropagation();
          this.controls.enabled = false;
          const fixtureId = String(hitObj.userData.selectFixtureId);
          this.pointerDownHitPickable = true;
          this.callbacks.onSelectFixture(fixtureId);
          this.draggingFixtureId = fixtureId;
          this.draggingPointerId = event.pointerId;
          this.targetDragActivated = false;
          this.targetDragStartClient = { x: event.clientX, y: event.clientY };

          this.raycaster.setFromCamera(_mouse, this.camera);
          if (this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)) {
            const entry = this.lightEntries.get(fixtureId);
            if (entry) {
              this.dragOffset.set(
                entry.poleRefs.root.position.x - _dragHit.x,
                entry.poleRefs.root.position.z - _dragHit.z,
              );
            }
          }
          this.renderer.domElement.style.cursor = 'grab';
          return;
        }

        if (hitObj.userData.selectSidewalkKey && hitObj.userData.sidewalkInfo) {
          this.pointerDownHitPickable = true;
          this.pendingSidewalkClick = hitObj.userData.sidewalkInfo as SelectedSidewalkInfo;
        }
      }
    }

    // In Move Camera mode, configured mouse buttons rotate look direction or pan
    if (this.cameraControlMode === 'pan') {
      this.cameraTransition.active = false;
      this.lastLookPointer.x = event.clientX;
      this.lastLookPointer.y = event.clientY;
      if (event.button === this.mouseButtonToIndex(this.controlsConfig.rotateMouseButton)) {
        _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
        this.freePitch = _euler.x;
        this.freeYaw = _euler.y;
        this.isFreeLooking = true;
        this.renderer.domElement.style.cursor = 'grabbing';
      } else if (event.button === this.mouseButtonToIndex(this.controlsConfig.panMouseButton)) {
        this.isFreePanning = true;
        this.renderer.domElement.style.cursor = 'move';
      }
    }
  };

  private updateCursorProbe(computeLux: boolean): void {
    if (!this.lastPointerClient) {
      this.lastGroundCursorHit = null;
      return;
    }
    const inside = this.updateNormalizedPointer(
      this.lastPointerClient.x,
      this.lastPointerClient.y,
    );
    if (!inside) {
      this.lastGroundCursorHit = null;
      if (this.cursorProbeMesh.visible) {
        this.cursorProbeMesh.visible = false;
        this.requestRender();
      }
      return;
    }

    this.raycaster.setFromCamera(_mouse, this.camera);
    const groundHits = this.raycaster.intersectObjects(this.groundPickMeshes, false);

    if (groundHits.length > 0) {
      const pt = groundHits[0].point;
      this.lastGroundCursorHit = pt;
      const probePt = { x: pt.x, y: Math.max(pt.y, 0), z: pt.z };
      this.lastCursorProbePoint = probePt;
      const probeY = Math.max(pt.y, 0.03) + 0.025;
      this.cursorProbeMesh.position.set(pt.x, probeY, pt.z);
      if (computeLux) {
        const lux = computeIlluminanceAtPoint(
          probePt,
          { x: 0, y: 1, z: 0 },
          this.currentFixtures,
        );
        this.emitStats(probePt, lux);
      }
    } else if (this.raycaster.ray.intersectPlane(_groundPlane, _vec3A)) {
      this.lastGroundCursorHit = null;
      const probePt = { x: _vec3A.x, y: 0, z: _vec3A.z };
      this.lastCursorProbePoint = probePt;
      this.cursorProbeMesh.position.set(_vec3A.x, 0.055, _vec3A.z);
      if (computeLux) {
        const lux = computeIlluminanceAtPoint(
          probePt,
          { x: 0, y: 1, z: 0 },
          this.currentFixtures,
        );
        this.emitStats(probePt, lux);
      }
    } else {
      this.lastGroundCursorHit = null;
      this.lastCursorProbePoint = null;
      this.cursorProbeMesh.visible = false;
      if (computeLux) {
        this.emitStats(null, null);
      }
      return;
    }

    const camDist = this.camera.position.distanceTo(this.cursorProbeMesh.position);
    const probeScale = clamp(camDist / 26, 0.65, 2.2);
    this.cursorProbeMesh.scale.setScalar(probeScale);
    this.cursorProbeMesh.visible = true;
  }

  private onPointerMove = (event: PointerEvent) => {
    const isTouch = event.pointerType === 'touch';
    if (isTouch && this.activeTouchPointers.has(event.pointerId)) {
      this.activeTouchPointers.set(event.pointerId, {
        x: event.clientX,
        y: event.clientY,
      });

      if (this.isTouchRotating && this.activeTouchPointers.size >= 2) {
        const mid = this.getFirstTwoTouchMid();
        if (mid) {
          const dx = mid.x - this.lastTouchRotateMid.x;
          const dy = mid.y - this.lastTouchRotateMid.y;
          this.lastTouchRotateMid.x = mid.x;
          this.lastTouchRotateMid.y = mid.y;
          this.applyTouchCameraRotationDelta(dx, dy);
        }
        return;
      }

      if (
        this.activeTouchPointers.size === 1 &&
        !this.suppressTouchUntilZero &&
        event.pointerId === this.touchHoldPointerId &&
        !this.draggingTargetId &&
        !this.draggingFixtureId
      ) {
        if (this.touchHoldTriggered) {
          return;
        }
        const moveFromStart = Math.hypot(
          event.clientX - this.touchDownClient.x,
          event.clientY - this.touchDownClient.y,
        );
        if (!this.touchDraggingCamera && moveFromStart > 7) {
          this.touchDraggingCamera = true;
          this.clearTouchHoldTimer();
          if (this.cameraControlMode === 'pan') {
            _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
            this.freePitch = _euler.x;
            this.freeYaw = _euler.y;
          }
          this.lastTouchDragPos.x = event.clientX;
          this.lastTouchDragPos.y = event.clientY;
          return;
        }
        if (this.touchDraggingCamera) {
          const dx = event.clientX - this.lastTouchDragPos.x;
          const dy = event.clientY - this.lastTouchDragPos.y;
          this.lastTouchDragPos.x = event.clientX;
          this.lastTouchDragPos.y = event.clientY;
          this.applyTouchCameraRotationDelta(dx, dy);
          return;
        }
        return;
      }
    }

    this.lastPointerClient = { x: event.clientX, y: event.clientY };
    const inside = this.updateNormalizedPointer(event.clientX, event.clientY);

    if (
      this.draggingTargetId &&
      !this.targetsLocked &&
      (this.draggingPointerId === null || event.pointerId === this.draggingPointerId)
    ) {
      if (!this.targetDragActivated) {
        const dragDist = Math.hypot(
          event.clientX - this.targetDragStartClient.x,
          event.clientY - this.targetDragStartClient.y,
        );
        if (dragDist < (isTouch ? 8 : 6)) {
          this.updateCursorProbe(false);
          this.requestRender();
          return;
        }
        this.targetDragActivated = true;
        this.renderer.domElement.style.cursor = 'grabbing';
      }
      this.raycaster.setFromCamera(_mouse, this.camera);
      if (this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)) {
        const nx = clamp(_dragHit.x + this.dragOffset.x, -MAP_HALF_X, MAP_HALF_X);
        const nz = clamp(_dragHit.z + this.dragOffset.y, -MAP_HALF_Z, MAP_HALF_Z);
        const dragged = this.currentTargets.find((t) => t.id === this.draggingTargetId);
        if (dragged && isRoadOrPathKind(dragged.kind)) {
          const snapped = this.snapRoadOrPathPosition(
            dragged.kind,
            nx,
            nz,
            dragged.rotationY,
            dragged.id,
            dragged.length,
          );
          this.callbacks.onMoveTarget(this.draggingTargetId, snapped);
        } else if (dragged && dragged.kind === 'traffic-light') {
          const snapped = this.snapTrafficLightPosition(
            nx,
            nz,
            dragged.rotationY,
            dragged.id,
          );
          this.callbacks.onMoveTarget(this.draggingTargetId, {
            x: snapped.x,
            z: snapped.z,
            ...(snapped.snapped ? { rotationY: snapped.rotationY } : {}),
          });
        } else {
          this.callbacks.onMoveTarget(this.draggingTargetId, {
            x: Math.round(nx * 20) / 20,
            z: Math.round(nz * 20) / 20,
          });
        }
      }
      this.updateCursorProbe(false);
      this.requestRender();
      return;
    }

    if (
      this.draggingFixtureId &&
      (this.draggingPointerId === null || event.pointerId === this.draggingPointerId)
    ) {
      if (!this.targetDragActivated) {
        const dragDist = Math.hypot(
          event.clientX - this.targetDragStartClient.x,
          event.clientY - this.targetDragStartClient.y,
        );
        if (dragDist < (isTouch ? 8 : 6)) {
          this.updateCursorProbe(false);
          this.requestRender();
          return;
        }
        this.targetDragActivated = true;
        this.renderer.domElement.style.cursor = 'grabbing';
      }
      this.raycaster.setFromCamera(_mouse, this.camera);
      if (this.raycaster.ray.intersectPlane(_groundPlane, _dragHit)) {
        const nx = clamp(_dragHit.x + this.dragOffset.x, -FIXTURE_MAX_X, FIXTURE_MAX_X);
        const nz = clamp(_dragHit.z + this.dragOffset.y, -FIXTURE_MAX_Z, FIXTURE_MAX_Z);
        this.callbacks.onMoveFixture(this.draggingFixtureId, {
          x: Math.round(nx * 10) / 10,
          z: Math.round(nz * 10) / 10,
        });
      }
      this.updateCursorProbe(false);
      this.requestRender();
      return;
    }

    if (this.isFreeLooking) {
      const dx = event.clientX - this.lastLookPointer.x;
      const dy = event.clientY - this.lastLookPointer.y;
      this.lastLookPointer.x = event.clientX;
      this.lastLookPointer.y = event.clientY;

      const lookSens = 0.0042 * this.controlsConfig.rotateSensitivity;
      this.freeYaw -= dx * lookSens;
      this.freePitch = clamp(
        this.freePitch - dy * lookSens,
        -Math.PI * 0.49,
        Math.PI * 0.49,
      );
      _euler.set(this.freePitch, this.freeYaw, 0, 'YXZ');
      this.camera.quaternion.setFromEuler(_euler);

      this.camera.getWorldDirection(_vec3A);
      this.controls.target
        .copy(this.camera.position)
        .addScaledVector(_vec3A, this.savedOrbitDistance);
      this.updateCursorProbe(false);
      this.requestRender();
      return;
    }

    if (this.isFreePanning) {
      const dx = event.clientX - this.lastLookPointer.x;
      const dy = event.clientY - this.lastLookPointer.y;
      this.lastLookPointer.x = event.clientX;
      this.lastLookPointer.y = event.clientY;

      this.camera.getWorldDirection(_vec3A);
      _vec3A.y = 0;
      if (_vec3A.lengthSq() < 1e-5) {
        _vec3A.set(-Math.sin(this.freeYaw), 0, -Math.cos(this.freeYaw)).normalize();
      } else {
        _vec3A.normalize();
      }
      _vec3B.crossVectors(_vec3A, this.camera.up).normalize();

      const panScale =
        Math.max(4, this.camera.position.y) * 0.0022 * this.controlsConfig.moveSpeed;
      this.camera.position.addScaledVector(_vec3B, -dx * panScale);
      this.camera.position.addScaledVector(_vec3A, dy * panScale);
      this.camera.position.x = clamp(this.camera.position.x, -110, 110);
      this.camera.position.z = clamp(this.camera.position.z, -110, 110);
      this.camera.getWorldDirection(_vec3C);
      this.controls.target
        .copy(this.camera.position)
        .addScaledVector(_vec3C, this.savedOrbitDistance);
      this.updateCursorProbe(false);
      this.requestRender();
      return;
    }

    if (!inside) {
      const anchorVisible =
        this.roadLinkAnchorMesh && this.roadLinkAnchorMesh.visible && !this.roadLinkAnchor;
      if (
        this.cursorProbeMesh.visible ||
        (this.builderGhostGroup && this.builderGhostGroup.visible) ||
        anchorVisible
      ) {
        this.cursorProbeMesh.visible = false;
        if (this.builderGhostGroup) this.builderGhostGroup.visible = false;
        if (anchorVisible && this.roadLinkAnchorMesh) {
          this.roadLinkAnchorMesh.visible = false;
        }
        this.requestRender();
      }
      return;
    }

    const now = performance.now();
    const shouldComputeLux = now - this.lastHoverProbeTime >= 28;
    if (shouldComputeLux) {
      this.lastHoverProbeTime = now;
    }

    this.updateCursorProbe(shouldComputeLux);

    if (this.builderTool !== null) {
      this.renderer.domElement.style.cursor = 'copy';
      if (shouldComputeLux) {
        const pt = this.lastGroundCursorHit;
        if (pt && this.builderGhostGroup && this.isTwoPointRoadTool(this.builderTool)) {
          const snappedPt = this.snapRoadLinkPoint(pt.x, pt.z);
          const anchorMesh = this.ensureRoadLinkAnchorMesh();
          if (this.roadLinkAnchor) {
            anchorMesh.position.set(this.roadLinkAnchor.x, 0.045, this.roadLinkAnchor.z);
            anchorMesh.visible = true;
            const dx = snappedPt.x - this.roadLinkAnchor.x;
            const dz = snappedPt.z - this.roadLinkAnchor.z;
            const rawLen = Math.hypot(dx, dz);
            if (rawLen >= 0.5) {
              const len = Math.min(120.0, rawLen);
              const cx = this.roadLinkAnchor.x + (dx / rawLen) * len * 0.5;
              const cz = this.roadLinkAnchor.z + (dz / rawLen) * len * 0.5;
              const rotY = Math.atan2(-dz, dx);
              const previewKind =
                this.builderTool !== 'light' ? this.builderTool : 'road-2lane';
              const sy = this.getGroundPlacementHeight(cx, cz, previewKind);
              this.builderGhostGroup.position.set(cx, sy, cz);
              this.builderGhostGroup.rotation.y = rotY;
              this.builderGhostGroup.scale.set(len / 8.0, 1, 1);
              this.builderGhostGroup.visible = true;
            } else {
              this.builderGhostGroup.visible = false;
            }
          } else {
            anchorMesh.position.set(snappedPt.x, 0.045, snappedPt.z);
            anchorMesh.visible = true;
            this.builderGhostGroup.scale.set(1, 1, 1);
            this.builderGhostGroup.visible = false;
          }
        } else if (pt && this.builderGhostGroup) {
          if (this.roadLinkAnchorMesh) this.roadLinkAnchorMesh.visible = false;
          this.builderGhostGroup.scale.set(1, 1, 1);
          const kind = this.builderTool !== 'light' ? this.builderTool : undefined;
          let sx = clamp(this.snapCoordinate(pt.x), -MAP_HALF_X, MAP_HALF_X);
          let sz = clamp(this.snapCoordinate(pt.z), -MAP_HALF_Z, MAP_HALF_Z);
          let rotY = this.builderRotationY;
          if (kind && isRoadOrPathKind(kind)) {
            const snapped = this.snapRoadOrPathPosition(kind, pt.x, pt.z, this.builderRotationY);
            sx = snapped.x;
            sz = snapped.z;
          } else if (kind === 'traffic-light') {
            const snapped = this.snapTrafficLightPosition(pt.x, pt.z, this.builderRotationY);
            sx = snapped.x;
            sz = snapped.z;
            rotY = snapped.rotationY;
          }
          const sy = this.getGroundPlacementHeight(sx, sz, kind);
          this.builderGhostGroup.position.set(sx, sy, sz);
          this.builderGhostGroup.rotation.y = rotY;
          this.builderGhostGroup.visible = true;
        } else if (this.builderGhostGroup) {
          this.builderGhostGroup.visible = false;
          if (this.roadLinkAnchorMesh && !this.roadLinkAnchor) {
            this.roadLinkAnchorMesh.visible = false;
          }
        }
      }
      this.requestRender();
      return;
    }

    if (shouldComputeLux) {
      // Check hover affordance over draggable targets & poles
      this.raycaster.setFromCamera(_mouse, this.camera);
      this.raycaster.layers.set(1);
      const pickHits = this.raycaster.intersectObjects(this.pickables, true);
      this.raycaster.layers.set(0);

      if (pickHits.length > 0 && (pickHits[0].object.userData.selectTargetId || pickHits[0].object.userData.selectFixtureId)) {
        this.renderer.domElement.style.cursor = 'grab';
      } else if (pickHits.length > 0 && pickHits[0].object.userData.selectSidewalkKey) {
        this.renderer.domElement.style.cursor = 'pointer';
      } else {
        this.renderer.domElement.style.cursor =
          this.cameraControlMode === 'pan' ? 'grab' : 'crosshair';
      }
    }

    this.requestRender();
  };

  private onPointerUp = (event: PointerEvent) => {
    const isTouch = event.pointerType === 'touch';
    let wasSuppressedTouch = false;
    let wasTouchDraggingCamera = false;
    let wasTouchHoldTriggered = false;
    if (isTouch) {
      this.clearTouchHoldTimer();
      this.activeTouchPointers.delete(event.pointerId);
      if (event.pointerId === this.touchHoldPointerId) {
        wasTouchDraggingCamera = this.touchDraggingCamera;
        wasTouchHoldTriggered = this.touchHoldTriggered;
        this.touchHoldPointerId = null;
        this.touchDraggingCamera = false;
        this.touchHoldTriggered = false;
      }
      if (this.activeTouchPointers.size < 2 && this.isTouchRotating) {
        this.isTouchRotating = false;
        this.renderer.domElement.style.cursor =
          this.builderTool !== null ? 'copy' : 'grab';
      }
      wasSuppressedTouch = this.suppressTouchUntilZero;
      if (this.activeTouchPointers.size === 0) {
        this.suppressTouchUntilZero = false;
      }
    }

    if (
      (this.draggingTargetId || this.draggingFixtureId) &&
      (this.draggingPointerId === null || event.pointerId === this.draggingPointerId)
    ) {
      this.draggingTargetId = null;
      this.draggingFixtureId = null;
      this.draggingPointerId = null;
      this.targetDragActivated = false;
      this.controls.enabled = this.cameraControlMode === 'orbit';
      this.renderer.domElement.style.cursor =
        this.cameraControlMode === 'pan' ? 'grab' : 'crosshair';
      return;
    }

    if (this.isFreeLooking || this.isFreePanning) {
      this.isFreeLooking = false;
      this.isFreePanning = false;
      this.renderer.domElement.style.cursor =
        this.builderTool !== null ? 'copy' : 'grab';
    }

    if (
      event.type === 'pointercancel' ||
      (isTouch && (wasSuppressedTouch || wasTouchDraggingCamera || wasTouchHoldTriggered))
    ) {
      this.pendingSidewalkClick = null;
      return;
    }

    // Click-to-place in Builder Mode (allow slight 10px fingertip jitter vs 5px mouse click)
    const tapTolerance = isTouch ? 10 : 5;
    const moveDist = Math.hypot(
      event.clientX - this.pointerDownClient.x,
      event.clientY - this.pointerDownClient.y,
    );

    if (
      this.builderTool !== null &&
      event.button === 0 &&
      this.pointerDownClient.button === 0 &&
      this.updateNormalizedPointer(event.clientX, event.clientY)
    ) {
      if (moveDist < tapTolerance) {
        this.raycaster.setFromCamera(_mouse, this.camera);
        const groundHits = this.raycaster.intersectObjects(this.groundPickMeshes, false);
        if (groundHits.length > 0) {
          const pt = groundHits[0].point;
          if (this.isTwoPointRoadTool(this.builderTool)) {
            const snappedPt = this.snapRoadLinkPoint(pt.x, pt.z);
            if (!this.roadLinkAnchor) {
              this.roadLinkAnchor = { x: snappedPt.x, z: snappedPt.z };
              const anchorMesh = this.ensureRoadLinkAnchorMesh();
              anchorMesh.position.set(snappedPt.x, 0.045, snappedPt.z);
              anchorMesh.visible = true;
              if (this.builderGhostGroup) this.builderGhostGroup.visible = false;
              this.requestRender();
            } else {
              const dx = snappedPt.x - this.roadLinkAnchor.x;
              const dz = snappedPt.z - this.roadLinkAnchor.z;
              const rawLen = Math.hypot(dx, dz);
              if (rawLen >= 0.5) {
                const len = clamp(Math.round(rawLen * 10) / 10, 1.0, 120.0);
                const cx = this.roadLinkAnchor.x + (dx / rawLen) * len * 0.5;
                const cz = this.roadLinkAnchor.z + (dz / rawLen) * len * 0.5;
                const rotY = Math.atan2(-dz, dx);
                this.callbacks.onPlaceBuilderItem(
                  this.builderTool,
                  { x: cx, z: cz },
                  rotY,
                  len,
                );
                this.clearRoadLinkAnchor();
                if (this.builderGhostGroup) this.builderGhostGroup.visible = false;
                this.requestRender();
              }
            }
          } else {
            const kind = this.builderTool !== 'light' ? this.builderTool : undefined;
            let sx = clamp(this.snapCoordinate(pt.x), -MAP_HALF_X, MAP_HALF_X);
            let sz = clamp(this.snapCoordinate(pt.z), -MAP_HALF_Z, MAP_HALF_Z);
            let rotY = this.builderRotationY;
            if (kind && isRoadOrPathKind(kind)) {
              const snapped = this.snapRoadOrPathPosition(kind, pt.x, pt.z, this.builderRotationY);
              sx = snapped.x;
              sz = snapped.z;
            } else if (kind === 'traffic-light') {
              const snapped = this.snapTrafficLightPosition(pt.x, pt.z, this.builderRotationY);
              sx = snapped.x;
              sz = snapped.z;
              rotY = snapped.rotationY;
            }
            this.callbacks.onPlaceBuilderItem(
              this.builderTool,
              { x: sx, z: sz },
              rotY,
            );
          }
        }
      }
    } else if (this.builderTool !== null && event.button === 2) {
      if (moveDist < tapTolerance) {
        if (this.roadLinkAnchor !== null) {
          this.clearRoadLinkAnchor();
          if (this.builderGhostGroup) this.builderGhostGroup.visible = false;
          this.requestRender();
        } else {
          this.callbacks.onCancelBuilderTool();
        }
      }
    } else if (!isTouch) {
      if (
        this.builderTool === null &&
        event.button === 0 &&
        this.pointerDownClient.button === 0 &&
        this.pendingSidewalkClick
      ) {
        const clickInfo = this.pendingSidewalkClick;
        this.pendingSidewalkClick = null;
        if (moveDist < tapTolerance) {
          this.callbacks.onSelectSidewalk?.(clickInfo);
        }
      } else if (
        this.builderTool === null &&
        event.button === 0 &&
        this.pointerDownClient.button === 0 &&
        !this.pointerDownHitPickable &&
        moveDist < tapTolerance
      ) {
        // Crisp click on empty street/terrain clears object selection
        this.callbacks.onSelectTarget(null);
      }
    }
    this.pendingSidewalkClick = null;
  };

  private getMaxAnisotropy(): number {
    const raw = this.renderer.capabilities.getMaxAnisotropy();
    return this.isMobile ? Math.min(2, raw) : Math.min(8, raw);
  }

  private handleWebGLContextLost = (event: Event): void => {
    event.preventDefault();
    this.contextLost = true;
    cancelAnimationFrame(this.frameId);
    if (this.fpsTimerId) {
      clearTimeout(this.fpsTimerId);
      this.fpsTimerId = 0;
    }
    this.renderBusy = false;
  };

  private handleWebGLContextRestored = (): void => {
    this.contextLost = false;
    this.requestRender();
  };

  public onResize = () => {
    if (this.disposed) return;
    const rect = this.container.getBoundingClientRect();
    const width = Math.max(rect.width, 320);
    const height = Math.max(rect.height, 240);
    this.camera.aspect = width / height;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(width, height);
    this.requestRender();
  };

  public setCameraPreset(preset: CameraPresetId): void {
    const goalPos = this.cameraTransition.targetPos;
    const goalTarget = this.cameraTransition.targetLookAt;

    switch (preset) {
      case 'perspective':
        goalPos.set(16.5, 12.5, 21.5);
        goalTarget.set(0, 1.5, 0);
        break;
      case 'top':
        goalPos.set(0, 96, 0.01);
        goalTarget.set(0, 0, 0);
        break;
      case 'side':
        goalPos.set(-18.5, 4.8, 0.2);
        goalTarget.set(0, 2.2, 0);
        break;
      case 'closeup': {
        const active =
          this.currentFixtures.find((f) => f.id === this.selectedFixtureId) ??
          this.currentFixtures[0];
        const fx = active?.position.x ?? 0;
        const fz = active?.position.z ?? -3.2;
        const fh = active?.height ?? 8;
        goalPos.set(fx + 5.8, Math.max(2.4, fh * 0.85), fz + 6.4);
        goalTarget.set(fx, fh * 0.6, fz);
        break;
      }
    }

    this.orbitGroundLift = 0;
    this.cameraTransition.active = true;
    this.requestRender();
  }

  public captureSnapshotDataUrl(): string | null {
    if (this.disposed || this.renderer.getContext().isContextLost()) return null;
    const prevProbeVisible = this.cursorProbeMesh.visible;
    this.cursorProbeMesh.visible = false;
    this.updateSunSkyPosition();
    this.renderer.render(this.scene, this.camera);
    const dataUrl = this.renderer.domElement.toDataURL('image/png');
    this.cursorProbeMesh.visible = prevProbeVisible;
    if (prevProbeVisible) {
      this.requestRender();
    }
    return dataUrl;
  }

  public setTargetsLocked(locked: boolean): void {
    this.targetsLocked = locked;
    if (locked && this.draggingTargetId) {
      this.draggingTargetId = null;
      this.targetDragActivated = false;
      this.controls.enabled = this.cameraControlMode === 'orbit';
    }
  }

  public syncState(
    fixtures: LightFixture[],
    targets: StreetTarget[],
    selectedFixtureId: string,
    selectedTargetId: string | null,
    settings: ViewportSettings,
    selectedSidewalkKey: string | null = null,
  ): void {
    this.currentFixtures = fixtures;
    this.currentTargets = targets;
    this.selectedFixtureId = selectedFixtureId;
    this.selectedTargetId = selectedTargetId;
    this.selectedSidewalkKey = selectedSidewalkKey;

    const weatherChanged = this.prevWeather !== settings.weather;
    const fixturesChanged =
      fixtures !== this.prevFixturesProp ||
      selectedFixtureId !== this.prevSelectedFixtureId ||
      settings.showBeamEnvelope !== this.prevShowBeamEnvelope ||
      weatherChanged;
    const targetsChanged = targets !== this.prevTargetsProp;

    // 1. Ambient sky, fog, weather & sun/moon mode (only update when changed)
    const timeOfDay = clamp(
      typeof settings.timeOfDay === 'number'
        ? settings.timeOfDay
        : getTimeOfDayFromAmbientMode(settings.ambientMode),
      MIN_TIME_OF_DAY,
      MAX_TIME_OF_DAY,
    );
    if (
      this.prevTimeOfDay !== timeOfDay ||
      this.prevAmbientMode !== settings.ambientMode ||
      weatherChanged
    ) {
      this.prevTimeOfDay = timeOfDay;
      this.prevAmbientMode = settings.ambientMode;
      this.prevWeather = settings.weather;
      this.currentWeather = settings.weather;

      interface AmbientKeyframe {
        hour: number;
        skyHex: number;
        fogDensity: number;
        hemiSky: number;
        hemiGround: number;
        hemiIntensity: number;
        keyColor: number;
        keyIntensity: number;
        envIntensity: number;
        exposure: number;
      }

      const keyframes: AmbientKeyframe[] = [
        {
          hour: 6.0, // Dawn
          skyHex: 0x526180,
          fogDensity: 0.0068,
          hemiSky: 0xf4b698,
          hemiGround: 0x222a3a,
          hemiIntensity: 0.94,
          keyColor: 0xffb375,
          keyIntensity: 1.45,
          envIntensity: 0.56,
          exposure: 1.06,
        },
        {
          hour: 9.5, // Morning
          skyHex: 0x89bce8,
          fogDensity: 0.004,
          hemiSky: 0xd0e9ff,
          hemiGround: 0x38414e,
          hemiIntensity: 1.18,
          keyColor: 0xfff4de,
          keyIntensity: 2.3,
          envIntensity: 0.8,
          exposure: 0.96,
        },
        {
          hour: 13.0, // Daylight / Midday
          skyHex: 0x76b8f2,
          fogDensity: 0.0032,
          hemiSky: 0xdff0ff,
          hemiGround: 0x454e59,
          hemiIntensity: 1.32,
          keyColor: 0xffffff,
          keyIntensity: 2.75,
          envIntensity: 0.92,
          exposure: 0.92,
        },
        {
          hour: 16.8, // Golden Afternoon
          skyHex: 0x7e9dc7,
          fogDensity: 0.0044,
          hemiSky: 0xf7d6b4,
          hemiGround: 0x343746,
          hemiIntensity: 1.12,
          keyColor: 0xffd199,
          keyIntensity: 2.25,
          envIntensity: 0.74,
          exposure: 1.0,
        },
        {
          hour: 18.5, // Sunset
          skyHex: 0x6a4962,
          fogDensity: 0.0062,
          hemiSky: 0xff9a69,
          hemiGround: 0x261f2f,
          hemiIntensity: 0.9,
          keyColor: 0xff8c3d,
          keyIntensity: 1.55,
          envIntensity: 0.56,
          exposure: 1.08,
        },
        {
          hour: 19.1, // Civil Dusk
          skyHex: 0x282947,
          fogDensity: 0.0066,
          hemiSky: 0x7a749e,
          hemiGround: 0x181c2b,
          hemiIntensity: 0.76,
          keyColor: 0x8ea6d8,
          keyIntensity: 0.42,
          envIntensity: 0.48,
          exposure: 1.12,
        },
        {
          hour: 20.0, // Twilight
          skyHex: 0x131d33,
          fogDensity: 0.007,
          hemiSky: 0x4b6a9e,
          hemiGround: 0x121824,
          hemiIntensity: 0.68,
          keyColor: 0x94b5eb,
          keyIntensity: 0.55,
          envIntensity: 0.44,
          exposure: 1.14,
        },
        {
          hour: 23.0, // Night
          skyHex: 0x070a12,
          fogDensity: 0.0075,
          hemiSky: 0x385178,
          hemiGround: 0x10141c,
          hemiIntensity: 0.36,
          keyColor: 0x9ab8e8,
          keyIntensity: 0.22,
          envIntensity: 0.22,
          exposure: 1.15,
        },
        {
          hour: 24.0, // Midnight
          skyHex: 0x060910,
          fogDensity: 0.0076,
          hemiSky: 0x32496e,
          hemiGround: 0x0e1219,
          hemiIntensity: 0.32,
          keyColor: 0x94b2e3,
          keyIntensity: 0.2,
          envIntensity: 0.2,
          exposure: 1.15,
        },
      ];

      let kA = keyframes[keyframes.length - 2];
      let kB = keyframes[keyframes.length - 1];
      let alpha = 0;
      for (let i = 0; i < keyframes.length - 1; i++) {
        if (timeOfDay >= keyframes[i].hour && timeOfDay <= keyframes[i + 1].hour) {
          kA = keyframes[i];
          kB = keyframes[i + 1];
          alpha =
            (timeOfDay - kA.hour) / Math.max(0.0001, kB.hour - kA.hour);
          break;
        }
      }
      // Smoothstep easing for natural twilight/sunrise transitions
      const smoothAlpha = alpha * alpha * (3 - 2 * alpha);

      const skyCol = new THREE.Color(kA.skyHex).lerp(
        new THREE.Color(kB.skyHex),
        smoothAlpha,
      );
      const fogCol = skyCol.clone();
      const hemiSkyCol = new THREE.Color(kA.hemiSky).lerp(
        new THREE.Color(kB.hemiSky),
        smoothAlpha,
      );
      const hemiGroundCol = new THREE.Color(kA.hemiGround).lerp(
        new THREE.Color(kB.hemiGround),
        smoothAlpha,
      );
      const keyCol = new THREE.Color(kA.keyColor).lerp(
        new THREE.Color(kB.keyColor),
        smoothAlpha,
      );

      // Apply correlated color temperature (Kelvin) shift to ambient & key lighting
      const ambientKelvin = getTimeOfDayKelvin(timeOfDay);
      const kelvinRgb = kelvinToRgb(ambientKelvin);
      const kelvinTint = new THREE.Color(
        kelvinRgb.r / 255,
        kelvinRgb.g / 255,
        kelvinRgb.b / 255,
      );
      hemiSkyCol.lerp(kelvinTint, 0.24);
      keyCol.lerp(kelvinTint, 0.28);

      const baseFogDensity =
        kA.fogDensity + (kB.fogDensity - kA.fogDensity) * smoothAlpha;
      const baseHemiIntensity =
        kA.hemiIntensity + (kB.hemiIntensity - kA.hemiIntensity) * smoothAlpha;
      const baseKeyIntensity =
        kA.keyIntensity + (kB.keyIntensity - kA.keyIntensity) * smoothAlpha;
      const baseEnvIntensity =
        kA.envIntensity + (kB.envIntensity - kA.envIntensity) * smoothAlpha;
      const baseExposure =
        kA.exposure + (kB.exposure - kA.exposure) * smoothAlpha;

      // Astronomically accurate solar position & synchronized directional sunlight
      const solar = computeSolarEphemeris(timeOfDay);
      this.sunDir.set(solar.dirX, solar.dirY, solar.dirZ);

      const sunShadowDist = 58;
      const shadowUpY = Math.max(solar.dirY, 0.08);
      const rawHoriz = Math.hypot(solar.dirX, solar.dirZ);
      const targetHoriz = Math.sqrt(Math.max(0, 1 - shadowUpY * shadowUpY));
      const horizScale = rawHoriz > 0.0001 ? targetHoriz / rawHoriz : 0;
      const sunKeyX = solar.dirX * horizScale * sunShadowDist;
      const sunKeyY = shadowUpY * sunShadowDist;
      const sunKeyZ = solar.dirZ * horizScale * sunShadowDist;

      const moonRawBlend = clamp((timeOfDay - 18.65) / 0.95, 0, 1);
      const moonBlend = moonRawBlend * moonRawBlend * (3 - 2 * moonRawBlend);
      const keyPos: [number, number, number] = [
        sunKeyX + (-16 - sunKeyX) * moonBlend,
        sunKeyY + (22 - sunKeyY) * moonBlend,
        sunKeyZ + (14 - sunKeyZ) * moonBlend,
      ];

      let fogDensity = baseFogDensity;
      let hemiIntensity = baseHemiIntensity;
      let keyIntensity = baseKeyIntensity;
      let castSunShadow = baseKeyIntensity >= 0.85;
      let envIntensity = baseEnvIntensity;
      let exposure = baseExposure;
      let pavementWetness = 0.0;
      let isSnowing = false;

      if (settings.weather === 'clear') {
        fogDensity = baseFogDensity * 0.72;
        if (timeOfDay >= 21.5) {
          const nightFade = clamp((timeOfDay - 21.5) / 1.5, 0, 1);
          skyCol.lerp(new THREE.Color(0x050811), nightFade * 0.65);
          fogCol.lerp(new THREE.Color(0x060913), nightFade * 0.65);
          keyIntensity = Math.max(keyIntensity, 0.24);
        }
      } else if (settings.weather === 'rainy') {
        skyCol.lerp(new THREE.Color(0x0b1322), 0.72);
        fogCol.lerp(new THREE.Color(0x0f192b), 0.76);
        fogDensity = Math.max(baseFogDensity * 1.9, 0.0145);
        hemiSkyCol.lerp(new THREE.Color(0x4a648a), 0.6);
        hemiGroundCol.lerp(new THREE.Color(0x161f2d), 0.65);
        hemiIntensity = Math.max(baseHemiIntensity * 0.95, 0.46);
        keyCol.lerp(new THREE.Color(0x88a8d8), 0.55);
        keyIntensity = baseKeyIntensity * 0.55;
        castSunShadow = false;
        envIntensity = Math.max(baseEnvIntensity, 0.54);
        exposure = Math.max(baseExposure, 1.12);
        pavementWetness = 1.0;
      } else if (settings.weather === 'stormy') {
        skyCol.lerp(new THREE.Color(0x060a14), 0.88);
        fogCol.lerp(new THREE.Color(0x09101f), 0.9);
        fogDensity = Math.max(baseFogDensity * 2.45, 0.0195);
        hemiSkyCol.lerp(new THREE.Color(0x364a6b), 0.75);
        hemiGroundCol.lerp(new THREE.Color(0x0e1420), 0.8);
        hemiIntensity = Math.max(baseHemiIntensity * 0.75, 0.38);
        keyCol.lerp(new THREE.Color(0x7c9bc9), 0.7);
        keyIntensity = baseKeyIntensity * 0.35;
        castSunShadow = false;
        envIntensity = Math.max(baseEnvIntensity, 0.52);
        exposure = Math.max(baseExposure, 1.1);
        pavementWetness = 1.0;
      } else if (settings.weather === 'foggy') {
        skyCol.lerp(new THREE.Color(0x283247), 0.75);
        fogCol.lerp(new THREE.Color(0x2f3b54), 0.84);
        fogDensity = Math.max(baseFogDensity * 3.1, 0.0265);
        hemiSkyCol.lerp(new THREE.Color(0x6d7fa3), 0.7);
        hemiGroundCol.lerp(new THREE.Color(0x1f2533), 0.7);
        hemiIntensity = Math.max(baseHemiIntensity * 0.92, 0.68);
        keyCol.lerp(new THREE.Color(0xdba279), 0.6);
        keyIntensity = Math.max(baseKeyIntensity * 0.65, 0.42);
        castSunShadow = false;
        envIntensity = Math.max(baseEnvIntensity, 0.42);
        exposure = Math.max(baseExposure, 1.08);
        pavementWetness = 0.25;
      } else if (settings.weather === 'snowing') {
        isSnowing = true;
        skyCol.lerp(new THREE.Color(0x2d3c52), 0.72);
        fogCol.lerp(new THREE.Color(0x3b4d66), 0.8);
        fogDensity = Math.max(baseFogDensity * 2.15, 0.0165);
        hemiSkyCol.lerp(new THREE.Color(0xbfd6f2), 0.72);
        hemiGroundCol.lerp(new THREE.Color(0x4f6178), 0.65);
        hemiIntensity = Math.max(baseHemiIntensity * 1.15, 0.72);
        keyCol.lerp(new THREE.Color(0xdbeafe), 0.65);
        keyIntensity = Math.max(baseKeyIntensity * 0.7, 0.38);
        castSunShadow = false;
        envIntensity = Math.max(baseEnvIntensity, 0.56);
        exposure = Math.max(baseExposure, 1.08);
        pavementWetness = 0.15;
      }

      this.baseSkyColor.copy(skyCol);
      this.baseFogColor.copy(fogCol);
      this.baseExposure = exposure;
      if (settings.weather === 'stormy') {
        if (weatherChanged) {
          this.stormFlashTimer = 0.55;
          this.stormFlashIntensity = 0;
        }
      } else {
        this.stormFlashIntensity = 0;
        if (this.stormLightningLight) {
          this.stormLightningLight.intensity = 0;
        }
      }

      (this.scene.background as THREE.Color).copy(skyCol);
      this.baseFogDensity = fogDensity;
      const fog = this.scene.fog as THREE.Fog;
      fog.color.copy(fogCol);
      this.updateSimulationFog();

      this.hemiLight.color.copy(hemiSkyCol);
      this.hemiLight.groundColor.copy(hemiGroundCol);
      this.hemiLight.intensity = hemiIntensity;

      this.moonLight.color.copy(keyCol);
      this.moonLight.intensity = keyIntensity;
      this.moonLight.position.set(keyPos[0], keyPos[1], keyPos[2]);
      this.moonLight.castShadow = !this.isSoftwareGl && castSunShadow;

      this.scene.environmentIntensity = envIntensity;
      this.renderer.toneMappingExposure = exposure;

      // Update wet/dry/snowy pavement & ground roughness and tint
      setRoadSurfaceWetness(pavementWetness);
      this.sidewalkMat.color.setHex(isSnowing ? 0xdde7f3 : 0xffffff);
      this.sidewalkMat.roughness = isSnowing ? 0.9 : 0.88 - pavementWetness * 0.54;
      this.sidewalkMat.metalness = isSnowing ? 0.02 : 0.02 + pavementWetness * 0.16;
      this.selectedSidewalkMat.roughness = 0.84 - pavementWetness * 0.48;
      this.curbMat.color.setHex(isSnowing ? 0x94a3b8 : 0x475569);
      this.curbMat.roughness = isSnowing ? 0.86 : 0.78 - pavementWetness * 0.4;
      this.gasStationRoadMat.color.setHex(isSnowing ? 0xdde7f3 : 0xffffff);
      this.gasStationRoadMat.roughness = isSnowing ? 0.9 : 0.84 - pavementWetness * 0.62;
      this.gasStationRoadMat.metalness = isSnowing ? 0.02 : 0.04 + pavementWetness * 0.24;
      if (this.terrainMat) {
        this.terrainMat.color.setHex(isSnowing ? 0x6f8096 : 0x0b0f17);
        this.terrainMat.roughness = isSnowing ? 0.92 : 0.95 - pavementWetness * 0.55;
        this.terrainMat.metalness = isSnowing ? 0.02 : pavementWetness * 0.12;
      }

      // Update visible daytime Sun & starfield sky layers
      if (this.sunGroup && this.sunCoreSprite && this.sunCoronaSprite) {
        const elevT = clamp((solar.apparentAltDeg + 1.2) / 2.6, 0, 1);
        const elevSmooth = elevT * elevT * (3 - 2 * elevT);
        let coreWeather = 1.0;
        let coronaWeather = 1.0;
        if (settings.weather === 'foggy') {
          coreWeather = 0.28;
          coronaWeather = 0.42;
        } else if (settings.weather === 'snowing') {
          coreWeather = 0.22;
          coronaWeather = 0.34;
        } else if (settings.weather === 'rainy') {
          coreWeather = 0.12;
          coronaWeather = 0.18;
        } else if (settings.weather === 'stormy') {
          coreWeather = 0.0;
          coronaWeather = 0.0;
        }

        const lowSun = clamp(1 - solar.apparentAltDeg / 22, 0, 1);
        const coreMat = this.sunCoreSprite.material as THREE.SpriteMaterial;
        const coronaMat = this.sunCoronaSprite.material as THREE.SpriteMaterial;

        coreMat.color.setHex(0xfffdf2).lerp(_colorA.setHex(0xffa95e), lowSun * 0.85);
        coronaMat.color.setHex(0xffdf99).lerp(_colorA.setHex(0xff6e24), lowSun * 0.9);
        if (settings.weather !== 'clear') {
          coreMat.color.lerp(_colorA.setHex(0xe2e8f0), 0.55);
          coronaMat.color.lerp(_colorA.setHex(0xcbd5e1), 0.6);
        }

        this.sunCoreSprite.scale.setScalar(46 + lowSun * 6);
        this.sunCoronaSprite.scale.setScalar(165 + lowSun * 65);
        coreMat.opacity = elevSmooth * coreWeather;
        coronaMat.opacity = elevSmooth * coronaWeather * (0.72 + lowSun * 0.24);

        this.sunSkyActive = elevSmooth * (coreWeather + coronaWeather) > 0.01;
        this.sunGroup.visible = this.sunSkyActive;
        this.updateSunSkyPosition();
      }

      if (this.starField) {
        const eveningStars = clamp((timeOfDay - 18.9) / 1.1, 0, 1);
        const dawnStars = clamp((6.35 - timeOfDay) / 0.35, 0, 1);
        const starFade = Math.max(eveningStars, dawnStars);
        this.starField.visible = settings.weather === 'clear' && starFade > 0.01;
        (this.starField.material as THREE.PointsMaterial).opacity = 0.72 * starFade;
      }
      const isRaining = settings.weather === 'rainy' || settings.weather === 'stormy';
      if (this.rainLines) {
        this.rainLines.visible = isRaining;
        const rainMat = this.rainLines.material as THREE.LineBasicMaterial;
        rainMat.opacity = settings.weather === 'stormy' ? 0.56 : 0.38;
        if (this.rainLines.visible) {
          this.updateRainSystem(0, settings.weather === 'stormy');
        }
      }
      if (this.rainRipples) {
        this.rainRipples.visible = isRaining;
      }
      if (this.fogWispsGroup) {
        this.fogWispsGroup.visible =
          settings.weather === 'foggy' || settings.weather === 'stormy';
        const wispScale = settings.weather === 'stormy' ? 0.55 : 1.0;
        for (const w of this.fogWispData) {
          const mat = w.sprite.material as THREE.SpriteMaterial;
          mat.color.copy(fogCol).lerp(new THREE.Color(0x9cb2d4), 0.35);
          mat.opacity = w.baseOpacity * wispScale;
        }
      }
      if (this.snowPoints) {
        this.snowPoints.visible = settings.weather === 'snowing';
        if (this.snowPoints.visible) {
          this.updateSnowSystem(0);
        }
      }
    }

    this.currentLuxThreshold = settings.luxThreshold;
    const thresholdChanged = settings.luxThreshold !== this.prevLuxThreshold;

    this.gridHelper.visible = settings.showGrid;
    const heatmapActive = settings.showLuxHeatmap && settings.luxThreshold > 0;
    if (
      settings.showLuxHeatmap !== this.prevShowLuxHeatmap ||
      thresholdChanged ||
      (heatmapActive && fixtures !== this.prevFixturesProp)
    ) {
      updateLuxOverlayUniforms(
        this.luxOverlayState,
        fixtures,
        heatmapActive,
        settings.luxThreshold,
      );
    }
    this.prevShowLuxHeatmap = settings.showLuxHeatmap;
    this.prevLuxThreshold = settings.luxThreshold;

    // Rebuild corridor sidewalks & road driveway curb cuts when roads or parking lots change
    let roadLayoutChanged = false;
    if (targetsChanged) {
      const roadSig = targets
        .filter(
          (t) =>
            t.kind.startsWith('road-') ||
            t.kind === 'parking-lot' ||
            t.kind === 'building-gas-station' ||
            t.kind === 'bus-stop',
        )
        .map(
          (t) =>
            `${t.id}:${t.kind}:${t.position.x.toFixed(2)},${t.position.z.toFixed(2)},${t.rotationY.toFixed(3)},${t.width ?? 0},${t.length ?? 0},${t.lanesPerDirection ?? 1},${t.junctionAngle ?? 90},${t.hasBikeLane ? 1 : 0},${(t.hiddenSidewalks ?? []).join(',')},${(t.hiddenCrosswalks ?? []).join(',')}`,
        )
        .join('|');
      if (roadSig !== this.lastRoadSignature) {
        this.lastRoadSignature = roadSig;
        roadLayoutChanged = true;
        this.rebuildSidewalks(targets);
      }

      const doorLayoutSig = targets
        .filter(
          (t) =>
            t.kind.startsWith('road-') ||
            t.kind === 'parking-lot' ||
            t.kind === 'path-sidewalk' ||
            t.kind === 'path-raised-sidewalk' ||
            t.kind === 'tree' ||
            t.kind === 'traffic-light' ||
            isBuildingKind(t.kind),
        )
        .map(
          (t) =>
            `${t.id}:${t.kind}:${t.position.x.toFixed(2)},${t.position.z.toFixed(2)},${t.rotationY.toFixed(3)},${t.width ?? 0},${t.length ?? 0},${t.lanesPerDirection ?? 1},${t.junctionAngle ?? 90},${t.hasBikeLane ? 1 : 0},${(t.hiddenSidewalks ?? []).join(',')},${(t.hiddenCrosswalks ?? []).join(',')}`,
        )
        .join('|');
      if (roadLayoutChanged || doorLayoutSig !== this.lastDoorLayoutSignature) {
        this.lastDoorLayoutSignature = doorLayoutSig;
        this.rebuildDoorConnectors(targets);
      }
    }
    for (const mesh of this.sidewalkMeshes) {
      const isSelected = mesh.userData.selectSidewalkKey === selectedSidewalkKey;
      const wantMat = isSelected ? this.selectedSidewalkMat : this.sidewalkPickerMat;
      if (mesh.material !== wantMat) {
        mesh.material = wantMat;
      }
      mesh.position.y = isSelected ? 0.002 : 0;
    }

    // 2. Sync Light Fixtures (only when fixtures, selected fixture, or beam toggle changed)
    if (fixturesChanged) {
      const activeIds = new Set(fixtures.map((f) => f.id));
      for (const [id, entry] of this.lightEntries.entries()) {
        if (!activeIds.has(id)) {
          this.scene.remove(entry.spotLight);
          this.scene.remove(entry.spotTarget);
          this.scene.remove(entry.pointLight);
          this.scene.remove(entry.poleRefs.root);
          entry.spotLight.map = null;
          entry.goboTex?.dispose();
          entry.poleRefs.shieldTex.dispose();
          entry.spotLight.dispose();
          entry.pointLight.dispose();
          this.lightEntries.delete(id);
          this.pickablesDirty = true;
        }
      }

      let enabledShadowCount = 0;
      let enabledPointShadowCount = 0;
      let activeGoboCount = 0;
      const maxShadowLights = this.isMobile ? 1 : 2;
      const maxGoboLights = this.isMobile ? 2 : 4;
      const orderedFixtures = [...fixtures].sort((a, b) =>
        a.id === selectedFixtureId ? -1 : b.id === selectedFixtureId ? 1 : 0,
      );
      orderedFixtures.forEach((f) => {
        let entry = this.lightEntries.get(f.id);
        if (!entry) {
          const spotLight = new THREE.SpotLight(0xffffff, 0, 55, Math.PI / 4, 0.32, 2);
          spotLight.shadow.mapSize.set(512, 512);
          spotLight.shadow.camera.near = 0.35;
          spotLight.shadow.camera.far = 42;
          spotLight.shadow.bias = -0.0005;
          spotLight.shadow.normalBias = 0.02;

          const spotTarget = new THREE.Object3D();
          spotLight.target = spotTarget;

          const pointLight = new THREE.PointLight(0xffffff, 0, 48, 2);
          pointLight.shadow.mapSize.set(256, 256);
          pointLight.shadow.camera.near = 0.08;
          pointLight.shadow.camera.far = 36;
          pointLight.shadow.bias = -0.004;

          const poleRefs = createStreetPoleRig(f.id);
          attachLuxOverlayToObject(poleRefs.root, this.luxOverlayState);

          this.scene.add(spotLight, spotTarget, pointLight, poleRefs.root);
          entry = {
            spotLight,
            spotTarget,
            pointLight,
            poleRefs,
            goboTex: null,
            goboSignature: '',
          };
          this.lightEntries.set(f.id, entry);
          this.pickablesDirty = true;
        }

        const colorHex = getFixtureHex(f);
        const aim = getAimDirection(f.tiltAngle, f.yawAngle);
        const shieldMask = (f.shieldSectors ?? 0) & ((1 << SHIELD_SECTORS) - 1);
        const hasCustomAngles = hasCustomSectorAngles(f.sectorAngles);
        const sectorAnglesSig = hasCustomAngles ? getSectorAnglesSignature(f.sectorAngles) : '';
        const maxEffectiveAngle = hasCustomAngles ? getMaxEffectiveAngle(f) : f.angleRange;

        entry.poleRefs.root.position.set(f.position.x, 0, f.position.z);
        updateStreetPoleRig(
          entry.poleRefs,
          f.height,
          f.tiltAngle,
          f.yawAngle,
          f.angleRange,
          f.lumens,
          colorHex,
          f.enabled,
          f.id === selectedFixtureId,
          settings.showBeamEnvelope,
          f.position.x,
          f.position.z,
          shieldMask,
          hasCustomAngles ? f.sectorAngles : undefined,
          sectorAnglesSig,
          f.poleYawAngle ?? f.yawAngle,
        );
        const weatherBeamBoost =
          this.currentWeather === 'foggy'
            ? 1.42
            : this.currentWeather === 'stormy'
              ? 1.34
              : this.currentWeather === 'snowing'
                ? 1.28
                : this.currentWeather === 'rainy'
                  ? 1.24
                  : 1.0;
        if (weatherBeamBoost !== 1.0) {
          entry.poleRefs.beamMaterial.uniforms.uIntensity.value *= weatherBeamBoost;
        }

        // Position real Three.js lights at optical center
        entry.spotLight.position.set(f.position.x, f.height, f.position.z);
        entry.spotTarget.position.set(
          f.position.x + aim.x * 10,
          f.height + aim.y * 10,
          f.position.z + aim.z * 10,
        );
        entry.spotLight.updateMatrixWorld();
        entry.spotTarget.updateMatrixWorld();
        entry.pointLight.position.set(f.position.x, f.height, f.position.z);

        entry.spotLight.color.set(colorHex);
        entry.pointLight.color.set(colorHex);

        // Physical Three.js intensity scaling calibrated to lumens & beam spread
        const halfRad = getEffectiveHalfAngleRad(f.angleRange);
        const maxHalfRad = getEffectiveHalfAngleRad(maxEffectiveAngle);
        const solidAngle = Math.max(2 * Math.PI * (1 - Math.cos(halfRad)), 0.008);
        const baseIntensity = f.enabled ? (f.lumens / solidAngle) * 0.042 : 0;
        const canShadow = !this.isSoftwareGl && f.enabled && enabledShadowCount < maxShadowLights;
        if (canShadow) enabledShadowCount++;

        let openSectorCount = 0;
        let wideExcessSum = 0;
        for (let s = 0; s < SHIELD_SECTORS; s++) {
          if (((shieldMask >> s) & 1) !== 0) continue;
          openSectorCount++;
          const secAngle = hasCustomAngles
            ? (f.sectorAngles?.[s] ?? f.angleRange)
            : f.angleRange;
          if (secAngle > 76) {
            wideExcessSum += clamp((secAngle - 76) / 104, 0, 1);
          }
        }
        const openRatio = openSectorCount / SHIELD_SECTORS;
        const wideOpenRatio = wideExcessSum / SHIELD_SECTORS;

        entry.spotLight.penumbra = hasCustomAngles ? 0.0 : 0.32;
        const maxSafeSpotRad = degToRad(76);
        const pointBase = f.enabled ? (f.lumens / (4 * Math.PI)) * 0.065 : 0;

        if (f.angleRange <= 78) {
          entry.spotLight.angle = Math.min(maxHalfRad, maxSafeSpotRad);
          entry.spotLight.intensity = baseIntensity;
          entry.spotLight.castShadow = canShadow;
          entry.pointLight.intensity = wideOpenRatio > 0.01 ? pointBase * wideOpenRatio * 0.72 : 0;
          entry.pointLight.castShadow = false;
        } else {
          const blend = clamp((f.angleRange - 78) / 102, 0, 1);

          entry.spotLight.angle = maxSafeSpotRad;
          entry.spotLight.intensity = baseIntensity * (1 - blend);
          entry.pointLight.intensity = pointBase * openRatio * (0.25 + 0.75 * blend);

          entry.spotLight.castShadow = canShadow && blend < 0.35;
          const allowPointShadow =
            !this.isMobile &&
            canShadow &&
            blend >= 0.35 &&
            openRatio > 0.05 &&
            enabledPointShadowCount < 1;
          entry.pointLight.castShadow = allowPointShadow;
          if (allowPointShadow) enabledPointShadowCount++;
        }

        const spotDesiredVisible = f.enabled && entry.spotLight.intensity > 0.001;
        const pointDesiredVisible = f.enabled && entry.pointLight.intensity > 0.001;
        entry.spotLight.userData.simDesiredVisible = spotDesiredVisible;
        entry.pointLight.userData.simDesiredVisible = pointDesiredVisible;
        entry.spotLight.visible = !entry.poleRefs.root.userData.simCulled && spotDesiredVisible;
        entry.pointLight.visible = !entry.poleRefs.root.userData.simCulled && pointDesiredVisible;

        if (
          (shieldMask === 0 && !hasCustomAngles) ||
          !f.enabled ||
          entry.spotLight.intensity <= 0.001 ||
          activeGoboCount >= maxGoboLights
        ) {
          if (entry.spotLight.map !== null) {
            entry.spotLight.map = null;
          }
        } else {
          activeGoboCount++;
          const goboSig = `${shieldMask}:${f.angleRange}:${sectorAnglesSig}:${f.tiltAngle}:${f.yawAngle}:${Math.round(entry.spotLight.angle * 1000)}`;
          if (entry.goboSignature !== goboSig || !entry.goboTex) {
            entry.goboSignature = goboSig;
            entry.spotLight.shadow.updateMatrices(entry.spotLight);
            entry.goboTex = this.buildSpotShieldGoboTexture(
              entry.goboTex,
              entry.spotLight.shadow.camera as THREE.PerspectiveCamera,
              f,
              shieldMask,
              hasCustomAngles,
            );
          }
          entry.spotLight.map = entry.goboTex;
        }
      });

      this.prevFixturesProp = fixtures;
      this.prevSelectedFixtureId = selectedFixtureId;
      this.prevShowBeamEnvelope = settings.showBeamEnvelope;
    }

    // 3. Sync Movable & Animated Street Targets (only rebuild when targets change)
    if (targetsChanged) {
      const targetIds = new Set(targets.map((t) => t.id));
      for (const [id, group] of this.targetGroups.entries()) {
        if (!targetIds.has(id)) {
          this.disposeGhostGroup(group);
          this.targetGroups.delete(id);
          this.animatedActors.delete(id);
          this.pickablesDirty = true;
        }
      }
      for (const id of this.animatedActors.keys()) {
        if (!targetIds.has(id)) {
          this.animatedActors.delete(id);
        }
      }
      for (const id of this.vehicleDoorStates.keys()) {
        if (!targetIds.has(id)) {
          this.vehicleDoorStates.delete(id);
        }
      }
      if (targets.length === 0) {
        for (const ped of this.spawnedLotPedestrians) {
          this.disposeGhostGroup(ped.group);
        }
        this.spawnedLotPedestrians = [];
        for (const riders of this.busStopWaitingRiders.values()) {
          for (const rider of riders) {
            this.disposeGhostGroup(rider.group);
          }
        }
        this.busStopWaitingRiders.clear();
        this.busStopRefillTimers.clear();
        this.parkedCarTimers.clear();
      } else if (this.walkGraph.nodes.length === 0 && !targets.some((t) => t.kind === 'parking-lot')) {
        for (let i = this.spawnedLotPedestrians.length - 1; i >= 0; i--) {
          const ped = this.spawnedLotPedestrians[i];
          if (!targetIds.has(ped.ownerVehicleId)) {
            this.disposeGhostGroup(ped.group);
            this.spawnedLotPedestrians.splice(i, 1);
          }
        }
      }

      const maxAniso = this.getMaxAnisotropy();
      const nextVehicles: StreetTarget[] = [];
      const nextPedestrians: StreetTarget[] = [];

      for (const t of targets) {
        if (isVehicleKind(t.kind)) nextVehicles.push(t);
        else if (t.kind === 'pedestrian') nextPedestrians.push(t);

        let group = this.targetGroups.get(t.id);
        const colorKey = t.color ?? '';
        const lenKey = isRoadOrPathKind(t.kind) ? (t.length ?? 0) : 0;
        const juncKey = t.junctionType ?? '';
        const juncAngleKey = isAngledJunctionKind(t.kind)
          ? normalizeJunctionAngle(t.junctionAngle)
          : t.kind === 'road-turn-90'
            ? normalizeTurnAngle(t.junctionAngle)
            : DEFAULT_JUNCTION_ANGLE;
        const lanesKey = isMultiLaneRoadKind(t.kind)
          ? normalizeRoadLanesPerDirection(t.lanesPerDirection)
          : 1;
        const bikeLaneKey = isMultiLaneRoadKind(t.kind) && Boolean(t.hasBikeLane);
        if (
          group &&
          (group.userData.targetKind !== t.kind ||
            group.userData.targetColor !== colorKey ||
            group.userData.targetLength !== lenKey ||
            group.userData.targetJunctionType !== juncKey ||
            group.userData.targetJunctionAngle !== juncAngleKey ||
            group.userData.targetLanes !== lanesKey ||
            group.userData.targetBikeLane !== bikeLaneKey)
        ) {
          this.disposeGhostGroup(group);
          this.targetGroups.delete(t.id);
          this.animatedActors.delete(t.id);
          group = undefined;
          this.pickablesDirty = true;
        }

        if (!group) {
          group = createStreetTargetGroup(
            t.id,
            t.kind,
            this.contactShadowTex,
            maxAniso,
            t.color,
            t.length,
            t.lanesPerDirection,
            t.junctionType,
            t.hasBikeLane,
            juncAngleKey,
          );
          group.userData.targetKind = t.kind;
          group.userData.targetColor = colorKey;
          group.userData.targetLength = lenKey;
          group.userData.targetJunctionType = juncKey;
          group.userData.targetJunctionAngle = juncAngleKey;
          group.userData.targetLanes = lanesKey;
          group.userData.targetBikeLane = bikeLaneKey;
          attachLuxOverlayToObject(group, this.luxOverlayState);
          this.scene.add(group);
          this.targetGroups.set(t.id, group);
          this.pickablesDirty = true;
        }

        let liveX = t.position.x;
        let liveZ = t.position.z;
        let liveRotY = t.rotationY;
        let syncedActor: AnimatedActorState | undefined;

        if (t.motion) {
          let actor = this.animatedActors.get(t.id);
          if (
            !actor ||
            actor.motion !== t.motion ||
            actor.kind !== t.kind ||
            actor.routeId !== t.routeId
          ) {
            const driverAggression = 0.88 + Math.random() * 0.24;
            const driverCaution = 0.86 + Math.random() * 0.36;
            const baseSpeed =
              t.motion === 'drive'
                ? getActorBaseSpeed(t.kind, t.rotationY) * driverAggression * (0.9 + Math.random() * 0.2)
                : getActorBaseSpeed(t.kind, t.rotationY) * (0.76 + Math.random() * 0.48);
            actor = {
              motion: t.motion,
              kind: t.kind,
              routeId: t.routeId,
              x: t.position.x,
              z: t.position.z,
              rotationY: t.rotationY,
              phase: t.motion === 'walk' ? Math.random() * Math.PI * 2 : 0,
              strideBlend: 1,
              waypointIdx: 0,
              halfLen: getActorHalfLength(t.kind),
              speed: baseSpeed,
              currentSpeed: baseSpeed,
              isYielding: false,
              lastPropPos: { x: t.position.x, z: t.position.z },
              lastPropRotY: t.rotationY,
              roundaboutSteps: 0,
              roundaboutTargetSteps: 1 + Math.floor(Math.random() * 8),
              speedDriftTimer: 2.5 + Math.random() * 5.0,
              driverAggression,
              driverCaution,
              speedNoisePhase: Math.random() * Math.PI * 2,
              speedNoiseFreq: 0.34 + Math.random() * 0.32,
              driveReactionTimer: 0,
              driveWasStopped: false,
              isBraking: false,
              offGraphTurnRate: (Math.random() - 0.5) * 0.45,
              offGraphTimer: 1.5 + Math.random() * 3.0,
              walkPauseTimer: t.motion === 'walk' && Math.random() < 0.25 ? Math.random() * 1.4 : 0,
              walkReactionTimer: 0,
              walkWasYielding: false,
              walkIdleTime: Math.random() * 12,
              walkSeed: Math.random() * Math.PI * 2,
              walkLookYaw: 0,
              walkLookPitch: 0,
              crossingWaypoints: t.crossingPath
                ? t.crossingPath.map((wp) => ({ ...wp }))
                : undefined,
              crossingStepIdx: 0,
              crossingCurbPaused: false,
              lastCrossingPathRef: t.crossingPath,
              buildingVisitTimer:
                t.motion === 'walk' ? 300 + Math.random() * 120 : undefined,
              parkingTripTimer:
                t.motion === 'drive' && (t.kind === 'sedan' || t.kind === 'van')
                  ? 420 + Math.random() * 180
                  : undefined,
              gasTripTimer:
                t.motion === 'drive' && (t.kind === 'sedan' || t.kind === 'van')
                  ? this.sampleInitialGasTripTimer()
                  : undefined,
            };
            if (actor.motion === 'drive') {
              const initialLot = this.findParkingLotAtPoint(actor.x, actor.z);
              if (initialLot) {
                actor.parkingPhase = 'parked';
                actor.parkingLotId = initialLot.id;
                actor.parkingStallYaw = actor.rotationY;
                actor.parkingLotPose = {
                  x: initialLot.position.x,
                  z: initialLot.position.z,
                  rotationY: initialLot.rotationY,
                };
                actor.parkingDwellTimer = 999999;
                actor.currentSpeed = 0;
              } else {
                this.assignInitialGraphRoute(actor);
              }
            } else if (actor.motion === 'walk') {
              this.initPedestrianWalk(actor);
            }
            this.animatedActors.set(t.id, actor);
          } else {
            if (
              Math.abs(t.position.x - actor.lastPropPos.x) > 1e-4 ||
              Math.abs(t.position.z - actor.lastPropPos.z) > 1e-4
            ) {
              actor.x = t.position.x;
              actor.z = t.position.z;
              actor.lastPropPos.x = t.position.x;
              actor.lastPropPos.z = t.position.z;
              actor.routeId = t.routeId;
              actor.crossingWaypoints = t.crossingPath
                ? t.crossingPath.map((wp) => ({ ...wp }))
                : undefined;
              actor.crossingStepIdx = 0;
              actor.crossingCurbPaused = false;
              actor.lastCrossingPathRef = t.crossingPath;
              if (actor.motion === 'walk') {
                this.clearActorBuildingVisit(actor);
                group.visible = true;
                this.initPedestrianWalk(actor);
              } else {
                this.clearActorParkingState(actor);
                this.clearActorGasState(actor);
                const movedLot = this.findParkingLotAtPoint(actor.x, actor.z);
                if (movedLot) {
                  actor.parkingPhase = 'parked';
                  actor.parkingLotId = movedLot.id;
                  actor.parkingStallYaw = actor.rotationY;
                  actor.parkingLotPose = {
                    x: movedLot.position.x,
                    z: movedLot.position.z,
                    rotationY: movedLot.rotationY,
                  };
                  actor.parkingDwellTimer = 999999;
                  actor.currentSpeed = 0;
                } else {
                  if (actor.kind === 'sedan' || actor.kind === 'van') {
                    actor.parkingTripTimer = 420 + Math.random() * 180;
                    if (actor.gasTripTimer === undefined) {
                      actor.gasTripTimer = this.sampleInitialGasTripTimer();
                    }
                  }
                  actor.roundaboutSteps = 0;
                  actor.roundaboutTargetSteps = 1 + Math.floor(Math.random() * 8);
                  this.assignInitialGraphRoute(actor);
                }
              }
            } else if (
              t.routeId === 'Crossing' &&
              t.crossingPath &&
              t.crossingPath !== actor.lastCrossingPathRef
            ) {
              actor.crossingWaypoints = t.crossingPath.map((wp) => ({ ...wp }));
              actor.crossingStepIdx = 0;
              actor.crossingCurbPaused = false;
              actor.lastCrossingPathRef = t.crossingPath;
              if (actor.motion === 'walk') {
                this.initPedestrianWalk(actor);
              }
            }
            if (Math.abs(t.rotationY - actor.lastPropRotY) > 1e-4) {
              actor.rotationY = t.rotationY;
              actor.lastPropRotY = t.rotationY;
              if (actor.motion === 'drive') {
                if (
                  actor.parkingPhase === 'parked' ||
                  this.findParkingLotAtPoint(actor.x, actor.z) !== null
                ) {
                  actor.parkingStallYaw = t.rotationY;
                  actor.currentSpeed = 0;
                } else {
                  this.clearActorParkingState(actor);
                  this.clearActorGasState(actor);
                  actor.speed =
                    getActorBaseSpeed(actor.kind, actor.rotationY) * (0.82 + Math.random() * 0.36);
                  actor.roundaboutSteps = 0;
                  actor.roundaboutTargetSteps = 1 + Math.floor(Math.random() * 8);
                  this.assignInitialGraphRoute(actor);
                }
              }
            }
          }
          liveX = actor.x;
          liveZ = actor.z;
          liveRotY = actor.rotationY;
          syncedActor = actor;
        } else if (this.animatedActors.delete(t.id)) {
          const pedRefs = group.userData.pedestrianRefs as PedestrianRigRefs | undefined;
          if (pedRefs) {
            pedRefs.legL.rotation.x = 0;
            pedRefs.legR.rotation.x = 0;
            pedRefs.kneeL.rotation.x = 0;
            pedRefs.kneeR.rotation.x = 0;
            pedRefs.armL.rotation.x = 0;
            pedRefs.armR.rotation.x = 0;
            pedRefs.elbowL.rotation.x = -0.16;
            pedRefs.elbowR.rotation.x = -0.16;
            pedRefs.upperBody.position.y = 0;
            pedRefs.upperBody.rotation.set(0, 0, 0);
            pedRefs.head.rotation.set(0, 0, 0);
          }
          const tailMat = group.userData.tailMat as THREE.MeshStandardMaterial | undefined;
          if (tailMat) {
            tailMat.emissiveIntensity = 0.52;
          }
          const bikeRiderRefs = group.userData.bikeRiderRefs as BikeRiderRefs | undefined;
          if (bikeRiderRefs) {
            bikeRiderRefs.upperBody.rotation.x = 0;
            bikeRiderRefs.head.rotation.y = 0;
          }
          const motoRiderRefs = group.userData.motoRiderRefs as MotoRiderRefs | undefined;
          if (motoRiderRefs) {
            motoRiderRefs.head.rotation.y = 0;
          }
        }

        const groundY = this.getGroundPlacementHeight(liveX, liveZ, t.kind);
        group.position.set(liveX, groundY, liveZ);
        group.rotation.y = liveRotY;
        group.userData.simDesiredHidden = Boolean(t.hidden);
        group.userData.simRadius =
          t.kind === 'road-2lane' ||
          t.kind === 'road-crosswalk' ||
          t.kind === 'path-sidewalk' ||
          t.kind === 'path-raised-sidewalk' ||
          t.kind === 'path-bike' ||
          t.kind === 'path-gravel'
            ? Math.max(4, (t.length ?? 8) * 0.5 + 2)
            : t.kind === 'road-intersection'
              ? Math.max(6.5, getJunctionGeometryMetrics(t.junctionAngle, 4.5).armDist + 2)
              : t.kind === 'road-turn-90'
                ? Math.max(6.4, getAdaptiveTurnMetrics(t.junctionAngle).trimDist + 7.5)
              : t.kind === 'parking-lot'
                ? 6.5
              : t.width !== undefined || t.length !== undefined
                ? Math.max(4, Math.hypot(t.width ?? 8, t.length ?? 8) * 0.5)
                : t.kind === 'bus'
                  ? 5.5
                  : t.kind === 'truck'
                    ? 4.5
                    : 2.0;
        if (t.hidden) {
          group.visible = false;
        } else if (group.userData.simCulled) {
          group.visible = false;
        } else if (syncedActor && syncedActor.motion === 'walk') {
          group.visible = syncedActor.buildingVisitPhase !== 'inside';
        } else {
          group.visible = true;
        }

        const defaultDims = BUILDING_DEFAULT_DIMENSIONS[t.kind];
        const defaultH = BUILDING_DEFAULT_HEIGHTS[t.kind];
        const wScale =
          defaultDims && t.width !== undefined
            ? clamp(t.width / defaultDims.width, 0.45, 2.8)
            : 1;
        const lScale =
          defaultDims && t.length !== undefined
            ? clamp(t.length / defaultDims.length, 0.45, 2.8)
            : 1;
        const hScale =
          defaultH !== undefined
            ? clamp((t.height ?? defaultH) / defaultH, 0.35, 3.0)
            : 1;

        if (defaultH) {
          const bodyGroup =
            (group.userData.buildingBody as THREE.Group | undefined) ??
            group.getObjectByName('buildingBody');
          if (bodyGroup) {
            bodyGroup.scale.set(wScale, hScale, lScale);
            if (t.kind === 'building-gas-station') {
              const hiddenSides = this.hiddenGasStationSideCurbs.get(t.id);
              const hasExtSidewalk = this.gasStationSidewalkIds.has(t.id);
              for (const child of bodyGroup.children) {
                const sideIdx = child.userData.gasStationSide as number | undefined;
                if (sideIdx !== undefined) {
                  child.visible = !(hiddenSides?.has(sideIdx) ?? false);
                } else if (child.userData.isGasSidewalkFallback) {
                  child.visible = !hasExtSidewalk;
                }
              }
            }
          }
          const clockAssembly = group.userData.clockAssembly as THREE.Group | undefined;
          if (clockAssembly) {
            const uniformClockScale = Math.min(wScale, hScale);
            clockAssembly.scale.set(
              uniformClockScale / Math.max(wScale, 1e-4),
              uniformClockScale / Math.max(hScale, 1e-4),
              1,
            );
          }
          const contactPlane = group.userData.contactPlane as THREE.Mesh | undefined;
          if (contactPlane) {
            contactPlane.scale.set(wScale, lScale, 1);
          }
        }

        const ring =
          (group.userData.selectionRing as THREE.Mesh | undefined) ??
          (group.getObjectByName('selectionRing') as THREE.Mesh | undefined);
        if (ring) {
          ring.visible = t.id === selectedTargetId;
          if (defaultH) {
            ring.scale.set(wScale, lScale, 1);
          }
        }

        if (t.kind === 'road-roundabout') {
          const armMask =
            this.modularRoadEntries.find((e) => e.target.id === t.id)?.armMask ?? 15;
          const armGroups = group.userData.roundaboutArmGroups as Record<string, THREE.Group> | undefined;
          const capCurbs = group.userData.roundaboutCapCurbs as Record<string, THREE.Mesh> | undefined;
          for (const [bit, dir] of [
            [1, 'E'],
            [2, 'N'],
            [4, 'W'],
            [8, 'S'],
          ] as const) {
            const open = (armMask & bit) !== 0;
            const armGrp = armGroups ? armGroups[dir] : group.getObjectByName(`armGroup_${dir}`);
            if (armGrp) armGrp.visible = open;
            const capMesh = capCurbs ? capCurbs[dir] : group.getObjectByName(`capCurb_${dir}`);
            if (capMesh) capMesh.visible = !open;
          }
        } else if (t.kind === 'road-intersection') {
          const roadEntry = this.modularRoadEntries.find((e) => e.target.id === t.id);
          const armMask = roadEntry?.armMask ?? 0;
          const legYaws = roadEntry?.intersectionLegYaws;
          const hiddenCrosswalks = new Set(t.hiddenCrosswalks ?? []);
          const stubGroups = group.userData.intersectionStubGroups as
            | Record<string, THREE.Object3D>
            | undefined;
          const cwGroups = group.userData.intersectionCrosswalkGroups as
            | Record<string, THREE.Object3D>
            | undefined;
          for (const [bit, dir] of [
            [1, 'E'],
            [2, 'W'],
            [4, 'S'],
            [8, 'N'],
          ] as const) {
            const open = (armMask & bit) !== 0;
            const legYaw = legYaws?.[dir];
            const stubGrp = stubGroups ? stubGroups[dir] : group.getObjectByName(`stubGroup_${dir}`);
            if (stubGrp) {
              stubGrp.visible = open;
              if (open && legYaw !== undefined) stubGrp.rotation.y = legYaw;
            }
            const cwGrp = cwGroups ? cwGroups[dir] : group.getObjectByName(`cwGroup_${dir}`);
            if (cwGrp) {
              cwGrp.visible = open && !hiddenCrosswalks.has(dir);
              if (open && legYaw !== undefined) cwGrp.rotation.y = legYaw;
            }
          }
          const cornerCurbs = group.userData.intersectionCornerCurbs as
            | Record<string, THREE.Object3D>
            | undefined;
          for (const [adjMask, key] of [
            [2 | 8, 'nw'],
            [1 | 8, 'ne'],
            [2 | 4, 'sw'],
            [1 | 4, 'se'],
          ] as const) {
            const cap = cornerCurbs
              ? cornerCurbs[key]
              : group.getObjectByName(`cornerCurb_${key}`);
            if (cap) cap.visible = (armMask & adjMask) === adjMask;
          }
        }
      }

      this.vehicleTargets = nextVehicles;
      this.pedestrianTargets = nextPedestrians;
      this.prevTargetsProp = targets;
      this.prevSelectedTargetId = selectedTargetId;

      for (const actor of this.animatedActors.values()) {
        if (actor.parkingLotId) {
          const lot = targets.find(
            (item) => item.id === actor.parkingLotId && item.kind === 'parking-lot',
          );
          const poseChanged =
            lot &&
            actor.parkingLotPose &&
            (Math.hypot(
              lot.position.x - actor.parkingLotPose.x,
              lot.position.z - actor.parkingLotPose.z,
            ) > 0.05 ||
              Math.abs(lot.rotationY - actor.parkingLotPose.rotationY) > 0.02);
          if (!lot || poseChanged) {
            this.clearActorParkingState(actor);
            if (actor.motion === 'drive') {
              this.assignInitialGraphRoute(actor);
            }
          }
        }
        if (actor.gasStationId) {
          const station = targets.find(
            (item) => item.id === actor.gasStationId && item.kind === 'building-gas-station',
          );
          const sw = station?.width ?? 11.4;
          const sl = station?.length ?? 7.8;
          const poseChanged =
            station &&
            actor.gasStationPose &&
            (Math.hypot(
              station.position.x - actor.gasStationPose.x,
              station.position.z - actor.gasStationPose.z,
            ) > 0.05 ||
              Math.abs(station.rotationY - actor.gasStationPose.rotationY) > 0.02 ||
              Math.abs(sw - actor.gasStationPose.width) > 0.05 ||
              Math.abs(sl - actor.gasStationPose.length) > 0.05);
          if (!station || poseChanged) {
            this.clearActorGasState(actor);
            if (actor.motion === 'drive') {
              this.assignInitialGraphRoute(actor);
            }
          }
        }
      }

      if (roadLayoutChanged) {
        this.updateRoadDrivewayCurbs(targets);
      }

      this.rebuildTrafficControllers(targets);
      this.updateTrafficLightVisuals();
    } else if (selectedTargetId !== this.prevSelectedTargetId) {
      if (this.prevSelectedTargetId) {
        const prevGrp = this.targetGroups.get(this.prevSelectedTargetId);
        const prevRing = prevGrp?.userData.selectionRing as THREE.Mesh | undefined;
        if (prevRing) prevRing.visible = false;
      }
      if (selectedTargetId) {
        const nextGrp = this.targetGroups.get(selectedTargetId);
        const nextRing = nextGrp?.userData.selectionRing as THREE.Mesh | undefined;
        if (nextRing) nextRing.visible = true;
      }
      this.prevSelectedTargetId = selectedTargetId;
    }

    if (this.pickablesDirty) {
      this.pickables = [];
      for (const entry of this.lightEntries.values()) {
        this.pickables.push(
          entry.poleRefs.mastGroup,
          entry.poleRefs.armMesh,
          entry.poleRefs.gimbalGroup,
          entry.poleRefs.shieldGroup,
        );
      }
      for (const group of this.targetGroups.values()) {
        this.pickables.push(group);
      }
      for (const mesh of this.sidewalkMeshes) {
        this.pickables.push(mesh);
      }
      this.pickablesDirty = false;
    }

    if (fixturesChanged || targetsChanged || thresholdChanged) {
      this.updateLightSensorReadouts(settings.luxThreshold);
    }

    if (fixturesChanged || thresholdChanged) {
      const pt = this.lastCursorProbePoint;
      if (pt) {
        const lux = computeIlluminanceAtPoint(pt, { x: 0, y: 1, z: 0 }, fixtures);
        this.emitStats(pt, lux);
      } else {
        this.emitStats(null, null);
      }
    }
    this.requestRender();
  }

  private updateLightSensorReadouts(luxThreshold: number): void {
    const up = { x: 0, y: 1, z: 0 };
    for (const t of this.currentTargets) {
      if (t.kind !== 'light-sensor' || t.hidden) continue;
      const group = this.targetGroups.get(t.id);
      const refs = group?.userData.lightSensorRefs as LightSensorRefs | undefined;
      if (!refs) continue;
      const lux = computeIlluminanceAtPoint(
        { x: t.position.x, y: LIGHT_SENSOR_HEAD_HEIGHT, z: t.position.z },
        up,
        this.currentFixtures,
      );
      updateLightSensorBadge(refs, lux, luxThreshold);
    }
  }

  private buildSpotShieldGoboTexture(
    existing: THREE.DataTexture | null,
    shadowCam: THREE.PerspectiveCamera,
    fixture: LightFixture,
    shieldMask: number,
    hasCustomAngles: boolean,
  ): THREE.DataTexture {
    const size = 256;
    let tex = existing;
    if (!tex || tex.image.width !== size) {
      tex?.dispose();
      const buf = new Uint8Array(size * size * 4);
      tex = new THREE.DataTexture(buf, size, size, THREE.RGBAFormat);
      tex.minFilter = THREE.LinearFilter;
      tex.magFilter = THREE.LinearFilter;
      tex.wrapS = THREE.ClampToEdgeWrapping;
      tex.wrapT = THREE.ClampToEdgeWrapping;
    }
    const data = tex.image.data as Uint8Array;
    const tanHalf = Math.tan(degToRad(clamp(shadowCam.fov * 0.5, 1, 78)));
    const camQuat = shadowCam.quaternion;

    let openCount = 0;
    if (shieldMask !== 0) {
      for (let s = 0; s < SHIELD_SECTORS; s++) {
        if (((shieldMask >> s) & 1) === 0) openCount++;
      }
    }
    const nadirOpen = shieldMask === 0 ? 1 : openCount / SHIELD_SECTORS;
    const nadirAngle = hasCustomAngles ? getNadirEffectiveAngle(fixture) : fixture.angleRange;
    const baseUnitCandela = hasCustomAngles ? computePeakCandela(1, fixture.angleRange) : 1;

    for (let y = 0; y < size; y++) {
      const ndcY = ((y + 0.5) / size) * 2 - 1;
      for (let x = 0; x < size; x++) {
        const ndcX = ((x + 0.5) / size) * 2 - 1;
        const lx = ndcX * tanHalf;
        const ly = ndcY * tanHalf;
        const cosTheta = 1 / Math.sqrt(1 + lx * lx + ly * ly);
        _vec3A.set(lx, ly, -1).applyQuaternion(camQuat);
        const horiz = Math.hypot(_vec3A.x, _vec3A.z);
        const azimDeg =
          horiz >= 0.015 ? (Math.atan2(_vec3A.x, -_vec3A.z) * 180) / Math.PI : 0;

        const shieldT =
          shieldMask === 0
            ? 1
            : horiz >= 0.015
              ? getShieldTransmittanceAtDeg(shieldMask, azimDeg)
              : nadirOpen;

        let t = shieldT;
        if (hasCustomAngles && t > 0) {
          const effAngle =
            horiz >= 0.015
              ? getEffectiveAngleAtDeg(fixture.angleRange, fixture.sectorAngles, azimDeg)
              : nadirAngle;
          const angular = computeAngularFactorFromDeg(cosTheta, effAngle);
          const candelaRatio =
            effAngle > fixture.angleRange
              ? Math.min(1, computePeakCandela(1, effAngle) / baseUnitCandela)
              : 1;
          t *= angular * candelaRatio;
        }

        const byte = Math.round(clamp(t, 0, 1) * 255);
        const idx = (y * size + x) * 4;
        data[idx] = byte;
        data[idx + 1] = byte;
        data[idx + 2] = byte;
        data[idx + 3] = 255;
      }
    }
    tex.needsUpdate = true;
    return tex;
  }

  private rebuildTrafficControllers(targets: StreetTarget[]): void {
    const controllerByKey = new Map<string, TrafficController>();
    const visuals: TrafficSignalVisualBinding[] = [];
    const intersections = targets.filter((t) => t.kind === 'road-intersection');

    for (const tl of targets) {
      if (tl.kind !== 'traffic-light') continue;
      let bestInt: StreetTarget | null = null;
      let bestDist = 11.5;
      for (const inter of intersections) {
        const d = Math.hypot(
          tl.position.x - inter.position.x,
          tl.position.z - inter.position.z,
        );
        if (d <= bestDist) {
          bestDist = d;
          bestInt = inter;
        }
      }

      const key = bestInt ? `int:${bestInt.id}` : `tl:${tl.id}`;
      let ctrl = controllerByKey.get(key);
      if (!ctrl) {
        const cx = bestInt ? bestInt.position.x : tl.position.x;
        const cz = bestInt ? bestInt.position.z : tl.position.z;
        const refRotY = bestInt ? bestInt.rotationY : tl.rotationY;
        const cos = Math.cos(refRotY);
        const sin = Math.sin(refRotY);
        const offset = ((cx * 0.14 + cz * 0.18) % 44 + 44) % 44;

        ctrl = {
          targetId: tl.id,
          cx,
          cz,
          axisZX: sin,
          axisZZ: cos,
          axisXX: cos,
          axisXZ: -sin,
          stopBarDist: bestInt ? 7.72 : 3.2,
          cycleOffset: offset,
        };
        controllerByKey.set(key, ctrl);
      }

      const tlZDirX = Math.sin(tl.rotationY);
      const tlZDirZ = Math.cos(tl.rotationY);
      const dotZ = Math.abs(tlZDirX * ctrl.axisZX + tlZDirZ * ctrl.axisZZ);
      const dotX = Math.abs(tlZDirX * ctrl.axisXX + tlZDirZ * ctrl.axisXZ);
      visuals.push({
        targetId: tl.id,
        controller: ctrl,
        axis: dotZ >= dotX ? 'axisZ' : 'axisX',
      });
    }

    this.trafficControllers = Array.from(controllerByKey.values());
    this.trafficSignalVisuals = visuals;
  }

  private getTrafficSignalAspects(ctrl: TrafficController): {
    axisX: SignalAspect;
    axisZ: SignalAspect;
    remX: number;
    remZ: number;
  } {
    const cycle = 44.0;
    const t = (((this.trafficSignalClock + ctrl.cycleOffset) % cycle) + cycle) % cycle;
    if (t < 16.0) {
      return {
        axisX: 'green',
        axisZ: 'red',
        remX: Math.max(1, Math.ceil(16.0 - t)),
        remZ: Math.max(1, Math.ceil(22.0 - t)),
      };
    }
    if (t < 19.0) {
      return {
        axisX: 'yellow',
        axisZ: 'red',
        remX: Math.max(1, Math.ceil(19.0 - t)),
        remZ: Math.max(1, Math.ceil(22.0 - t)),
      };
    }
    if (t < 22.0) {
      return {
        axisX: 'red',
        axisZ: 'red',
        remX: Math.max(1, Math.ceil(44.0 - t)),
        remZ: Math.max(1, Math.ceil(22.0 - t)),
      };
    }
    if (t < 38.0) {
      return {
        axisX: 'red',
        axisZ: 'green',
        remX: Math.max(1, Math.ceil(44.0 - t)),
        remZ: Math.max(1, Math.ceil(38.0 - t)),
      };
    }
    if (t < 41.0) {
      return {
        axisX: 'red',
        axisZ: 'yellow',
        remX: Math.max(1, Math.ceil(44.0 - t)),
        remZ: Math.max(1, Math.ceil(41.0 - t)),
      };
    }
    return {
      axisX: 'red',
      axisZ: 'red',
      remX: Math.max(1, Math.ceil(44.0 - t)),
      remZ: Math.max(1, Math.ceil(66.0 - t)),
    };
  }

  private updateTrafficLightVisuals(): void {
    for (const binding of this.trafficSignalVisuals) {
      const aspects = this.getTrafficSignalAspects(binding.controller);
      const aspect = binding.axis === 'axisZ' ? aspects.axisZ : aspects.axisX;
      const rem = binding.axis === 'axisZ' ? aspects.remZ : aspects.remX;
      const changedAspect = binding.lastAspect !== aspect;
      const changedCountdown = changedAspect || binding.lastCountdown !== rem;

      if (!changedAspect && !changedCountdown) continue;

      const group = this.targetGroups.get(binding.targetId);
      if (!group) continue;
      const mats = group.userData.trafficSignalMaterials as
        | TrafficSignalMaterials
        | undefined;
      if (!mats) continue;

      if (changedAspect) {
        binding.lastAspect = aspect;
        for (const m of mats.red) m.emissiveIntensity = aspect === 'red' ? 2.6 : 0.05;
        for (const m of mats.yellow) m.emissiveIntensity = aspect === 'yellow' ? 2.6 : 0.05;
        for (const m of mats.green) m.emissiveIntensity = aspect === 'green' ? 2.6 : 0.05;
      }

      if (changedCountdown) {
        binding.lastCountdown = rem;
        const tex = getTrafficCountdownTexture(aspect, rem);
        mats.countdown.map = tex;
        mats.countdown.emissiveMap = tex;
      }
    }
  }

  private emitStats(
    cursorWorld: { x: number; y: number; z: number } | null,
    cursorLux: number | null,
  ): void {
    const active =
      this.currentFixtures.find((f) => f.id === this.selectedFixtureId) ??
      this.currentFixtures[0];

    const photometricsKey =
      `${active?.id ?? ''}:${this.currentLuxThreshold.toFixed(1)}:` +
      this.currentFixtures
        .map(
          (f) =>
            `${f.id},${f.enabled ? 1 : 0},${f.position.x.toFixed(2)},${f.position.z.toFixed(2)},${f.height.toFixed(2)},${f.tiltAngle},${f.yawAngle},${f.angleRange},${f.lumens},${f.shieldSectors ?? 0},${getSectorAnglesSignature(f.sectorAngles)}`,
        )
        .join('|');

    if (photometricsKey !== this.lastPhotometricsKey) {
      this.lastPhotometricsKey = photometricsKey;
      this.cachedPhotometrics = computeScenePhotometrics(
        this.currentFixtures,
        active,
        this.currentLuxThreshold,
      );
    }

    const metrics = this.cachedPhotometrics;
    const statsKey = `${photometricsKey}|${
      cursorWorld ? `${cursorWorld.x.toFixed(1)},${cursorWorld.z.toFixed(1)}` : 'none'
    }|${cursorLux !== null ? cursorLux.toFixed(1) : 'null'}`;
    if (statsKey === this.lastEmittedStatsKey) return;
    this.lastEmittedStatsKey = statsKey;

    this.callbacks.onStatsUpdate({
      cursorWorld,
      cursorLux,
      peakGroundLux: metrics.peakGroundLux,
      footprintAreaSqM: metrics.footprintAreaSqM,
      centerThrowDistM: metrics.centerThrowDistM,
    });
  }

  private afterDraw(cb: () => void): void {
    const gl = this.renderer.getContext() as WebGL2RenderingContext;
    const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
    gl.flush();
    const poll = () => {
      if (this.disposed) return;
      const state = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
      if (state === gl.UNSIGNALED) {
        this.frameId = window.setTimeout(poll, 5);
      } else {
        if (sync) gl.deleteSync(sync);
        this.frameId = window.setTimeout(cb, 80);
      }
    };
    this.frameId = window.setTimeout(poll, 5);
  }

  private countSegmentBuildingHits(
    x1: number,
    z1: number,
    x2: number,
    z2: number,
    padding = 0.75,
    excludeTargetId?: string,
  ): number {
    let hits = 0;
    for (const t of this.currentTargets) {
      if (excludeTargetId && t.id === excludeTargetId) continue;
      if (t.motion || (isRoadOrPathKind(t.kind) && t.kind !== 'parking-lot') || t.kind === 'traffic-light') continue;
      const bDims =
        t.kind === 'parking-lot'
          ? { width: 24.6, length: 12.2 }
          : BUILDING_DEFAULT_DIMENSIONS[t.kind];
      if (!bDims) continue;
      const hw = (t.width ?? bDims.width) * 0.5 + padding;
      const hl = (t.length ?? bDims.length) * 0.5 + padding;
      const cosR = Math.cos(t.rotationY);
      const sinR = Math.sin(t.rotationY);
      const dx1 = x1 - t.position.x;
      const dz1 = z1 - t.position.z;
      const lx1 = dx1 * cosR - dz1 * sinR;
      const lz1 = dx1 * sinR + dz1 * cosR;
      const dx2 = x2 - t.position.x;
      const dz2 = z2 - t.position.z;
      const lx2 = dx2 * cosR - dz2 * sinR;
      const lz2 = dx2 * sinR + dz2 * cosR;

      let tMin = 0;
      let tMax = 1;
      const dlx = lx2 - lx1;
      const dlz = lz2 - lz1;
      if (Math.abs(dlx) < 1e-6) {
        if (lx1 < -hw || lx1 > hw) continue;
      } else {
        const inv = 1 / dlx;
        let t1 = (-hw - lx1) * inv;
        let t2 = (hw - lx1) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }
      if (Math.abs(dlz) < 1e-6) {
        if (lz1 < -hl || lz1 > hl) continue;
      } else {
        const inv = 1 / dlz;
        let t1 = (-hl - lz1) * inv;
        let t2 = (hl - lz1) * inv;
        if (t1 > t2) {
          const tmp = t1;
          t1 = t2;
          t2 = tmp;
        }
        tMin = Math.max(tMin, t1);
        tMax = Math.min(tMax, t2);
        if (tMin > tMax) continue;
      }
      hits++;
    }
    return hits;
  }

  private getOffRoadSteerDirection(
    actor: AnimatedActorState,
    goalX: number,
    goalZ: number,
  ): { dirX: number; dirZ: number } {
    const dx = goalX - actor.x;
    const dz = goalZ - actor.z;
    const dist = Math.hypot(dx, dz) || 1;
    let moveX = dx / dist;
    let moveZ = dz / dist;
    const myHalfW = getActorHalfWidth(actor.kind);
    const probeX = actor.x + moveX * Math.min(dist, 2.2);
    const probeZ = actor.z + moveZ * Math.min(dist, 2.2);

    for (const prop of this.currentTargets) {
      if (
        prop.motion ||
        (isRoadOrPathKind(prop.kind) && prop.kind !== 'parking-lot') ||
        prop.kind === 'traffic-light'
      ) {
        continue;
      }
      const bDims =
        prop.kind === 'parking-lot'
          ? { width: 24.6, length: 12.2 }
          : BUILDING_DEFAULT_DIMENSIONS[prop.kind];
      if (bDims) {
        const hw = (prop.width ?? bDims.width) * 0.5 + myHalfW + 1.05;
        const hl = (prop.length ?? bDims.length) * 0.5 + myHalfW + 1.05;
        const cosR = Math.cos(prop.rotationY);
        const sinR = Math.sin(prop.rotationY);

        const rx = actor.x - prop.position.x;
        const rz = actor.z - prop.position.z;
        const lx = rx * cosR - rz * sinR;
        const lz = rx * sinR + rz * cosR;

        const prx = probeX - prop.position.x;
        const prz = probeZ - prop.position.z;
        const plx = prx * cosR - prz * sinR;
        const plz = prx * sinR + prz * cosR;

        const insideNow = Math.abs(lx) < hw && Math.abs(lz) < hl;
        const insideProbe = Math.abs(plx) < hw && Math.abs(plz) < hl;
        if (insideNow || insideProbe) {
          const refLx = insideNow ? lx : plx;
          const refLz = insideNow ? lz : plz;
          const penX = hw - Math.abs(refLx);
          const penZ = hl - Math.abs(refLz);
          const gdx = goalX - prop.position.x;
          const gdz = goalZ - prop.position.z;
          const glx = gdx * cosR - gdz * sinR;
          const glz = gdx * sinR + gdz * cosR;
          let pushLX = 0;
          let pushLZ = 0;
          if (penX < penZ) {
            pushLX = (refLx >= 0 ? 1 : -1) * (insideNow ? Math.min(1.5, 0.5 + penX * 1.4) : 0.7);
            const slideDir = Math.abs(refLz) > 0.35 ? (refLz >= 0 ? 1 : -1) : glz >= 0 ? 1 : -1;
            pushLZ = slideDir * 1.15;
          } else {
            pushLZ = (refLz >= 0 ? 1 : -1) * (insideNow ? Math.min(1.5, 0.5 + penZ * 1.4) : 0.7);
            const slideDir = Math.abs(refLx) > 0.35 ? (refLx >= 0 ? 1 : -1) : glx >= 0 ? 1 : -1;
            pushLX = slideDir * 1.15;
          }
          moveX += pushLX * cosR + pushLZ * sinR;
          moveZ += -pushLX * sinR + pushLZ * cosR;
        }
        continue;
      }

      if (prop.kind === 'tree') {
        const minClear = 1.65 + myHalfW;
        const ox = actor.x - prop.position.x;
        const oz = actor.z - prop.position.z;
        const od = Math.hypot(ox, oz);
        if (od > 0.05 && od < minClear) {
          const push = ((minClear - od) / minClear) * 1.1;
          moveX += (ox / od) * push;
          moveZ += (oz / od) * push;
        }
      }
    }

    const mLen = Math.hypot(moveX, moveZ) || 1;
    return { dirX: moveX / mLen, dirZ: moveZ / mLen };
  }

  private assignInitialGraphRoute(actor: AnimatedActorState): void {
    actor.graphNodeId = undefined;
    actor.subPath = undefined;
    actor.subPathIdx = 0;
    actor.seekingRoad = false;
    const { nodes, edges } = this.roadGraph;
    if (nodes.length === 0) return;

    const fx = Math.cos(actor.rotationY);
    const fz = -Math.sin(actor.rotationY);
    const onRoad = isPointInsideModularRoadway(actor.x, actor.z, this.modularRoadEntries);
    const candidates: Array<{ edge: RoadGraphEdge; subIdx: number; score: number }> = [];
    let bestScore = Infinity;

    let bestSeek: {
      edge: RoadGraphEdge;
      subIdx: number;
      projX: number;
      projZ: number;
      score: number;
    } | null = null;
    const myHalfW = getActorHalfWidth(actor.kind);

    for (let uId = 0; uId < nodes.length; uId++) {
      const startNode = nodes[uId];
      const outEdges = edges[uId];
      for (const edge of outEdges) {
        if (edge.isWrap || edge.isUTurn || edge.points.length === 0) continue;
        let prevX = startNode.x;
        let prevZ = startNode.z;
        for (let pIdx = 0; pIdx < edge.points.length; pIdx++) {
          const pt = edge.points[pIdx];
          const abX = pt.x - prevX;
          const abZ = pt.z - prevZ;
          const lenSq = abX * abX + abZ * abZ;
          if (lenSq > 1e-4) {
            const len = Math.sqrt(lenSq);
            const t = clamp(
              ((actor.x - prevX) * abX + (actor.z - prevZ) * abZ) / lenSq,
              0,
              1,
            );
            const projX = prevX + abX * t;
            const projZ = prevZ + abZ * t;
            const dist = Math.hypot(actor.x - projX, actor.z - projZ);
            const align = (abX / len) * fx + (abZ / len) * fz;

            if (dist <= (onRoad ? 6.5 : 3.0) && align >= 0.35) {
              const bikeBonus = actor.kind === 'bike' && edge.hasBikeLane ? -8.0 : 0;
              const score = dist + (1 - align) * 3.5 + bikeBonus;
              if (score < bestScore) bestScore = score;
              candidates.push({ edge, subIdx: pIdx, score });
            }

            if (!onRoad || candidates.length === 0) {
              const buildingPenalty =
                this.countSegmentBuildingHits(actor.x, actor.z, projX, projZ, myHalfW + 0.55) * 28.0;
              const bikeSeekBonus = actor.kind === 'bike' && edge.hasBikeLane ? -8.0 : 0;
              const seekScore = dist + buildingPenalty + (1 - align) * 0.75 + bikeSeekBonus;
              if (!bestSeek || seekScore < bestSeek.score) {
                bestSeek = { edge, subIdx: pIdx, projX, projZ, score: seekScore };
              }
            }
          }
          prevX = pt.x;
          prevZ = pt.z;
        }
      }
    }

    if (candidates.length > 0 && (onRoad || bestScore <= 3.0)) {
      const nearBest = candidates.filter((c) => c.score <= bestScore + 1.25);
      const chosen = nearBest[Math.floor(Math.random() * nearBest.length)];
      const chosenPts =
        actor.kind === 'bike' && chosen.edge.bikePoints
          ? chosen.edge.bikePoints
          : chosen.edge.points;
      actor.graphNodeId = chosen.edge.toNodeId;
      actor.subPath = chosenPts;
      actor.subPathIdx = Math.min(chosen.subIdx, Math.max(0, chosenPts.length - 1));
      actor.seekingRoad = false;
      return;
    }

    if (bestSeek) {
      const seekPts =
        actor.kind === 'bike' && bestSeek.edge.bikePoints
          ? bestSeek.edge.bikePoints
          : bestSeek.edge.points;
      const clampedIdx = Math.min(bestSeek.subIdx, Math.max(0, seekPts.length - 1));
      const remaining = seekPts.slice(clampedIdx);
      const firstRem = remaining[0];
      const needEntryPt =
        !firstRem ||
        Math.hypot(firstRem.x - bestSeek.projX, firstRem.z - bestSeek.projZ) > 0.65;
      actor.graphNodeId = bestSeek.edge.toNodeId;
      actor.subPath = needEntryPt
        ? [{ x: bestSeek.projX, z: bestSeek.projZ }, ...remaining]
        : remaining;
      actor.subPathIdx = 0;
      actor.seekingRoad = true;
    }
  }

  private clearActorParkingState(actor: AnimatedActorState): void {
    actor.parkingPhase = undefined;
    actor.parkingLotId = undefined;
    actor.parkingStallIdx = undefined;
    actor.parkingStallYaw = undefined;
    actor.parkingExitAisleYaw = undefined;
    actor.parkingDwellTimer = undefined;
    actor.parkingPlannedEdges = undefined;
    actor.parkingApproachTrimmedPoints = undefined;
    actor.parkingOnFinalEdge = undefined;
    actor.parkingEntryWaypoints = undefined;
    actor.parkingReverseWaypoints = undefined;
    actor.parkingReverseIdx = undefined;
    actor.parkingReverseSegDist = undefined;
    actor.parkingReverseStartYaw = undefined;
    actor.parkingExitRejoinSubIdx = undefined;
    actor.parkingLotPose = undefined;
  }

  private isLotPassengerSpotClear(
    px: number,
    pz: number,
    excludeVehicleId?: string,
  ): boolean {
    if (Math.abs(px) > MAP_HALF_X - 0.6 || Math.abs(pz) > MAP_HALF_Z - 0.6) {
      return false;
    }
    for (const f of this.currentFixtures) {
      const poleYawRad = degToRad(f.poleYawAngle ?? f.yawAngle);
      const poleX = f.position.x - 1.05 * Math.sin(poleYawRad);
      const poleZ = f.position.z - 1.05 * Math.cos(poleYawRad);
      if (Math.hypot(px - poleX, pz - poleZ) < 0.55) return false;
    }
    for (const t of this.currentTargets) {
      if (t.id === excludeVehicleId) continue;
      if (t.kind === 'pedestrian') continue;
      if (isVehicleKind(t.kind)) {
        const animVeh = this.animatedActors.get(t.id);
        if (animVeh && animVeh.currentSpeed > 1.5) continue;
        const vx = animVeh ? animVeh.x : t.position.x;
        const vz = animVeh ? animVeh.z : t.position.z;
        const vRotY = animVeh ? animVeh.rotationY : t.rotationY;
        const vHalfL = (animVeh ? animVeh.halfLen : getActorHalfLength(t.kind)) + 0.28;
        const vHalfW = getActorHalfWidth(t.kind) + 0.28;
        const dx = px - vx;
        const dz = pz - vz;
        const cosR = Math.cos(vRotY);
        const sinR = Math.sin(vRotY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        if (Math.abs(lx) < vHalfL && Math.abs(lz) < vHalfW) return false;
        continue;
      }
      if (isRoadOrPathKind(t.kind) || t.motion) continue;
      if (t.kind === 'traffic-light') {
        if (Math.hypot(px - t.position.x, pz - t.position.z) < 0.55) return false;
        continue;
      }
      const bDims = BUILDING_DEFAULT_DIMENSIONS[t.kind];
      if (bDims) {
        const hw = (t.width ?? bDims.width) * 0.5 + 0.4;
        const hl = (t.length ?? bDims.length) * 0.5 + 0.4;
        const dx = px - t.position.x;
        const dz = pz - t.position.z;
        const cosR = Math.cos(t.rotationY);
        const sinR = Math.sin(t.rotationY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        if (Math.abs(lx) < hw && Math.abs(lz) < hl) return false;
      }
    }
    return true;
  }

  private findNearestWalkGraphNodeForPoint(
    px: number,
    pz: number,
    maxDist: number,
  ): number | undefined {
    const { nodes, edges } = this.walkGraph;
    let bestId: number | undefined;
    let bestDist = maxDist;
    for (let i = 0; i < nodes.length; i++) {
      if (!edges[i] || edges[i].length === 0) continue;
      const d = Math.hypot(nodes[i].x - px, nodes[i].z - pz);
      if (d < bestDist) {
        bestDist = d;
        bestId = nodes[i].id;
      }
    }
    return bestId;
  }

  private planWalkRouteBetweenPoints(
    startX: number,
    startZ: number,
    endX: number,
    endZ: number,
  ): number[] | null {
    const { nodes, edges } = this.walkGraph;
    const nNodes = nodes.length;
    if (nNodes === 0) return null;
    const startNodeId = this.findNearestWalkGraphNodeForPoint(startX, startZ, 26);
    const endNodeId = this.findNearestWalkGraphNodeForPoint(endX, endZ, 26);
    if (startNodeId === undefined || endNodeId === undefined) return null;
    if (startNodeId === endNodeId) return [startNodeId];

    const dist = new Float64Array(nNodes).fill(Infinity);
    const parentNode = new Int32Array(nNodes).fill(-1);
    const visited = new Uint8Array(nNodes);
    dist[startNodeId] = 0;

    for (let iter = 0; iter < nNodes; iter++) {
      let u = -1;
      let bestD = Infinity;
      for (let i = 0; i < nNodes; i++) {
        if (!visited[i] && dist[i] < bestD) {
          bestD = dist[i];
          u = i;
        }
      }
      if (u < 0 || bestD === Infinity || u === endNodeId) break;
      visited[u] = 1;
      const uNode = nodes[u];
      for (const edge of edges[u]) {
        if (edge.isWrap) continue;
        const vNode = nodes[edge.toNodeId];
        const segLen = Math.hypot(vNode.x - uNode.x, vNode.z - uNode.z);
        const hits = this.countSegmentBuildingHits(uNode.x, uNode.z, vNode.x, vNode.z, 0.26);
        const cand = bestD + segLen + (hits > 0 ? 500 : 0);
        if (cand < dist[edge.toNodeId]) {
          dist[edge.toNodeId] = cand;
          parentNode[edge.toNodeId] = u;
        }
      }
    }

    if (!Number.isFinite(dist[endNodeId]) || dist[endNodeId] >= 500) return null;
    const routeNodes: number[] = [];
    let cur = endNodeId;
    let guard = 0;
    while (cur !== startNodeId && guard < nNodes + 2) {
      routeNodes.push(cur);
      const pn = parentNode[cur];
      if (pn < 0) return null;
      cur = pn;
      guard++;
    }
    routeNodes.push(startNodeId);
    routeNodes.reverse();
    return routeNodes;
  }

  private planLotPassengerBuildingTarget(
    startX: number,
    startZ: number,
    excludeBuildingId?: string,
  ): {
    buildingId: string;
    routeNodes?: number[];
    sidewalkPos: { x: number; z: number };
    doorPos: { x: number; z: number };
    insidePos: { x: number; z: number };
  } | null {
    const { nodes, edges } = this.walkGraph;
    const nNodes = nodes.length;

    // Prefer registered building entrances connected to the sidewalk walk graph
    if (this.buildingEntrances.length > 0 && nNodes > 0) {
      const startNodeId = this.findNearestWalkGraphNodeForPoint(startX, startZ, 26);
      if (startNodeId !== undefined) {
        const dist = new Float64Array(nNodes).fill(Infinity);
        const parentNode = new Int32Array(nNodes).fill(-1);
        const visited = new Uint8Array(nNodes);
        dist[startNodeId] = 0;

        for (let iter = 0; iter < nNodes; iter++) {
          let u = -1;
          let bestD = Infinity;
          for (let i = 0; i < nNodes; i++) {
            if (!visited[i] && dist[i] < bestD) {
              bestD = dist[i];
              u = i;
            }
          }
          if (u < 0 || bestD === Infinity) break;
          visited[u] = 1;
          const uNode = nodes[u];
          for (const edge of edges[u]) {
            if (edge.isWrap) continue;
            const vNode = nodes[edge.toNodeId];
            const segLen = Math.hypot(vNode.x - uNode.x, vNode.z - uNode.z);
            const hits = this.countSegmentBuildingHits(uNode.x, uNode.z, vNode.x, vNode.z, 0.26);
            const cand = bestD + segLen + (hits > 0 ? 500 : 0);
            if (cand < dist[edge.toNodeId]) {
              dist[edge.toNodeId] = cand;
              parentNode[edge.toNodeId] = u;
            }
          }
        }

        const reachable: Array<{ ent: BuildingEntranceSpec; pathDist: number }> = [];
        for (const ent of this.buildingEntrances) {
          if (ent.walkNodeId < 0 || ent.walkNodeId >= nNodes) continue;
          const d = dist[ent.walkNodeId];
          if (!Number.isFinite(d) || d >= 500) continue;
          reachable.push({ ent, pathDist: d });
        }

        if (reachable.length > 0) {
          reachable.sort((a, b) => a.pathDist - b.pathDist);
          const filtered = excludeBuildingId
            ? reachable.filter((r) => r.ent.buildingId !== excludeBuildingId)
            : reachable;
          const base = filtered.length > 0 ? filtered : reachable;
          const nearby = base.filter((r) => r.pathDist <= 55);
          const pool = nearby.length > 0 ? nearby : base.slice(0, Math.min(5, base.length));
          const chosen = pool[Math.floor(Math.random() * pool.length)].ent;

          const routeNodes: number[] = [];
          let cur = chosen.walkNodeId;
          let guard = 0;
          let ok = true;
          while (cur !== startNodeId && guard < nNodes + 2) {
            routeNodes.push(cur);
            const pn = parentNode[cur];
            if (pn < 0) {
              ok = false;
              break;
            }
            cur = pn;
            guard++;
          }
          if (ok) {
            routeNodes.push(startNodeId);
            routeNodes.reverse();
            return {
              buildingId: chosen.buildingId,
              routeNodes,
              sidewalkPos: { x: chosen.sidewalkPos.x, z: chosen.sidewalkPos.z },
              doorPos: { x: chosen.doorPos.x, z: chosen.doorPos.z },
              insidePos: { x: chosen.insidePos.x, z: chosen.insidePos.z },
            };
          }
        }
      }
    }

    // Fallback when buildings exist without a connected sidewalk graph
    const directBuildings: Array<{ target: StreetTarget; dist: number }> = [];
    for (const t of this.currentTargets) {
      if (!isBuildingKind(t.kind)) continue;
      const d = Math.hypot(t.position.x - startX, t.position.z - startZ);
      directBuildings.push({ target: t, dist: d });
    }
    if (directBuildings.length === 0) return null;

    directBuildings.sort((a, b) => a.dist - b.dist);
    const filteredDirect = excludeBuildingId
      ? directBuildings.filter((b) => b.target.id !== excludeBuildingId)
      : directBuildings;
    const baseDirect = filteredDirect.length > 0 ? filteredDirect : directBuildings;
    const nearby = baseDirect.filter((b) => b.dist <= 55);
    const pool = nearby.length > 0 ? nearby : baseDirect.slice(0, Math.min(4, baseDirect.length));
    const picked = pool[Math.floor(Math.random() * pool.length)].target;

    const dims = BUILDING_DEFAULT_DIMENSIONS[picked.kind] ?? { width: 6, length: 6 };
    const hw = (picked.width ?? dims.width) * 0.5;
    const hl = (picked.length ?? dims.length) * 0.5;
    const dx = startX - picked.position.x;
    const dz = startZ - picked.position.z;
    const cosR = Math.cos(picked.rotationY);
    const sinR = Math.sin(picked.rotationY);
    const lx = dx * cosR - dz * sinR;
    const lz = dx * sinR + dz * cosR;

    // Approach whichever outer face is closest to the passenger
    const distX = hw - Math.abs(lx);
    const distZ = hl - Math.abs(lz);
    let doorLocalX = 0;
    let doorLocalZ = 0;
    let nxLocal = 0;
    let nzLocal = 0;
    if (distX < distZ) {
      nxLocal = lx >= 0 ? 1 : -1;
      doorLocalX = nxLocal * (hw + 0.35);
      doorLocalZ = clamp(lz, -hl * 0.4, hl * 0.4);
    } else {
      nzLocal = lz >= 0 ? 1 : -1;
      doorLocalZ = nzLocal * (hl + 0.35);
      doorLocalX = clamp(lx, -hw * 0.4, hw * 0.4);
    }

    const toWorld = (px: number, pz: number) => ({
      x: picked.position.x + px * cosR + pz * sinR,
      z: picked.position.z - px * sinR + pz * cosR,
    });
    const sidewalkPos = toWorld(doorLocalX + nxLocal * 0.85, doorLocalZ + nzLocal * 0.85);
    const doorPos = toWorld(doorLocalX, doorLocalZ);
    const insidePos = toWorld(doorLocalX - nxLocal * 1.15, doorLocalZ - nzLocal * 1.15);

    return {
      buildingId: picked.id,
      sidewalkPos,
      doorPos,
      insidePos,
    };
  }

  private spawnPassengersForParkedVehicle(
    vehicleId: string,
    kind: TargetKind,
    vx: number,
    vz: number,
    vRotY: number,
    lot: StreetTarget,
  ): void {
    const cosR = Math.cos(vRotY);
    const sinR = Math.sin(vRotY);
    const halfW = getActorHalfWidth(kind);
    const halfL = getActorHalfLength(kind);

    const count =
      kind === 'bus'
        ? 2 + Math.floor(Math.random() * 2)
        : kind === 'van'
          ? 1 + (Math.random() < 0.55 ? 1 : 0)
          : kind === 'sedan'
            ? 1 + (Math.random() < 0.3 ? 1 : 0)
            : 1;

    const firstSide: -1 | 1 = Math.random() < 0.5 ? 1 : -1;
    const maxAniso = this.getMaxAnisotropy();

    const cosL = Math.cos(lot.rotationY);
    const sinL = Math.sin(lot.rotationY);

    for (let i = 0; i < count; i++) {
      const preferredSide: -1 | 1 = i % 2 === 0 ? firstSide : (firstSide === 1 ? -1 : 1);
      const longOffset =
        kind === 'bus'
          ? 1.5 - i * 1.15
          : kind === 'truck'
            ? 0.85
            : kind === 'van'
              ? 0.35 - i * 0.45
              : 0.2;

      const candidates: Array<{ lx: number; lz: number; outX: number; outZ: number }> = [
        {
          lx: longOffset,
          lz: preferredSide * (halfW + 0.58),
          outX: preferredSide * sinR,
          outZ: preferredSide * cosR,
        },
        {
          lx: longOffset,
          lz: -preferredSide * (halfW + 0.58),
          outX: -preferredSide * sinR,
          outZ: -preferredSide * cosR,
        },
        {
          lx: longOffset,
          lz: preferredSide * (halfW + 1.05),
          outX: preferredSide * sinR,
          outZ: preferredSide * cosR,
        },
        {
          lx: -(halfL + 0.65),
          lz: preferredSide * 0.35,
          outX: -cosR,
          outZ: sinR,
        },
      ];

      let chosen = candidates[0];
      let spawnX = vx + chosen.lx * cosR + chosen.lz * sinR;
      let spawnZ = vz - chosen.lx * sinR + chosen.lz * cosR;
      for (const cand of candidates) {
        const cx = vx + cand.lx * cosR + cand.lz * sinR;
        const cz = vz - cand.lx * sinR + cand.lz * cosR;
        if (this.isLotPassengerSpotClear(cx, cz, vehicleId)) {
          chosen = cand;
          spawnX = cx;
          spawnZ = cz;
          break;
        }
      }

      if (kind === 'bus') {
        this.triggerVehicleDoor(vehicleId, 'right', 3.4);
      } else if (Math.abs(chosen.lx) > halfL - 0.1) {
        this.triggerVehicleDoor(vehicleId, 'cargo', 4.6);
      } else if (chosen.lz < 0) {
        this.triggerVehicleDoor(vehicleId, 'left', 3.2);
      } else {
        this.triggerVehicleDoor(vehicleId, 'right', 3.2);
        if (kind === 'van') {
          this.triggerVehicleDoor(vehicleId, 'cargo', 3.8);
        }
      }

      const pedId = `lot-ped-${++this.lotPedestrianSeq}`;
      const group = createStreetTargetGroup(
        pedId,
        'pedestrian',
        this.contactShadowTex,
        maxAniso,
      );
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).raycast = () => {};
        }
      });
      group.userData.isLotPassenger = true;
      attachLuxOverlayToObject(group, this.luxOverlayState);

      const groundY = this.getGroundPlacementHeight(spawnX, spawnZ, 'pedestrian');
      const startYaw = Math.atan2(chosen.outX, chosen.outZ);
      group.position.set(spawnX, groundY, spawnZ);
      group.rotation.y = startYaw;
      this.scene.add(group);

      // Compute lot-exit destination slightly beside the driveway apron so passengers step onto the sidewalk
      const dxLot = spawnX - lot.position.x;
      const dzLot = spawnZ - lot.position.z;
      const pedLocalX = dxLot * cosL - dzLot * sinL;
      const exitSideX = pedLocalX >= 0 ? 3.35 : -3.35;
      let exitPos = this.toLotWorld(lot, exitSideX, 6.95);
      if (!this.isLotPassengerSpotClear(exitPos.x, exitPos.z)) {
        const altExit = this.toLotWorld(lot, -exitSideX, 6.95);
        exitPos = this.isLotPassengerSpotClear(altExit.x, altExit.z)
          ? altExit
          : this.toLotWorld(lot, 3.35, 7.2);
      }

      const bldgPlan = this.planLotPassengerBuildingTarget(exitPos.x, exitPos.z);
      const pedRefs = group.userData.pedestrianRefs as PedestrianRigRefs | undefined;
      this.spawnedLotPedestrians.push({
        id: pedId,
        group,
        pedRefs,
        ownerVehicleId: vehicleId,
        ownerLotId: lot.id,
        x: spawnX,
        z: spawnZ,
        rotationY: startYaw,
        speed: 1.25 + Math.random() * 0.45,
        currentSpeed: 0,
        walkCycle: Math.random() * Math.PI * 2,
        strideBlend: 0,
        idleTime: Math.random() * 10,
        walkSeed: Math.random() * Math.PI * 2,
        phase: 'stepping-out',
        stepDirX: chosen.outX,
        stepDirZ: chosen.outZ,
        stepTimer: 0.65 + Math.random() * 0.45,
        goalX: exitPos.x,
        goalZ: exitPos.z,
        targetBuildingId: bldgPlan?.buildingId,
        targetRouteNodes: bldgPlan?.routeNodes,
        targetRouteIdx: bldgPlan?.routeNodes ? 0 : undefined,
        targetSidewalkPos: bldgPlan?.sidewalkPos,
        targetDoorPos: bldgPlan?.doorPos,
        targetInsidePos: bldgPlan?.insidePos,
        lifeTimer: bldgPlan ? 120 : 32 + Math.random() * 34,
        spawnAge: 0,
        fadeTimer: 0,
      });
    }
  }

  private triggerVehicleDoor(
    vehicleId: string,
    door: 'left' | 'right' | 'cargo',
    holdSec: number,
  ): void {
    let st = this.vehicleDoorStates.get(vehicleId);
    if (!st) {
      st = {
        left: 0,
        right: 0,
        cargo: 0,
        leftHold: 0,
        rightHold: 0,
        cargoHold: 0,
        cargoCycleTimer: 6 + Math.random() * 8,
      };
      this.vehicleDoorStates.set(vehicleId, st);
    }
    if (door === 'left') st.leftHold = Math.max(st.leftHold, holdSec);
    else if (door === 'right') st.rightHold = Math.max(st.rightHold, holdSec);
    else st.cargoHold = Math.max(st.cargoHold, holdSec);
  }

  private updateAllVehicleDoors(stepDelta: number): boolean {
    let active = false;
    for (const t of this.currentTargets) {
      if (
        t.kind !== 'sedan' &&
        t.kind !== 'van' &&
        t.kind !== 'truck' &&
        t.kind !== 'bus'
      ) {
        continue;
      }
      const group = this.targetGroups.get(t.id);
      if (!group) continue;

      let st = this.vehicleDoorStates.get(t.id);
      if (!st) {
        if (!t.doorsOpen && !(this.animatedActors.get(t.id)?.gasPhase === 'fueling') && !(this.animatedActors.get(t.id)?.parkingPhase === 'parked') && !(this.animatedActors.get(t.id)?.busDoorProgress)) {
          continue;
        }
        st = {
          left: 0,
          right: 0,
          cargo: 0,
          leftHold: 0,
          rightHold: 0,
          cargoHold: 0,
          cargoCycleTimer: 4 + Math.random() * 6,
        };
        this.vehicleDoorStates.set(t.id, st);
      }

      const actor = this.animatedActors.get(t.id);
      let targetLeft = 0;
      let targetRight = 0;
      let targetCargo = 0;

      if (st.leftHold > 0) {
        st.leftHold = Math.max(0, st.leftHold - stepDelta);
        targetLeft = 1;
        active = true;
      }
      if (st.rightHold > 0) {
        st.rightHold = Math.max(0, st.rightHold - stepDelta);
        targetRight = 1;
        active = true;
      }
      if (st.cargoHold > 0) {
        st.cargoHold = Math.max(0, st.cargoHold - stepDelta);
        targetCargo = 1;
        active = true;
      }

      if (t.doorsOpen) {
        targetLeft = 1;
        targetRight = 1;
        targetCargo = 1;
      } else if (actor) {
        if (actor.gasPhase === 'fueling' && t.kind !== 'bus') {
          const dwell = actor.gasDwellTimer ?? 14;
          if (!st.gasOpenDone) {
            st.gasOpenDone = true;
            st.leftHold = Math.max(st.leftHold, 3.0);
            targetLeft = 1;
            active = true;
          } else if (!st.gasCloseDone && dwell <= 3.6 && dwell > 0.8) {
            st.gasCloseDone = true;
            st.leftHold = Math.max(st.leftHold, 2.3);
            targetLeft = 1;
            active = true;
          }
        } else {
          st.gasOpenDone = false;
          st.gasCloseDone = false;
        }

        if (actor.parkingPhase === 'parked' && (t.kind === 'van' || t.kind === 'truck')) {
          st.cargoCycleTimer -= stepDelta;
          if (st.cargoCycleTimer <= 0) {
            st.cargoHold = Math.max(st.cargoHold, 7.5 + Math.random() * 4.5);
            st.cargoCycleTimer = 18 + Math.random() * 14;
            targetCargo = 1;
          }
          active = true;
        }
      }

      const nextLeft = THREE.MathUtils.damp(st.left, targetLeft, targetLeft > 0.5 ? 4.4 : 4.8, stepDelta);
      const nextRight = THREE.MathUtils.damp(st.right, targetRight, targetRight > 0.5 ? 4.4 : 4.8, stepDelta);
      const nextCargo = THREE.MathUtils.damp(st.cargo, targetCargo, targetCargo > 0.5 ? 3.8 : 4.4, stepDelta);

      st.left = Math.abs(nextLeft - targetLeft) < 0.004 ? targetLeft : nextLeft;
      st.right = Math.abs(nextRight - targetRight) < 0.004 ? targetRight : nextRight;
      st.cargo = Math.abs(nextCargo - targetCargo) < 0.004 ? targetCargo : nextCargo;

      if (
        st.left !== targetLeft ||
        st.right !== targetRight ||
        st.cargo !== targetCargo
      ) {
        active = true;
      }

      if (t.kind === 'bus') {
        const busDoorRefs = group.userData.busDoorRefs as
          | {
              frontLeaf: THREE.Group;
              rearLeaf: THREE.Group;
              stepLightMat: THREE.MeshStandardMaterial;
            }
          | undefined;
        if (busDoorRefs) {
          const p = clamp(Math.max(actor?.busDoorProgress ?? 0, st.right), 0, 1);
          const popT = clamp(p / 0.28, 0, 1);
          const slideT = clamp((p - 0.12) / 0.88, 0, 1);
          const easedSlide = slideT * slideT * (3 - 2 * slideT);
          const outZ = 0.075 * popT;
          busDoorRefs.frontLeaf.position.set(0.255 + 0.42 * easedSlide, 0, outZ);
          busDoorRefs.frontLeaf.rotation.y = 0.16 * easedSlide;
          busDoorRefs.rearLeaf.position.set(-0.255 - 0.42 * easedSlide, 0, outZ);
          busDoorRefs.rearLeaf.rotation.y = -0.16 * easedSlide;
          busDoorRefs.stepLightMat.emissiveIntensity = 0.12 + 2.15 * popT;
        }
      } else {
        const refs = group.userData.vehicleDoorRefs as VehicleDoorRefs | undefined;
        if (refs) {
          const easedL = st.left * st.left * (3 - 2 * st.left);
          const easedR = st.right * st.right * (3 - 2 * st.right);
          const easedC = st.cargo * st.cargo * (3 - 2 * st.cargo);
          const maxCabYaw = refs.kind === 'van' ? 1.02 : 1.05;
          refs.leftPivot.rotation.y = -maxCabYaw * easedL;
          refs.rightPivot.rotation.y = maxCabYaw * easedR;
          if (refs.leftLightMat) {
            refs.leftLightMat.emissiveIntensity = 1.95 * clamp(st.left / 0.35, 0, 1);
          }
          if (refs.rightLightMat) {
            refs.rightLightMat.emissiveIntensity = 1.95 * clamp(st.right / 0.35, 0, 1);
          }
          if (refs.kind === 'van' && refs.slidingCargoLeaf && refs.slidingCargoBasePos) {
            const popT = clamp(st.cargo / 0.25, 0, 1);
            const slideT = clamp((st.cargo - 0.12) / 0.88, 0, 1);
            const easedSlide = slideT * slideT * (3 - 2 * slideT);
            refs.slidingCargoLeaf.position.set(
              refs.slidingCargoBasePos[0] - 1.08 * easedSlide,
              refs.slidingCargoBasePos[1],
              refs.slidingCargoBasePos[2] + 0.085 * popT,
            );
          }
          if (refs.kind === 'truck' && refs.rearLeftPivot && refs.rearRightPivot) {
            refs.rearLeftPivot.rotation.y = -2.05 * easedC;
            refs.rearRightPivot.rotation.y = 2.05 * easedC;
          }
          if (refs.cargoLightMat) {
            refs.cargoLightMat.emissiveIntensity = 2.1 * clamp(st.cargo / 0.3, 0, 1);
          }
        }
      }
    }
    return active;
  }

  private updateParkedCarPassengers(stepDelta: number): boolean {
    const hasParkingLots = this.currentTargets.some((t) => t.kind === 'parking-lot');
    if (!hasParkingLots && this.spawnedLotPedestrians.length === 0) {
      if (this.parkedCarTimers.size > 0) this.parkedCarTimers.clear();
      return false;
    }

    let active = false;

    if (hasParkingLots) {
      const currentlyParkedIds = new Set<string>();
      for (const t of this.currentTargets) {
        if (!isVehicleKind(t.kind) || t.kind === 'bike' || t.kind === 'motorcycle') {
          continue;
        }
        const actor = this.animatedActors.get(t.id);
        let vx = t.position.x;
        let vz = t.position.z;
        let vRotY = t.rotationY;
        let lot: StreetTarget | null = null;

        if (actor && actor.motion === 'drive') {
          if (actor.parkingPhase !== 'parked' || !actor.parkingLotId) continue;
          lot =
            this.currentTargets.find(
              (c) => c.id === actor.parkingLotId && c.kind === 'parking-lot',
            ) ?? null;
          vx = actor.x;
          vz = actor.z;
          vRotY = actor.rotationY;
        } else {
          lot = this.findParkingLotAtPoint(vx, vz);
        }

        if (!lot) continue;
        currentlyParkedIds.add(t.id);

        let entry = this.parkedCarTimers.get(t.id);
        if (
          !entry ||
          entry.lotId !== lot.id ||
          Math.hypot(entry.x - vx, entry.z - vz) > 0.45 ||
          Math.abs(Math.atan2(Math.sin(entry.rotY - vRotY), Math.cos(entry.rotY - vRotY))) > 0.2
        ) {
          entry = {
            timer: 3 + Math.random() * 7,
            spawned: false,
            lotId: lot.id,
            x: vx,
            z: vz,
            rotY: vRotY,
          };
          this.parkedCarTimers.set(t.id, entry);
        }

        if (!entry.spawned) {
          active = true;
          entry.timer -= stepDelta;
          if (entry.timer <= 0) {
            entry.spawned = true;
            this.spawnPassengersForParkedVehicle(t.id, t.kind, vx, vz, vRotY, lot);
          }
        }
      }

      for (const id of this.parkedCarTimers.keys()) {
        if (!currentlyParkedIds.has(id)) {
          this.parkedCarTimers.delete(id);
        }
      }
    } else if (this.parkedCarTimers.size > 0) {
      this.parkedCarTimers.clear();
    }

    if (this.spawnedLotPedestrians.length === 0) {
      return active;
    }

    active = true;
    const { nodes: wNodes, edges: wEdges } = this.walkGraph;

    for (let i = this.spawnedLotPedestrians.length - 1; i >= 0; i--) {
      const ped = this.spawnedLotPedestrians[i];
      if (ped.group.userData.simCulled) continue;
      ped.spawnAge += stepDelta;
      ped.idleTime += stepDelta;

      // Keep the owner parked car waiting patiently while any passenger is out on an errand or walking back
      if (
        ped.phase !== 'fading-out' &&
        ped.phase !== 'walk-graph' &&
        ped.phase !== 'strolling'
      ) {
        const ownerActor = this.animatedActors.get(ped.ownerVehicleId);
        if (
          ownerActor &&
          ownerActor.motion === 'drive' &&
          ownerActor.parkingPhase === 'parked' &&
          ownerActor.parkingLotId === ped.ownerLotId &&
          ownerActor.parkingDwellTimer !== undefined &&
          ownerActor.parkingDwellTimer < 90000
        ) {
          ownerActor.parkingDwellTimer = Math.max(ownerActor.parkingDwellTimer, 10);
        }
      }

      if (ped.phase === 'inside-building') {
        ped.group.visible = false;
        ped.currentSpeed = 0;
        ped.strideBlend = 0;
        ped.dwellTimer = (ped.dwellTimer ?? 300) - stepDelta;
        if (ped.dwellTimer <= 0) {
          const buildingExists =
            !ped.targetBuildingId ||
            this.currentTargets.some((t) => t.id === ped.targetBuildingId);
          if (!buildingExists || !ped.targetDoorPos || !ped.targetSidewalkPos) {
            if (ped.targetSidewalkPos) {
              ped.x = ped.targetSidewalkPos.x;
              ped.z = ped.targetSidewalkPos.z;
            }
            ped.group.visible = true;
            ped.phase = 'strolling';
            ped.lifeTimer = 45 + Math.random() * 45;
          } else {
            ped.phase = 'exiting-building';
            ped.x = ped.targetInsidePos ? ped.targetInsidePos.x : ped.targetDoorPos.x;
            ped.z = ped.targetInsidePos ? ped.targetInsidePos.z : ped.targetDoorPos.z;
            ped.goalX = ped.targetSidewalkPos.x;
            ped.goalZ = ped.targetSidewalkPos.z;
            ped.rotationY = Math.atan2(ped.goalX - ped.x, ped.goalZ - ped.z);
            ped.group.position.set(
              ped.x,
              this.getGroundPlacementHeight(ped.x, ped.z, 'pedestrian'),
              ped.z,
            );
            ped.group.rotation.y = ped.rotationY;
            ped.group.visible = true;
            ped.lifeTimer = 95 + Math.random() * 65;
          }
        }
        continue;
      }

      if (ped.phase === 'entering-car') {
        ped.fadeTimer += stepDelta;
        if (ped.returnCarDoorPos) {
          ped.x = THREE.MathUtils.damp(ped.x, ped.returnCarDoorPos.x, 8, stepDelta);
          ped.z = THREE.MathUtils.damp(ped.z, ped.returnCarDoorPos.z, 8, stepDelta);
          ped.group.position.x = ped.x;
          ped.group.position.z = ped.z;
        }
        if (ped.fadeTimer >= 0.35) {
          const ownerId = ped.ownerVehicleId;
          const ownerLotId = ped.ownerLotId;
          this.disposeGhostGroup(ped.group);
          this.spawnedLotPedestrians.splice(i, 1);

          // If no other passengers from this vehicle are still outside, close door and drive away!
          const stillOut = this.spawnedLotPedestrians.some(
            (other) =>
              other.ownerVehicleId === ownerId &&
              other.phase !== 'fading-out' &&
              other.phase !== 'walk-graph' &&
              other.phase !== 'strolling',
          );
          if (!stillOut) {
            const ownerActor = this.animatedActors.get(ownerId);
            if (
              ownerActor &&
              ownerActor.motion === 'drive' &&
              ownerActor.parkingPhase === 'parked' &&
              ownerActor.parkingLotId === ownerLotId
            ) {
              ownerActor.parkingDwellTimer = 1.6;
            }
          }
        }
        continue;
      }

      if (ped.phase === 'fading-out') {
        this.disposeGhostGroup(ped.group);
        this.spawnedLotPedestrians.splice(i, 1);
        continue;
      }

      ped.lifeTimer -= stepDelta;
      if (ped.lifeTimer <= 0) {
        ped.phase = 'fading-out';
        ped.fadeTimer = 0;
        continue;
      }

      const prevX = ped.x;
      const prevZ = ped.z;
      let dirX = ped.stepDirX;
      let dirZ = ped.stepDirZ;
      let desiredSpeed = ped.speed;

      if (ped.phase === 'stepping-out') {
        ped.stepTimer -= stepDelta;
        desiredSpeed = Math.min(1.15, ped.speed);
        if (ped.stepTimer <= 0) {
          ped.phase = 'lot-exit';
        }
      } else {
        const dx = ped.goalX - ped.x;
        const dz = ped.goalZ - ped.z;
        const dist = Math.hypot(dx, dz);

        if (dist < (ped.phase === 'entering-building' ? 0.35 : 0.6)) {
          if (ped.phase === 'lot-exit') {
            if (!ped.targetBuildingId) {
              const latePlan = this.planLotPassengerBuildingTarget(ped.x, ped.z);
              if (latePlan) {
                ped.targetBuildingId = latePlan.buildingId;
                ped.targetRouteNodes = latePlan.routeNodes;
                ped.targetRouteIdx = latePlan.routeNodes ? 0 : undefined;
                ped.targetSidewalkPos = latePlan.sidewalkPos;
                ped.targetDoorPos = latePlan.doorPos;
                ped.targetInsidePos = latePlan.insidePos;
                ped.lifeTimer = Math.max(ped.lifeTimer, 110);
              }
            }

            if (ped.targetBuildingId && ped.targetSidewalkPos) {
              if (ped.targetRouteNodes && ped.targetRouteNodes.length > 0 && wNodes[ped.targetRouteNodes[0]]) {
                ped.phase = 'to-building-graph';
                ped.targetRouteIdx = 0;
                const firstNode = wNodes[ped.targetRouteNodes[0]];
                ped.goalX = firstNode.x;
                ped.goalZ = firstNode.z;
              } else {
                ped.phase = 'to-building-sidewalk';
                ped.goalX = ped.targetSidewalkPos.x;
                ped.goalZ = ped.targetSidewalkPos.z;
              }
            } else {
              const nearestNode = this.findNearestWalkGraphNodeForPoint(ped.x, ped.z, 22);
              if (nearestNode !== undefined && wNodes[nearestNode]) {
                ped.phase = 'walk-graph';
                ped.graphPrevNodeId = undefined;
                ped.graphCurrNodeId = nearestNode;
                ped.goalX = wNodes[nearestNode].x;
                ped.goalZ = wNodes[nearestNode].z;
              } else {
                ped.phase = 'strolling';
                const ang = Math.atan2(ped.stepDirZ, ped.stepDirX) + (Math.random() - 0.5) * 1.1;
                ped.goalX = clamp(ped.x + Math.cos(ang) * (8 + Math.random() * 10), -MAP_HALF_X + 2, MAP_HALF_X - 2);
                ped.goalZ = clamp(ped.z + Math.sin(ang) * (8 + Math.random() * 10), -MAP_HALF_Z + 2, MAP_HALF_Z - 2);
                ped.lifeTimer = Math.min(ped.lifeTimer, 16 + Math.random() * 10);
              }
            }
          } else if (ped.phase === 'to-building-graph') {
            if (ped.targetBuildingId && !this.currentTargets.some((t) => t.id === ped.targetBuildingId)) {
              ped.phase = 'fading-out';
              ped.fadeTimer = 0;
            } else {
              const nextIdx = (ped.targetRouteIdx ?? 0) + 1;
              const route = ped.targetRouteNodes;
              if (route && nextIdx < route.length && wNodes[route[nextIdx]]) {
                ped.targetRouteIdx = nextIdx;
                ped.goalX = wNodes[route[nextIdx]].x;
                ped.goalZ = wNodes[route[nextIdx]].z;
              } else if (ped.targetSidewalkPos) {
                ped.phase = 'to-building-sidewalk';
                ped.goalX = ped.targetSidewalkPos.x;
                ped.goalZ = ped.targetSidewalkPos.z;
              } else {
                ped.phase = 'fading-out';
                ped.fadeTimer = 0;
              }
            }
          } else if (ped.phase === 'to-building-sidewalk') {
            if (ped.targetDoorPos) {
              ped.phase = 'entering-building';
              ped.goalX = ped.targetInsidePos ? ped.targetInsidePos.x : ped.targetDoorPos.x;
              ped.goalZ = ped.targetInsidePos ? ped.targetInsidePos.z : ped.targetDoorPos.z;
            } else {
              ped.phase = 'fading-out';
              ped.fadeTimer = 0;
            }
          } else if (ped.phase === 'entering-building') {
            ped.phase = 'inside-building';
            ped.dwellTimer = 300 + Math.random() * 1500; // Wait 5–30 minutes inside before exiting
            ped.lifeTimer = ped.dwellTimer + 180;
            ped.currentSpeed = 0;
            ped.strideBlend = 0;
            ped.group.visible = false;
            continue;
          } else if (ped.phase === 'exiting-building') {
            const prevBuildingId = ped.targetBuildingId;
            ped.targetBuildingId = undefined;
            ped.targetDoorPos = undefined;
            ped.targetInsidePos = undefined;
            ped.targetSidewalkPos = undefined;
            ped.buildingsVisited = (ped.buildingsVisited ?? 1);

            const ownerTarget = this.currentTargets.find((t) => t.id === ped.ownerVehicleId);
            const ownerActor = this.animatedActors.get(ped.ownerVehicleId);
            const ownerLot = this.currentTargets.find(
              (t) => t.id === ped.ownerLotId && t.kind === 'parking-lot',
            );
            const carWaiting = Boolean(
              ownerTarget &&
                ownerActor &&
                ownerActor.motion === 'drive' &&
                ownerActor.parkingPhase === 'parked' &&
                ownerActor.parkingLotId === ped.ownerLotId &&
                ownerLot,
            );

            // Decide whether to visit another building or walk back to the car and drive away
            const nextBuildingChance =
              ped.buildingsVisited >= 3 ? 0 : ped.buildingsVisited === 2 ? 0.3 : 0.5;
            const wantsAnotherBuilding =
              !carWaiting || Math.random() < nextBuildingChance;

            if (wantsAnotherBuilding) {
              const nextPlan = this.planLotPassengerBuildingTarget(
                ped.x,
                ped.z,
                prevBuildingId,
              );
              if (nextPlan) {
                ped.buildingsVisited += 1;
                ped.targetBuildingId = nextPlan.buildingId;
                ped.targetRouteNodes = nextPlan.routeNodes;
                ped.targetRouteIdx = nextPlan.routeNodes ? 0 : undefined;
                ped.targetSidewalkPos = nextPlan.sidewalkPos;
                ped.targetDoorPos = nextPlan.doorPos;
                ped.targetInsidePos = nextPlan.insidePos;
                ped.lifeTimer = 180;
                if (
                  nextPlan.routeNodes &&
                  nextPlan.routeNodes.length > 0 &&
                  wNodes[nextPlan.routeNodes[0]]
                ) {
                  ped.phase = 'to-building-graph';
                  const firstNode = wNodes[nextPlan.routeNodes[0]];
                  ped.goalX = firstNode.x;
                  ped.goalZ = firstNode.z;
                } else {
                  ped.phase = 'to-building-sidewalk';
                  ped.goalX = nextPlan.sidewalkPos.x;
                  ped.goalZ = nextPlan.sidewalkPos.z;
                }
                continue;
              }
            }

            if (carWaiting && ownerTarget && ownerActor && ownerLot) {
              const vx = ownerActor.x;
              const vz = ownerActor.z;
              const vRotY = ownerActor.rotationY;
              const cosR = Math.cos(vRotY);
              const sinR = Math.sin(vRotY);
              const halfW = getActorHalfWidth(ownerTarget.kind);
              const doorSide: 'left' | 'right' = Math.random() < 0.7 ? 'left' : 'right';
              const sideSign = doorSide === 'left' ? -1 : 1;
              const lx = ownerTarget.kind === 'bus' ? 3.2 : ownerTarget.kind === 'truck' ? 2.4 : 0.2;
              const lz = sideSign * (halfW + 0.55);
              const doorPos = {
                x: vx + lx * cosR + lz * sinR,
                z: vz - lx * sinR + lz * cosR,
              };
              const apron = this.toLotWorld(ownerLot, sideSign * 3.35, 6.95);
              ped.returnDoorSide = doorSide;
              ped.returnCarDoorPos = doorPos;
              ped.returnCarEntryPos = apron;
              const route = this.planWalkRouteBetweenPoints(ped.x, ped.z, apron.x, apron.z);
              ped.lifeTimer = 220;
              if (route && route.length > 0 && wNodes[route[0]]) {
                ped.phase = 'to-car-graph';
                ped.targetRouteNodes = route;
                ped.targetRouteIdx = 0;
                ped.goalX = wNodes[route[0]].x;
                ped.goalZ = wNodes[route[0]].z;
              } else {
                ped.phase = 'to-car-lot';
                ped.goalX = doorPos.x;
                ped.goalZ = doorPos.z;
              }
              continue;
            }

            const nearestNode = this.findNearestWalkGraphNodeForPoint(ped.x, ped.z, 18);
            if (nearestNode !== undefined && wNodes[nearestNode]) {
              ped.phase = 'walk-graph';
              ped.graphPrevNodeId = undefined;
              ped.graphCurrNodeId = nearestNode;
              ped.goalX = wNodes[nearestNode].x;
              ped.goalZ = wNodes[nearestNode].z;
            } else {
              ped.phase = 'strolling';
              const ang = Math.random() * Math.PI * 2;
              ped.goalX = clamp(ped.x + Math.cos(ang) * (8 + Math.random() * 10), -MAP_HALF_X + 2, MAP_HALF_X - 2);
              ped.goalZ = clamp(ped.z + Math.sin(ang) * (8 + Math.random() * 10), -MAP_HALF_Z + 2, MAP_HALF_Z - 2);
            }
          } else if (ped.phase === 'to-car-graph') {
            const ownerActor = this.animatedActors.get(ped.ownerVehicleId);
            if (
              !ownerActor ||
              ownerActor.motion !== 'drive' ||
              ownerActor.parkingPhase !== 'parked' ||
              ownerActor.parkingLotId !== ped.ownerLotId
            ) {
              ped.phase = 'strolling';
              ped.lifeTimer = 20;
              continue;
            }
            const nextIdx = (ped.targetRouteIdx ?? 0) + 1;
            const route = ped.targetRouteNodes;
            if (route && nextIdx < route.length && wNodes[route[nextIdx]]) {
              ped.targetRouteIdx = nextIdx;
              ped.goalX = wNodes[route[nextIdx]].x;
              ped.goalZ = wNodes[route[nextIdx]].z;
            } else if (ped.returnCarDoorPos) {
              ped.phase = 'to-car-lot';
              ped.goalX = ped.returnCarDoorPos.x;
              ped.goalZ = ped.returnCarDoorPos.z;
            } else {
              ped.phase = 'strolling';
              ped.lifeTimer = 20;
            }
          } else if (ped.phase === 'to-car-lot') {
            const ownerTarget = this.currentTargets.find((t) => t.id === ped.ownerVehicleId);
            const ownerActor = this.animatedActors.get(ped.ownerVehicleId);
            if (
              !ownerTarget ||
              !ownerActor ||
              ownerActor.motion !== 'drive' ||
              ownerActor.parkingPhase !== 'parked' ||
              ownerActor.parkingLotId !== ped.ownerLotId
            ) {
              ped.phase = 'strolling';
              ped.lifeTimer = 20;
              continue;
            }
            ped.phase = 'entering-car';
            ped.fadeTimer = 0;
            ped.currentSpeed = 0;
            ped.strideBlend = 0;
            const doorSide = ownerTarget.kind === 'bus' ? 'right' : (ped.returnDoorSide ?? 'left');
            this.triggerVehicleDoor(ownerTarget.id, doorSide, 2.2);
            continue;
          } else if (ped.phase === 'walk-graph') {
            const currId = ped.graphCurrNodeId;
            const outEdges = currId !== undefined ? wEdges[currId] : undefined;
            if (outEdges && outEdges.length > 0) {
              const nonBacktrack = outEdges.filter((e) => e.toNodeId !== ped.graphPrevNodeId);
              const pool = nonBacktrack.length > 0 ? nonBacktrack : outEdges;
              const picked = pool[Math.floor(Math.random() * pool.length)];
              const nextNode = wNodes[picked.toNodeId];
              if (nextNode) {
                ped.graphPrevNodeId = currId;
                ped.graphCurrNodeId = picked.toNodeId;
                ped.goalX = nextNode.x;
                ped.goalZ = nextNode.z;
              } else {
                ped.phase = 'fading-out';
                ped.fadeTimer = 0;
              }
            } else {
              ped.phase = 'fading-out';
              ped.fadeTimer = 0;
            }
          } else if (ped.phase === 'strolling') {
            const ang = Math.random() * Math.PI * 2;
            ped.goalX = clamp(ped.x + Math.cos(ang) * (6 + Math.random() * 8), -MAP_HALF_X + 2, MAP_HALF_X - 2);
            ped.goalZ = clamp(ped.z + Math.sin(ang) * (6 + Math.random() * 8), -MAP_HALF_Z + 2, MAP_HALF_Z - 2);
          }
        }

        const ndx = ped.goalX - ped.x;
        const ndz = ped.goalZ - ped.z;
        const ndist = Math.hypot(ndx, ndz);
        if (ndist > 1e-3) {
          dirX = ndx / ndist;
          dirZ = ndz / ndist;
        }
      }

      // Brief courtesy yield for nearby moving vehicles
      let yieldForCar = false;
      for (const actor of this.animatedActors.values()) {
        if (actor.motion !== 'drive' || actor.currentSpeed < 0.45) continue;
        const dvx = actor.x - ped.x;
        const dvz = actor.z - ped.z;
        if (dvx * dvx + dvz * dvz > 36) continue;
        const fwdDot = dvx * Math.cos(actor.rotationY) - dvz * Math.sin(actor.rotationY);
        const sideDist = Math.abs(dvx * Math.sin(actor.rotationY) + dvz * Math.cos(actor.rotationY));
        if (fwdDot < 0 && fwdDot > -(actor.halfLen + 4.2) && sideDist < getActorHalfWidth(actor.kind) + 1.35) {
          yieldForCar = true;
          break;
        }
      }

      const targetSpeed = yieldForCar ? 0 : desiredSpeed;
      ped.currentSpeed = THREE.MathUtils.damp(ped.currentSpeed, targetSpeed, 7.5, stepDelta);

      const inLotDirectPhase =
        ped.phase === 'stepping-out' ||
        ped.phase === 'entering-building' ||
        ped.phase === 'exiting-building' ||
        ped.phase === 'to-car-lot';

      // Soft personal-space steering around other nearby walkers to prevent stacking/jitter
      if (!inLotDirectPhase && !yieldForCar) {
        const rightX = -dirZ;
        const rightZ = dirX;
        const minPeerDist = 0.62;
        for (let j = 0; j < this.spawnedLotPedestrians.length; j++) {
          if (j === i) continue;
          const other = this.spawnedLotPedestrians[j];
          if (other.phase === 'inside-building' || other.phase === 'fading-out') continue;
          const rx = ped.x - other.x;
          const rz = ped.z - other.z;
          const d = Math.hypot(rx, rz);
          if (d >= minPeerDist) continue;
          if (d <= 0.06) {
            const sideSign = ped.id < other.id ? 1 : -1;
            dirX += rightX * sideSign * 0.45;
            dirZ += rightZ * sideSign * 0.45;
          } else {
            const push = ((minPeerDist - d) / minPeerDist) * 0.35;
            dirX += (rx / d) * push;
            dirZ += (rz / d) * push;
          }
        }
        for (const [otherId, otherActor] of this.animatedActors.entries()) {
          if (otherActor.motion !== 'walk' || otherActor.buildingVisitPhase === 'inside') continue;
          const rx = ped.x - otherActor.x;
          const rz = ped.z - otherActor.z;
          const d = Math.hypot(rx, rz);
          if (d >= minPeerDist) continue;
          if (d <= 0.06) {
            const sideSign = ped.id < otherId ? 1 : -1;
            dirX += rightX * sideSign * 0.45;
            dirZ += rightZ * sideSign * 0.45;
          } else {
            const push = ((minPeerDist - d) / minPeerDist) * 0.35;
            dirX += (rx / d) * push;
            dirZ += (rz / d) * push;
          }
        }
        const dLen = Math.hypot(dirX, dirZ);
        if (dLen > 1e-4) {
          dirX /= dLen;
          dirZ /= dLen;
        }
      }

      // Smooth steering direction so blocked pedestrians skirt cleanly instead of flipping left/right
      if (ped.steerDirX === undefined || ped.steerDirZ === undefined) {
        ped.steerDirX = dirX;
        ped.steerDirZ = dirZ;
      } else {
        const sBlend = 1 - Math.exp(-8.5 * stepDelta);
        const sx = ped.steerDirX + (dirX - ped.steerDirX) * sBlend;
        const sz = ped.steerDirZ + (dirZ - ped.steerDirZ) * sBlend;
        const sLen = Math.hypot(sx, sz);
        if (sLen > 1e-4) {
          ped.steerDirX = sx / sLen;
          ped.steerDirZ = sz / sLen;
        }
      }

      const sideBias = Math.sin(ped.walkSeed * 13.7 + 1.1) >= 0 ? 1 : -1;
      const moveDist = ped.currentSpeed * stepDelta;
      const candX = ped.x + ped.steerDirX * moveDist;
      const candZ = ped.z + ped.steerDirZ * moveDist;
      let movedForward = 0;
      if (moveDist > 1e-4) {
        if (inLotDirectPhase || this.isLotPassengerSpotClear(candX, candZ)) {
          ped.x = candX;
          ped.z = candZ;
          movedForward = moveDist;
          ped.stallTimer = 0;
        } else {
          // Prefer a consistent per-pedestrian side when sliding around an obstacle
          const primaryX = ped.x - ped.steerDirZ * sideBias * moveDist * 0.9;
          const primaryZ = ped.z + ped.steerDirX * sideBias * moveDist * 0.9;
          const altX = ped.x + ped.steerDirZ * sideBias * moveDist * 0.9;
          const altZ = ped.z - ped.steerDirX * sideBias * moveDist * 0.9;
          if (this.isLotPassengerSpotClear(primaryX, primaryZ)) {
            ped.x = primaryX;
            ped.z = primaryZ;
            const prevDx = ped.steerDirX;
            ped.steerDirX = -ped.steerDirZ * sideBias;
            ped.steerDirZ = prevDx * sideBias;
            movedForward = moveDist * 0.7;
            ped.stallTimer = (ped.stallTimer ?? 0) + stepDelta * 0.5;
          } else if (this.isLotPassengerSpotClear(altX, altZ)) {
            ped.x = altX;
            ped.z = altZ;
            const prevDx = ped.steerDirX;
            ped.steerDirX = ped.steerDirZ * sideBias;
            ped.steerDirZ = -prevDx * sideBias;
            movedForward = moveDist * 0.7;
            ped.stallTimer = (ped.stallTimer ?? 0) + stepDelta * 0.5;
          } else {
            ped.currentSpeed = 0;
            ped.stallTimer = (ped.stallTimer ?? 0) + stepDelta;
            if (ped.phase === 'lot-exit') {
              ped.phase = 'strolling';
              ped.lifeTimer = Math.min(ped.lifeTimer, 8);
            }
          }
        }
      }

      // Escape persistent stalls (e.g. pinched against a stopped vehicle)
      if (!yieldForCar && !inLotDirectPhase && (ped.stallTimer ?? 0) > 2.2) {
        ped.stallTimer = 0;
        const route = ped.targetRouteNodes;
        if (
          (ped.phase === 'to-building-graph' || ped.phase === 'to-car-graph') &&
          route &&
          (ped.targetRouteIdx ?? 0) + 1 < route.length
        ) {
          const nextIdx = (ped.targetRouteIdx ?? 0) + 1;
          if (wNodes[route[nextIdx]]) {
            ped.targetRouteIdx = nextIdx;
            ped.goalX = wNodes[route[nextIdx]].x;
            ped.goalZ = wNodes[route[nextIdx]].z;
          }
        } else {
          const nearNode = this.findNearestWalkGraphNodeForPoint(ped.x, ped.z, 20);
          if (nearNode !== undefined && wNodes[nearNode]) {
            ped.goalX = wNodes[nearNode].x;
            ped.goalZ = wNodes[nearNode].z;
            if (ped.phase === 'strolling') {
              ped.phase = 'walk-graph';
              ped.graphCurrNodeId = nearNode;
              ped.graphPrevNodeId = undefined;
            }
          }
        }
      }

      const actualMoved = Math.hypot(ped.x - prevX, ped.z - prevZ);
      if (ped.currentSpeed > 0.12 && actualMoved > 0.008) {
        const targetRotY = Math.atan2(ped.steerDirX, ped.steerDirZ);
        let rotErr = targetRotY - ped.rotationY;
        while (rotErr > Math.PI) rotErr -= Math.PI * 2;
        while (rotErr < -Math.PI) rotErr += Math.PI * 2;
        ped.rotationY += rotErr * Math.min(1, 7.5 * stepDelta);
      }

      const targetY = this.getGroundPlacementHeight(ped.x, ped.z, 'pedestrian');
      ped.group.position.x = ped.x;
      ped.group.position.z = ped.z;
      ped.group.position.y = THREE.MathUtils.damp(ped.group.position.y, targetY, 12, stepDelta);
      ped.group.rotation.y = ped.rotationY;

      const pedRefs = ped.pedRefs;
      const heightInv = pedRefs ? 1 / pedRefs.heightScale : 1;
      const effectiveSpeed = yieldForCar
        ? 0
        : stepDelta > 1e-4
          ? Math.min(ped.currentSpeed, movedForward / stepDelta)
          : 0;
      const normSpeed = clamp(effectiveSpeed / Math.max(0.5, ped.speed), 0, 1.25);

      ped.strideBlend = THREE.MathUtils.damp(
        ped.strideBlend,
        yieldForCar ? 0 : normSpeed,
        9,
        stepDelta,
      );
      if (effectiveSpeed > 0.08) {
        ped.walkCycle += stepDelta * (3.95 * effectiveSpeed * heightInv);
      }

      if (pedRefs) {
        const sb = ped.strideBlend;
        const idleMix = Math.max(0, 1 - sb);
        const sinP = Math.sin(ped.walkCycle);
        const swingAmp = 0.54 * sb;
        const weightShift = Math.sin(ped.idleTime * 1.1 + ped.walkSeed) * 0.045 * idleMix;
        pedRefs.legL.rotation.x = sinP * swingAmp + weightShift * 0.7;
        pedRefs.legR.rotation.x = -sinP * swingAmp - weightShift * 0.9;
        const kneeLWalk =
          Math.max(0, Math.sin(ped.walkCycle - 0.5)) * 0.68 +
          Math.max(0, -Math.sin(ped.walkCycle + 0.55)) * 0.16;
        const kneeRWalk =
          Math.max(0, -Math.sin(ped.walkCycle - 0.5)) * 0.68 +
          Math.max(0, Math.sin(ped.walkCycle + 0.55)) * 0.16;
        pedRefs.kneeL.rotation.x = kneeLWalk * sb + Math.max(0, -weightShift) * 1.4 * idleMix;
        pedRefs.kneeR.rotation.x = kneeRWalk * sb + Math.max(0, weightShift) * 1.4 * idleMix;
        const idleArmSway = Math.sin(ped.idleTime * 1.3 + ped.walkSeed) * 0.028 * idleMix;
        pedRefs.armL.rotation.x = -sinP * 0.44 * sb + idleArmSway;
        pedRefs.armR.rotation.x = sinP * 0.44 * sb - idleArmSway;
        pedRefs.elbowL.rotation.x = -(0.16 + 0.14 * sb + Math.max(0, sinP) * 0.36 * sb);
        pedRefs.elbowR.rotation.x = -(0.16 + 0.14 * sb + Math.max(0, -sinP) * 0.36 * sb);
        const strideBob = Math.abs(sinP) * 0.036 * sb;
        const breathe = Math.sin(ped.idleTime * 2.1 + ped.walkSeed) * 0.006 * idleMix;
        pedRefs.upperBody.position.y = strideBob + breathe;
        pedRefs.upperBody.rotation.x =
          0.055 * sb + Math.sin(ped.idleTime * 1.1 + ped.walkSeed) * 0.012 * idleMix;
        pedRefs.upperBody.rotation.y = sinP * 0.075 * sb;
        pedRefs.upperBody.rotation.z =
          Math.cos(ped.walkCycle) * 0.022 * sb + weightShift * 0.45;
        pedRefs.head.rotation.y = Math.sin(ped.idleTime * 0.5 + ped.walkSeed) * (yieldForCar ? 0.45 : 0.12);
        pedRefs.head.rotation.x =
          -0.035 * sb + Math.sin(ped.idleTime * 2.1 + ped.walkSeed) * 0.015 * idleMix;
        pedRefs.head.rotation.z = Math.sin(ped.idleTime * 0.75 + ped.walkSeed) * 0.03 * idleMix;
      }
    }

    return active;
  }

  private getBusStopSlotWorldPos(
    stop: StreetTarget,
    slotIdx: number,
  ): { x: number; z: number; yaw: number } {
    const cosR = Math.cos(stop.rotationY);
    const sinR = Math.sin(stop.rotationY);
    const slots: ReadonlyArray<[number, number]> = [
      [-0.75, 0.25],
      [0.45, 0.28],
      [1.25, 0.88],
    ];
    const [lx, lz] = slots[slotIdx % slots.length];
    return {
      x: stop.position.x + lx * cosR + lz * sinR,
      z: stop.position.z - lx * sinR + lz * cosR,
      yaw: stop.rotationY,
    };
  }

  private spawnBusStopRider(stop: StreetTarget, slotIdx: number): void {
    const list = this.busStopWaitingRiders.get(stop.id) ?? [];
    const slotPos = this.getBusStopSlotWorldPos(stop, slotIdx);
    const maxAniso = this.getMaxAnisotropy();
    const id = `bs-rider-${++this.busStopRiderSeq}`;
    const group = createStreetTargetGroup(id, 'pedestrian', this.contactShadowTex, maxAniso);
    group.traverse((child) => {
      if ((child as THREE.Mesh).isMesh) {
        (child as THREE.Mesh).raycast = () => {};
      }
    });
    group.userData.isBusStopRider = true;
    attachLuxOverlayToObject(group, this.luxOverlayState);

    const groundY = this.getGroundPlacementHeight(slotPos.x, slotPos.z, 'pedestrian');
    group.position.set(slotPos.x, groundY, slotPos.z);
    group.rotation.y = slotPos.yaw + (Math.random() - 0.5) * 0.45;
    this.scene.add(group);

    list.push({
      id,
      group,
      pedRefs: group.userData.pedestrianRefs as PedestrianRigRefs | undefined,
      stopId: stop.id,
      slotIdx,
      x: slotPos.x,
      z: slotPos.z,
      rotationY: group.rotation.y,
      idleTime: Math.random() * 12,
      seed: Math.random() * Math.PI * 2,
      state: 'waiting',
      targetX: slotPos.x,
      targetZ: slotPos.z,
      speed: 1.28 + Math.random() * 0.35,
      walkCycle: Math.random() * Math.PI * 2,
      fadeTimer: 0,
      spawnAge: 0,
    });
    this.busStopWaitingRiders.set(stop.id, list);
  }

  private spawnBusAlightingPassengers(
    busId: string,
    busX: number,
    busZ: number,
    busRotY: number,
    stop: StreetTarget,
  ): void {
    const activeOutside = this.spawnedLotPedestrians.filter(
      (p) => p.phase !== 'inside-building',
    ).length;
    if (activeOutside >= (this.isMobile ? 18 : 34)) return;

    const maxAniso = this.getMaxAnisotropy();
    const busFwdX = Math.cos(busRotY);
    const busFwdZ = -Math.sin(busRotY);
    const busRightX = -busFwdZ;
    const busRightZ = busFwdX;
    const halfW = getActorHalfWidth('bus');
    const count = 1 + (Math.random() < 0.65 ? 1 : 0);

    for (let i = 0; i < count; i++) {
      const along = BUS_DOOR_LOCAL_X - i * 0.28;
      const sx = busX + busFwdX * along + busRightX * (halfW + 0.42);
      const sz = busZ + busFwdZ * along + busRightZ * (halfW + 0.42);
      const sidewalkGoalX = sx + busRightX * 1.45;
      const sidewalkGoalZ = sz + busRightZ * 1.45;
      const pedId = `bus-ped-${++this.lotPedestrianSeq}`;
      const group = createStreetTargetGroup(pedId, 'pedestrian', this.contactShadowTex, maxAniso);
      group.traverse((child) => {
        if ((child as THREE.Mesh).isMesh) {
          (child as THREE.Mesh).raycast = () => {};
        }
      });
      group.userData.isLotPassenger = true;
      attachLuxOverlayToObject(group, this.luxOverlayState);

      const groundY = this.getGroundPlacementHeight(sx, sz, 'pedestrian');
      const startYaw = Math.atan2(busRightX, busRightZ);
      group.position.set(sx, groundY, sz);
      group.rotation.y = startYaw;
      this.scene.add(group);

      const bldgPlan = this.planLotPassengerBuildingTarget(sidewalkGoalX, sidewalkGoalZ);
      this.spawnedLotPedestrians.push({
        id: pedId,
        group,
        pedRefs: group.userData.pedestrianRefs as PedestrianRigRefs | undefined,
        ownerVehicleId: busId,
        ownerLotId: stop.id,
        x: sx,
        z: sz,
        rotationY: startYaw,
        speed: 1.2 + Math.random() * 0.48,
        currentSpeed: 0,
        walkCycle: Math.random() * Math.PI * 2,
        strideBlend: 0,
        idleTime: Math.random() * 10,
        walkSeed: Math.random() * Math.PI * 2,
        phase: 'lot-exit',
        stepDirX: busRightX,
        stepDirZ: busRightZ,
        stepTimer: 0.4,
        goalX: sidewalkGoalX,
        goalZ: sidewalkGoalZ,
        targetBuildingId: bldgPlan?.buildingId,
        targetRouteNodes: bldgPlan?.routeNodes,
        targetRouteIdx: bldgPlan?.routeNodes ? 0 : undefined,
        targetSidewalkPos: bldgPlan?.sidewalkPos,
        targetDoorPos: bldgPlan?.doorPos,
        targetInsidePos: bldgPlan?.insidePos,
        lifeTimer: bldgPlan ? 150 : 55 + Math.random() * 45,
        spawnAge: 0,
        fadeTimer: 0,
      });
    }
  }

  private updateBusStopsAndAmbientPeds(stepDelta: number): boolean {
    let active = false;
    const busStops = this.currentTargets.filter((t) => t.kind === 'bus-stop');
    const validStopIds = new Set(busStops.map((s) => s.id));

    // Clean up riders from removed bus stops
    for (const [stopId, riders] of this.busStopWaitingRiders.entries()) {
      if (!validStopIds.has(stopId)) {
        for (const r of riders) {
          this.disposeGhostGroup(r.group);
        }
        this.busStopWaitingRiders.delete(stopId);
        this.busStopRefillTimers.delete(stopId);
      }
    }

    // Seed and refill waiting riders at each bus stop
    for (const stop of busStops) {
      let riders = this.busStopWaitingRiders.get(stop.id);
      if (!riders) {
        riders = [];
        this.busStopWaitingRiders.set(stop.id, riders);
        const initialCount = 1 + (Math.random() < 0.7 ? 1 : 0);
        for (let s = 0; s < initialCount; s++) {
          this.spawnBusStopRider(stop, s);
        }
        this.busStopRefillTimers.set(stop.id, 14 + Math.random() * 14);
        active = true;
      } else {
        const refill = (this.busStopRefillTimers.get(stop.id) ?? 18) - stepDelta;
        if (refill <= 0) {
          if (riders.length < 3) {
            const usedSlots = new Set(riders.map((r) => r.slotIdx));
            const openSlot = [0, 1, 2].find((idx) => !usedSlots.has(idx)) ?? 0;
            this.spawnBusStopRider(stop, openSlot);
            active = true;
          }
          this.busStopRefillTimers.set(stop.id, 16 + Math.random() * 16);
        } else {
          this.busStopRefillTimers.set(stop.id, refill);
        }
      }
    }

    // Animate waiting & boarding riders
    for (const [stopId, riders] of this.busStopWaitingRiders.entries()) {
      if (riders.length === 0) continue;
      active = true;
      for (let i = riders.length - 1; i >= 0; i--) {
        const rider = riders[i];
        if (rider.group.userData.simCulled && rider.state === 'waiting') continue;
        rider.spawnAge += stepDelta;
        rider.idleTime += stepDelta;

        if (rider.state === 'boarding') {
          const dx = rider.targetX - rider.x;
          const dz = rider.targetZ - rider.z;
          const dist = Math.hypot(dx, dz);
          if (dist < 0.45) {
            this.disposeGhostGroup(rider.group);
            riders.splice(i, 1);
            continue;
          } else {
            const step = Math.min(dist, rider.speed * stepDelta);
            rider.x += (dx / dist) * step;
            rider.z += (dz / dist) * step;
            rider.rotationY = Math.atan2(dx, dz);
            rider.walkCycle += step * 3.1;
            rider.group.position.set(
              rider.x,
              this.getGroundPlacementHeight(rider.x, rider.z, 'pedestrian'),
              rider.z,
            );
            rider.group.rotation.y = rider.rotationY;
            if (rider.pedRefs) {
              const s = Math.sin(rider.walkCycle);
              rider.pedRefs.legL.rotation.x = s * 0.48;
              rider.pedRefs.legR.rotation.x = -s * 0.48;
              rider.pedRefs.armL.rotation.x = -s * 0.35;
              rider.pedRefs.armR.rotation.x = s * 0.35;
              rider.pedRefs.upperBody.position.y = Math.abs(Math.cos(rider.walkCycle)) * 0.028;
            }
          }
        } else {
          // Gentle waiting idle animation facing the street
          if (rider.pedRefs) {
            const breathe = Math.sin(rider.idleTime * 1.6 + rider.seed) * 0.008;
            rider.pedRefs.upperBody.position.y = breathe;
            rider.pedRefs.legL.rotation.x = 0;
            rider.pedRefs.legR.rotation.x = 0;
            rider.pedRefs.armL.rotation.x = 0.04;
            rider.pedRefs.armR.rotation.x = -0.04;
            rider.pedRefs.head.rotation.y =
              Math.sin(rider.idleTime * 0.55 + rider.seed) * 0.35;
          }
        }
      }
      this.busStopWaitingRiders.set(stopId, riders);
    }

    return active;
  }

  private sampleGasTripInterval(): number {
    // 30-50 minutes in simulation seconds
    return 1800 + Math.random() * 1200;
  }

  private sampleInitialGasTripTimer(): number {
    // Stagger initial fuel levels across the fleet so individual cars still visit every 30-50 mins
    return 90 + Math.random() * 2910;
  }

  private clearActorGasState(actor: AnimatedActorState): void {
    actor.gasPhase = undefined;
    actor.gasStationId = undefined;
    actor.gasStationBayYaw = undefined;
    actor.gasExitLaneYaw = undefined;
    actor.gasDwellTimer = undefined;
    actor.gasPlannedEdges = undefined;
    actor.gasApproachTrimmedPoints = undefined;
    actor.gasOnFinalEdge = undefined;
    actor.gasEntryWaypoints = undefined;
    actor.gasReverseWaypoints = undefined;
    actor.gasReverseIdx = undefined;
    actor.gasReverseSegDist = undefined;
    actor.gasReverseStartYaw = undefined;
    actor.gasExitRejoinSubIdx = undefined;
    actor.gasStationPose = undefined;
  }

  private clearActorBuildingVisit(actor: AnimatedActorState): void {
    actor.buildingVisitPhase = undefined;
    actor.visitBuildingId = undefined;
    actor.visitBuildingPose = undefined;
    actor.visitDoorPos = undefined;
    actor.visitInsidePos = undefined;
    actor.visitSidewalkPos = undefined;
    actor.visitRouteNodes = undefined;
    actor.visitStepIdx = undefined;
    actor.visitDwellTimer = undefined;
    actor.visitStuckCount = undefined;
  }

  private isVisitBuildingValid(actor: AnimatedActorState): boolean {
    if (!actor.visitBuildingId || !actor.visitBuildingPose) return false;
    const bldg = this.currentTargets.find((t) => t.id === actor.visitBuildingId);
    if (!bldg) return false;
    return (
      Math.hypot(
        bldg.position.x - actor.visitBuildingPose.x,
        bldg.position.z - actor.visitBuildingPose.z,
      ) <= 0.05 && Math.abs(bldg.rotationY - actor.visitBuildingPose.rotationY) <= 0.02
    );
  }

  private tryAssignBuildingVisit(actorId: string, actor: AnimatedActorState): boolean {
    if (this.buildingEntrances.length === 0 || this.walkGraph.nodes.length === 0) {
      return false;
    }

    const { nodes, edges } = this.walkGraph;
    const nNodes = nodes.length;
    let startNodeId = -1;

    if (
      actor.walkCurrNodeId !== undefined &&
      actor.walkCurrNodeId >= 0 &&
      actor.walkCurrNodeId < nNodes &&
      edges[actor.walkCurrNodeId].length > 0 &&
      Math.hypot(nodes[actor.walkCurrNodeId].x - actor.x, nodes[actor.walkCurrNodeId].z - actor.z) < 12
    ) {
      startNodeId = actor.walkCurrNodeId;
    } else {
      let bestDist = Infinity;
      for (let i = 0; i < nNodes; i++) {
        if (edges[i].length === 0) continue;
        const d = Math.hypot(nodes[i].x - actor.x, nodes[i].z - actor.z);
        if (d < bestDist) {
          bestDist = d;
          startNodeId = i;
        }
      }
    }
    if (startNodeId < 0) return false;

    const dist = new Float64Array(nNodes).fill(Infinity);
    const parentNode = new Int32Array(nNodes).fill(-1);
    const visited = new Uint8Array(nNodes);
    dist[startNodeId] = 0;

    for (let iter = 0; iter < nNodes; iter++) {
      let u = -1;
      let bestD = Infinity;
      for (let i = 0; i < nNodes; i++) {
        if (!visited[i] && dist[i] < bestD) {
          bestD = dist[i];
          u = i;
        }
      }
      if (u < 0 || bestD === Infinity) break;
      visited[u] = 1;

      const uNode = nodes[u];
      for (const edge of edges[u]) {
        if (edge.isWrap) {
          const placement = this.resolvePedestrianWrapPlacement(actor, edge.toNodeId);
          if (placement.blockedByStatic) continue;
          const cand = bestD + 2.0;
          if (cand < dist[edge.toNodeId]) {
            dist[edge.toNodeId] = cand;
            parentNode[edge.toNodeId] = u;
          }
          continue;
        }
        const vNode = nodes[edge.toNodeId];
        const segLen = Math.hypot(vNode.x - uNode.x, vNode.z - uNode.z);
        const hits = this.countSegmentBuildingHits(uNode.x, uNode.z, vNode.x, vNode.z, 0.26);
        const cost = segLen + (hits > 0 ? 500 : 0);
        const cand = bestD + cost;
        if (cand < dist[edge.toNodeId]) {
          dist[edge.toNodeId] = cand;
          parentNode[edge.toNodeId] = u;
        }
      }
    }

    const visitorCounts = new Map<string, number>();
    for (const [otherId, other] of this.animatedActors.entries()) {
      if (otherId === actorId || other.motion !== 'walk') continue;
      if (
        other.visitBuildingId &&
        (other.buildingVisitPhase === 'approaching-building' ||
          other.buildingVisitPhase === 'entering-door' ||
          other.buildingVisitPhase === 'exiting-door')
      ) {
        visitorCounts.set(
          other.visitBuildingId,
          (visitorCounts.get(other.visitBuildingId) ?? 0) + 1,
        );
      }
    }

    const candidates: Array<{ entrance: BuildingEntranceSpec; score: number }> = [];
    for (const ent of this.buildingEntrances) {
      if (ent.walkNodeId < 0 || ent.walkNodeId >= nNodes) continue;
      const activeAtDoor = visitorCounts.get(ent.buildingId) ?? 0;
      if (activeAtDoor >= 2) continue;
      const d = dist[ent.walkNodeId];
      if (!Number.isFinite(d) || d >= 500) continue;
      const busyPenalty = activeAtDoor * 45;
      const distPref = d < 6 ? 12 : d > 75 ? (d - 75) * 0.6 : 0;
      candidates.push({
        entrance: ent,
        score: distPref + busyPenalty + Math.random() * 35,
      });
    }
    if (candidates.length === 0) return false;
    candidates.sort((a, b) => a.score - b.score);
    const picked = candidates[0].entrance;

    const routeNodes: number[] = [];
    let cur = picked.walkNodeId;
    let guard = 0;
    while (cur !== startNodeId && guard < nNodes + 2) {
      routeNodes.push(cur);
      const pn = parentNode[cur];
      if (pn < 0) return false;
      cur = pn;
      guard++;
    }
    routeNodes.push(startNodeId);
    routeNodes.reverse();

    if (routeNodes.length > 1) {
      const n0 = nodes[routeNodes[0]];
      const edge01 = edges[routeNodes[0]]?.find((e) => e.toNodeId === routeNodes[1]);
      if (!edge01?.isWrap && Math.hypot(n0.x - actor.x, n0.z - actor.z) < 0.65) {
        routeNodes.shift();
      }
    }

    const firstId = routeNodes.shift();
    actor.buildingVisitPhase = 'approaching-building';
    actor.visitBuildingId = picked.buildingId;
    actor.visitBuildingPose = {
      x: picked.buildingPos.x,
      z: picked.buildingPos.z,
      rotationY: picked.buildingPos.rotY,
    };
    actor.visitDoorPos = { ...picked.doorPos };
    actor.visitInsidePos = { ...picked.insidePos };
    actor.visitSidewalkPos = { ...picked.sidewalkPos };
    actor.visitRouteNodes = routeNodes;
    actor.visitStepIdx = 0;
    actor.visitStuckCount = 0;

    actor.crossingWaypoints = undefined;
    actor.crossingStepIdx = 0;
    actor.crossingCurbPaused = false;
    actor.walkPauseTimer = 0;

    if (firstId !== undefined) {
      const prevId = actor.walkCurrNodeId;
      actor.walkPrevNodeId = prevId;
      actor.walkCurrNodeId = firstId;
      const firstEdge =
        prevId !== undefined
          ? edges[prevId]?.find((e) => e.toNodeId === firstId)
          : undefined;
      actor.walkIsCrosswalk = firstEdge?.isCrosswalk ?? false;
      actor.walkGoalX = nodes[firstId].x;
      actor.walkGoalZ = nodes[firstId].z;
    } else {
      actor.buildingVisitPhase = 'entering-door';
      actor.visitStepIdx = 0;
      actor.walkIsCrosswalk = false;
      actor.walkGoalX = picked.sidewalkPos.x;
      actor.walkGoalZ = picked.sidewalkPos.z;
    }
    return true;
  }

  private updateRoadDrivewayCurbs(targets: StreetTarget[]): void {
    const connectors = this.roadConnectorEntries;
    for (const road of targets) {
      if (road.kind !== 'road-2lane') continue;
      const roadGroup = this.targetGroups.get(road.id);
      if (!roadGroup) continue;

      const prevCutGroup = roadGroup.userData.curbCutGroup as THREE.Group | undefined;
      if (prevCutGroup) {
        roadGroup.remove(prevCutGroup);
        prevCutGroup.traverse((child) => {
          if (child instanceof THREE.Mesh && child.geometry) {
            child.geometry.dispose();
          }
        });
        roadGroup.userData.curbCutGroup = undefined;
      }

      const rCos = Math.cos(road.rotationY);
      const rSin = Math.sin(road.rotationY);
      const halfL = road.length && road.length > 0 ? road.length * 0.5 : 4.0;

      const curbMeshes: THREE.Mesh[] = [];
      for (const child of roadGroup.children) {
        if (child instanceof THREE.Mesh && child.userData.roadCurbSide !== undefined) {
          curbMeshes.push(child);
        }
      }
      if (curbMeshes.length === 0) continue;

      let newCutGroup: THREE.Group | undefined;

      for (const curb of curbMeshes) {
        const side = curb.userData.roadCurbSide as number;
        const halfW = (curb.userData.roadHalfW as number | undefined) ?? getStraightRoadWidth(road.lanesPerDirection) * 0.5;
        const curbLz = side * (halfW + 0.12);
        const cuts: Array<[number, number]> = [];

        for (const conn of connectors) {
          let minLx = Infinity;
          let maxLx = -Infinity;
          let minLz = Infinity;
          let maxLz = -Infinity;
          for (const w of conn.corners) {
            const dx = w.x - road.position.x;
            const dz = w.z - road.position.z;
            const rlx = dx * rCos - dz * rSin;
            const rlz = dx * rSin + dz * rCos;
            if (rlx < minLx) minLx = rlx;
            if (rlx > maxLx) maxLx = rlx;
            if (rlz < minLz) minLz = rlz;
            if (rlz > maxLz) maxLz = rlz;
          }
          if (minLz <= curbLz + 0.35 && maxLz >= curbLz - 0.35) {
            const c0 = Math.max(-halfL, minLx);
            const c1 = Math.min(halfL, maxLx);
            if (c1 - c0 > 0.05) {
              cuts.push([c0, c1]);
            }
          }
        }

        // Also cut straight road curb across any recessed bus-stop pull-out bay opening
        for (const t of targets) {
          if (t.kind !== 'bus-stop') continue;
          const bCos = Math.cos(t.rotationY);
          const bSin = Math.sin(t.rotationY);
          const bayCorners: Array<[number, number]> = [
            [-BUS_BAY_HALF_OUTER, 3.2],
            [BUS_BAY_HALF_OUTER, 3.2],
            [BUS_BAY_HALF_OUTER, 4.05],
            [-BUS_BAY_HALF_OUTER, 4.05],
          ];
          let minLx = Infinity;
          let maxLx = -Infinity;
          let minLz = Infinity;
          let maxLz = -Infinity;
          for (const [blx, blz] of bayCorners) {
            const wx = t.position.x + blx * bCos + blz * bSin;
            const wz = t.position.z - blx * bSin + blz * bCos;
            const dx = wx - road.position.x;
            const dz = wz - road.position.z;
            const rlx = dx * rCos - dz * rSin;
            const rlz = dx * rSin + dz * rCos;
            if (rlx < minLx) minLx = rlx;
            if (rlx > maxLx) maxLx = rlx;
            if (rlz < minLz) minLz = rlz;
            if (rlz > maxLz) maxLz = rlz;
          }
          if (minLz <= curbLz + 0.4 && maxLz >= curbLz - 0.4) {
            const c0 = Math.max(-halfL, minLx);
            const c1 = Math.min(halfL, maxLx);
            if (c1 - c0 > 0.05) {
              cuts.push([c0, c1]);
            }
          }
        }

        if (cuts.length === 0) {
          curb.visible = true;
          continue;
        }

        curb.visible = false;
        cuts.sort((a, b) => a[0] - b[0]);
        const merged: Array<[number, number]> = [];
        for (const interval of cuts) {
          const last = merged[merged.length - 1];
          if (last && interval[0] <= last[1] + 0.02) {
            last[1] = Math.max(last[1], interval[1]);
          } else {
            merged.push([interval[0], interval[1]]);
          }
        }

        if (!newCutGroup) {
          newCutGroup = new THREE.Group();
          roadGroup.add(newCutGroup);
          roadGroup.userData.curbCutGroup = newCutGroup;
        }

        let cursor = -halfL;
        for (const [c0, c1] of merged) {
          if (c0 - cursor > 0.05) {
            const segW = c0 - cursor;
            const mesh = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.135, 0.24), curb.material);
            mesh.position.set(cursor + segW * 0.5, 0.0675, curbLz);
            mesh.receiveShadow = true;
            newCutGroup.add(mesh);
          }
          cursor = Math.max(cursor, c1);
        }
        if (halfL - cursor > 0.05) {
          const segW = halfL - cursor;
          const mesh = new THREE.Mesh(new THREE.BoxGeometry(segW, 0.135, 0.24), curb.material);
          mesh.position.set(cursor + segW * 0.5, 0.0675, curbLz);
          mesh.receiveShadow = true;
          newCutGroup.add(mesh);
        }
      }
    }
  }

  private toLotWorld(
    lot: StreetTarget,
    lx: number,
    lz: number,
  ): { x: number; z: number } {
    const cosL = Math.cos(lot.rotationY);
    const sinL = Math.sin(lot.rotationY);
    return {
      x: lot.position.x + lx * cosL + lz * sinL,
      z: lot.position.z - lx * sinL + lz * cosL,
    };
  }

  private findParkingLotAtPoint(wx: number, wz: number): StreetTarget | null {
    for (let i = 0; i < this.currentTargets.length; i++) {
      const lot = this.currentTargets[i];
      if (lot.kind !== 'parking-lot') continue;
      const dx = wx - lot.position.x;
      const dz = wz - lot.position.z;
      if (dx * dx + dz * dz > 235) continue;
      const cosL = Math.cos(lot.rotationY);
      const sinL = Math.sin(lot.rotationY);
      const lx = dx * cosL - dz * sinL;
      const lz = dx * sinL + dz * cosL;
      const inMainLot = Math.abs(lx) <= 12.5 && lz >= -6.3 && lz <= 6.3;
      const inApron = Math.abs(lx) <= 2.75 && lz > 6.3 && lz <= 9.0;
      if (inMainLot || inApron) {
        return lot;
      }
    }
    return null;
  }

  private findNearestRoadConnectionForLot(
    lot: StreetTarget,
    myHalfW: number,
    forwardBiasSign: -1 | 1,
    laneOffsetX = 0,
  ): {
    fromNodeId: number;
    edge: RoadGraphEdge;
    pIdx: number;
    point: { x: number; z: number };
    distMouth: number;
  } | null {
    const { nodes, edges } = this.roadGraph;
    if (nodes.length === 0) return null;

    const mouth = this.toLotWorld(lot, laneOffsetX, 6.1);
    const apronApproach = this.toLotWorld(lot, laneOffsetX, 8.2);
    let best: {
      fromNodeId: number;
      edge: RoadGraphEdge;
      pIdx: number;
      point: { x: number; z: number };
      distMouth: number;
      score: number;
    } | null = null;

    for (let uId = 0; uId < nodes.length; uId++) {
      const startNode = nodes[uId];
      const outEdges = edges[uId];
      for (const edge of outEdges) {
        if (edge.isWrap || edge.isUTurn || edge.points.length === 0) continue;
        let prevX = startNode.x;
        let prevZ = startNode.z;
        for (let pIdx = 0; pIdx < edge.points.length; pIdx++) {
          const pt = edge.points[pIdx];
          const abX = pt.x - prevX;
          const abZ = pt.z - prevZ;
          const lenSq = abX * abX + abZ * abZ;
          if (lenSq > 1e-4) {
            const len = Math.sqrt(lenSq);
            const rawT = clamp(
              ((mouth.x - prevX) * abX + (mouth.z - prevZ) * abZ) / lenSq,
              0,
              1,
            );
            const projX = prevX + abX * rawT;
            const projZ = prevZ + abZ * rawT;
            const distMouth = Math.hypot(projX - mouth.x, projZ - mouth.z);
            if (distMouth <= 15.0) {
              const biasedT = clamp(rawT + (forwardBiasSign * 1.2) / len, 0.04, 0.96);
              const px = prevX + abX * biasedT;
              const pz = prevZ + abZ * biasedT;

              let insideIntersection = false;
              for (const inter of this.intersectionEntries) {
                if (Math.hypot(px - inter.x, pz - inter.z) < 5.5) {
                  insideIntersection = true;
                  break;
                }
              }
              if (
                !insideIntersection &&
                this.countSegmentBuildingHits(
                  px,
                  pz,
                  apronApproach.x,
                  apronApproach.z,
                  myHalfW + 0.35,
                  lot.id,
                ) === 0
              ) {
                const score = distMouth;
                if (!best || score < best.score) {
                  best = {
                    fromNodeId: uId,
                    edge,
                    pIdx,
                    point: { x: px, z: pz },
                    distMouth,
                    score,
                  };
                }
              }
            }
          }
          prevX = pt.x;
          prevZ = pt.z;
        }
      }
    }

    return best;
  }

  private toGasStationWorld(
    station: StreetTarget,
    lx: number,
    lz: number,
  ): { x: number; z: number } {
    const cosR = Math.cos(station.rotationY);
    const sinR = Math.sin(station.rotationY);
    return {
      x: station.position.x + lx * cosR + lz * sinR,
      z: station.position.z - lx * sinR + lz * cosR,
    };
  }

  private findGasStationAtPoint(wx: number, wz: number): StreetTarget | null {
    for (let i = 0; i < this.currentTargets.length; i++) {
      const st = this.currentTargets[i];
      if (st.kind !== 'building-gas-station') continue;
      const w = st.width ?? 11.4;
      const l = st.length ?? 7.8;
      const dx = wx - st.position.x;
      const dz = wz - st.position.z;
      const maxR = Math.hypot(w * 0.5, l * 0.5) + 3.0;
      if (dx * dx + dz * dz > maxR * maxR) continue;
      const cosR = Math.cos(st.rotationY);
      const sinR = Math.sin(st.rotationY);
      const lx = dx * cosR - dz * sinR;
      const lz = dx * sinR + dz * cosR;
      const lScale = l / 7.8;
      if (Math.abs(lx) <= w * 0.52 && lz >= -0.95 * lScale && lz <= l * 0.5 + 1.0) {
        return st;
      }
    }
    return null;
  }

  private findNearestRoadConnectionForGasStation(
    station: StreetTarget,
    myHalfW: number,
    forwardBiasSign: -1 | 1,
  ): {
    fromNodeId: number;
    edge: RoadGraphEdge;
    pIdx: number;
    point: { x: number; z: number };
    distMouth: number;
    laneDirX: number;
    laneDirZ: number;
    connector: RoadConnectorEntry;
  } | null {
    const { nodes, edges } = this.roadGraph;
    if (nodes.length === 0) return null;

    const connEntry = this.roadConnectorEntries.find(
      (c) => c.ownerId === station.id && c.kind === 'gas-station-driveway',
    );
    if (!connEntry) return null;

    const sinR = Math.sin(station.rotationY);
    const cosR = Math.cos(station.rotationY);
    // Require open front pump apron connection (+Z local) so cars never enter through curbs or rear kiosk
    if (connEntry.dirX * sinR + connEntry.dirZ * cosR < 0.7) {
      return null;
    }

    const halfL = (station.length ?? 7.8) * 0.5;
    const apronOutside = this.toGasStationWorld(
      station,
      0,
      halfL + Math.min(1.5, Math.max(0.5, connEntry.length * 0.5)),
    );
    const refX = connEntry.endX;
    const refZ = connEntry.endZ;

    let best: {
      fromNodeId: number;
      edge: RoadGraphEdge;
      pIdx: number;
      point: { x: number; z: number };
      distMouth: number;
      laneDirX: number;
      laneDirZ: number;
      connector: RoadConnectorEntry;
      score: number;
    } | null = null;

    for (let uId = 0; uId < nodes.length; uId++) {
      const startNode = nodes[uId];
      const outEdges = edges[uId];
      for (const edge of outEdges) {
        if (edge.isWrap || edge.isUTurn || edge.points.length === 0) continue;
        let prevX = startNode.x;
        let prevZ = startNode.z;
        for (let pIdx = 0; pIdx < edge.points.length; pIdx++) {
          const pt = edge.points[pIdx];
          const abX = pt.x - prevX;
          const abZ = pt.z - prevZ;
          const lenSq = abX * abX + abZ * abZ;
          if (lenSq > 1e-4) {
            const len = Math.sqrt(lenSq);
            const rawT = clamp(
              ((refX - prevX) * abX + (refZ - prevZ) * abZ) / lenSq,
              0,
              1,
            );
            const projX = prevX + abX * rawT;
            const projZ = prevZ + abZ * rawT;
            const distMouth = Math.hypot(projX - refX, projZ - refZ);
            if (distMouth <= 11.0) {
              const biasedT = clamp(rawT + (forwardBiasSign * 1.1) / len, 0.06, 0.94);
              const px = prevX + abX * biasedT;
              const pz = prevZ + abZ * biasedT;

              let insideIntersection = false;
              for (const inter of this.intersectionEntries) {
                if (Math.hypot(px - inter.x, pz - inter.z) < 5.5) {
                  insideIntersection = true;
                  break;
                }
              }
              if (
                !insideIntersection &&
                this.countSegmentBuildingHits(
                  px,
                  pz,
                  apronOutside.x,
                  apronOutside.z,
                  myHalfW + 0.3,
                  station.id,
                ) === 0
              ) {
                const score = distMouth;
                if (!best || score < best.score) {
                  best = {
                    fromNodeId: uId,
                    edge,
                    pIdx,
                    point: { x: px, z: pz },
                    distMouth,
                    laneDirX: abX / len,
                    laneDirZ: abZ / len,
                    connector: connEntry,
                    score,
                  };
                }
              }
            }
          }
          prevX = pt.x;
          prevZ = pt.z;
        }
      }
    }

    return best;
  }

  private tryAssignGasTrip(actorId: string, actor: AnimatedActorState): boolean {
    if (
      actor.motion !== 'drive' ||
      (actor.kind !== 'sedan' && actor.kind !== 'van') ||
      actor.seekingRoad ||
      actor.parkingPhase !== undefined ||
      actor.gasPhase !== undefined ||
      actor.graphNodeId === undefined
    ) {
      return false;
    }

    const { nodes, edges } = this.roadGraph;
    const nNodes = nodes.length;
    if (nNodes === 0 || actor.graphNodeId >= nNodes) return false;

    const stations = this.currentTargets.filter((t) => t.kind === 'building-gas-station');
    if (stations.length === 0) return false;

    const busyStations = new Set<string>();
    for (const [otherId, other] of this.animatedActors.entries()) {
      if (otherId === actorId) continue;
      if (other.gasPhase && other.gasStationId) {
        busyStations.add(other.gasStationId);
      }
    }

    const dist = new Float64Array(nNodes).fill(Infinity);
    const parentNode = new Int32Array(nNodes).fill(-1);
    const parentEdge: Array<RoadGraphEdge | null> = new Array(nNodes).fill(null);
    const visited = new Uint8Array(nNodes);
    dist[actor.graphNodeId] = 0;

    for (let iter = 0; iter < nNodes; iter++) {
      let u = -1;
      let bestD = Infinity;
      for (let i = 0; i < nNodes; i++) {
        if (!visited[i] && dist[i] < bestD) {
          bestD = dist[i];
          u = i;
        }
      }
      if (u < 0 || bestD === Infinity) break;
      visited[u] = 1;

      const uNode = nodes[u];
      for (const edge of edges[u]) {
        let edgeCost = 0;
        if (edge.isWrap) {
          edgeCost = 5.0;
        } else {
          let px = uNode.x;
          let pz = uNode.z;
          for (const pt of edge.points) {
            edgeCost += Math.hypot(pt.x - px, pt.z - pz);
            px = pt.x;
            pz = pt.z;
          }
          if (edge.isUTurn) edgeCost += 500;
        }
        const cand = bestD + edgeCost;
        if (cand < dist[edge.toNodeId]) {
          dist[edge.toNodeId] = cand;
          parentNode[edge.toNodeId] = u;
          parentEdge[edge.toNodeId] = edge;
        }
      }
    }

    const myHalfW = getActorHalfWidth(actor.kind);
    const candidates: Array<{
      station: StreetTarget;
      conn: NonNullable<ReturnType<StreetSimulatorScene['findNearestRoadConnectionForGasStation']>>;
      score: number;
    }> = [];

    for (const station of stations) {
      if (busyStations.has(station.id)) continue;
      const conn = this.findNearestRoadConnectionForGasStation(station, myHalfW, -1);
      if (!conn || dist[conn.fromNodeId] === Infinity) continue;

      candidates.push({
        station,
        conn,
        score: dist[conn.fromNodeId] + conn.distMouth * 4.0 + Math.random() * 14.0,
      });
    }

    if (candidates.length === 0) return false;
    candidates.sort((a, b) => a.score - b.score);
    const picked = candidates[0];

    const plannedEdges: RoadGraphEdge[] = [];
    let cur = picked.conn.fromNodeId;
    let guard = 0;
    while (cur !== actor.graphNodeId && guard < nNodes + 2) {
      const pe = parentEdge[cur];
      const pn = parentNode[cur];
      if (!pe || pn < 0) {
        return false;
      }
      plannedEdges.push(pe);
      cur = pn;
      guard++;
    }
    plannedEdges.reverse();
    plannedEdges.push(picked.conn.edge);

    const { station, conn } = picked;
    const sw = station.width ?? 11.4;
    const sl = station.length ?? 7.8;
    const lScale = sl / 7.8;
    const halfL = sl * 0.5;
    const bayZ = 1.35 * lScale;
    const aisleX = (1.32 / 11.4) * sw * (Math.random() < 0.5 ? -1 : 1);

    const entryWaypoints: Array<{ x: number; z: number }> = [
      this.toGasStationWorld(
        station,
        0,
        halfL + Math.min(1.6, Math.max(0.65, conn.connector.length * 0.5)),
      ),
      this.toGasStationWorld(station, aisleX, halfL - 0.15),
      this.toGasStationWorld(station, aisleX, bayZ),
      this.toGasStationWorld(station, 0, bayZ),
    ];

    const trimmedPoints = [...conn.edge.points.slice(0, conn.pIdx), conn.point];
    const cosR = Math.cos(station.rotationY);
    const sinR = Math.sin(station.rotationY);

    actor.gasPhase = 'approaching-station';
    actor.gasStationId = station.id;
    actor.gasStationBayYaw = Math.atan2(cosR, -sinR);
    actor.gasStationPose = {
      x: station.position.x,
      z: station.position.z,
      rotationY: station.rotationY,
      width: sw,
      length: sl,
    };
    actor.gasPlannedEdges = plannedEdges;
    actor.gasApproachTrimmedPoints = trimmedPoints;
    actor.gasOnFinalEdge = false;
    actor.gasEntryWaypoints = entryWaypoints;
    actor.roundaboutTargetSteps = 1;
    return true;
  }

  private tryAssignParkingTrip(actorId: string, actor: AnimatedActorState): boolean {
    if (
      actor.motion !== 'drive' ||
      (actor.kind !== 'sedan' && actor.kind !== 'van') ||
      actor.seekingRoad ||
      actor.parkingPhase !== undefined ||
      actor.gasPhase !== undefined ||
      actor.graphNodeId === undefined
    ) {
      return false;
    }

    const { nodes, edges } = this.roadGraph;
    const nNodes = nodes.length;
    if (nNodes === 0 || actor.graphNodeId >= nNodes) return false;

    const lots = this.currentTargets.filter((t) => t.kind === 'parking-lot');
    if (lots.length === 0) return false;

    const reservedStalls = new Set<string>();
    for (const [otherId, other] of this.animatedActors.entries()) {
      if (otherId === actorId) continue;
      if (other.parkingPhase && other.parkingLotId && other.parkingStallIdx !== undefined) {
        reservedStalls.add(`${other.parkingLotId}::${other.parkingStallIdx}`);
      }
    }

    // Dijkstra shortest paths on roadGraph starting from actor.graphNodeId
    const dist = new Float64Array(nNodes).fill(Infinity);
    const parentNode = new Int32Array(nNodes).fill(-1);
    const parentEdge: Array<RoadGraphEdge | null> = new Array(nNodes).fill(null);
    const visited = new Uint8Array(nNodes);
    dist[actor.graphNodeId] = 0;

    for (let iter = 0; iter < nNodes; iter++) {
      let u = -1;
      let bestD = Infinity;
      for (let i = 0; i < nNodes; i++) {
        if (!visited[i] && dist[i] < bestD) {
          bestD = dist[i];
          u = i;
        }
      }
      if (u < 0 || bestD === Infinity) break;
      visited[u] = 1;

      const uNode = nodes[u];
      for (const edge of edges[u]) {
        let edgeCost = 0;
        if (edge.isWrap) {
          edgeCost = 5.0;
        } else {
          let px = uNode.x;
          let pz = uNode.z;
          for (const pt of edge.points) {
            edgeCost += Math.hypot(pt.x - px, pt.z - pz);
            px = pt.x;
            pz = pt.z;
          }
          if (edge.isUTurn) edgeCost += 500;
        }
        const cand = bestD + edgeCost;
        if (cand < dist[edge.toNodeId]) {
          dist[edge.toNodeId] = cand;
          parentNode[edge.toNodeId] = u;
          parentEdge[edge.toNodeId] = edge;
        }
      }
    }

    const myHalfW = getActorHalfWidth(actor.kind);
    const candidates: Array<{
      lot: StreetTarget;
      stall: ParkingStallSpec;
      conn: NonNullable<ReturnType<StreetSimulatorScene['findNearestRoadConnectionForLot']>>;
      score: number;
    }> = [];

    for (const lot of lots) {
      const openStalls = getParkingLotOpenStalls(lot.id).filter(
        (s) => !reservedStalls.has(`${lot.id}::${s.idx}`),
      );
      if (openStalls.length === 0) continue;

      const conn = this.findNearestRoadConnectionForLot(lot, myHalfW, -1, 1.25);
      if (!conn || dist[conn.fromNodeId] === Infinity) continue;

      // Prefer stalls evenly across the 16-bay lot (front/back rows)
      const chosenStall = openStalls[Math.floor(Math.random() * openStalls.length)];

      candidates.push({
        lot,
        stall: chosenStall,
        conn,
        score: dist[conn.fromNodeId] + conn.distMouth * 4.0 + Math.random() * 12.0,
      });
    }

    if (candidates.length === 0) return false;
    candidates.sort((a, b) => a.score - b.score);
    const picked = candidates[0];

    const plannedEdges: RoadGraphEdge[] = [];
    let cur = picked.conn.fromNodeId;
    let guard = 0;
    while (cur !== actor.graphNodeId && guard < nNodes + 2) {
      const pe = parentEdge[cur];
      const pn = parentNode[cur];
      if (!pe || pn < 0) {
        return false;
      }
      plannedEdges.push(pe);
      cur = pn;
      guard++;
    }
    plannedEdges.reverse();
    plannedEdges.push(picked.conn.edge);

    const { lot, stall, conn } = picked;
    // Right-hand IN lane is at lx = +1.25; drive to cross-aisle (lz = 0), align with stall.x, then pull in
    const signZ = stall.z >= 0 ? 1 : -1;
    const stallTargetZ = actor.kind === 'van' ? 3.55 * signZ : stall.z;
    const entryWaypoints: Array<{ x: number; z: number }> = [
      this.toLotWorld(lot, 1.25, 8.2),
      this.toLotWorld(lot, 1.25, 5.6),
      this.toLotWorld(lot, 1.25, 0.0),
      this.toLotWorld(lot, stall.x, 0.35 * signZ),
      this.toLotWorld(lot, stall.x, stallTargetZ),
    ];

    const trimmedPoints = [...conn.edge.points.slice(0, conn.pIdx), conn.point];

    actor.parkingPhase = 'approaching-lot';
    actor.parkingLotId = lot.id;
    actor.parkingStallIdx = stall.idx;
    actor.parkingStallYaw = stall.inwardYaw + lot.rotationY;
    // Default exit aisle yaw heading from stall toward the right-hand OUT lane at lx = -1.25
    const exitDirX = stall.x < -1.25 ? 1 : -1;
    actor.parkingExitAisleYaw = Math.atan2(
      exitDirX * Math.sin(lot.rotationY),
      exitDirX * Math.cos(lot.rotationY),
    );
    actor.parkingLotPose = {
      x: lot.position.x,
      z: lot.position.z,
      rotationY: lot.rotationY,
    };
    actor.parkingPlannedEdges = plannedEdges;
    actor.parkingApproachTrimmedPoints = trimmedPoints;
    actor.parkingOnFinalEdge = false;
    actor.parkingEntryWaypoints = entryWaypoints;
    actor.roundaboutTargetSteps = 1;
    return true;
  }

  private getWrapEdgeForNode(nodeId: number | undefined): RoadGraphEdge | null {
    if (nodeId === undefined) return null;
    const outEdges = this.roadGraph.edges[nodeId];
    if (!outEdges || outEdges.length === 0) return null;
    const wrapEdge = outEdges.find((e) => e.isWrap);
    if (!wrapEdge) return null;
    const hasRegularExit = outEdges.some((e) => !e.isWrap && !e.isUTurn);
    return hasRegularExit ? null : wrapEdge;
  }

  private resolveWrapPlacement(
    actorId: string,
    actor: AnimatedActorState,
    destNodeId: number,
  ): { clear: boolean; x: number; z: number } {
    const { nodes, edges } = this.roadGraph;
    const dest = nodes[destNodeId];
    if (!dest) return { clear: false, x: actor.x, z: actor.z };

    const myHalfW = getActorHalfWidth(actor.kind);
    let maxOutSegLen = 8.0;
    const destOutEdges = edges[destNodeId];
    if (destOutEdges && destOutEdges.length > 0 && destOutEdges[0].points.length > 0) {
      let px = dest.x;
      let pz = dest.z;
      let len = 0;
      for (const pt of destOutEdges[0].points) {
        len += Math.hypot(pt.x - px, pt.z - pz);
        px = pt.x;
        pz = pt.z;
      }
      if (len > 0.1) maxOutSegLen = len;
    }

    let maxStopInset = Infinity;
    for (const ctrl of this.trafficControllers) {
      const relX = ctrl.cx - dest.x;
      const relZ = ctrl.cz - dest.z;
      const fwdToInt = relX * dest.dirX + relZ * dest.dirZ;
      if (fwdToInt <= 0 || fwdToInt >= 26.0) continue;
      const latToInt = Math.abs(relX * -dest.dirZ + relZ * dest.dirX);
      if (latToInt > 4.25) continue;
      const roomBeforeBar = fwdToInt - ctrl.stopBarDist - actor.halfLen - 0.35;
      if (roomBeforeBar < maxStopInset) maxStopInset = roomBeforeBar;
    }

    const idealInset = clamp(
      Math.min(actor.halfLen, maxOutSegLen - 0.65, maxStopInset),
      0,
      actor.halfLen,
    );
    const candidateInsets: number[] = [];
    if (idealInset > 0.25) candidateInsets.push(idealInset);
    if (idealInset > 1.2) candidateInsets.push(idealInset * 0.5);
    candidateInsets.push(0);

    const isSpawnClearAt = (sx: number, sz: number): boolean => {
      for (const t of this.vehicleTargets) {
        if (t.id === actorId) continue;
        const other = this.animatedActors.get(t.id);
        if (other?.parkingPhase === 'parked' || other?.gasPhase === 'fueling' || isBusTuckedInBay(other)) continue;
        const { x: ox, z: oz } = getActorVisualXZ(other, t.position.x, t.position.z);
        const oRotY = other ? other.rotationY : t.rotationY;
        const ofx = Math.cos(oRotY);
        const ofz = -Math.sin(oRotY);
        const otherHalfLen = other ? other.halfLen : getActorHalfLength(t.kind);
        const otherHalfW = getActorHalfWidth(t.kind);

        const dx = ox - sx;
        const dz = oz - sz;
        const relFwd = dx * dest.dirX + dz * dest.dirZ;
        const lat = Math.abs(dx * -dest.dirZ + dz * dest.dirX);

        const dotH = dest.dirX * ofx + dest.dirZ * ofz;
        const sinH = Math.sqrt(Math.max(0, 1 - dotH * dotH));
        const oProjL = otherHalfLen * Math.abs(dotH) + otherHalfW * sinH;
        const oProjW = otherHalfLen * sinH + otherHalfW * Math.abs(dotH);

        if (lat < myHalfW + oProjW + 0.45) {
          const isHeavy = actor.kind === 'bus' || actor.kind === 'truck';
          const minClearFront = actor.halfLen + oProjL + (isHeavy ? 0.3 : 0.25);
          const minClearRear = actor.halfLen + oProjL + (isHeavy ? 0.3 : 0.2);
          if (relFwd > -minClearRear && relFwd < minClearFront) {
            return false;
          }
        }
      }
      return true;
    };

    for (const inset of candidateInsets) {
      const sx = dest.x + dest.dirX * inset;
      const sz = dest.z + dest.dirZ * inset;
      if (isSpawnClearAt(sx, sz)) {
        return { clear: true, x: sx, z: sz };
      }
    }
    return { clear: false, x: dest.x, z: dest.z };
  }

  private pickNextGraphEdge(
    actorId: string,
    actor: AnimatedActorState,
    nodeId: number,
  ): { edge: RoadGraphEdge | null; waitForWrap: boolean; wrapPos?: { x: number; z: number } } {
    const { edges } = this.roadGraph;
    const outEdges = edges[nodeId];
    if (!outEdges || outEdges.length === 0) {
      return { edge: null, waitForWrap: false };
    }

    const wrapPlacements = new Map<number, { clear: boolean; x: number; z: number }>();
    const getPlacement = (destId: number) => {
      let res = wrapPlacements.get(destId);
      if (!res) {
        res = this.resolveWrapPlacement(actorId, actor, destId);
        wrapPlacements.set(destId, res);
      }
      return res;
    };

    const usable = outEdges.filter(
      (e) => !e.isWrap || getPlacement(e.toNodeId).clear,
    );

    if (
      actor.parkingPhase === 'approaching-lot' &&
      actor.parkingPlannedEdges &&
      actor.parkingPlannedEdges.length > 0
    ) {
      const nextPlanned = actor.parkingPlannedEdges[0];
      if (outEdges.includes(nextPlanned)) {
        if (nextPlanned.isWrap) {
          const placement = getPlacement(nextPlanned.toNodeId);
          if (!placement.clear) {
            return { edge: null, waitForWrap: true };
          }
          actor.parkingPlannedEdges.shift();
          return {
            edge: nextPlanned,
            waitForWrap: false,
            wrapPos: { x: placement.x, z: placement.z },
          };
        }
        actor.parkingPlannedEdges.shift();
        if (actor.parkingPlannedEdges.length === 0 && actor.parkingApproachTrimmedPoints) {
          actor.parkingOnFinalEdge = true;
          return {
            edge: {
              ...nextPlanned,
              points: actor.parkingApproachTrimmedPoints,
            },
            waitForWrap: false,
          };
        }
        return { edge: nextPlanned, waitForWrap: false };
      }
      this.clearActorParkingState(actor);
    }

    if (
      actor.gasPhase === 'approaching-station' &&
      actor.gasPlannedEdges &&
      actor.gasPlannedEdges.length > 0
    ) {
      const nextPlanned = actor.gasPlannedEdges[0];
      if (outEdges.includes(nextPlanned)) {
        if (nextPlanned.isWrap) {
          const placement = getPlacement(nextPlanned.toNodeId);
          if (!placement.clear) {
            return { edge: null, waitForWrap: true };
          }
          actor.gasPlannedEdges.shift();
          return {
            edge: nextPlanned,
            waitForWrap: false,
            wrapPos: { x: placement.x, z: placement.z },
          };
        }
        actor.gasPlannedEdges.shift();
        if (actor.gasPlannedEdges.length === 0 && actor.gasApproachTrimmedPoints) {
          actor.gasOnFinalEdge = true;
          return {
            edge: {
              ...nextPlanned,
              points: actor.gasApproachTrimmedPoints,
            },
            waitForWrap: false,
          };
        }
        return { edge: nextPlanned, waitForWrap: false };
      }
      this.clearActorGasState(actor);
    }

    const nonUTurn = usable.filter((e) => !e.isUTurn);
    let pool = nonUTurn.length > 0 ? nonUTurn : usable;
    if (pool.length === 0) {
      return { edge: null, waitForWrap: outEdges.some((e) => e.isWrap) };
    }

    const maxLoopSteps = actor.roundaboutTargetSteps ?? 3;
    const exitEdges = pool.filter((e) => e.isRoundaboutExit);
    if ((actor.roundaboutSteps ?? 0) >= maxLoopSteps && exitEdges.length > 0) {
      pool = exitEdges;
    }

    if (actor.kind === 'bike' && pool.length > 1) {
      const scoreBikeEdge = (edge: RoadGraphEdge): number => {
        if (edge.hasBikeLane) return 100;
        const hop1 = edges[edge.toNodeId] ?? [];
        for (const e1 of hop1) {
          if (e1.isUTurn || e1.isWrap) continue;
          if (e1.hasBikeLane) return 25;
        }
        for (const e1 of hop1) {
          if (e1.isUTurn || e1.isWrap) continue;
          const hop2 = edges[e1.toNodeId] ?? [];
          for (const e2 of hop2) {
            if (e2.isUTurn || e2.isWrap) continue;
            if (e2.hasBikeLane) return 8;
          }
        }
        return 1;
      };
      let bestBikeScore = -1;
      const scored = pool.map((e) => {
        const s = scoreBikeEdge(e);
        if (s > bestBikeScore) bestBikeScore = s;
        return { e, s };
      });
      if (bestBikeScore > 1) {
        pool = scored.filter((item) => item.s === bestBikeScore).map((item) => item.e);
      }
    }

    let totalWeight = 0;
    for (const e of pool) totalWeight += e.weight;
    let r = Math.random() * totalWeight;
    let picked = pool[pool.length - 1];
    for (const e of pool) {
      r -= e.weight;
      if (r <= 0) {
        picked = e;
        break;
      }
    }
    if (picked.isWrap) {
      const placement = getPlacement(picked.toNodeId);
      return {
        edge: picked,
        waitForWrap: false,
        wrapPos: { x: placement.x, z: placement.z },
      };
    }
    return { edge: picked, waitForWrap: false };
  }

  private isPointBlockedForPedestrian(px: number, pz: number): boolean {
    const onMapEdgeSidewalk =
      Math.abs(px) <= MAP_HALF_X + 0.25 &&
      Math.abs(pz) <= MAP_HALF_Z + 0.25 &&
      isPointOnSidewalkSegment(px, pz, this.currentTargets);
    if (!onMapEdgeSidewalk && (Math.abs(px) > MAP_HALF_X - 1.0 || Math.abs(pz) > MAP_HALF_Z - 1.0)) {
      return true;
    }
    for (const f of this.currentFixtures) {
      const poleYawRad = degToRad(f.poleYawAngle ?? f.yawAngle);
      const poleX = f.position.x - 1.05 * Math.sin(poleYawRad);
      const poleZ = f.position.z - 1.05 * Math.cos(poleYawRad);
      if (Math.hypot(px - poleX, pz - poleZ) < 0.68) return true;
    }
    for (const t of this.currentTargets) {
      if (t.kind === 'pedestrian') continue;
      if (isVehicleKind(t.kind)) {
        const animVeh = this.animatedActors.get(t.id);
        if (animVeh && animVeh.currentSpeed > 1.5) continue;
        const vx = animVeh ? animVeh.x : t.position.x;
        const vz = animVeh ? animVeh.z : t.position.z;
        const vRotY = animVeh ? animVeh.rotationY : t.rotationY;
        const vHalfL = (animVeh ? animVeh.halfLen : getActorHalfLength(t.kind)) + 0.36;
        const vHalfW = getActorHalfWidth(t.kind) + 0.36;
        const dx = px - vx;
        const dz = pz - vz;
        const cosR = Math.cos(vRotY);
        const sinR = Math.sin(vRotY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        if (Math.abs(lx) < vHalfL && Math.abs(lz) < vHalfW) return true;
        continue;
      }
      if (t.motion || (isRoadOrPathKind(t.kind) && t.kind !== 'parking-lot')) {
        continue;
      }
      if (t.kind === 'traffic-light') {
        if (Math.hypot(px - t.position.x, pz - t.position.z) < 0.68) return true;
        continue;
      }
      const bDims =
        t.kind === 'parking-lot'
          ? { width: 24.6, length: 12.2 }
          : BUILDING_DEFAULT_DIMENSIONS[t.kind];
      if (bDims) {
        const hw = (t.width ?? bDims.width) * 0.5 + 0.58;
        const hl = (t.length ?? bDims.length) * 0.5 + 0.58;
        const dx = px - t.position.x;
        const dz = pz - t.position.z;
        const cosR = Math.cos(t.rotationY);
        const sinR = Math.sin(t.rotationY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        if (Math.abs(lx) < hw && Math.abs(lz) < hl) return true;
        continue;
      }
      if (t.kind === 'hedge' || t.kind === 'bench' || t.kind === 'crate' || t.kind === 'bus-stop') {
        const hw =
          (t.kind === 'hedge' ? 1.3 : t.kind === 'bench' ? 0.93 : t.kind === 'bus-stop' ? 1.9 : 0.62) +
          0.32;
        const hl =
          (t.kind === 'hedge' ? 0.44 : t.kind === 'bench' ? 0.325 : t.kind === 'bus-stop' ? 0.72 : 0.62) +
          0.32;
        const dx = px - t.position.x;
        const dz = pz - t.position.z;
        const cosR = Math.cos(t.rotationY);
        const sinR = Math.sin(t.rotationY);
        const lx = dx * cosR - dz * sinR;
        const lz = dx * sinR + dz * cosR;
        if (Math.abs(lx) < hw && Math.abs(lz) < hl) return true;
        continue;
      }
      const rad = t.kind === 'tree' ? 0.55 : t.kind === 'bollard' ? 0.44 : 0.65;
      if (Math.hypot(px - t.position.x, pz - t.position.z) < rad) return true;
    }
    return false;
  }

  private initPedestrianWalk(actor: AnimatedActorState): void {
    actor.walkCurrNodeId = undefined;
    actor.walkPrevNodeId = undefined;
    actor.walkGoalX = undefined;
    actor.walkGoalZ = undefined;
    actor.walkIsCrosswalk = false;
    actor.crosswalkCommitted = false;
    actor.crossingCurbPaused = false;
    actor.seekingSidewalk = false;
    actor.steerDirX = undefined;
    actor.steerDirZ = undefined;

    const onSidewalk = isPointOnSidewalkSegment(actor.x, actor.z, this.currentTargets);
    const onRoadNow = this.isOnCrosswalkArea(actor.x, actor.z);

    // Automatically generate or activate a 'Crossing' animation path when placed on a
    // sidewalk segment near a road-crosswalk tile (approach -> pause at curb -> cross).
    if (onSidewalk && !onRoadNow) {
      const hasValidWaypoints =
        actor.routeId === 'Crossing' &&
        actor.crossingWaypoints &&
        actor.crossingWaypoints.length > 0 &&
        (actor.crossingStepIdx ?? 0) < actor.crossingWaypoints.length;
      const crossingPlan = hasValidWaypoints
        ? actor.crossingWaypoints
        : generatePedestrianCrossingPath(
            { x: actor.x, z: actor.z },
            this.currentTargets,
          );
      if (crossingPlan && crossingPlan.length > 0) {
        actor.crossingWaypoints = crossingPlan.map((wp) => ({ ...wp }));
        actor.crossingStepIdx = 0;
        actor.crossingCurbPaused = false;
        actor.walkPauseTimer = 0;
        actor.walkGoalX = actor.crossingWaypoints[0].x;
        actor.walkGoalZ = actor.crossingWaypoints[0].z;
        actor.walkIsCrosswalk = actor.crossingWaypoints[0].action === 'cross';
        return;
      }
    }
    actor.crossingWaypoints = undefined;
    actor.crossingStepIdx = 0;

    const nodes = this.walkGraph.nodes;
    if (nodes.length > 0) {
      if (onSidewalk && !onRoadNow) {
        let bestId = -1;
        let bestDist = 4.5;
        for (const n of nodes) {
          if (this.walkGraph.edges[n.id].length === 0) continue;
          const d = Math.hypot(n.x - actor.x, n.z - actor.z);
          if (d < bestDist) {
            // Ensure acquiring the starting sidewalk node doesn't step across a road or through a building
            const mx = (actor.x + n.x) * 0.5;
            const mz = (actor.z + n.z) * 0.5;
            if (
              !this.isPointInsideAnyRoadOrConnector(mx, mz) &&
              this.countSegmentBuildingHits(actor.x, actor.z, n.x, n.z, 0.28) === 0
            ) {
              bestDist = d;
              bestId = n.id;
            }
          }
        }
        if (bestId >= 0) {
          actor.walkCurrNodeId = bestId;
          this.pickNextWalkTarget(actor);
          return;
        }
      }

      // Not on a sidewalk (or on a long sidewalk segment >4.5m from a node):
      // seek the nearest point along any sidewalk edge in the walk graph.
      let bestSeek: {
        px: number;
        pz: number;
        nodeA: number;
        nodeB: number;
        t: number;
        score: number;
      } | null = null;

      for (let i = 0; i < nodes.length; i++) {
        const a = nodes[i];
        const out = this.walkGraph.edges[i];
        for (const e of out) {
          if (e.isCrosswalk || e.toNodeId < i) continue;
          const b = nodes[e.toNodeId];
          const abX = b.x - a.x;
          const abZ = b.z - a.z;
          const lenSq = abX * abX + abZ * abZ;
          const t =
            lenSq > 1e-4
              ? clamp(((actor.x - a.x) * abX + (actor.z - a.z) * abZ) / lenSq, 0, 1)
              : 0;
          const px = a.x + abX * t;
          const pz = a.z + abZ * t;
          const dist = Math.hypot(px - actor.x, pz - actor.z);

          let roadPenalty = 0;
          if (!onRoadNow) {
            for (const u of [0.25, 0.5, 0.75]) {
              const sx = actor.x + (px - actor.x) * u;
              const sz = actor.z + (pz - actor.z) * u;
              if (this.isPointInsideAnyRoadOrConnector(sx, sz)) {
                roadPenalty = 24.0;
                break;
              }
            }
          }
          const buildingPenalty =
            this.countSegmentBuildingHits(actor.x, actor.z, px, pz, 0.55) * 8.5;
          const score = dist + roadPenalty + buildingPenalty;
          if (!bestSeek || score < bestSeek.score) {
            bestSeek = { px, pz, nodeA: a.id, nodeB: b.id, t, score };
          }
        }
      }

      if (!bestSeek) {
        for (const n of nodes) {
          const dist = Math.hypot(n.x - actor.x, n.z - actor.z);
          let roadPenalty = 0;
          if (!onRoadNow) {
            const mx = (actor.x + n.x) * 0.5;
            const mz = (actor.z + n.z) * 0.5;
            if (this.isPointInsideAnyRoadOrConnector(mx, mz)) {
              roadPenalty = 24.0;
            }
          }
          const buildingPenalty =
            this.countSegmentBuildingHits(actor.x, actor.z, n.x, n.z, 0.55) * 8.5;
          const score = dist + roadPenalty + buildingPenalty;
          if (!bestSeek || score < bestSeek.score) {
            bestSeek = { px: n.x, pz: n.z, nodeA: n.id, nodeB: n.id, t: 0, score };
          }
        }
      }

      if (bestSeek) {
        const targetNode = bestSeek.t <= 0.5 ? bestSeek.nodeB : bestSeek.nodeA;
        const prevNode = bestSeek.t <= 0.5 ? bestSeek.nodeA : bestSeek.nodeB;
        if (onSidewalk && !onRoadNow) {
          actor.walkCurrNodeId = targetNode;
          actor.walkPrevNodeId = prevNode;
          actor.walkGoalX = nodes[targetNode].x;
          actor.walkGoalZ = nodes[targetNode].z;
          actor.walkIsCrosswalk = false;
          actor.seekingSidewalk = false;
        } else {
          actor.walkCurrNodeId = targetNode;
          actor.walkPrevNodeId = prevNode;
          actor.walkGoalX = bestSeek.px;
          actor.walkGoalZ = bestSeek.pz;
          actor.walkIsCrosswalk = false;
          actor.walkPauseTimer = 0;
          actor.seekingSidewalk = true;
        }
        return;
      }
    }

    this.pickRandomFreeWalkTarget(actor);
  }

  private transitionAfterCrossingPath(actor: AnimatedActorState): void {
    actor.crossingWaypoints = undefined;
    actor.crossingStepIdx = 0;
    actor.crossingCurbPaused = false;
    actor.walkIsCrosswalk = false;
    actor.crosswalkCommitted = false;

    const nodes = this.walkGraph.nodes;
    let bestId = -1;
    let bestDist = 2.6;
    for (const n of nodes) {
      const outEdges = this.walkGraph.edges[n.id];
      const hasSidewalkContinuation = outEdges.some((e) => !e.isCrosswalk);
      if (!hasSidewalkContinuation) continue;
      const d = Math.hypot(n.x - actor.x, n.z - actor.z);
      if (d < bestDist) {
        const mx = (actor.x + n.x) * 0.5;
        const mz = (actor.z + n.z) * 0.5;
        if (!this.isPointInsideAnyRoadOrConnector(mx, mz)) {
          bestDist = d;
          bestId = n.id;
        }
      }
    }

    if (bestId >= 0) {
      actor.walkCurrNodeId = bestId;
      actor.walkPrevNodeId = undefined;
      this.pickNextWalkTarget(actor);
      actor.walkPauseTimer = 0.5 + Math.random() * 1.1;
      return;
    }

    // Isolated crosswalk + sidewalk segment: pause briefly on the far sidewalk before crossing back
    actor.walkCurrNodeId = undefined;
    actor.walkGoalX = actor.x;
    actor.walkGoalZ = actor.z;
    actor.walkPauseTimer = 0.9 + Math.random() * 0.9;
  }

  private pickRandomFreeWalkTarget(actor: AnimatedActorState): void {
    actor.walkCurrNodeId = undefined;
    actor.walkPrevNodeId = undefined;
    actor.walkIsCrosswalk = false;

    for (let attempt = 0; attempt < 18; attempt++) {
      const ang = Math.random() * Math.PI * 2;
      const dist = 3.0 + Math.random() * 8.0;
      const gx = clamp(actor.x + Math.cos(ang) * dist, -MAP_HALF_X + 2.0, MAP_HALF_X - 2.0);
      const gz = clamp(actor.z + Math.sin(ang) * dist, -MAP_HALF_Z + 2.0, MAP_HALF_Z - 2.0);
      if (
        !this.isPointInsideAnyRoadOrConnector(gx, gz) &&
        !this.isPointBlockedForPedestrian(gx, gz)
      ) {
        let crossesRoad = false;
        for (const u of [0.25, 0.5, 0.75]) {
          const sx = actor.x + (gx - actor.x) * u;
          const sz = actor.z + (gz - actor.z) * u;
          if (this.isPointInsideAnyRoadOrConnector(sx, sz)) {
            crossesRoad = true;
            break;
          }
        }
        if (!crossesRoad) {
          actor.walkGoalX = gx;
          actor.walkGoalZ = gz;
          return;
        }
      }
    }

    actor.walkGoalX = actor.x;
    actor.walkGoalZ = actor.z;
    actor.walkPauseTimer = 0.8 + Math.random() * 1.4;
  }

  private hasPedestrianWrapFromNode(
    currId: number | undefined,
    prevId: number | undefined,
  ): boolean {
    if (currId === undefined || prevId === undefined) return false;
    const outEdges = this.walkGraph.edges[currId];
    if (!outEdges || outEdges.length === 0) return false;
    return outEdges.some((e) => e.isWrap && e.toNodeId !== prevId);
  }

  private resolvePedestrianWrapPlacement(
    actor: AnimatedActorState,
    destNodeId: number,
  ): {
    clear: boolean;
    blockedByStatic: boolean;
    x: number;
    z: number;
    inDirX: number;
    inDirZ: number;
    inwardNodeId: number;
    inwardEdge: WalkGraphEdge | null;
  } {
    const { nodes, edges } = this.walkGraph;
    const dest = nodes[destNodeId];
    if (!dest) {
      return {
        clear: false,
        blockedByStatic: true,
        x: actor.x,
        z: actor.z,
        inDirX: 0,
        inDirZ: 1,
        inwardNodeId: -1,
        inwardEdge: null,
      };
    }

    const inwardEdge = edges[destNodeId]?.find((e) => !e.isWrap) ?? null;
    const inwardNode = inwardEdge ? nodes[inwardEdge.toNodeId] : undefined;
    let inDirX = dest.outDirX !== undefined ? -dest.outDirX : 0;
    let inDirZ = dest.outDirZ !== undefined ? -dest.outDirZ : 0;
    let inwardLen = 3.0;
    if (inwardNode) {
      const idx = inwardNode.x - dest.x;
      const idz = inwardNode.z - dest.z;
      const len = Math.hypot(idx, idz);
      if (len > 1e-4) {
        inDirX = idx / len;
        inDirZ = idz / len;
        inwardLen = len;
      }
    } else if (Math.hypot(inDirX, inDirZ) < 1e-4) {
      inDirZ = 1;
    }

    const perpX = -inDirZ;
    const perpZ = inDirX;
    let prefLat = 0;
    if (actor.walkCurrNodeId !== undefined && nodes[actor.walkCurrNodeId]) {
      const cNode = nodes[actor.walkCurrNodeId];
      prefLat = clamp(
        (actor.x - cNode.x) * perpX + (actor.z - cNode.z) * perpZ,
        -0.55,
        0.55,
      );
    }

    const latCandidates: number[] = [prefLat];
    for (const lat of [0, 0.45, -0.45, 0.85, -0.85]) {
      if (latCandidates.every((v) => Math.abs(v - lat) > 0.12)) {
        latCandidates.push(lat);
      }
    }

    const maxInset = Math.max(0.35, Math.min(1.45, inwardLen * 0.45));
    const insetCandidates = [0.35];
    if (maxInset >= 0.75) insetCandidates.push(0.8);
    if (maxInset >= 1.25) insetCandidates.push(maxInset);

    let anyStaticPass = false;
    for (const inset of insetCandidates) {
      for (const lat of latCandidates) {
        const cx = dest.x + inDirX * inset + perpX * lat;
        const cz = dest.z + inDirZ * inset + perpZ * lat;
        if (this.isPointBlockedForPedestrian(cx, cz)) continue;
        if (this.isPointInsideAnyRoadOrConnector(cx, cz)) continue;
        if (
          inwardNode &&
          this.countSegmentBuildingHits(cx, cz, inwardNode.x, inwardNode.z, 0.26) > 0
        ) {
          continue;
        }
        anyStaticPass = true;

        let peerBusy = false;
        for (const otherActor of this.animatedActors.values()) {
          if (otherActor === actor || otherActor.motion !== 'walk') continue;
          if (otherActor.buildingVisitPhase === 'inside') continue;
          if (Math.hypot(cx - otherActor.x, cz - otherActor.z) < 0.65) {
            peerBusy = true;
            break;
          }
        }
        if (!peerBusy) {
          return {
            clear: true,
            blockedByStatic: false,
            x: cx,
            z: cz,
            inDirX,
            inDirZ,
            inwardNodeId: inwardNode ? inwardNode.id : destNodeId,
            inwardEdge,
          };
        }
      }
    }

    return {
      clear: false,
      blockedByStatic: !anyStaticPass,
      x: dest.x,
      z: dest.z,
      inDirX,
      inDirZ,
      inwardNodeId: inwardNode ? inwardNode.id : destNodeId,
      inwardEdge,
    };
  }

  private applyPedestrianWrapPose(
    actor: AnimatedActorState,
    placement: { x: number; z: number; inDirX: number; inDirZ: number },
  ): void {
    actor.x = placement.x;
    actor.z = placement.z;
    actor.rotationY = Math.atan2(placement.inDirX, placement.inDirZ);
    actor.steerDirX = placement.inDirX;
    actor.steerDirZ = placement.inDirZ;
    actor.crosswalkCommitted = false;
    actor.walkProgressTimer = 0;
    actor.walkArcDist = 0;
    actor.walkProgressAnchorX = placement.x;
    actor.walkProgressAnchorZ = placement.z;
    actor.walkPauseTimer = 0;
    actor.walkJustWrapped = true;
  }

  private assignSidewalkGoalPoint(
    actor: AnimatedActorState,
    fromX: number,
    fromZ: number,
    targetNodeId: number,
    isCrosswalk: boolean,
  ): void {
    const nextNode = this.walkGraph.nodes[targetNodeId];
    if (!nextNode) {
      actor.walkGoalX = actor.x;
      actor.walkGoalZ = actor.z;
      return;
    }
    const segDx = nextNode.x - fromX;
    const segDz = nextNode.z - fromZ;
    const segLen = Math.hypot(segDx, segDz);
    let goalX = nextNode.x;
    let goalZ = nextNode.z;
    if (segLen > 2.2) {
      const perpX = -segDz / segLen;
      const perpZ = segDx / segLen;
      const jitterMag = isCrosswalk ? 0.85 : 0.48;
      const rawOffset = (Math.random() - 0.5) * 2 * jitterMag;
      for (const offset of [rawOffset, -rawOffset * 0.65, 0]) {
        const cx = nextNode.x + perpX * offset;
        const cz = nextNode.z + perpZ * offset;
        if (
          !this.isPointBlockedForPedestrian(cx, cz) &&
          this.countSegmentBuildingHits(actor.x, actor.z, cx, cz, 0.26) === 0
        ) {
          goalX = cx;
          goalZ = cz;
          break;
        }
      }
    }
    actor.walkGoalX = goalX;
    actor.walkGoalZ = goalZ;
  }

  private pickNextWalkTarget(actor: AnimatedActorState): void {
    const currId = actor.walkCurrNodeId;
    if (currId === undefined || currId >= this.walkGraph.nodes.length) {
      this.pickRandomFreeWalkTarget(actor);
      return;
    }

    const allOutEdges = this.walkGraph.edges[currId];
    if (!allOutEdges || allOutEdges.length === 0) {
      this.pickRandomFreeWalkTarget(actor);
      return;
    }

    let outEdges = allOutEdges;
    if (actor.walkPrevNodeId === undefined) {
      const regular = outEdges.filter((e) => !e.isWrap);
      if (regular.length > 0) outEdges = regular;
    }

    // Prefer edges whose segment does not clip through a building
    const currNode = this.walkGraph.nodes[currId];
    const clearBuildingEdges = outEdges.filter(
      (e) =>
        e.isWrap ||
        this.countSegmentBuildingHits(
          currNode.x,
          currNode.z,
          this.walkGraph.nodes[e.toNodeId].x,
          this.walkGraph.nodes[e.toNodeId].z,
          0.26,
        ) === 0,
    );
    if (clearBuildingEdges.length > 0) {
      outEdges = clearBuildingEdges;
    }

    // Avoid immediate ping-pong reversals most of the time, while still allowing occasional random turn-backs
    if (outEdges.length > 1 && actor.walkPrevNodeId !== undefined) {
      const nonBack = outEdges.filter((e) => e.toNodeId !== actor.walkPrevNodeId);
      if (nonBack.length > 0) {
        const hasWrap = nonBack.some((e) => e.isWrap);
        if (hasWrap || Math.random() < 0.9) {
          outEdges = nonBack;
        }
      }
    }

    let chosen = outEdges[Math.floor(Math.random() * outEdges.length)];
    if (chosen.isWrap) {
      const placement = this.resolvePedestrianWrapPlacement(actor, chosen.toNodeId);
      if (placement.clear) {
        this.applyPedestrianWrapPose(actor, placement);
        actor.walkPrevNodeId = chosen.toNodeId;
        actor.walkCurrNodeId = placement.inwardNodeId;
        actor.walkIsCrosswalk = placement.inwardEdge?.isCrosswalk ?? false;
        this.assignSidewalkGoalPoint(
          actor,
          placement.x,
          placement.z,
          placement.inwardNodeId,
          actor.walkIsCrosswalk,
        );
        return;
      }
      if (!placement.blockedByStatic) {
        // Opposite street end is momentarily crowded by pedestrians: wait briefly then retry
        actor.walkGoalX = currNode.x;
        actor.walkGoalZ = currNode.z;
        actor.walkPauseTimer = 0.25 + Math.random() * 0.2;
        actor.currentSpeed = 0;
        return;
      }
      const fallbackEdges = allOutEdges.filter((e) => !e.isWrap);
      if (fallbackEdges.length === 0) {
        this.pickRandomFreeWalkTarget(actor);
        return;
      }
      chosen = fallbackEdges[Math.floor(Math.random() * fallbackEdges.length)];
    }

    const prevNode = this.walkGraph.nodes[currId];
    actor.walkPrevNodeId = currId;
    actor.walkCurrNodeId = chosen.toNodeId;
    actor.walkIsCrosswalk = chosen.isCrosswalk;
    this.assignSidewalkGoalPoint(actor, prevNode.x, prevNode.z, chosen.toNodeId, chosen.isCrosswalk);
  }

  private isOnCrosswalkArea(px: number, pz: number): boolean {
    return isPointInsideModularRoadway(px, pz, this.modularRoadEntries);
  }

  private shouldPedestrianYield(
    actor: AnimatedActorState,
    dx: number,
    dz: number,
  ): boolean {
    if (
      actor.buildingVisitPhase === 'entering-door' ||
      actor.buildingVisitPhase === 'exiting-door'
    ) {
      return false;
    }
    const stepLen = Math.hypot(dx, dz);
    if (stepLen < 0.25) return false;
    const dirX = dx / stepLen;
    const dirZ = dz / stepLen;

    const currentlyOnRoad = this.isPointInsideAnyRoadOrConnector(actor.x, actor.z);
    // Once a pedestrian has stepped onto the crosswalk/roadway/connector, finish crossing
    // instead of freezing mid-crossing when the light turns red.
    if (currentlyOnRoad || actor.crosswalkCommitted) {
      return false;
    }

    // Wait behind the curb at roads with traffic lights only when crossing or heading across the road
    const goalInsideRoadway =
      actor.walkGoalX !== undefined &&
      actor.walkGoalZ !== undefined &&
      this.isOnCrosswalkArea(actor.walkGoalX, actor.walkGoalZ);
    const midAcrossRoad =
      stepLen > 1.2 &&
      this.isOnCrosswalkArea(actor.x + dirX * Math.min(stepLen * 0.5, 2.2), actor.z + dirZ * Math.min(stepLen * 0.5, 2.2));
    if (this.trafficControllers.length > 0 && (actor.walkIsCrosswalk || goalInsideRoadway || midAcrossRoad)) {
      const dNear = Math.min(stepLen, 1.35);
      const dMid = Math.min(stepLen, 1.75);
      const dFar = Math.min(stepLen, 2.25);
      const aheadNearX = actor.x + dirX * dNear;
      const aheadNearZ = actor.z + dirZ * dNear;
      const aheadMidX = actor.x + dirX * dMid;
      const aheadMidZ = actor.z + dirZ * dMid;
      const aheadFarX = actor.x + dirX * dFar;
      const aheadFarZ = actor.z + dirZ * dFar;
      const approachingRoad =
        this.isOnCrosswalkArea(aheadNearX, aheadNearZ) ||
        this.isOnCrosswalkArea(aheadMidX, aheadMidZ) ||
        this.isOnCrosswalkArea(aheadFarX, aheadFarZ);

      if (approachingRoad) {
        for (const ctrl of this.trafficControllers) {
          if (Math.hypot(aheadNearX - ctrl.cx, aheadNearZ - ctrl.cz) > 11.5) continue;
          const aspects = this.getTrafficSignalAspects(ctrl);
          const dotZ = Math.abs(dirX * ctrl.axisZX + dirZ * ctrl.axisZZ);
          const dotX = Math.abs(dirX * ctrl.axisXX + dirZ * ctrl.axisXZ);
          // Walkers parallel to axisZ only cross when axisZ is green (and cross-traffic axisX is red), and vice versa
          const walkAxisAspect = dotZ >= dotX ? aspects.axisZ : aspects.axisX;
          const crossAxisAspect = dotZ >= dotX ? aspects.axisX : aspects.axisZ;
          if (walkAxisAspect !== 'green' || crossAxisAspect !== 'red') {
            return true;
          }
        }
      }
    }

    // Only check oncoming car yield when about to enter any roadway, parking lot, or road connector
    const curbProbeDist = Math.min(stepLen, 1.8);
    const curbProbeX = actor.x + dirX * curbProbeDist;
    const curbProbeZ = actor.z + dirZ * curbProbeDist;
    if (!this.isPointInsideAnyRoadOrConnector(curbProbeX, curbProbeZ)) {
      return false;
    }

    // If peers directly ahead are already crossing in the same direction, follow as a cohesive platoon
    // unless a fast vehicle is immediately bearing down on this curb spot.
    let platoonCrossingAhead = false;
    for (const otherActor of this.animatedActors.values()) {
      if (otherActor === actor || otherActor.motion !== 'walk') continue;
      if (otherActor.buildingVisitPhase === 'inside') continue;
      if (
        !otherActor.crosswalkCommitted &&
        !this.isPointInsideAnyRoadOrConnector(otherActor.x, otherActor.z)
      ) {
        continue;
      }
      const rx = otherActor.x - actor.x;
      const rz = otherActor.z - actor.z;
      const distAhead = rx * dirX + rz * dirZ;
      const latSep = Math.abs(rx * -dirZ + rz * dirX);
      if (distAhead > 0.25 && distAhead < 3.2 && latSep < 2.2) {
        const oFx = Math.sin(otherActor.rotationY);
        const oFz = Math.cos(otherActor.rotationY);
        if (oFx * dirX + oFz * dirZ > 0.45) {
          platoonCrossingAhead = true;
          break;
        }
      }
    }

    const perpX = -dirZ;
    const perpZ = dirX;
    const safeZoneAcross = 1.55;
    const checkWindowAhead = 3.6;

    for (const other of this.animatedActors.values()) {
      if (other.motion !== 'drive') continue;
      // Do not yield to vehicles already braking/stopped for the crosswalk (prevents deadlock)
      if (other.isYielding || other.currentSpeed < 1.65) continue;

      const fx = Math.cos(other.rotationY);
      const fz = -Math.sin(other.rotationY);

      const relX = other.x - actor.x;
      const relZ = other.z - actor.z;
      if (platoonCrossingAhead) {
        // When following a committed crossing platoon, only hold if a fast vehicle is dangerously close
        const dVeh = Math.hypot(relX, relZ);
        if (dVeh > other.halfLen + 3.4 || other.currentSpeed < 2.6) continue;
      }

      const aheadCross = relX * dirX + relZ * dirZ;
      const alongVehicleFlow = fx * perpX + fz * perpZ;

      if (Math.abs(alongVehicleFlow) >= 0.65 && aheadCross >= 1.0 && aheadCross <= checkWindowAhead) {
        const flowDir = Math.sign(alongVehicleFlow);
        const flowSpeed = Math.abs(alongVehicleFlow) * other.currentSpeed;
        const crossPad = other.halfLen + 1.25;
        const tEnter = Math.max(0, (aheadCross - safeZoneAcross) / Math.max(actor.speed, 0.8));
        const tExit = (aheadCross + safeZoneAcross) / Math.max(actor.speed, 0.8);
        const tMin = Math.max(0, tEnter - 1.0);
        const tMax = tExit + 0.8;

        const actorLat = 0;
        const vehLat0 = relX * perpX + relZ * perpZ;
        const distAtTMin = (actorLat - (vehLat0 + flowDir * flowSpeed * tMin)) * flowDir;
        const distAtTMax = (actorLat - (vehLat0 + flowDir * flowSpeed * tMax)) * flowDir;

        if (distAtTMin >= -crossPad && distAtTMax <= crossPad) {
          return true;
        }
      } else {
        // Angled / turning vehicles: check upcoming trajectory proximity
        for (let t = 0; t <= 2.2; t += 0.55) {
          const px = other.x + fx * other.currentSpeed * t;
          const pz = other.z + fz * other.currentSpeed * t;
          if (Math.hypot(px - actor.x, pz - actor.z) < other.halfLen + 1.85) {
            return true;
          }
        }
      }
    }

    return false;
  }

  private isVehicleInIntersectionBox(
    vx: number,
    vz: number,
    vfx: number,
    vfz: number,
    vHalfLen: number,
    vHalfW: number,
    ix: number,
    iz: number,
    boxHalf = 4.35,
  ): boolean {
    const extX = Math.abs(vfx) * vHalfLen + Math.abs(vfz) * vHalfW;
    const extZ = Math.abs(vfz) * vHalfLen + Math.abs(vfx) * vHalfW;
    return Math.abs(vx - ix) < boxHalf + extX && Math.abs(vz - iz) < boxHalf + extZ;
  }

  private getSweptCorridorHitFwd(
    ax: number,
    az: number,
    fx: number,
    fz: number,
    rx: number,
    rz: number,
    corridorHalfW: number,
    bx: number,
    bz: number,
    ofx: number,
    ofz: number,
    bHalfL: number,
    bHalfW: number,
  ): number {
    const relX = bx - ax;
    const relZ = bz - az;
    const cFwd = relX * fx + relZ * fz;
    const cLat = relX * rx + relZ * rz;

    const uFwd = ofx * fx + ofz * fz;
    const uLat = ofx * rx + ofz * rz;
    const orx = -ofz;
    const orz = ofx;
    const vFwd = orx * fx + orz * fz;
    const vLat = orx * rx + orz * rz;

    const f0 = cFwd + uFwd * bHalfL + vFwd * bHalfW;
    const l0 = cLat + uLat * bHalfL + vLat * bHalfW;
    const f1 = cFwd + uFwd * bHalfL - vFwd * bHalfW;
    const l1 = cLat + uLat * bHalfL - vLat * bHalfW;
    const f2 = cFwd - uFwd * bHalfL - vFwd * bHalfW;
    const l2 = cLat - uLat * bHalfL - vLat * bHalfW;
    const f3 = cFwd - uFwd * bHalfL + vFwd * bHalfW;
    const l3 = cLat - uLat * bHalfL + vLat * bHalfW;

    const minL = Math.min(l0, l1, l2, l3);
    const maxL = Math.max(l0, l1, l2, l3);
    if (maxL < -corridorHalfW || minL > corridorHalfW) return Infinity;

    const maxF = Math.max(f0, f1, f2, f3);
    if (maxF <= 0.1) return Infinity;

    let minHitFwd = Infinity;
    const checkEdge = (af: number, al: number, bf: number, bl: number) => {
      let t0 = 0;
      let t1 = 1;
      const dl = bl - al;
      if (Math.abs(dl) < 1e-6) {
        if (al < -corridorHalfW || al > corridorHalfW) return;
      } else {
        let aT = (-corridorHalfW - al) / dl;
        let bT = (corridorHalfW - al) / dl;
        if (aT > bT) {
          const tmp = aT;
          aT = bT;
          bT = tmp;
        }
        t0 = Math.max(t0, aT);
        t1 = Math.min(t1, bT);
        if (t0 > t1) return;
      }
      const df = bf - af;
      const hitF = Math.min(af + df * t0, af + df * t1);
      if (hitF < minHitFwd) minHitFwd = hitF;
    };

    checkEdge(f0, l0, f1, l1);
    checkEdge(f1, l1, f2, l2);
    checkEdge(f2, l2, f3, l3);
    checkEdge(f3, l3, f0, l0);
    return minHitFwd;
  }

  private isMovingActorInFrontDuringContact(
    id: string,
    actor: AnimatedActorState,
    fx: number,
    fz: number,
    myHalfW: number,
    otherId: string,
    otherAnim: AnimatedActorState | undefined,
    ox: number,
    oz: number,
    ofx: number,
    ofz: number,
    otherHalfLen: number,
    otherHalfW: number,
  ): boolean {
    if (!otherAnim || otherAnim.parkingPhase === 'parked' || otherAnim.gasPhase === 'fueling') {
      return false;
    }

    const relX = ox - actor.x;
    const relZ = oz - actor.z;
    const dotH = fx * ofx + fz * ofz;
    const sinH = Math.sqrt(Math.max(0, 1 - dotH * dotH));
    const otherProjHalfL = otherHalfLen * Math.abs(dotH) + otherHalfW * sinH;
    const otherProjHalfW = otherHalfLen * sinH + otherHalfW * Math.abs(dotH);
    const actorProjHalfL = actor.halfLen * Math.abs(dotH) + myHalfW * sinH;
    const actorProjHalfW = actor.halfLen * sinH + myHalfW * Math.abs(dotH);

    const fwdDist = relX * fx + relZ * fz;
    const otherFwdDist = -relX * ofx - relZ * ofz;
    const latA = Math.abs(relX * -fz + relZ * fx);
    const latB = Math.abs(relX * ofz - relZ * ofx);

    const bumperGapA = fwdDist - (actor.halfLen + otherProjHalfL);
    const bumperGapB = otherFwdDist - (otherHalfLen + actorProjHalfL);
    const latGapA = latA - (myHalfW + otherProjHalfW);
    const latGapB = latB - (otherHalfW + actorProjHalfW);

    if (bumperGapA > 0.5 || bumperGapB > 0.5 || latGapA > 0.5 || latGapB > 0.5) {
      return false;
    }

    return (
      bumperGapA < bumperGapB - 0.05 ||
      (Math.abs(bumperGapA - bumperGapB) <= 0.05 && id < otherId)
    );
  }

  private wouldCollideWithVehicleAhead(
    id: string,
    actor: AnimatedActorState,
    nx: number,
    nz: number,
    nRotY: number,
  ): boolean {
    const fx = Math.cos(nRotY);
    const fz = -Math.sin(nRotY);
    const rx = -fz;
    const rz = fx;
    const myHalfW = getActorHalfWidth(actor.kind);

    for (const t of this.vehicleTargets) {
      if (t.id === id) continue;
      const otherAnim = this.animatedActors.get(t.id);
      if (
        (otherAnim?.parkingPhase === 'parked' &&
          (actor.parkingPhase === 'entering-lot' ||
            actor.parkingPhase === 'reversing-out' ||
            actor.parkingPhase === 'exiting-lot') &&
          otherAnim.parkingLotId === actor.parkingLotId &&
          otherAnim.parkingStallIdx !== actor.parkingStallIdx) ||
        (otherAnim?.gasPhase === 'fueling' &&
          (!actor.gasStationId || otherAnim.gasStationId !== actor.gasStationId)) ||
        (isBusTuckedInBay(otherAnim) &&
          (actor.kind !== 'bus' ||
            !actor.busApproachStopId ||
            actor.busApproachStopId !== (otherAnim?.busStopId ?? otherAnim?.busApproachStopId)))
      ) {
        continue;
      }
      const { x: ox, z: oz } = getActorVisualXZ(otherAnim, t.position.x, t.position.z);
      const oRotY = otherAnim ? otherAnim.rotationY : t.rotationY;
      const ofx = Math.cos(oRotY);
      const ofz = -Math.sin(oRotY);
      const oHalfL = otherAnim ? otherAnim.halfLen : getActorHalfLength(t.kind);
      const oHalfW = getActorHalfWidth(t.kind);

      if (
        this.isMovingActorInFrontDuringContact(
          id,
          actor,
          fx,
          fz,
          myHalfW,
          t.id,
          otherAnim,
          ox,
          oz,
          ofx,
          ofz,
          oHalfL,
          oHalfW,
        )
      ) {
        continue;
      }

      const selfOff = actor.kind === 'bus' ? (actor.busBayOffset ?? 0) : 0;
      const selfVisNx = selfOff > 0.001 ? nx + Math.sin(actor.rotationY) * selfOff : nx;
      const selfVisNz = selfOff > 0.001 ? nz + Math.cos(actor.rotationY) * selfOff : nz;
      const selfVisX = selfOff > 0.001 ? actor.x + Math.sin(actor.rotationY) * selfOff : actor.x;
      const selfVisZ = selfOff > 0.001 ? actor.z + Math.cos(actor.rotationY) * selfOff : actor.z;
      const dx = ox - selfVisNx;
      const dz = oz - selfVisNz;
      const maxR = actor.halfLen + oHalfL + myHalfW + oHalfW + 1.2;
      if (dx * dx + dz * dz > maxR * maxR) continue;

      const dotH = fx * ofx + fz * ofz;
      const sinH = Math.sqrt(Math.max(0, 1 - dotH * dotH));
      const oProjL = oHalfL * Math.abs(dotH) + oHalfW * sinH;
      const oProjW = oHalfL * sinH + oHalfW * Math.abs(dotH);

      const fwd = dx * fx + dz * fz;
      if (fwd <= 0.05 && dotH >= -0.35) continue;
      const lat = Math.abs(dx * rx + dz * rz);

      const aheadPad = actor.kind === 'bus' || actor.kind === 'truck' ? 0.3 : 0.15;
      if (
        fwd > -actor.halfLen * 0.25 &&
        fwd < actor.halfLen + oProjL + aheadPad &&
        lat < myHalfW + oProjW + 0.24
      ) {
        const curDx = ox - selfVisX;
        const curDz = oz - selfVisZ;
        const curFwd = curDx * fx + curDz * fz;
        const curDistSq = curDx * curDx + curDz * curDz;
        const newDistSq = dx * dx + dz * dz;
        if (fwd < curFwd - 1e-4 || newDistSq < curDistSq - 1e-4) {
          return true;
        }
      }
    }
    return false;
  }

  private getVehicleTrafficScale(
    id: string,
    actor: AnimatedActorState,
  ): {
    scale: number;
    yieldingToPed: boolean;
    hardStop: boolean;
    maxAdvanceDist: number;
  } {
    const fx = Math.cos(actor.rotationY);
    const fz = -Math.sin(actor.rotationY);
    const rx = -fz;
    const rz = fx;
    const myHalfW = getActorHalfWidth(actor.kind);
    const isHeavyVehicle = actor.kind === 'bus' || actor.kind === 'truck';
    const stopPad = isHeavyVehicle ? 0.3 : 0.2;
    const hardFloor = isHeavyVehicle ? 0.3 : 0.15;
    const caution = actor.driverCaution ?? 1.0;
    const weatherHeadwayScale =
      this.currentWeather === 'clear'
        ? 1.0
        : this.currentWeather === 'rainy'
          ? 1.15
          : 1.26;
    const headwaySec =
      (isHeavyVehicle
        ? 0.92
        : actor.kind === 'motorcycle'
          ? 0.62
          : actor.kind === 'bike'
            ? 0.55
            : 0.76) *
      caution *
      weatherHeadwayScale;
    let minScale = 1;
    let yieldingToPed = false;
    let hardStop = false;
    let maxAdvanceDist = Infinity;

    const inParkingManeuver =
      actor.parkingPhase === 'entering-lot' ||
      actor.parkingPhase === 'reversing-out' ||
      (actor.parkingPhase === 'exiting-lot' && (actor.subPathIdx ?? 0) <= 1) ||
      actor.gasPhase === 'entering-station' ||
      actor.gasPhase === 'reversing-out';

    // Determine if actor is already inside any intersection clearing box or already past the horizontal white stop bar
    let actorInsideAnyIntersection = false;
    if (!inParkingManeuver) {
      for (const inter of this.intersectionEntries) {
        if (
          this.isVehicleInIntersectionBox(
            actor.x,
            actor.z,
            fx,
            fz,
            actor.halfLen,
            myHalfW,
            inter.x,
            inter.z,
          )
        ) {
          actorInsideAnyIntersection = true;
          break;
        }
        const relX = inter.x - actor.x;
        const relZ = inter.z - actor.z;
        const fwdToInt = relX * fx + relZ * fz;
        const latToInt = Math.abs(relX * rx + relZ * rz);
        if (
          fwdToInt > 0 &&
          latToInt <= 4.25 &&
          fwdToInt - actor.halfLen < inter.stopBarDist - 0.12
        ) {
          actorInsideAnyIntersection = true;
          break;
        }
      }
    }

    // 0. Obey intersection traffic signals:
    // Cars MUST NOT enter or cross past the horizontal white line during a red light,
    // and ONLY keep moving during red if their front is already past the horizontal white line.
    if (!inParkingManeuver) {
      for (const ctrl of this.trafficControllers) {
        const relX = ctrl.cx - actor.x;
        const relZ = ctrl.cz - actor.z;
        const fwdToInt = relX * fx + relZ * fz;
        if (fwdToInt <= 0 || fwdToInt >= 28.0) continue;
        const latToInt = Math.abs(relX * rx + relZ * rz);
        if (latToInt > 4.25) continue;

        const aspects = this.getTrafficSignalAspects(ctrl);
        const dotZ = Math.abs(fx * ctrl.axisZX + fz * ctrl.axisZZ);
        const dotX = Math.abs(fx * ctrl.axisXX + fz * ctrl.axisXZ);
        const aspect = dotZ >= dotX ? aspects.axisZ : aspects.axisX;

        if (aspect === 'green') continue;

        const distToStopBar = fwdToInt - actor.halfLen - ctrl.stopBarDist;
        // Already in front of (past) the horizontal white line -> do not stop on red/yellow; clear the intersection
        if (distToStopBar < -0.12) continue;

        if (aspect === 'red') {
          if (distToStopBar <= 22.0) {
            const stopGap = distToStopBar - (isHeavyVehicle ? 0.3 : 0.14);
            const s =
              stopGap <= 0.04 ? 0 : clamp(Math.sqrt(stopGap / 20.0) * 0.95, 0, 1);
            if (s < minScale) minScale = s;
            if (stopGap <= 0.18) hardStop = true;
            maxAdvanceDist = Math.min(maxAdvanceDist, Math.max(0, stopGap));
          }
        } else if (aspect === 'yellow') {
          const minStopDist = Math.max(
            2.2,
            (actor.currentSpeed * actor.currentSpeed) / 16.0,
          );
          if (
            distToStopBar <= 22.0 &&
            (distToStopBar >= minStopDist || actor.currentSpeed <= 3.5)
          ) {
            const stopGap = distToStopBar - (isHeavyVehicle ? 0.3 : 0.14);
            const s =
              stopGap <= 0.04 ? 0 : clamp(Math.sqrt(stopGap / 20.0) * 0.95, 0, 1);
            if (s < minScale) minScale = s;
            if (stopGap <= 0.18) hardStop = true;
            maxAdvanceDist = Math.min(maxAdvanceDist, Math.max(0, stopGap));
          }
        }
      }
    }

    // 0b. Intersection occupancy & entry reservation guard:
    // Never enter an intersection past the stop bar while another vehicle is inside or already entering from a conflicting/opposing approach
    if (!inParkingManeuver && !actorInsideAnyIntersection) {
      for (const inter of this.intersectionEntries) {
        const relX = inter.x - actor.x;
        const relZ = inter.z - actor.z;
        const fwdToInt = relX * fx + relZ * fz;
        if (fwdToInt <= 0 || fwdToInt >= 26.0) continue;
        const latToInt = Math.abs(relX * rx + relZ * rz);
        if (latToInt > 4.25) continue;

        const distToStopBar = fwdToInt - actor.halfLen - inter.stopBarDist;
        if (distToStopBar < -0.12 || distToStopBar > 19.0) continue;

        let occupiedByConflicting = false;
        for (const t of this.vehicleTargets) {
          if (t.id === id) continue;
          const otherAnim = this.animatedActors.get(t.id);
          if (
            otherAnim?.parkingPhase === 'parked' ||
            otherAnim?.gasPhase === 'fueling' ||
            isBusTuckedInBay(otherAnim)
          ) {
            continue;
          }
          const { x: ox, z: oz } = getActorVisualXZ(otherAnim, t.position.x, t.position.z);
          const oRotY = otherAnim ? otherAnim.rotationY : t.rotationY;
          const ofx = Math.cos(oRotY);
          const ofz = -Math.sin(oRotY);
          const oHalfL = otherAnim ? otherAnim.halfLen : getActorHalfLength(t.kind);
          const oHalfW = getActorHalfWidth(t.kind);
          if (
            this.isMovingActorInFrontDuringContact(
              id,
              actor,
              fx,
              fz,
              myHalfW,
              t.id,
              otherAnim,
              ox,
              oz,
              ofx,
              ofz,
              oHalfL,
              oHalfW,
            )
          ) {
            continue;
          }
          const oSpeed = otherAnim ? otherAnim.currentSpeed : 0;

          const otherInBox = this.isVehicleInIntersectionBox(
            ox,
            oz,
            ofx,
            ofz,
            oHalfL,
            oHalfW,
            inter.x,
            inter.z,
            inter.stopBarDist < 5.0 ? 2.85 : 7.6,
          );

          // Also detect an opposing or cross-street moving vehicle actively entering past its stop bar
          const oRelX = inter.x - ox;
          const oRelZ = inter.z - oz;
          const oFwdToInt = oRelX * ofx + oRelZ * ofz;
          const oLatToInt = Math.abs(oRelX * -ofz + oRelZ * ofx);
          const oDistToStopBar = oFwdToInt - oHalfL - inter.stopBarDist;
          const otherEnteringAhead =
            oSpeed > 0.65 &&
            oFwdToInt > 0 &&
            oLatToInt <= 4.25 &&
            oDistToStopBar < 2.2 &&
            (oDistToStopBar + 0.35 < distToStopBar ||
              (Math.abs(oDistToStopBar - distToStopBar) <= 0.35 && id > t.id));

          // Don't Block the Box: avoid entering if a slow/stopped same-direction vehicle blocks our exit lane clearance
          const dotH = fx * ofx + fz * ofz;
          const oRelExitFwd = (ox - inter.x) * fx + (oz - inter.z) * fz;
          const oRelExitLat = Math.abs((ox - inter.x) * rx + (oz - inter.z) * rz);
          const oRearFromCenter = oRelExitFwd - oHalfL;
          const sameLaneExitBlocked =
            dotH > 0.78 &&
            oRelExitLat < 2.1 &&
            oRearFromCenter >= 4.0 &&
            oRearFromCenter < actor.halfLen * 2 + 5.8 &&
            oSpeed < 1.2;

          if (!otherInBox && !otherEnteringAhead && !sameLaneExitBlocked) {
            continue;
          }

          // Allow following only when a same-direction vehicle's rear bumper has cleared past the box and exit isn't stalled
          const otherRearPastCenter = oRearFromCenter > 4.6;
          if (!sameLaneExitBlocked && dotH > 0.78 && otherRearPastCenter) continue;

          occupiedByConflicting = true;
          break;
        }

        if (occupiedByConflicting) {
          const stopGap = distToStopBar - (isHeavyVehicle ? 0.3 : 0.14);
          const s = stopGap <= 0.1 ? 0 : clamp(stopGap / 8.5, 0, 1);
          if (s < minScale) minScale = s;
          if (stopGap <= 0.2) hardStop = true;
          maxAdvanceDist = Math.min(maxAdvanceDist, Math.max(0, stopGap));
        }
      }
    }

    // 1. Yield to pedestrians currently on any crosswalk / roadway ahead (or sidewalk apron when entering/exiting a parking lot or gas station)
    const checkingApronPed =
      actor.parkingPhase === 'entering-lot' ||
      actor.parkingPhase === 'exiting-lot' ||
      actor.gasPhase === 'entering-station' ||
      actor.gasPhase === 'exiting-station';
    for (const t of this.pedestrianTargets) {
      const animPed = this.animatedActors.get(t.id);
      const px = animPed ? animPed.x : t.position.x;
      const pz = animPed ? animPed.z : t.position.z;
      const pedRotY = animPed ? animPed.rotationY : t.rotationY;

      if (!checkingApronPed && !this.isOnCrosswalkArea(px, pz)) continue;

      const relX = px - actor.x;
      const relZ = pz - actor.z;
      const fwdDist = relX * fx + relZ * fz;
      const bumperDist = fwdDist - actor.halfLen;
      const signedLat = relX * rx + relZ * rz;
      const latDist = Math.abs(signedLat);
      const inDirectPath = latDist < myHalfW + 0.65;
      if (bumperDist >= 14.5) continue;
      if (inDirectPath ? fwdDist <= 0 : bumperDist <= 0.35) continue;
      const pedOverlappingFront = inDirectPath && fwdDist > 0 && bumperDist <= 0.5;
      if (actorInsideAnyIntersection && !pedOverlappingFront && fwdDist < actor.halfLen + 0.8) {
        continue;
      }

      const pedFx = Math.sin(pedRotY);
      const pedFz = Math.cos(pedRotY);
      const latApproach = -(pedFx * rx + pedFz * rz) * Math.sign(signedLat || 1);

      const lateralBand = actorInsideAnyIntersection ? myHalfW + 1.2 : myHalfW + 1.35;
      const shouldYield =
        pedOverlappingFront ||
        latDist < lateralBand ||
        (!actorInsideAnyIntersection &&
          latDist < 4.2 &&
          latApproach > 0.25 &&
          bumperDist > 1.2) ||
        (!animPed && latDist < 3.5);

      if (shouldYield) {
        const s = pedOverlappingFront ? 0 : clamp((bumperDist - 2.6) / 11.0, 0, 1);
        if (s < minScale) minScale = s;
        if (pedOverlappingFront) hardStop = true;
        if (bumperDist < 10.6) yieldingToPed = true;
      }
    }

    // 1b. Human defensive slowdown when approaching crosswalks and intersections
    if (!inParkingManeuver && actor.kind !== 'bike') {
      // Crosswalks: ease off accelerator and scan for curb pedestrians
      for (const cw of this.crosswalkEntries) {
        const relX = cw.x - actor.x;
        const relZ = cw.z - actor.z;
        if (relX * relX + relZ * relZ > 23 * 23) continue;
        // Crosswalk strip spans local Z axis; traffic traverses along local X axis (cw.cos, -cw.sin)
        if (Math.abs(fx * cw.cos - fz * cw.sin) < 0.72) continue;
        const fwdDist = relX * fx + relZ * fz;
        const latDist = Math.abs(relX * rx + relZ * rz);
        if (latDist > cw.halfW - 0.25) continue;

        const distToCrosswalk = fwdDist - actor.halfLen - cw.halfL;
        if (distToCrosswalk > 0 && distToCrosswalk <= 15.0) {
          let curbPedNear = false;
          for (const t of this.pedestrianTargets) {
            const animPed = this.animatedActors.get(t.id);
            if (animPed?.buildingVisitPhase === 'inside') continue;
            const px = animPed ? animPed.x : t.position.x;
            const pz = animPed ? animPed.z : t.position.z;
            if (Math.hypot(px - cw.x, pz - cw.z) < 5.8) {
              curbPedNear = true;
              break;
            }
          }
          const edgeSpeedScale = curbPedNear
            ? clamp(0.38 / caution, 0.28, 0.48)
            : clamp(0.6 / caution, 0.46, 0.7);
          const u = clamp(distToCrosswalk / 15.0, 0, 1);
          const smoothU = u * u * (3 - 2 * u);
          const cwScale = edgeSpeedScale + (1 - edgeSpeedScale) * smoothU;
          if (cwScale < minScale) minScale = cwScale;
        }
      }

      // Intersections & T-junctions: lift off throttle on approach (slower if unsignalized or turning)
      if (!actorInsideAnyIntersection) {
        let isTurningSoon = false;
        if (actor.graphNodeId !== undefined && actor.graphNodeId < this.roadGraph.nodes.length) {
          const destNode = this.roadGraph.nodes[actor.graphNodeId];
          if (destNode && fx * destNode.dirX + fz * destNode.dirZ < 0.78) {
            isTurningSoon = true;
          }
        }
        for (const inter of this.intersectionEntries) {
          const relX = inter.x - actor.x;
          const relZ = inter.z - actor.z;
          const fwdToInt = relX * fx + relZ * fz;
          if (fwdToInt <= 0 || fwdToInt > 26.0) continue;
          const latToInt = Math.abs(relX * rx + relZ * rz);
          if (latToInt > 4.25) continue;

          const distToStopBar = fwdToInt - actor.halfLen - inter.stopBarDist;
          if (distToStopBar > 0 && distToStopBar <= 15.5) {
            let hasSignal = false;
            for (const ctrl of this.trafficControllers) {
              if (Math.hypot(ctrl.cx - inter.x, ctrl.cz - inter.z) < 2.2) {
                hasSignal = true;
                break;
              }
            }
            const baseApproach = hasSignal
              ? isTurningSoon
                ? 0.56
                : 0.76
              : isTurningSoon
                ? 0.42
                : 0.52;
            const targetApproach = clamp(baseApproach / caution, 0.34, 0.84);
            const u = clamp(distToStopBar / 15.5, 0, 1);
            const smoothU = u * u * (3 - 2 * u);
            const intScale = targetApproach + (1 - targetApproach) * smoothU;
            if (intScale < minScale) minScale = intScale;
          }
        }
      }
    }

    // Check if actor is already inside any roundabout circulating ring
    let actorRoundaboutIdx = -1;
    let actorRbAngle = 0;
    let actorRbR = Infinity;
    let actorRbRingR = 8.55;
    for (const rbInfo of this.roundaboutEntries) {
      const rb = rbInfo.entry;
      const d = Math.hypot(actor.x - rb.target.position.x, actor.z - rb.target.position.z);
      if (d <= rbInfo.ringZoneR) {
        actorRoundaboutIdx = rbInfo.idx;
        actorRbR = d;
        actorRbRingR = rbInfo.ringZoneR;
        actorRbAngle = Math.atan2(actor.x - rb.target.position.x, actor.z - rb.target.position.z);
        break;
      }
    }

    // 2. Roundabout right-of-way: entering traffic MUST wait for vehicles already inside the roundabout
    if (!inParkingManeuver && actorRoundaboutIdx < 0) {
      for (const rbInfo of this.roundaboutEntries) {
        const rb = rbInfo.entry;
        const { isMini, ringZoneR, yieldLineR, approachMaxR } = rbInfo;

        const rcx = rb.target.position.x;
        const rcz = rb.target.position.z;
        const dxC = actor.x - rcx;
        const dzC = actor.z - rcz;
        const rA = Math.hypot(dxC, dzC);
        if (rA <= ringZoneR || rA >= approachMaxR) continue;

        const approachCos = (-dxC * fx - dzC * fz) / rA;
        if (approachCos < 0.15) continue;

        const stopDist = rA - (yieldLineR + actor.halfLen + 0.35);
        // Front bumper is already past the yield line into the roundabout mouth -> keep clearing instead of deadlocking
        if (stopDist < -0.25) continue;

        const armAngle = Math.atan2(dxC, dzC);
        for (const t of this.vehicleTargets) {
          if (t.id === id) continue;
          const otherAnim = this.animatedActors.get(t.id);
          const otherSpeed = otherAnim ? otherAnim.currentSpeed : 0;
          // Do not wait forever for a vehicle already stopped/yielding inside the ring
          if (otherAnim && otherSpeed < 0.25 && otherAnim.isYielding) continue;
          const ox = otherAnim ? otherAnim.x : t.position.x;
          const oz = otherAnim ? otherAnim.z : t.position.z;
          const oRotY = otherAnim ? otherAnim.rotationY : t.rotationY;
          const rB = Math.hypot(ox - rcx, oz - rcz);
          if (rB > ringZoneR + 0.65) continue;

          // Ignore vehicles that have already turned outbound onto an exit arm
          const ofx = Math.cos(oRotY);
          const ofz = -Math.sin(oRotY);
          const oHalfL = otherAnim ? otherAnim.halfLen : getActorHalfLength(t.kind);
          const oHalfW = getActorHalfWidth(t.kind);
          if (
            this.isMovingActorInFrontDuringContact(
              id,
              actor,
              fx,
              fz,
              myHalfW,
              t.id,
              otherAnim,
              ox,
              oz,
              ofx,
              ofz,
              oHalfL,
              oHalfW,
            )
          ) {
            continue;
          }
          const radialOutB =
            rB > 0.1 ? ((ox - rcx) * ofx + (oz - rcz) * ofz) / rB : 0;
          if (radialOutB > 0.65 && rB > (isMini ? 4.4 : 7.6)) continue;

          const angleB = Math.atan2(ox - rcx, oz - rcz);
          let delta = armAngle - angleB;
          while (delta < 0) delta += Math.PI * 2;
          // Only yield to circulating traffic actively approaching upstream of our entry arm
          if (delta > 0.02 && delta <= 1.85) {
            const s = stopDist <= 0.2 ? 0 : clamp(stopDist / 8.5, 0, 1);
            if (s < minScale) minScale = s;
            if (stopDist <= 0.25) hardStop = true;
          }
        }
      }
    }

    // 3. Vehicle-to-vehicle following, roundabout arc spacing, & intersection right-of-way
    for (const t of this.vehicleTargets) {
      if (t.id === id) continue;
      const otherAnim = this.animatedActors.get(t.id);
      if (
        otherAnim?.parkingPhase === 'parked' ||
        otherAnim?.gasPhase === 'fueling' ||
        (isBusTuckedInBay(otherAnim) &&
          (actor.kind !== 'bus' ||
            !actor.busApproachStopId ||
            actor.busApproachStopId !== (otherAnim?.busStopId ?? otherAnim?.busApproachStopId)))
      ) {
        continue;
      }
      const { x: ox, z: oz } = getActorVisualXZ(otherAnim, t.position.x, t.position.z);
      const oRotY = otherAnim ? otherAnim.rotationY : t.rotationY;
      const otherSpeed = otherAnim ? otherAnim.currentSpeed : 0;
      const otherHalfLen = otherAnim ? otherAnim.halfLen : getActorHalfLength(t.kind);
      const otherHalfW = getActorHalfWidth(t.kind);

      const selfVis = getActorVisualXZ(actor, actor.x, actor.z);
      const relX = ox - selfVis.x;
      const relZ = oz - selfVis.z;
      const maxCheckDist = actor.halfLen + otherHalfLen + 24.0;
      if (relX * relX + relZ * relZ > maxCheckDist * maxCheckDist) continue;

      const ofx = Math.cos(oRotY);
      const ofz = -Math.sin(oRotY);
      if (
        this.isMovingActorInFrontDuringContact(
          id,
          actor,
          fx,
          fz,
          myHalfW,
          t.id,
          otherAnim,
          ox,
          oz,
          ofx,
          ofz,
          otherHalfLen,
          otherHalfW,
        )
      ) {
        continue;
      }
      const dotHeading = fx * ofx + fz * ofz;

      let skipIntersectionCrossing = false;
      // Roundabout circulatory arc following (handles tight 60-120 deg curve spacing)
      if (actorRoundaboutIdx >= 0) {
        const rb = this.modularRoadEntries[actorRoundaboutIdx];
        const rcx = rb.target.position.x;
        const rcz = rb.target.position.z;
        const rB = Math.hypot(ox - rcx, oz - rcz);
        const otherRadialOut =
          rB > 0.1 ? ((ox - rcx) * ofx + (oz - rcz) * ofz) / rB : 0;
        // Only apply arc-following spacing to vehicles actually circulating around the ring
        // (prevents long vehicles stopped radially at an entry arm from freezing circulating traffic)
        if (rB <= actorRbRingR - 0.25 && Math.abs(otherRadialOut) < 0.72) {
          const angleB = Math.atan2(ox - rcx, oz - rcz);
          let arcAngle = angleB - actorRbAngle;
          while (arcAngle < 0) arcAngle += Math.PI * 2;
          if (arcAngle > 0.02 && arcAngle < Math.PI) {
            const arcDist = arcAngle * ((actorRbR + rB) * 0.5);
            const bumperGap = arcDist - (actor.halfLen + otherHalfLen);
            const movingHeadway =
              otherSpeed > 0.35
                ? Math.max(otherSpeed * headwaySec * 0.82, actor.currentSpeed * headwaySec * 0.52)
                : actor.currentSpeed * headwaySec * 0.35;
            const dynamicGap = stopPad + movingHeadway;
            const followWindow = dynamicGap + 6.5;
            if (bumperGap < followWindow) {
              const leadRatio =
                otherSpeed > 0.35
                  ? clamp((otherSpeed * 0.96) / Math.max(actor.speed, 1.0), 0, 1)
                  : 0;
              let s: number;
              if (bumperGap <= stopPad) {
                s = 0;
              } else if (bumperGap < dynamicGap) {
                const tightFrac = clamp(
                  (bumperGap - stopPad) / Math.max(0.25, dynamicGap - stopPad),
                  0,
                  1,
                );
                s = leadRatio * tightFrac * 0.86;
              } else {
                const gapFrac = clamp((bumperGap - dynamicGap) / 6.5, 0, 1);
                s = leadRatio + (1 - leadRatio) * gapFrac;
              }
              if (s < minScale) minScale = s;
              if (bumperGap <= hardFloor + 0.04) hardStop = true;
              if (otherAnim?.isYielding && bumperGap < dynamicGap + 2.0) yieldingToPed = true;
              maxAdvanceDist = Math.min(
                maxAdvanceDist,
                Math.max(0, bumperGap - hardFloor),
              );
            }
          }
          continue;
        }
        // Circulating traffic inside a roundabout has right-of-way over outside entering arms
        skipIntersectionCrossing = true;
      }

      const fwdDist = relX * fx + relZ * fz;
      const latDist = Math.abs(relX * rx + relZ * rz);
      const sinHeading = Math.sqrt(Math.max(0, 1 - dotHeading * dotHeading));
      const otherProjHalfL = otherHalfLen * Math.abs(dotHeading) + otherHalfW * sinHeading;
      const otherProjHalfW = otherHalfLen * sinHeading + otherHalfW * Math.abs(dotHeading);
      const isSameDirection = dotHeading > 0.35;
      const bumperGap = fwdDist - (actor.halfLen + otherProjHalfL);
      const movingHeadway =
        isSameDirection && otherSpeed > 0.35
          ? Math.max(otherSpeed * headwaySec, actor.currentSpeed * headwaySec * 0.62)
          : actor.currentSpeed * headwaySec * 0.42;
      const dynamicGap = stopPad + movingHeadway;
      const followRamp = Math.max(8.5, actor.speed * 0.95);

      // A. Same-lane following / parked obstacle / direct-lane head-on guard
      const isParkedAhead = otherSpeed < 0.25 && fwdDist > 0;
      const isDirectLaneHeadOn =
        dotHeading < -0.35 && latDist < myHalfW + otherProjHalfW + 0.3;

      if (isSameDirection || isParkedAhead || isDirectLaneHeadOn) {
        const laneHalfBand =
          myHalfW + otherProjHalfW + (isSameDirection && dotHeading < 0.92 ? 0.85 : 0.45);
        if (fwdDist > 0 && latDist < laneHalfBand && bumperGap < dynamicGap + followRamp) {
          const leadRatio =
            isSameDirection && otherSpeed > 0.35
              ? clamp((otherSpeed * 0.96) / Math.max(actor.speed, 1.0), 0, 1)
              : 0;
          let s: number;
          if (bumperGap <= stopPad) {
            s = 0;
          } else if (bumperGap < dynamicGap) {
            const tightFrac = clamp(
              (bumperGap - stopPad) / Math.max(0.25, dynamicGap - stopPad),
              0,
              1,
            );
            s = leadRatio * tightFrac * 0.86;
          } else {
            const gapFrac = clamp((bumperGap - dynamicGap) / followRamp, 0, 1);
            s = leadRatio + (1 - leadRatio) * gapFrac;
          }
          if (s < minScale) minScale = s;
          if (bumperGap <= hardFloor + 0.04) hardStop = true;
          if (otherAnim?.isYielding && bumperGap < dynamicGap + 2.0) yieldingToPed = true;
          maxAdvanceDist = Math.min(
            maxAdvanceDist,
            Math.max(0, bumperGap - hardFloor),
          );
        }
      }

      // B. Crossing / Intersection right-of-way (4-way, T-junction, merging traffic)
      const det = fz * ofx - fx * ofz;
      if (!skipIntersectionCrossing && Math.abs(det) > 0.22) {
        const sCross = (relZ * ofx - relX * ofz) / det;
        const uCross = (fx * relZ - fz * relX) / det;
        const clearA = actor.halfLen + otherHalfW + 2.0;
        const clearB = otherHalfLen + myHalfW + 2.0;

        if (
          sCross >= -actor.halfLen - 0.5 &&
          sCross <= actor.halfLen + 17.5 &&
          uCross >= -otherHalfLen - 1.2 &&
          uCross <= otherHalfLen + 18.0
        ) {
          // If moving other vehicle is already stopped outside the box yielding, don't deadlock
          const otherStoppedYielding =
            otherAnim && otherSpeed < 0.45 && uCross > clearB + 0.4;
          if (!otherStoppedYielding) {
            const vA = Math.max(actor.speed * 0.8, actor.currentSpeed, 2.5);
            const tAEnter = Math.max(0, (sCross - clearA) / vA);
            const tAExit = Math.max(0, (sCross + clearA) / vA);
            const tBEnter = otherSpeed < 0.45 ? 0 : Math.max(0, (uCross - clearB) / otherSpeed);
            const tBExit = otherSpeed < 0.45 ? 99 : Math.max(0, (uCross + clearB) / otherSpeed);

            if (tAEnter <= tBExit + 1.0 && tBEnter <= tAExit + 1.0) {
              let mustYield = false;
              const iz = actor.z + fz * sCross;

              if (uCross <= clearB && sCross > clearA) {
                // Other vehicle is already occupying the crossing point
                mustYield = true;
              } else if (
                (sCross <= clearA || actorInsideAnyIntersection) &&
                uCross > clearB
              ) {
                // We are already inside the intersection / crossing; finish clearing
                mustYield = false;
              } else {
                // Through-traffic on main corridor has priority over side-street merging traffic
                const aMainThrough =
                  Math.abs(iz) <= 4.5 && Math.abs(actor.z) <= 4.0 && Math.abs(fx) >= 0.85;
                const bMainThrough =
                  Math.abs(iz) <= 4.5 && Math.abs(oz) <= 4.0 && Math.abs(ofx) >= 0.85;

                if (!aMainThrough && bMainThrough) {
                  mustYield = true;
                } else if (aMainThrough && !bMainThrough) {
                  mustYield = false;
                } else {
                  const bumperDistA = sCross - actor.halfLen;
                  const bumperDistB = uCross - otherHalfLen;
                  if (bumperDistB + 2.0 < bumperDistA) {
                    mustYield = true;
                  } else if (bumperDistA + 2.0 < bumperDistB) {
                    mustYield = false;
                  } else {
                    // Equal arrival: Yield to vehicle approaching from the RIGHT
                    const rightDot = relX * rx + relZ * rz;
                    if (rightDot > 0.6) mustYield = true;
                    else if (rightDot < -0.6) mustYield = false;
                    else mustYield = id > t.id;
                  }
                }
              }

              if (mustYield) {
                const stopDist = sCross - clearA;
                const brakeWindow = Math.max(7.5, actor.speed * 1.2);
                const scale = stopDist <= hardFloor ? 0 : clamp(stopDist / brakeWindow, 0, 1);
                if (scale < minScale) minScale = scale;
                if (stopDist <= stopPad + 0.05 && sCross > -actor.halfLen * 0.4) hardStop = true;
              }
            }
          }
        }
      }

      // C. Exact oriented-box forward corridor collision guard (prevents angled/turning bumper contact)
      const hitFwdRaw = this.getSweptCorridorHitFwd(
        actor.x,
        actor.z,
        fx,
        fz,
        rx,
        rz,
        myHalfW + 0.42,
        ox,
        oz,
        ofx,
        ofz,
        otherHalfLen,
        otherHalfW,
      );
      const hitFwd =
        hitFwdRaw < actor.halfLen * 0.45
          ? this.getSweptCorridorHitFwd(
              actor.x,
              actor.z,
              fx,
              fz,
              rx,
              rz,
              myHalfW + 0.12,
              ox,
              oz,
              ofx,
              ofz,
              otherHalfLen,
              otherHalfW,
            )
          : hitFwdRaw;
      if (
        hitFwd < Infinity &&
        hitFwd >= -actor.halfLen * 0.25 &&
        !(fwdDist <= 0.05 && dotHeading >= -0.35)
      ) {
        let ignoreStationarySideTurn = false;
        if (
          otherSpeed < 0.35 &&
          actor.subPath &&
          actor.subPath.length >= 2 &&
          actor.graphNodeId !== undefined
        ) {
          const destNode = this.roadGraph.nodes[actor.graphNodeId];
          if (destNode) {
            const turnDot = fx * destNode.dirX + fz * destNode.dirZ;
            if (turnDot < 0.9) {
              let minPathDistSq = Infinity;
              let px = actor.x;
              let pz = actor.z;
              const startIdx = actor.subPathIdx ?? 0;
              for (let k = startIdx; k < actor.subPath.length; k++) {
                const wp = actor.subPath[k];
                const abx = wp.x - px;
                const abz = wp.z - pz;
                const abLenSq = abx * abx + abz * abz;
                const t =
                  abLenSq > 1e-4
                    ? clamp(((ox - px) * abx + (oz - pz) * abz) / abLenSq, 0, 1)
                    : 0;
                const qx = px + abx * t;
                const qz = pz + abz * t;
                const dSq = (ox - qx) * (ox - qx) + (oz - qz) * (oz - qz);
                if (dSq < minPathDistSq) minPathDistSq = dSq;
                px = wp.x;
                pz = wp.z;
              }
              // Include 4.5m exit tangent along destination node direction
              const ex = px + destNode.dirX * 4.5;
              const ez = pz + destNode.dirZ * 4.5;
              const abx = ex - px;
              const abz = ez - pz;
              const abLenSq = abx * abx + abz * abz;
              const t =
                abLenSq > 1e-4
                  ? clamp(((ox - px) * abx + (oz - pz) * abz) / abLenSq, 0, 1)
                  : 0;
              const qx = px + abx * t;
              const qz = pz + abz * t;
              const dSq = (ox - qx) * (ox - qx) + (oz - qz) * (oz - qz);
              if (dSq < minPathDistSq) minPathDistSq = dSq;

              const pathClearance = myHalfW + Math.max(otherHalfW, otherHalfLen) + 0.65;
              if (minPathDistSq > pathClearance * pathClearance) {
                ignoreStationarySideTurn = true;
              }
            }
          }
        }

        const bumperGap = Math.max(0, hitFwd) - actor.halfLen;
        const movingHeadway =
          dotHeading > 0.35 && otherSpeed > 0.35
            ? Math.max(otherSpeed * headwaySec * 0.85, actor.currentSpeed * headwaySec * 0.55)
            : actor.currentSpeed * headwaySec * 0.35;
        const dynamicCorridorGap = stopPad + movingHeadway;
        const corridorRamp = Math.max(7.0, actor.speed * 0.85);
        if (!ignoreStationarySideTurn || (hitFwd >= actor.halfLen * 0.55 && bumperGap <= 0.15)) {
          const leadRatio =
            dotHeading > 0.35 && otherSpeed > 0.35
              ? clamp((otherSpeed * 0.96) / Math.max(actor.speed, 1.0), 0, 1)
              : 0;
          if (bumperGap <= stopPad) {
            minScale = 0;
            if (bumperGap <= hardFloor + 0.04) hardStop = true;
          } else if (bumperGap < dynamicCorridorGap) {
            const tightFrac = clamp(
              (bumperGap - stopPad) / Math.max(0.25, dynamicCorridorGap - stopPad),
              0,
              1,
            );
            const s = leadRatio * tightFrac * 0.86;
            if (s < minScale) minScale = s;
          } else if (bumperGap < dynamicCorridorGap + corridorRamp) {
            const gapFrac = clamp((bumperGap - dynamicCorridorGap) / corridorRamp, 0, 1);
            const s = leadRatio + (1 - leadRatio) * gapFrac;
            if (s < minScale) minScale = s;
          }
          maxAdvanceDist = Math.min(maxAdvanceDist, Math.max(0, bumperGap - hardFloor));
        }
      }
    }

    // 4. Hold cleanly inside the asphalt edge if a perimeter wrap destination is physically occupied
    if (
      !inParkingManeuver &&
      !actor.seekingRoad &&
      actor.graphNodeId !== undefined &&
      actor.subPath &&
      actor.subPath.length > 0 &&
      (actor.subPathIdx ?? 0) === actor.subPath.length - 1
    ) {
      const wrapEdge = this.getWrapEdgeForNode(actor.graphNodeId);
      if (wrapEdge) {
        const wp = actor.subPath[actor.subPathIdx ?? 0];
        const outNode = this.roadGraph.nodes[actor.graphNodeId];
        const alignOut = outNode ? fx * outNode.dirX + fz * outNode.dirZ : 1;
        if (wp && alignOut >= 0.85) {
          const distToEnd = Math.hypot(wp.x - actor.x, wp.z - actor.z);
          const wrapHoldInset = Math.min(actor.halfLen, 4.65);
          if (distToEnd <= wrapHoldInset + 16.0) {
            const placement = this.resolveWrapPlacement(id, actor, wrapEdge.toNodeId);
            if (!placement.clear) {
              const stopGap = distToEnd - wrapHoldInset - (isHeavyVehicle ? 0.3 : 0.1);
              if (stopGap <= 0.12) {
                minScale = 0;
                hardStop = true;
                maxAdvanceDist = Math.min(maxAdvanceDist, 0);
              } else {
                const s = clamp(Math.sqrt(stopGap / 14.0) * 0.9, 0, 1);
                if (s < minScale) minScale = s;
                maxAdvanceDist = Math.min(maxAdvanceDist, Math.max(0, stopGap));
              }
            }
          }
        }
      }
    }

    return { scale: minScale, yieldingToPed, hardStop, maxAdvanceDist };
  }

  public requestRender(): void {
    if (this.disposed || this.contextLost) return;
    if (this.renderBusy) {
      this.renderDirty = true;
      return;
    }

    const maxFps = this.controlsConfig.maxFps;
    if (maxFps > 0 && this.lastRenderTime > 0) {
      const minIntervalMs = 1000 / maxFps;
      const elapsed = performance.now() - this.lastRenderTime;
      if (elapsed < minIntervalMs - 1.5) {
        this.renderBusy = true;
        this.fpsTimerId = window.setTimeout(() => {
          this.fpsTimerId = 0;
          if (this.disposed) return;
          this.renderBusy = false;
          this.requestRender();
        }, Math.max(1, minIntervalMs - elapsed));
        return;
      }
    }

    this.renderBusy = true;
    this.frameId = requestAnimationFrame(() => {
      if (this.disposed) return;
      this.renderDirty = false;

      const now = performance.now();
      this.lastRenderTime = now;
      const delta = Math.min((now - this.lastTickTime) / 1000, 0.1);
      this.lastTickTime = now;

      this.fpsFrames += 1;
      const fpsElapsed = now - this.fpsSampleStart;
      if (fpsElapsed >= 500) {
        const measured = Math.round((this.fpsFrames * 1000) / fpsElapsed);
        this.fpsFrames = 0;
        this.fpsSampleStart = now;
        this.callbacks.onRenderFps?.(measured);
      }

      let keepAnimating = false;

      if (this.cameraTransition.active) {
        const lambda = 7.5;
        this.camera.position.x = THREE.MathUtils.damp(
          this.camera.position.x,
          this.cameraTransition.targetPos.x,
          lambda,
          delta,
        );
        this.camera.position.y = THREE.MathUtils.damp(
          this.camera.position.y,
          this.cameraTransition.targetPos.y,
          lambda,
          delta,
        );
        this.camera.position.z = THREE.MathUtils.damp(
          this.camera.position.z,
          this.cameraTransition.targetPos.z,
          lambda,
          delta,
        );
        this.controls.target.x = THREE.MathUtils.damp(
          this.controls.target.x,
          this.cameraTransition.targetLookAt.x,
          lambda,
          delta,
        );
        this.controls.target.y = THREE.MathUtils.damp(
          this.controls.target.y,
          this.cameraTransition.targetLookAt.y,
          lambda,
          delta,
        );
        this.controls.target.z = THREE.MathUtils.damp(
          this.controls.target.z,
          this.cameraTransition.targetLookAt.z,
          lambda,
          delta,
        );

        const posDist = _vec3A
          .copy(this.camera.position)
          .distanceTo(this.cameraTransition.targetPos);
        const tgtDist = _vec3B
          .copy(this.controls.target)
          .distanceTo(this.cameraTransition.targetLookAt);

        if (this.cameraControlMode === 'pan') {
          this.camera.lookAt(this.controls.target);
        }

        if (posDist < 0.04 && tgtDist < 0.04) {
          this.camera.position.copy(this.cameraTransition.targetPos);
          this.controls.target.copy(this.cameraTransition.targetLookAt);
          if (this.cameraControlMode === 'pan') {
            this.camera.lookAt(this.controls.target);
            _euler.setFromQuaternion(this.camera.quaternion, 'YXZ');
            this.freePitch = _euler.x;
            this.freeYaw = _euler.y;
          }
          this.cameraTransition.active = false;
        } else {
          keepAnimating = true;
        }
      }

      // Free camera translation using customizable keybinds + unbound secondary arrows/Q/E
      const kb = this.controlsConfig.keybinds;
      const hasBoundFwd =
        this.pressedKeys.has(kb.moveForward) ||
        (!this.isAnyActionBoundTo('ArrowUp') && this.pressedKeys.has('ArrowUp'));
      const hasBoundBack =
        this.pressedKeys.has(kb.moveBackward) ||
        (!this.isAnyActionBoundTo('ArrowDown') && this.pressedKeys.has('ArrowDown'));
      const hasBoundRight =
        this.pressedKeys.has(kb.moveRight) ||
        (!this.isAnyActionBoundTo('ArrowRight') && this.pressedKeys.has('ArrowRight'));
      const hasBoundLeft =
        this.pressedKeys.has(kb.moveLeft) ||
        (!this.isAnyActionBoundTo('ArrowLeft') && this.pressedKeys.has('ArrowLeft'));
      const hasBoundUp =
        this.pressedKeys.has(kb.moveUp) ||
        (!this.isAnyActionBoundTo('KeyE') && this.pressedKeys.has('KeyE'));
      const hasBoundDown =
        this.pressedKeys.has(kb.moveDown) ||
        (kb.moveDown === 'ShiftLeft' && this.pressedKeys.has('ShiftRight')) ||
        (!this.isAnyActionBoundTo('KeyQ') && this.pressedKeys.has('KeyQ'));

      const moveFwd = clamp(
        (hasBoundFwd ? 1 : 0) - (hasBoundBack ? 1 : 0) + this.touchMoveInput.forward,
        -1,
        1,
      );
      const moveRight = clamp(
        (hasBoundRight ? 1 : 0) - (hasBoundLeft ? 1 : 0) + this.touchMoveInput.right,
        -1,
        1,
      );
      const moveUp = clamp(
        (hasBoundUp ? 1 : 0) - (hasBoundDown ? 1 : 0) + this.touchMoveInput.up,
        -1,
        1,
      );

      if (moveFwd !== 0 || moveRight !== 0 || moveUp !== 0) {
        const speed = 15.5 * this.controlsConfig.moveSpeed * Math.max(delta, 0.016);

        this.camera.getWorldDirection(_vec3A);
        _vec3A.y = 0;
        if (_vec3A.lengthSq() < 1e-5) {
          _vec3A.set(0, 0, -1);
        } else {
          _vec3A.normalize();
        }
        _vec3B.crossVectors(_vec3A, this.camera.up).normalize();

        _vec3C.set(0, 0, 0);
        if (moveFwd !== 0) _vec3C.addScaledVector(_vec3A, moveFwd);
        if (moveRight !== 0) _vec3C.addScaledVector(_vec3B, moveRight);
        if (_vec3C.lengthSq() > 1) _vec3C.normalize();
        _vec3C.multiplyScalar(speed);
        _vec3C.y = moveUp * speed * 0.75;

        const nextCamX = clamp(this.camera.position.x + _vec3C.x, -110, 110);
        const nextCamZ = clamp(this.camera.position.z + _vec3C.z, -110, 110);
        const nextCamY = clamp(this.camera.position.y + _vec3C.y, 0.45, 75);

        const actualDx = nextCamX - this.camera.position.x;
        const actualDy = nextCamY - this.camera.position.y;
        const actualDz = nextCamZ - this.camera.position.z;

        if (actualDy > 0 && this.orbitGroundLift > 0) {
          this.orbitGroundLift = Math.max(0, this.orbitGroundLift - actualDy);
        }
        this.camera.position.set(nextCamX, nextCamY, nextCamZ);
        this.controls.target.set(
          clamp(this.controls.target.x + actualDx, -110, 110),
          clamp(this.controls.target.y + actualDy, -80, 140),
          clamp(this.controls.target.z + actualDz, -110, 110),
        );
        keepAnimating = true;
      }

      if (this.cameraControlMode === 'orbit') {
        const dampingMoved = this.controls.update();
        this.enforceOrbitGroundClearance();
        if (dampingMoved && !this.isSoftwareGl) {
          keepAnimating = true;
        }
      }

      // 3b. Advance synchronized traffic signals
      if (this.trafficControllers.length > 0 && delta > 0) {
        this.trafficSignalClock += Math.min(delta, 0.1);
        this.updateTrafficLightVisuals();
        keepAnimating = true;
      }

      // 4. Advance walking pedestrian & driving cars
      if (this.animatedActors.size > 0 && delta > 0) {
        const stepDelta = Math.min(delta, 0.08);
        this.simElapsedSeconds += stepDelta;
        const hasParkingLots =
          this.roadGraph.nodes.length > 0 &&
          this.vehicleTargets.length > 0 &&
          this.currentTargets.some((t) => t.kind === 'parking-lot');
        const hasGasStations =
          this.roadGraph.nodes.length > 0 &&
          this.vehicleTargets.length > 0 &&
          this.roadConnectorEntries.some((c) => c.kind === 'gas-station-driveway');

        for (const [id, actor] of this.animatedActors.entries()) {
          const group = this.targetGroups.get(id);
          if (!group) continue;
          if (group.userData.simCulled && this.draggingTargetId !== id) continue;

          if (this.draggingTargetId === id && this.targetDragActivated) {
            actor.x = group.position.x;
            actor.z = group.position.z;
            if (actor.motion === 'walk') {
              this.clearActorBuildingVisit(actor);
              group.visible = true;
            } else if (actor.motion === 'drive') {
              if (actor.parkingPhase !== undefined) {
                this.clearActorParkingState(actor);
                actor.parkingTripTimer = 420 + Math.random() * 180;
              }
              if (actor.gasPhase !== undefined) {
                this.clearActorGasState(actor);
                actor.gasTripTimer = this.sampleGasTripInterval();
              }
            }
            continue;
          }

          if (actor.motion === 'drive') {
            const lotAtActor = this.findParkingLotAtPoint(actor.x, actor.z);
            const isInParkingLot =
              actor.parkingPhase === 'parked' ||
              actor.parkingPhase === 'entering-lot' ||
              actor.parkingPhase === 'reversing-out' ||
              (actor.parkingPhase === 'exiting-lot' && lotAtActor !== null) ||
              lotAtActor !== null;
            const isAtGasPump = actor.gasPhase === 'fueling';
            const isClickedOrSelected =
              this.selectedTargetId === id ||
              (this.draggingTargetId === id && !this.targetDragActivated);
            if (isClickedOrSelected && (isInParkingLot || isAtGasPump)) {
              actor.currentSpeed = 0;
              actor.isBraking = false;
              actor.isYielding = false;
              if (
                actor.parkingPhase === 'parked' &&
                actor.parkingDwellTimer !== undefined &&
                actor.parkingDwellTimer < 5
              ) {
                actor.parkingDwellTimer = 5;
              }
              if (
                actor.gasPhase === 'fueling' &&
                actor.gasDwellTimer !== undefined &&
                actor.gasDwellTimer < 5
              ) {
                actor.gasDwellTimer = 5;
              }
              group.position.x = actor.x;
              group.position.z = actor.z;
              group.position.y = THREE.MathUtils.damp(group.position.y, 0.015, 14, stepDelta);
              group.rotation.y = actor.rotationY;
              continue;
            }
          }

          if (actor.motion === 'walk') {
            // Handle indoor dwell phase cleanly before ground walking logic
            if (actor.buildingVisitPhase === 'inside') {
              if (!this.isVisitBuildingValid(actor)) {
                if (
                  actor.visitSidewalkPos &&
                  !this.isPointInsideAnyRoadOrConnector(
                    actor.visitSidewalkPos.x,
                    actor.visitSidewalkPos.z,
                  )
                ) {
                  actor.x = actor.visitSidewalkPos.x;
                  actor.z = actor.visitSidewalkPos.z;
                }
                this.clearActorBuildingVisit(actor);
                actor.buildingVisitTimer = 300 + Math.random() * 120;
                group.visible = true;
                this.initPedestrianWalk(actor);
              } else {
                group.visible = false;
                actor.currentSpeed = 0;
                actor.strideBlend = 0;
                actor.visitDwellTimer = (actor.visitDwellTimer ?? 10) - stepDelta;
                if (actor.visitDwellTimer <= 0) {
                  let doorBusy = false;
                  if (actor.visitDoorPos) {
                    for (const [otherId, other] of this.animatedActors.entries()) {
                      if (otherId === id || other.motion !== 'walk') continue;
                      if (
                        (other.buildingVisitPhase === 'entering-door' ||
                          other.buildingVisitPhase === 'exiting-door') &&
                        Math.hypot(
                          other.x - actor.visitDoorPos.x,
                          other.z - actor.visitDoorPos.z,
                        ) < 0.95
                      ) {
                        doorBusy = true;
                        break;
                      }
                    }
                  }
                  if (!doorBusy && actor.visitInsidePos && actor.visitDoorPos) {
                    actor.buildingVisitPhase = 'exiting-door';
                    actor.visitStepIdx = 0;
                    actor.x = actor.visitInsidePos.x;
                    actor.z = actor.visitInsidePos.z;
                    actor.walkGoalX = actor.visitDoorPos.x;
                    actor.walkGoalZ = actor.visitDoorPos.z;
                    actor.walkIsCrosswalk = false;
                    actor.walkPauseTimer = 0;
                    actor.rotationY = Math.atan2(
                      actor.visitDoorPos.x - actor.visitInsidePos.x,
                      actor.visitDoorPos.z - actor.visitInsidePos.z,
                    );
                    group.position.x = actor.x;
                    group.position.z = actor.z;
                    group.position.y = 0.12;
                    group.rotation.y = actor.rotationY;
                    group.visible = true;
                  }
                }
              }
              continue;
            }

            if (
              actor.buildingVisitPhase !== undefined &&
              !this.isVisitBuildingValid(actor)
            ) {
              this.clearActorBuildingVisit(actor);
              group.visible = true;
              this.initPedestrianWalk(actor);
            }

            if (
              actor.buildingVisitPhase === undefined &&
              !actor.seekingSidewalk &&
              !this.isOnCrosswalkArea(actor.x, actor.z)
            ) {
              actor.buildingVisitTimer =
                (actor.buildingVisitTimer ?? 45 + Math.random() * 110) - stepDelta;
              if (
                actor.buildingVisitTimer <= 0 &&
                (!actor.crossingWaypoints || !actor.walkIsCrosswalk)
              ) {
                if (!this.tryAssignBuildingVisit(id, actor)) {
                  actor.buildingVisitTimer = 15 + Math.random() * 15;
                }
              }
            }

            if (actor.walkGoalX === undefined || actor.walkGoalZ === undefined) {
              this.initPedestrianWalk(actor);
            }

            actor.walkIdleTime = (actor.walkIdleTime ?? 0) + stepDelta;
            const walkSeed = actor.walkSeed ?? 0;

            // Periodically vary natural stroll pace
            actor.speedDriftTimer = (actor.speedDriftTimer ?? 5.0) - stepDelta;
            if (actor.speedDriftTimer <= 0) {
              actor.speedDriftTimer = 3.5 + Math.random() * 6.0;
              actor.speed =
                getActorBaseSpeed(actor.kind, actor.rotationY) * (0.76 + Math.random() * 0.48);
            }

            let activeCrossingSteps = actor.crossingWaypoints;
            let cIdx = actor.crossingStepIdx ?? 0;
            let activeCrossingStep =
              activeCrossingSteps && cIdx < activeCrossingSteps.length
                ? activeCrossingSteps[cIdx]
                : undefined;

            if (activeCrossingStep) {
              actor.walkGoalX = activeCrossingStep.x;
              actor.walkGoalZ = activeCrossingStep.z;
              actor.walkIsCrosswalk = activeCrossingStep.action === 'cross';
            }

            // Handle curb pauses & random stroll pauses
            if ((actor.walkPauseTimer ?? 0) > 0) {
              actor.walkPauseTimer = Math.max(0, (actor.walkPauseTimer ?? 0) - stepDelta);
              if (actor.walkPauseTimer === 0 && !activeCrossingStep) {
                if (actor.walkCurrNodeId !== undefined) {
                  this.pickNextWalkTarget(actor);
                } else if (actor.routeId === 'Crossing') {
                  this.initPedestrianWalk(actor);
                  activeCrossingSteps = actor.crossingWaypoints;
                  cIdx = actor.crossingStepIdx ?? 0;
                  activeCrossingStep =
                    activeCrossingSteps && cIdx < activeCrossingSteps.length
                      ? activeCrossingSteps[cIdx]
                      : undefined;
                } else {
                  this.pickRandomFreeWalkTarget(actor);
                }
              }
            }

            const onRoadNow = this.isOnCrosswalkArea(actor.x, actor.z);
            if (onRoadNow) {
              actor.crosswalkCommitted = true;
              actor.walkPauseTimer = 0;
              actor.crossingCurbPaused = false;
            }
            const committedToCross = onRoadNow || Boolean(actor.crosswalkCommitted);

            let curbWaitYielding = false;
            let curbLookDirX = 0;
            let curbLookDirZ = 0;

            if (activeCrossingStep?.action === 'pause-at-curb' && actor.crossingCurbPaused) {
              const nextCross = activeCrossingSteps?.[cIdx + 1];
              if (nextCross) {
                curbLookDirX = nextCross.x - actor.x;
                curbLookDirZ = nextCross.z - actor.z;
              }
              if ((actor.walkPauseTimer ?? 0) <= 0 || committedToCross) {
                const trafficBlocked =
                  !committedToCross && nextCross
                    ? this.shouldPedestrianYield(actor, curbLookDirX, curbLookDirZ)
                    : false;
                if (trafficBlocked) {
                  curbWaitYielding = true;
                } else {
                  actor.crossingCurbPaused = false;
                  const nextIdx = cIdx + 1;
                  if (activeCrossingSteps && nextIdx < activeCrossingSteps.length) {
                    actor.crossingStepIdx = nextIdx;
                    cIdx = nextIdx;
                    activeCrossingStep = activeCrossingSteps[nextIdx];
                    actor.walkGoalX = activeCrossingStep.x;
                    actor.walkGoalZ = activeCrossingStep.z;
                    actor.walkIsCrosswalk = activeCrossingStep.action === 'cross';
                  } else {
                    this.transitionAfterCrossingPath(actor);
                    activeCrossingSteps = actor.crossingWaypoints;
                    cIdx = actor.crossingStepIdx ?? 0;
                    activeCrossingStep = undefined;
                  }
                }
              }
            }

            const inDoorway =
              actor.buildingVisitPhase === 'entering-door' ||
              actor.buildingVisitPhase === 'exiting-door';
            if (
              !inDoorway &&
              !activeCrossingStep &&
              !actor.seekingSidewalk &&
              actor.walkGoalX !== undefined &&
              actor.walkGoalZ !== undefined &&
              Math.hypot(actor.walkGoalX - actor.x, actor.walkGoalZ - actor.z) < 1.6 &&
              this.isPointBlockedForPedestrian(actor.walkGoalX, actor.walkGoalZ)
            ) {
              if (actor.buildingVisitPhase === 'approaching-building') {
                this.clearActorBuildingVisit(actor);
                actor.buildingVisitTimer = 20 + Math.random() * 15;
                this.initPedestrianWalk(actor);
              } else if (actor.walkCurrNodeId !== undefined) {
                this.pickNextWalkTarget(actor);
              } else {
                this.pickRandomFreeWalkTarget(actor);
              }
            }

            const goalX = actor.walkGoalX ?? actor.x;
            const goalZ = actor.walkGoalZ ?? actor.z;
            const dx = goalX - actor.x;
            const dz = goalZ - actor.z;
            const dist = Math.hypot(dx, dz);
            const paused = !committedToCross && (actor.walkPauseTimer ?? 0) > 0;
            const curbYielding =
              !committedToCross &&
              (curbWaitYielding || (!paused && this.shouldPedestrianYield(actor, dx, dz)));

            // Realistic staggered human reaction delay when light turns green or traffic clears (never mid-road!)
            if (committedToCross) {
              actor.walkWasYielding = false;
              actor.walkReactionTimer = 0;
            } else if (curbYielding) {
              actor.walkWasYielding = true;
              actor.walkReactionTimer = 0.14 + Math.random() * 0.48;
            } else if (actor.walkWasYielding) {
              actor.walkReactionTimer = Math.max(0, (actor.walkReactionTimer ?? 0) - stepDelta);
              if ((actor.walkReactionTimer ?? 0) <= 0) {
                actor.walkWasYielding = false;
              }
            }

            const reacting = !committedToCross && !curbYielding && (actor.walkReactionTimer ?? 0) > 0;
            const waiting = paused || curbYielding || reacting;

            // Hustle briskly across crosswalks—even faster (1.48x) if still crossing when light isn't green
            let paceBoost = 1.0;
            if (committedToCross) {
              paceBoost = 1.24;
              if (this.trafficControllers.length > 0 && dist > 1e-4) {
                const ndx = dx / dist;
                const ndz = dz / dist;
                for (const ctrl of this.trafficControllers) {
                  if (Math.hypot(actor.x - ctrl.cx, actor.z - ctrl.cz) > 12.0) continue;
                  const aspects = this.getTrafficSignalAspects(ctrl);
                  const dotZ = Math.abs(ndx * ctrl.axisZX + ndz * ctrl.axisZZ);
                  const dotX = Math.abs(ndx * ctrl.axisXX + ndz * ctrl.axisXZ);
                  const walkAxisAspect = dotZ >= dotX ? aspects.axisZ : aspects.axisX;
                  if (walkAxisAspect !== 'green') {
                    paceBoost = 1.48;
                  }
                  break;
                }
              }
            }
            const targetWalkSpeed = waiting ? 0 : actor.speed * paceBoost;
            actor.currentSpeed = THREE.MathUtils.damp(
              actor.currentSpeed,
              targetWalkSpeed,
              waiting ? 12 : committedToCross ? 7.5 : 4.6,
              stepDelta,
            );
            if (waiting && actor.currentSpeed < 0.05) {
              actor.currentSpeed = 0;
            }

            let faceDirX =
              actor.crossingCurbPaused && Math.hypot(curbLookDirX, curbLookDirZ) > 1e-4
                ? curbLookDirX
                : dx;
            let faceDirZ =
              actor.crossingCurbPaused && Math.hypot(curbLookDirX, curbLookDirZ) > 1e-4
                ? curbLookDirZ
                : dz;

            const prevPedX = actor.x;
            const prevPedZ = actor.z;

            if (!waiting) {
              const step = actor.currentSpeed * stepDelta;

              let nearbyPeerCount = 0;
              let goalCrowdCount = 0;
              if (!inDoorway) {
                for (const [otherId, otherActor] of this.animatedActors.entries()) {
                  if (otherId === id || otherActor.motion !== 'walk') continue;
                  if (otherActor.buildingVisitPhase === 'inside') continue;
                  if (Math.hypot(actor.x - otherActor.x, actor.z - otherActor.z) < 1.3) {
                    nearbyPeerCount++;
                  }
                  if (Math.hypot(goalX - otherActor.x, goalZ - otherActor.z) < 1.25) {
                    goalCrowdCount++;
                  }
                }
              }

              const arrivalRadius = inDoorway
                ? step + 0.14
                : activeCrossingStep?.action === 'pause-at-curb'
                  ? !onRoadNow
                    ? clamp(0.68 + Math.max(goalCrowdCount, nearbyPeerCount) * 0.24, 0.68, 2.05)
                    : step + 0.14
                  : actor.walkIsCrosswalk
                    ? onRoadNow
                      ? step + 0.14
                      : goalCrowdCount >= 1 || nearbyPeerCount >= 2
                        ? 1.65
                        : 0.65
                    : actor.buildingVisitPhase === 'approaching-building'
                      ? goalCrowdCount >= 2 || nearbyPeerCount >= 3
                        ? 1.25
                        : 0.78
                      : goalCrowdCount >= 2 || nearbyPeerCount >= 3
                        ? 1.25
                        : 0.62;

              if (
                dist <= arrivalRadius ||
                (actor.seekingSidewalk &&
                  dist < 1.35 &&
                  isPointOnSidewalkSegment(actor.x, actor.z, this.currentTargets))
              ) {
                if (!actor.seekingSidewalk && dist <= step + 0.14) {
                  actor.x = goalX;
                  actor.z = goalZ;
                }
                if (!this.isOnCrosswalkArea(actor.x, actor.z)) {
                  actor.crosswalkCommitted = false;
                }
                actor.walkProgressTimer = 0;
                actor.walkArcDist = 0;
                actor.walkProgressAnchorX = actor.x;
                actor.walkProgressAnchorZ = actor.z;
                if (actor.buildingVisitPhase === 'approaching-building') {
                  if (actor.visitRouteNodes && actor.visitRouteNodes.length > 0) {
                    const prevId = actor.walkCurrNodeId;
                    const peekNextId = actor.visitRouteNodes[0];
                    const nextEdge =
                      prevId !== undefined
                        ? this.walkGraph.edges[prevId]?.find((e) => e.toNodeId === peekNextId)
                        : undefined;
                    if (nextEdge?.isWrap) {
                      const placement = this.resolvePedestrianWrapPlacement(actor, peekNextId);
                      if (placement.blockedByStatic) {
                        this.clearActorBuildingVisit(actor);
                        actor.buildingVisitTimer = 25 + Math.random() * 20;
                        this.initPedestrianWalk(actor);
                      } else if (!placement.clear) {
                        actor.walkGoalX = actor.x;
                        actor.walkGoalZ = actor.z;
                        actor.walkPauseTimer = 0.25 + Math.random() * 0.2;
                        actor.currentSpeed = 0;
                      } else {
                        const wrapDestId = actor.visitRouteNodes.shift()!;
                        this.applyPedestrianWrapPose(actor, placement);
                        if (actor.visitRouteNodes.length > 0) {
                          const afterId = actor.visitRouteNodes.shift()!;
                          const afterEdge = this.walkGraph.edges[wrapDestId]?.find(
                            (e) => e.toNodeId === afterId,
                          );
                          actor.walkPrevNodeId = wrapDestId;
                          actor.walkCurrNodeId = afterId;
                          actor.walkIsCrosswalk = afterEdge?.isCrosswalk ?? false;
                          const afterNode = this.walkGraph.nodes[afterId];
                          if (afterNode) {
                            actor.walkGoalX = afterNode.x;
                            actor.walkGoalZ = afterNode.z;
                          }
                        } else {
                          actor.walkPrevNodeId = prevId;
                          actor.walkCurrNodeId = wrapDestId;
                          actor.walkIsCrosswalk = false;
                          actor.walkGoalX = placement.x;
                          actor.walkGoalZ = placement.z;
                        }
                      }
                    } else {
                      const nextId = actor.visitRouteNodes.shift()!;
                      actor.walkPrevNodeId = prevId;
                      actor.walkCurrNodeId = nextId;
                      actor.walkIsCrosswalk = nextEdge?.isCrosswalk ?? false;
                      const nextNode = this.walkGraph.nodes[nextId];
                      if (nextNode) {
                        actor.walkGoalX = nextNode.x;
                        actor.walkGoalZ = nextNode.z;
                      }
                    }
                  } else if (actor.visitSidewalkPos && actor.visitDoorPos) {
                    let doorCrowded = 0;
                    for (const [otherId, otherActor] of this.animatedActors.entries()) {
                      if (otherId === id || otherActor.motion !== 'walk') continue;
                      if (
                        otherActor.visitBuildingId === actor.visitBuildingId &&
                        (otherActor.buildingVisitPhase === 'entering-door' ||
                          otherActor.buildingVisitPhase === 'exiting-door')
                      ) {
                        doorCrowded++;
                      } else if (
                        otherActor.buildingVisitPhase !== 'inside' &&
                        Math.hypot(
                          otherActor.x - actor.visitDoorPos.x,
                          otherActor.z - actor.visitDoorPos.z,
                        ) < 1.45
                      ) {
                        doorCrowded++;
                      }
                    }
                    if (doorCrowded >= 2) {
                      this.clearActorBuildingVisit(actor);
                      actor.buildingVisitTimer = 25 + Math.random() * 25;
                      this.initPedestrianWalk(actor);
                    } else {
                      actor.buildingVisitPhase = 'entering-door';
                      actor.walkIsCrosswalk = false;
                      if (
                        Math.hypot(
                          actor.x - actor.visitSidewalkPos.x,
                          actor.z - actor.visitSidewalkPos.z,
                        ) < 0.85
                      ) {
                        actor.visitStepIdx = 1;
                        actor.walkGoalX = actor.visitDoorPos.x;
                        actor.walkGoalZ = actor.visitDoorPos.z;
                      } else {
                        actor.visitStepIdx = 0;
                        actor.walkGoalX = actor.visitSidewalkPos.x;
                        actor.walkGoalZ = actor.visitSidewalkPos.z;
                      }
                    }
                  } else {
                    this.clearActorBuildingVisit(actor);
                    this.initPedestrianWalk(actor);
                  }
                } else if (actor.buildingVisitPhase === 'entering-door') {
                  if (actor.visitStepIdx === 0 && actor.visitDoorPos) {
                    actor.visitStepIdx = 1;
                    actor.walkGoalX = actor.visitDoorPos.x;
                    actor.walkGoalZ = actor.visitDoorPos.z;
                  } else if (actor.visitStepIdx === 1 && actor.visitInsidePos) {
                    actor.visitStepIdx = 2;
                    actor.walkGoalX = actor.visitInsidePos.x;
                    actor.walkGoalZ = actor.visitInsidePos.z;
                  } else {
                    actor.buildingVisitPhase = 'inside';
                    actor.visitDwellTimer = 300 + Math.random() * 1500; // Wait 5–30 minutes inside before exiting
                    actor.currentSpeed = 0;
                    actor.strideBlend = 0;
                    group.visible = false;
                  }
                } else if (actor.buildingVisitPhase === 'exiting-door') {
                  if (actor.visitStepIdx === 0 && actor.visitSidewalkPos) {
                    actor.visitStepIdx = 1;
                    actor.walkGoalX = actor.visitSidewalkPos.x;
                    actor.walkGoalZ = actor.visitSidewalkPos.z;
                  } else {
                    this.clearActorBuildingVisit(actor);
                    actor.buildingVisitTimer = 300 + Math.random() * 120;
                    actor.walkPauseTimer = 0;
                    let bestNodeId = -1;
                    let bestD = 12;
                    for (const n of this.walkGraph.nodes) {
                      if (this.walkGraph.edges[n.id].length === 0) continue;
                      const d = Math.hypot(n.x - actor.x, n.z - actor.z);
                      if (d < bestD) {
                        bestD = d;
                        bestNodeId = n.id;
                      }
                    }
                    if (bestNodeId >= 0) {
                      actor.walkCurrNodeId = bestNodeId;
                      actor.walkPrevNodeId = undefined;
                      this.pickNextWalkTarget(actor);
                    } else {
                      this.initPedestrianWalk(actor);
                    }
                  }
                } else if (activeCrossingStep) {
                  if (
                    activeCrossingStep.action === 'pause-at-curb' &&
                    !actor.crossingCurbPaused
                  ) {
                    actor.crossingCurbPaused = true;
                    const pauseBase = activeCrossingStep.pauseSec ?? 1.4;
                    actor.walkPauseTimer =
                      nearbyPeerCount >= 1
                        ? pauseBase * (0.28 + Math.random() * 0.22)
                        : pauseBase * (0.85 + Math.random() * 0.3);
                    actor.currentSpeed = 0;
                  } else {
                    const nextIdx = cIdx + 1;
                    if (activeCrossingSteps && nextIdx < activeCrossingSteps.length) {
                      actor.crossingStepIdx = nextIdx;
                      actor.crossingCurbPaused = false;
                      actor.walkGoalX = activeCrossingSteps[nextIdx].x;
                      actor.walkGoalZ = activeCrossingSteps[nextIdx].z;
                      actor.walkIsCrosswalk = activeCrossingSteps[nextIdx].action === 'cross';
                    } else {
                      this.transitionAfterCrossingPath(actor);
                    }
                  }
                } else if (actor.seekingSidewalk) {
                  actor.seekingSidewalk = false;
                  if (actor.routeId === 'Crossing') {
                    this.initPedestrianWalk(actor);
                  } else {
                    let hops = 0;
                    while (hops < 4) {
                      hops++;
                      this.pickNextWalkTarget(actor);
                      if (
                        Math.hypot(
                          (actor.walkGoalX ?? actor.x) - actor.x,
                          (actor.walkGoalZ ?? actor.z) - actor.z,
                        ) > 0.2
                      ) {
                        break;
                      }
                    }
                  }
                } else if (actor.walkCurrNodeId !== undefined) {
                  // Never pause while still on a roadway or right at a street-end teleport point
                  const atWrapEnd = this.hasPedestrianWrapFromNode(
                    actor.walkCurrNodeId,
                    actor.walkPrevNodeId,
                  );
                  if (
                    !atWrapEnd &&
                    !this.isOnCrosswalkArea(actor.x, actor.z) &&
                    Math.random() < (actor.walkIsCrosswalk ? 0.22 : 0.16)
                  ) {
                    actor.walkPauseTimer = 0.65 + Math.random() * 2.3;
                  } else {
                    let hops = 0;
                    while (hops < 4) {
                      hops++;
                      this.pickNextWalkTarget(actor);
                      if (
                        (actor.walkPauseTimer ?? 0) > 0 ||
                        Math.hypot(
                          (actor.walkGoalX ?? actor.x) - actor.x,
                          (actor.walkGoalZ ?? actor.z) - actor.z,
                        ) > 0.2
                      ) {
                        break;
                      }
                    }
                  }
                } else {
                  if (Math.random() < 0.45) {
                    actor.walkPauseTimer = 0.8 + Math.random() * 2.4;
                  } else {
                    this.pickRandomFreeWalkTarget(actor);
                  }
                }
              } else if (dist > 1e-4) {
                const dirX = dx / dist;
                const dirZ = dz / dist;
                const rightX = -dirZ;
                const rightZ = dirX;
                const sideBias = Math.sin(walkSeed * 13.7 + 1.1) >= 0 ? 1 : -1;
                let moveX = dirX;
                let moveZ = dirZ;

                // Subtle organic sidewalk meander (disabled when walking cleanly into/out of a doorway)
                if (!onRoadNow && !inDoorway && dist > 1.8) {
                  const meander =
                    Math.sin((actor.walkIdleTime ?? 0) * 0.55 + walkSeed) * 0.08;
                  moveX += rightX * meander;
                  moveZ += rightZ * meander;
                }

                // Predictive keep-right passing & personal-space steering around other pedestrians
                if (!inDoorway) {
                  const goalPassAtten = clamp((dist - 0.5) / 1.1, 0, 1);
                  const pushRange = committedToCross ? 0.68 : 0.78;
                  const pushMax = committedToCross ? 0.3 : 0.38;
                  for (const [otherId, otherActor] of this.animatedActors.entries()) {
                    if (otherId === id || otherActor.motion !== 'walk') continue;
                    if (otherActor.buildingVisitPhase === 'inside') continue;
                    const rx = actor.x - otherActor.x;
                    const rz = actor.z - otherActor.z;
                    const d = Math.hypot(rx, rz);
                    if (d <= 0.08) {
                      // Deterministic lateral tie-break when two pedestrians completely overlap
                      const tieSign = id < otherId ? 1 : -1;
                      moveX += rightX * tieSign * 0.55;
                      moveZ += rightZ * tieSign * 0.55;
                    } else if (d < 2.0) {
                      const toOtherX = -rx / d;
                      const toOtherZ = -rz / d;
                      const ahead = toOtherX * dirX + toOtherZ * dirZ;
                      if (
                        ahead > 0.35 &&
                        d < 1.9 &&
                        goalPassAtten > 0.05 &&
                        otherActor.currentSpeed > 0.2
                      ) {
                        const oFx = Math.sin(otherActor.rotationY);
                        const oFz = Math.cos(otherActor.rotationY);
                        const oncoming = oFx * dirX + oFz * dirZ < -0.25;
                        const latOffset = -rx * rightX - rz * rightZ;
                        const steerSign = oncoming
                          ? 1
                          : Math.abs(latOffset) < 0.05
                            ? id < otherId
                              ? 1
                              : -1
                            : latOffset >= 0
                              ? -1
                              : 1;
                        const passStrength =
                          ((1.9 - d) / 1.9) *
                          (oncoming ? 0.5 : 0.28) *
                          goalPassAtten;
                        moveX += rightX * steerSign * passStrength;
                        moveZ += rightZ * steerSign * passStrength;
                      }
                      if (d < pushRange && ahead >= -0.3) {
                        const push = ((pushRange - d) / pushRange) * pushMax;
                        moveX += (rx / d) * push;
                        moveZ += (rz / d) * push;
                      }
                    }
                  }
                }

                // Predictive obstacle avoidance around street light poles, signals, props, buildings, and vehicles
                _pedMove.x = moveX;
                _pedMove.z = moveZ;
                const propLookAhead = Math.min(dist, 1.55);
                const vehLookAhead = Math.min(dist, 1.9);

                // 1. Street light poles
                for (const f of this.currentFixtures) {
                  const poleYawRad = degToRad(f.poleYawAngle ?? f.yawAngle);
                  const poleX = f.position.x - 1.05 * Math.sin(poleYawRad);
                  const poleZ = f.position.z - 1.05 * Math.cos(poleYawRad);
                  steerPedestrianAroundCircle(
                    _pedMove,
                    actor.x,
                    actor.z,
                    dirX,
                    dirZ,
                    poleX,
                    poleZ,
                    0.76,
                    propLookAhead,
                    goalX,
                    goalZ,
                    sideBias,
                  );
                }

                // 2. Vehicles (moving, stopped, parked, or static)
                for (const t of this.vehicleTargets) {
                  const animVeh = this.animatedActors.get(t.id);
                  const vx = animVeh ? animVeh.x : t.position.x;
                  const vz = animVeh ? animVeh.z : t.position.z;
                  if (Math.abs(actor.x - vx) > 9 || Math.abs(actor.z - vz) > 9) continue;
                  const vRotY = animVeh ? animVeh.rotationY : t.rotationY;
                  const vHalfL = animVeh ? animVeh.halfLen : getActorHalfLength(t.kind);
                  const vHalfW = getActorHalfWidth(t.kind);
                  const vehSteerPad = animVeh && animVeh.currentSpeed > 1.2 ? 0.72 : 0.52;
                  steerPedestrianAroundObb(
                    _pedMove,
                    actor.x,
                    actor.z,
                    dirX,
                    dirZ,
                    goalX,
                    goalZ,
                    vx,
                    vz,
                    vRotY,
                    vHalfL,
                    vHalfW,
                    vehSteerPad,
                    vehLookAhead,
                    sideBias,
                  );
                }

                // 3. Buildings, parking lots, traffic lights, trees, hedges, benches, crates, bollards
                for (const prop of this.currentTargets) {
                  if (
                    prop.kind === 'pedestrian' ||
                    isVehicleKind(prop.kind) ||
                    prop.motion ||
                    (isRoadOrPathKind(prop.kind) && prop.kind !== 'parking-lot')
                  ) {
                    continue;
                  }
                  if (inDoorway && prop.id === actor.visitBuildingId) {
                    continue;
                  }
                  if (prop.kind === 'parking-lot' && onRoadNow) {
                    continue;
                  }
                  if (prop.kind === 'traffic-light') {
                    steerPedestrianAroundCircle(
                      _pedMove,
                      actor.x,
                      actor.z,
                      dirX,
                      dirZ,
                      prop.position.x,
                      prop.position.z,
                      0.76,
                      propLookAhead,
                      goalX,
                      goalZ,
                      sideBias,
                    );
                    continue;
                  }
                  const bDims =
                    prop.kind === 'parking-lot'
                      ? { width: 24.6, length: 12.2 }
                      : BUILDING_DEFAULT_DIMENSIONS[prop.kind];
                  if (bDims) {
                    if (onRoadNow) continue;
                    const hw = (prop.width ?? bDims.width) * 0.5;
                    const hl = (prop.length ?? bDims.length) * 0.5;
                    steerPedestrianAroundObb(
                      _pedMove,
                      actor.x,
                      actor.z,
                      dirX,
                      dirZ,
                      goalX,
                      goalZ,
                      prop.position.x,
                      prop.position.z,
                      prop.rotationY,
                      hw,
                      hl,
                      0.56,
                      Math.min(dist, 1.45),
                      sideBias,
                    );
                    continue;
                  }
                  if (prop.kind === 'hedge' || prop.kind === 'bench' || prop.kind === 'crate' || prop.kind === 'bus-stop') {
                    const hw =
                      prop.kind === 'hedge'
                        ? 1.3
                        : prop.kind === 'bench'
                          ? 0.93
                          : prop.kind === 'bus-stop'
                            ? 1.9
                            : 0.62;
                    const hl =
                      prop.kind === 'hedge'
                        ? 0.44
                        : prop.kind === 'bench'
                          ? 0.325
                          : prop.kind === 'bus-stop'
                            ? 0.72
                            : 0.62;
                    steerPedestrianAroundObb(
                      _pedMove,
                      actor.x,
                      actor.z,
                      dirX,
                      dirZ,
                      goalX,
                      goalZ,
                      prop.position.x,
                      prop.position.z,
                      prop.rotationY,
                      hw,
                      hl,
                      0.46,
                      propLookAhead,
                      sideBias,
                    );
                    continue;
                  }
                  const steerR = prop.kind === 'tree' ? 0.9 : prop.kind === 'bollard' ? 0.64 : 0.76;
                  steerPedestrianAroundCircle(
                    _pedMove,
                    actor.x,
                    actor.z,
                    dirX,
                    dirZ,
                    prop.position.x,
                    prop.position.z,
                    steerR,
                    propLookAhead,
                    goalX,
                    goalZ,
                    sideBias,
                  );
                }

                moveX = _pedMove.x;
                moveZ = _pedMove.z;

                const mLen = Math.hypot(moveX, moveZ);
                if (mLen > 1e-4) {
                  const targetStepX = moveX / mLen;
                  const targetStepZ = moveZ / mLen;
                  if (actor.steerDirX === undefined || actor.steerDirZ === undefined) {
                    actor.steerDirX = targetStepX;
                    actor.steerDirZ = targetStepZ;
                  } else {
                    // Always blend smoothly (no instant 180-deg flip when passing close to peers/obstacles)
                    const steerBlend = 1 - Math.exp(-(committedToCross ? 11 : 8.5) * stepDelta);
                    const sx = actor.steerDirX + (targetStepX - actor.steerDirX) * steerBlend;
                    const sz = actor.steerDirZ + (targetStepZ - actor.steerDirZ) * steerBlend;
                    const sLen = Math.hypot(sx, sz);
                    if (sLen > 1e-4) {
                      actor.steerDirX = sx / sLen;
                      actor.steerDirZ = sz / sLen;
                    }
                  }
                  actor.x += actor.steerDirX * step;
                  actor.z += actor.steerDirZ * step;
                  faceDirX = actor.steerDirX;
                  faceDirZ = actor.steerDirZ;
                }

                // Soft symmetric peer separation FIRST so peers never stack or push into static colliders
                if (!inDoorway) {
                  const minPeerSep = committedToCross ? 0.5 : 0.54;
                  for (const [otherId, otherActor] of this.animatedActors.entries()) {
                    if (otherId === id || otherActor.motion !== 'walk') continue;
                    if (otherActor.buildingVisitPhase === 'inside') continue;
                    const rx = actor.x - otherActor.x;
                    const rz = actor.z - otherActor.z;
                    const d = Math.hypot(rx, rz);
                    if (d < minPeerSep) {
                      const sep = Math.min(0.04, (minPeerSep - d) * 0.28);
                      if (d <= 0.05) {
                        const tieSign = id < otherId ? 1 : -1;
                        actor.x += rightX * tieSign * sep;
                        actor.z += rightZ * tieSign * sep;
                      } else {
                        actor.x += (rx / d) * sep;
                        actor.z += (rz / d) * sep;
                      }
                    }
                  }
                }

                // Hard non-penetration clamps LAST (vehicles -> poles -> props -> buildings)
                for (const t of this.vehicleTargets) {
                  const animVeh = this.animatedActors.get(t.id);
                  const vx = animVeh ? animVeh.x : t.position.x;
                  const vz = animVeh ? animVeh.z : t.position.z;
                  if (Math.abs(actor.x - vx) > 7 || Math.abs(actor.z - vz) > 7) continue;
                  const vRotY = animVeh ? animVeh.rotationY : t.rotationY;
                  const vHalfL = animVeh ? animVeh.halfLen : getActorHalfLength(t.kind);
                  const vHalfW = getActorHalfWidth(t.kind);
                  clampActorOutsideObb(actor, vx, vz, vRotY, vHalfL + 0.22, vHalfW + 0.22);
                }

                for (const f of this.currentFixtures) {
                  const poleYawRad = degToRad(f.poleYawAngle ?? f.yawAngle);
                  const poleX = f.position.x - 1.05 * Math.sin(poleYawRad);
                  const poleZ = f.position.z - 1.05 * Math.cos(poleYawRad);
                  clampActorOutsideCircle(actor, poleX, poleZ, 0.42);
                }

                for (const prop of this.currentTargets) {
                  if (
                    prop.kind === 'pedestrian' ||
                    isVehicleKind(prop.kind) ||
                    prop.motion ||
                    isRoadOrPathKind(prop.kind)
                  ) {
                    continue;
                  }
                  if (inDoorway && prop.id === actor.visitBuildingId) {
                    continue;
                  }
                  if (prop.kind === 'traffic-light') {
                    clampActorOutsideCircle(actor, prop.position.x, prop.position.z, 0.42);
                    continue;
                  }
                  if (prop.kind === 'hedge' || prop.kind === 'bench' || prop.kind === 'crate' || prop.kind === 'bus-stop') {
                    const hw =
                      (prop.kind === 'hedge'
                        ? 1.3
                        : prop.kind === 'bench'
                          ? 0.93
                          : prop.kind === 'bus-stop'
                            ? 1.9
                            : 0.62) + 0.28;
                    const hl =
                      (prop.kind === 'hedge'
                        ? 0.44
                        : prop.kind === 'bench'
                          ? 0.325
                          : prop.kind === 'bus-stop'
                            ? 0.72
                            : 0.62) + 0.28;
                    clampActorOutsideObb(actor, prop.position.x, prop.position.z, prop.rotationY, hw, hl);
                    continue;
                  }
                  if (prop.kind === 'tree' || prop.kind === 'bollard') {
                    clampActorOutsideCircle(
                      actor,
                      prop.position.x,
                      prop.position.z,
                      prop.kind === 'tree' ? 0.45 : 0.38,
                    );
                    continue;
                  }
                  const bDims = BUILDING_DEFAULT_DIMENSIONS[prop.kind];
                  if (bDims && !onRoadNow) {
                    const hw = (prop.width ?? bDims.width) * 0.5 + 0.34;
                    const hl = (prop.length ?? bDims.length) * 0.5 + 0.34;
                    clampActorOutsideObb(actor, prop.position.x, prop.position.z, prop.rotationY, hw, hl);
                  }
                }

                // Stuck & circle-orbit watchdog: detect both stationary stalls and endless circular orbiting
                if (inDoorway) {
                  actor.walkProgressTimer = 0;
                  actor.walkArcDist = 0;
                  actor.walkProgressAnchorX = actor.x;
                  actor.walkProgressAnchorZ = actor.z;
                } else if (actor.walkProgressAnchorX === undefined || actor.walkProgressAnchorZ === undefined) {
                  actor.walkProgressAnchorX = actor.x;
                  actor.walkProgressAnchorZ = actor.z;
                  actor.walkProgressTimer = 0;
                  actor.walkArcDist = 0;
                } else {
                  actor.walkProgressTimer = (actor.walkProgressTimer ?? 0) + stepDelta;
                  actor.walkArcDist =
                    (actor.walkArcDist ?? 0) + Math.hypot(actor.x - prevPedX, actor.z - prevPedZ);
                  const stallWindow =
                    actor.walkIsCrosswalk || activeCrossingStep
                      ? nearbyPeerCount >= 1
                        ? 3.8
                        : 2.6
                      : 2.2;
                  if (actor.walkProgressTimer >= stallWindow) {
                    const netProgress = Math.hypot(
                      actor.x - actor.walkProgressAnchorX,
                      actor.z - actor.walkProgressAnchorZ,
                    );
                    const arcDist = actor.walkArcDist ?? 0;
                    const isStalled = netProgress < 0.45;
                    const isCircling = arcDist > 2.4 && arcDist > netProgress * 2.4;
                    actor.walkProgressAnchorX = actor.x;
                    actor.walkProgressAnchorZ = actor.z;
                    actor.walkProgressTimer = 0;
                    actor.walkArcDist = 0;
                    if (isStalled || isCircling) {
                      if (actor.buildingVisitPhase === 'approaching-building') {
                        actor.visitStuckCount = (actor.visitStuckCount ?? 0) + 1;
                        if (isCircling || actor.visitStuckCount >= 2) {
                          this.clearActorBuildingVisit(actor);
                          actor.buildingVisitTimer = 30 + Math.random() * 25;
                          this.initPedestrianWalk(actor);
                        } else {
                          this.tryAssignBuildingVisit(id, actor);
                        }
                      } else if (committedToCross) {
                        // Break roadway deadlocks (e.g. pinned by a peer or stopped car) with a gentle lateral step
                        const gx = actor.walkGoalX ?? actor.x;
                        const gz = actor.walkGoalZ ?? actor.z;
                        const gd = Math.hypot(gx - actor.x, gz - actor.z);
                        if (gd > 0.2) {
                          const gdx = (gx - actor.x) / gd;
                          const gdz = (gz - actor.z) / gd;
                          const sideSign = Math.sin(walkSeed * 13.7 + 1.1) >= 0 ? 1 : -1;
                          actor.x += (-gdz * sideSign * 0.45) + gdx * 0.35;
                          actor.z += (gdx * sideSign * 0.45) + gdz * 0.35;
                          actor.steerDirX = gdx;
                          actor.steerDirZ = gdz;
                        }
                      } else if (activeCrossingStep) {
                        if (
                          activeCrossingStep.action === 'pause-at-curb' &&
                          !onRoadNow &&
                          dist < 3.0
                        ) {
                          // Stalled in a curb crowd: join the curb wait instead of resetting step 0
                          actor.crossingCurbPaused = true;
                          actor.walkPauseTimer = 0.2;
                          actor.currentSpeed = 0;
                        } else if (
                          activeCrossingStep.action === 'cross' &&
                          !onRoadNow &&
                          dist < 2.6
                        ) {
                          const nextIdx = cIdx + 1;
                          if (activeCrossingSteps && nextIdx < activeCrossingSteps.length) {
                            actor.crossingStepIdx = nextIdx;
                            actor.crossingCurbPaused = false;
                            actor.walkGoalX = activeCrossingSteps[nextIdx].x;
                            actor.walkGoalZ = activeCrossingSteps[nextIdx].z;
                            actor.walkIsCrosswalk = activeCrossingSteps[nextIdx].action === 'cross';
                          } else {
                            this.transitionAfterCrossingPath(actor);
                          }
                        } else {
                          this.initPedestrianWalk(actor);
                        }
                      } else if (actor.walkCurrNodeId !== undefined) {
                        // Escape any local crowd vortex by picking a neighbor node >2.2m away
                        const currNode = this.walkGraph.nodes[actor.walkCurrNodeId];
                        const escapeCandidates = this.walkGraph.nodes
                          .filter(
                            (n) =>
                              this.walkGraph.edges[n.id].length > 0 &&
                              Math.hypot(n.x - actor.x, n.z - actor.z) >= 2.2 &&
                              Math.hypot(n.x - actor.x, n.z - actor.z) <= 16.0 &&
                              !this.isPointBlockedForPedestrian(n.x, n.z) &&
                              !this.isPointInsideAnyRoadOrConnector(
                                (actor.x + n.x) * 0.5,
                                (actor.z + n.z) * 0.5,
                              ) &&
                              this.countSegmentBuildingHits(
                                actor.x,
                                actor.z,
                                n.x,
                                n.z,
                                0.35,
                              ) === 0,
                          )
                          .sort(
                            (a, b) =>
                              Math.hypot(a.x - actor.x, a.z - actor.z) -
                              Math.hypot(b.x - actor.x, b.z - actor.z),
                          );
                        if (escapeCandidates.length > 0 && currNode) {
                          const pickIdx = Math.min(
                            escapeCandidates.length - 1,
                            Math.floor(Math.random() * Math.min(3, escapeCandidates.length)),
                          );
                          const esc = escapeCandidates[pickIdx];
                          actor.walkPrevNodeId = actor.walkCurrNodeId;
                          actor.walkCurrNodeId = esc.id;
                          actor.walkIsCrosswalk = false;
                          actor.walkGoalX = esc.x;
                          actor.walkGoalZ = esc.z;
                        } else {
                          actor.walkPrevNodeId = undefined;
                          this.pickNextWalkTarget(actor);
                        }
                      } else {
                        this.pickRandomFreeWalkTarget(actor);
                      }
                    } else if (actor.buildingVisitPhase === 'approaching-building') {
                      actor.visitStuckCount = 0;
                    }
                  }
                }
              }
            } else {
              actor.walkProgressTimer = 0;
              actor.walkArcDist = 0;
              actor.walkProgressAnchorX = actor.x;
              actor.walkProgressAnchorZ = actor.z;
              actor.steerDirX = undefined;
              actor.steerDirZ = undefined;
            }

            const movedDX = actor.x - prevPedX;
            const movedDZ = actor.z - prevPedZ;
            const movedThisTick = Math.hypot(movedDX, movedDZ);
            const allowRotate =
              actor.crossingCurbPaused ||
              waiting ||
              movedThisTick > Math.max(0.012, actor.currentSpeed * stepDelta * 0.25);
            if (allowRotate && Math.hypot(faceDirX, faceDirZ) > 1e-4) {
              // Smoothly turn body toward actual travel direction (or crosswalk when waiting at curb)
              const targetRotY = Math.atan2(faceDirX, faceDirZ);
              let angleDiff = targetRotY - actor.rotationY;
              while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
              while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
              actor.rotationY += angleDiff * Math.min(1, 7.0 * stepDelta);
            }

            let targetY = this.getGroundPlacementHeight(actor.x, actor.z, 'pedestrian');
            if (
              actor.buildingVisitPhase === 'entering-door' ||
              actor.buildingVisitPhase === 'exiting-door'
            ) {
              targetY = Math.max(targetY, 0.12);
            }
            group.position.x = actor.x;
            group.position.z = actor.z;
            if (actor.walkJustWrapped) {
              group.position.y = targetY;
              actor.walkJustWrapped = false;
            } else {
              group.position.y = THREE.MathUtils.damp(group.position.y, targetY, 12, stepDelta);
            }
            group.rotation.y = actor.rotationY;

            const pedRefs = group.userData.pedestrianRefs as PedestrianRigRefs | undefined;
            const heightInv = pedRefs ? 1 / pedRefs.heightScale : 1;
            const faceLen = Math.hypot(faceDirX, faceDirZ);
            const fwdMoved =
              faceLen > 1e-4
                ? Math.max(0, (movedDX * faceDirX + movedDZ * faceDirZ) / faceLen)
                : 0;
            const effectiveSpeed = waiting
              ? 0
              : stepDelta > 1e-4
                ? Math.min(actor.currentSpeed, fwdMoved / stepDelta)
                : 0;
            const normSpeed = clamp(effectiveSpeed / Math.max(0.5, actor.speed), 0, 1.25);

            actor.strideBlend = THREE.MathUtils.damp(
              actor.strideBlend,
              waiting ? 0 : normSpeed,
              9,
              stepDelta,
            );
            if (effectiveSpeed > 0.08) {
              actor.phase += stepDelta * (3.95 * effectiveSpeed * heightInv);
            }

            // Natural human head look-around & intersection traffic check
            const tIdle = actor.walkIdleTime ?? 0;
            let desiredLookYaw = Math.sin(tIdle * 0.48 + walkSeed) * 0.1;
            let desiredLookPitch = 0;

            if (curbYielding || reacting || actor.crossingCurbPaused) {
              // Actively glance left & right to check oncoming traffic at the curb
              const scanWave = Math.sin(tIdle * 1.45 + walkSeed * 2.1);
              desiredLookYaw = Math.tanh(scanWave * 1.8) * 0.56;
              desiredLookPitch = 0.04 + Math.sin(tIdle * 0.9 + walkSeed) * 0.03;
            } else if (paused) {
              // Stroll pause: casual look around or brief downward glance (e.g. checking watch/phone)
              const modeCycle = Math.sin(tIdle * 0.4 + walkSeed);
              if (modeCycle < -0.35) {
                desiredLookPitch = 0.28;
                desiredLookYaw = Math.sin(tIdle * 0.65 + walkSeed) * 0.14;
              } else {
                desiredLookYaw = Math.sin(tIdle * 0.85 + walkSeed) * 0.42;
                desiredLookPitch = -0.04;
              }
            } else if (onRoadNow || actor.walkIsCrosswalk) {
              // Quick glance left/right while stepping across a street
              desiredLookYaw = Math.sin(tIdle * 1.65 + walkSeed) * 0.28;
            }

            actor.walkLookYaw = THREE.MathUtils.damp(
              actor.walkLookYaw ?? 0,
              desiredLookYaw,
              5.5,
              stepDelta,
            );
            actor.walkLookPitch = THREE.MathUtils.damp(
              actor.walkLookPitch ?? 0,
              desiredLookPitch,
              5.5,
              stepDelta,
            );

            if (pedRefs) {
              const sb = actor.strideBlend;
              const idleMix = Math.max(0, 1 - sb);
              const sinP = Math.sin(actor.phase);
              const swingAmp = 0.54 * sb;
              const legLSwing = sinP * swingAmp;
              const legRSwing = -sinP * swingAmp;

              // Subtle relaxed stance when waiting instead of locking ramrod straight
              const weightShift = Math.sin(tIdle * 1.1 + walkSeed) * 0.045 * idleMix;
              pedRefs.legL.rotation.x = legLSwing + weightShift * 0.7;
              pedRefs.legR.rotation.x = legRSwing - weightShift * 0.9;

              // Realistic knee bend (flexes smoothly through toe-off & swing clearance, straightens cleanly at heel strike)
              const kneeLWalk =
                Math.max(0, Math.sin(actor.phase - 0.5)) * 0.68 +
                Math.max(0, -Math.sin(actor.phase + 0.55)) * 0.16;
              const kneeRWalk =
                Math.max(0, -Math.sin(actor.phase - 0.5)) * 0.68 +
                Math.max(0, Math.sin(actor.phase + 0.55)) * 0.16;
              pedRefs.kneeL.rotation.x =
                kneeLWalk * sb + Math.max(0, -weightShift) * 1.4 * idleMix;
              pedRefs.kneeR.rotation.x =
                kneeRWalk * sb + Math.max(0, weightShift) * 1.4 * idleMix;

              // Counter-swinging shoulders & forward-flexing elbows
              const armLSwing = -sinP * 0.44 * sb;
              const armRSwing = sinP * 0.44 * sb;
              const idleArmSway = Math.sin(tIdle * 1.3 + walkSeed) * 0.028 * idleMix;
              pedRefs.armL.rotation.x = armLSwing + idleArmSway;
              pedRefs.armR.rotation.x = armRSwing - idleArmSway;
              // Negative X bends forearm forward naturally; greater bend on forward swing
              pedRefs.elbowL.rotation.x = -(0.16 + 0.14 * sb + Math.max(0, sinP) * 0.36 * sb);
              pedRefs.elbowR.rotation.x = -(0.16 + 0.14 * sb + Math.max(0, -sinP) * 0.36 * sb);

              // Upper body stride bounce + breathing, forward lean, shoulder twist, and subtle weight shift
              const strideBob = Math.abs(sinP) * 0.036 * sb;
              const breathe = Math.sin(tIdle * 2.1 + walkSeed) * 0.006 * idleMix;
              pedRefs.upperBody.position.y = strideBob + breathe;
              pedRefs.upperBody.rotation.x = 0.055 * sb + Math.sin(tIdle * 1.1 + walkSeed) * 0.012 * idleMix;
              pedRefs.upperBody.rotation.y = sinP * 0.075 * sb;
              pedRefs.upperBody.rotation.z =
                Math.cos(actor.phase) * 0.022 * sb + weightShift * 0.45;

              // Head scan + natural stabilization against torso lean
              pedRefs.head.rotation.y = actor.walkLookYaw ?? 0;
              pedRefs.head.rotation.x =
                (actor.walkLookPitch ?? 0) - 0.035 * sb + Math.sin(tIdle * 2.1 + walkSeed) * 0.015 * idleMix;
              pedRefs.head.rotation.z = Math.sin(tIdle * 0.75 + walkSeed) * 0.03 * idleMix;
            }
          } else if (actor.motion === 'drive') {
            if (actor.parkingPhase === 'parked') {
              actor.currentSpeed = 0;
              actor.isYielding = false;
              if (actor.parkingStallYaw !== undefined) {
                let yawErr = actor.parkingStallYaw - actor.rotationY;
                while (yawErr > Math.PI) yawErr -= Math.PI * 2;
                while (yawErr < -Math.PI) yawErr += Math.PI * 2;
                actor.rotationY += yawErr * Math.min(1, 10 * stepDelta);
              }
              if (actor.parkingDwellTimer === undefined) {
                actor.parkingDwellTimer = 600;
              } else if (actor.parkingDwellTimer < 90000) {
                actor.parkingDwellTimer -= stepDelta;
              }
              if (actor.parkingDwellTimer <= 0) {
                // Wait briefly if another car is actively entering/exiting the same lot's aisle
                let aisleBusy = false;
                for (const [otherId, other] of this.animatedActors.entries()) {
                  if (otherId === id) continue;
                  if (
                    other.parkingLotId === actor.parkingLotId &&
                    (other.parkingPhase === 'entering-lot' ||
                      other.parkingPhase === 'reversing-out' ||
                      other.parkingPhase === 'exiting-lot')
                  ) {
                    aisleBusy = true;
                    break;
                  }
                }
                const lot = actor.parkingLotId
                  ? this.currentTargets.find(
                      (t) => t.id === actor.parkingLotId && t.kind === 'parking-lot',
                    )
                  : undefined;
                if (!lot) {
                  this.clearActorParkingState(actor);
                  this.assignInitialGraphRoute(actor);
                } else if (!aisleBusy) {
                  const allStalls = getParkingLotOpenStalls(lot.id);
                  let stall =
                    actor.parkingStallIdx !== undefined
                      ? allStalls.find((s) => s.idx === actor.parkingStallIdx)
                      : undefined;
                  if (!stall && allStalls.length > 0) {
                    let bestDistSq = Infinity;
                    for (const s of allStalls) {
                      const wp = this.toLotWorld(lot, s.x, s.z);
                      const dSq = (wp.x - actor.x) * (wp.x - actor.x) + (wp.z - actor.z) * (wp.z - actor.z);
                      if (dSq < bestDistSq) {
                        bestDistSq = dSq;
                        stall = s;
                      }
                    }
                  }
                  const stallX = stall ? stall.x : 0;
                  const stallZ = stall ? stall.z : 3.75;
                  const exitDirX = stallX < -1.25 ? 1 : -1;
                  // Lot-local (+exitDirX, 0) world direction -> heading yaw
                  actor.parkingExitAisleYaw = Math.atan2(
                    exitDirX * Math.sin(lot.rotationY),
                    exitDirX * Math.cos(lot.rotationY),
                  );
                  const wp0 = this.toLotWorld(lot, stallX, stallZ * 0.45);
                  const wp1 = this.toLotWorld(lot, stallX, 0.0);
                  actor.parkingPhase = 'reversing-out';
                  actor.parkingReverseWaypoints = [wp0, wp1];
                  actor.parkingReverseIdx = 0;
                  actor.parkingReverseSegDist = Math.max(
                    0.5,
                    Math.hypot(wp0.x - actor.x, wp0.z - actor.z),
                  );
                  actor.parkingReverseStartYaw = actor.rotationY;
                }
              }
              group.position.x = actor.x;
              group.position.z = actor.z;
              group.position.y = THREE.MathUtils.damp(group.position.y, 0.015, 14, stepDelta);
              group.rotation.y = actor.rotationY;
              continue;
            }

            if (
              actor.parkingPhase === 'reversing-out' &&
              actor.parkingReverseWaypoints &&
              actor.parkingReverseWaypoints.length > 0
            ) {
              const revIdx = actor.parkingReverseIdx ?? 0;
              const wp = actor.parkingReverseWaypoints[revIdx];
              if (wp) {
                const dx = wp.x - actor.x;
                const dz = wp.z - actor.z;
                const dist = Math.hypot(dx, dz);
                const revDirX = dist > 1e-4 ? dx / dist : 0;
                const revDirZ = dist > 1e-4 ? dz / dist : 0;

                // Safety yield if a moving vehicle or pedestrian is directly in our backing corridor
                let rearBlocked = false;
                for (const t of this.vehicleTargets) {
                  if (t.id === id) continue;
                  const other = this.animatedActors.get(t.id);
                  if (other?.parkingPhase === 'parked') continue;
                  const ox = other ? other.x : t.position.x;
                  const oz = other ? other.z : t.position.z;
                  if (Math.hypot(ox - (actor.x + revDirX * 1.4), oz - (actor.z + revDirZ * 1.4)) < actor.halfLen + 1.8) {
                    rearBlocked = true;
                    break;
                  }
                }
                if (!rearBlocked) {
                  for (const t of this.pedestrianTargets) {
                    const animPed = this.animatedActors.get(t.id);
                    const px = animPed ? animPed.x : t.position.x;
                    const pz = animPed ? animPed.z : t.position.z;
                    if (Math.hypot(px - (actor.x + revDirX * 1.4), pz - (actor.z + revDirZ * 1.4)) < 2.4) {
                      rearBlocked = true;
                      break;
                    }
                  }
                }

                const targetRevSpeed = rearBlocked ? 0 : 2.4;
                actor.currentSpeed = THREE.MathUtils.damp(
                  actor.currentSpeed,
                  targetRevSpeed,
                  rearBlocked ? 14 : 6,
                  stepDelta,
                );
                if (rearBlocked && actor.currentSpeed < 0.08) actor.currentSpeed = 0;
                actor.isYielding = rearBlocked;

                const step = actor.currentSpeed * stepDelta;
                const segLen = Math.max(0.5, actor.parkingReverseSegDist ?? 1.5);
                const segProg = clamp(1 - dist / segLen, 0, 1);
                const startYaw = actor.parkingReverseStartYaw ?? actor.rotationY;
                const endYaw = actor.parkingExitAisleYaw ?? actor.rotationY;
                const overallFrac =
                  revIdx === 0 ? segProg * 0.25 : 0.25 + segProg * 0.75;
                let yawDelta = endYaw - startYaw;
                while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
                while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
                actor.rotationY = startYaw + yawDelta * overallFrac;

                if (!rearBlocked && dist <= step + 0.18) {
                  actor.x = wp.x;
                  actor.z = wp.z;
                  const nextRevIdx = revIdx + 1;
                  if (nextRevIdx < actor.parkingReverseWaypoints.length) {
                    actor.parkingReverseIdx = nextRevIdx;
                    const nextWp = actor.parkingReverseWaypoints[nextRevIdx];
                    actor.parkingReverseSegDist = Math.max(
                      0.5,
                      Math.hypot(nextWp.x - actor.x, nextWp.z - actor.z),
                    );
                  } else {
                    actor.rotationY = endYaw;
                    const lot = actor.parkingLotId
                      ? this.currentTargets.find(
                          (t) => t.id === actor.parkingLotId && t.kind === 'parking-lot',
                        )
                      : undefined;
                    if (!lot) {
                      this.clearActorParkingState(actor);
                      this.assignInitialGraphRoute(actor);
                    } else {
                      const outLaneTurnPt = this.toLotWorld(lot, -1.25, 0.0);
                      const mouthPt = this.toLotWorld(lot, -1.25, 5.6);
                      const apronPt = this.toLotWorld(lot, -1.25, 8.2);
                      const exitConn = this.findNearestRoadConnectionForLot(
                        lot,
                        getActorHalfWidth(actor.kind),
                        1,
                        -1.25,
                      );
                      actor.parkingPhase = 'exiting-lot';
                      if (exitConn) {
                        const remPts = exitConn.edge.points.slice(exitConn.pIdx);
                        const firstRem = remPts[0];
                        const skipFirst =
                          firstRem &&
                          Math.hypot(firstRem.x - exitConn.point.x, firstRem.z - exitConn.point.z) < 0.7;
                        actor.subPath = [
                          outLaneTurnPt,
                          mouthPt,
                          apronPt,
                          exitConn.point,
                          ...(skipFirst ? remPts.slice(1) : remPts),
                        ];
                        actor.subPathIdx = 0;
                        actor.graphNodeId = exitConn.edge.toNodeId;
                        actor.parkingExitRejoinSubIdx = 4;
                      } else {
                        actor.subPath = [outLaneTurnPt, mouthPt, apronPt];
                        actor.subPathIdx = 0;
                        actor.graphNodeId = undefined;
                        actor.parkingExitRejoinSubIdx = 3;
                      }
                    }
                  }
                } else if (!rearBlocked && dist > 1e-4) {
                  actor.x += revDirX * step;
                  actor.z += revDirZ * step;
                }

                const wheelPivots = group.userData.wheelPivots as THREE.Group[] | undefined;
                if (wheelPivots && actor.currentSpeed > 0) {
                  const wheelR = (group.userData.wheelRadius as number | undefined) ?? 0.32;
                  const spinAngle = (actor.currentSpeed * stepDelta) / wheelR;
                  for (const pivot of wheelPivots) {
                    pivot.rotation.z += spinAngle;
                  }
                }
              }
              group.position.x = actor.x;
              group.position.z = actor.z;
              group.position.y = THREE.MathUtils.damp(group.position.y, 0.015, 14, stepDelta);
              group.rotation.y = actor.rotationY;
              continue;
            }

            if (actor.gasPhase === 'fueling') {
              actor.currentSpeed = 0;
              actor.isBraking = false;
              actor.isYielding = false;
              if (actor.gasStationBayYaw !== undefined) {
                let yawErr = actor.gasStationBayYaw - actor.rotationY;
                while (yawErr > Math.PI) yawErr -= Math.PI * 2;
                while (yawErr < -Math.PI) yawErr += Math.PI * 2;
                actor.rotationY += yawErr * Math.min(1, 10 * stepDelta);
              }
              if (actor.gasDwellTimer === undefined) {
                actor.gasDwellTimer = 14 + Math.random() * 10;
              } else {
                actor.gasDwellTimer -= stepDelta;
              }
              if (actor.gasDwellTimer <= 0) {
                const station = actor.gasStationId
                  ? this.currentTargets.find(
                      (t) => t.id === actor.gasStationId && t.kind === 'building-gas-station',
                    )
                  : undefined;
                const exitConn = station
                  ? this.findNearestRoadConnectionForGasStation(
                      station,
                      getActorHalfWidth(actor.kind),
                      1,
                    )
                  : null;
                if (!station || !exitConn) {
                  this.clearActorGasState(actor);
                  actor.lastRefueledAt = this.simElapsedSeconds;
                  actor.gasTripTimer = this.sampleGasTripInterval();
                  this.assignInitialGraphRoute(actor);
                } else {
                  const sw = station.width ?? 11.4;
                  const sl = station.length ?? 7.8;
                  const halfL = sl * 0.5;
                  const bayZ = 1.35 * (sl / 7.8);
                  const exitAisleX = (1.32 / 11.4) * sw;
                  const wpAisle = this.toGasStationWorld(station, exitAisleX, bayZ);
                  const wp0 = this.toGasStationWorld(station, exitAisleX, halfL + 0.55);
                  const wp1 = exitConn.point;
                  actor.gasPhase = 'reversing-out';
                  actor.gasExitLaneYaw = Math.atan2(-exitConn.laneDirZ, exitConn.laneDirX);
                  actor.gasReverseWaypoints = [wpAisle, wp0, wp1];
                  actor.gasReverseIdx = 0;
                  actor.gasReverseSegDist = Math.max(
                    0.5,
                    Math.hypot(wpAisle.x - actor.x, wpAisle.z - actor.z),
                  );
                  actor.gasReverseStartYaw = actor.rotationY;
                }
              }
              group.position.x = actor.x;
              group.position.z = actor.z;
              group.position.y = THREE.MathUtils.damp(group.position.y, 0.015, 14, stepDelta);
              group.rotation.y = actor.rotationY;
              continue;
            }

            if (
              actor.gasPhase === 'reversing-out' &&
              actor.gasReverseWaypoints &&
              actor.gasReverseWaypoints.length > 0
            ) {
              const revIdx = actor.gasReverseIdx ?? 0;
              const wp = actor.gasReverseWaypoints[revIdx];
              if (wp) {
                const dx = wp.x - actor.x;
                const dz = wp.z - actor.z;
                const dist = Math.hypot(dx, dz);
                const revDirX = dist > 1e-4 ? dx / dist : 0;
                const revDirZ = dist > 1e-4 ? dz / dist : 0;

                let rearBlocked = false;
                for (const t of this.vehicleTargets) {
                  if (t.id === id) continue;
                  const other = this.animatedActors.get(t.id);
                  if (
                    other?.parkingPhase === 'parked' ||
                    other?.gasPhase === 'fueling' ||
                    isBusTuckedInBay(other)
                  ) {
                    continue;
                  }
                  const { x: ox, z: oz } = getActorVisualXZ(other, t.position.x, t.position.z);
                  if (
                    Math.hypot(ox - (actor.x + revDirX * 1.4), oz - (actor.z + revDirZ * 1.4)) <
                    actor.halfLen + 2.0
                  ) {
                    rearBlocked = true;
                    break;
                  }
                }
                if (!rearBlocked) {
                  for (const t of this.pedestrianTargets) {
                    const animPed = this.animatedActors.get(t.id);
                    const px = animPed ? animPed.x : t.position.x;
                    const pz = animPed ? animPed.z : t.position.z;
                    if (
                      Math.hypot(px - (actor.x + revDirX * 1.4), pz - (actor.z + revDirZ * 1.4)) <
                      2.4
                    ) {
                      rearBlocked = true;
                      break;
                    }
                  }
                }

                const targetRevSpeed = rearBlocked ? 0 : 2.4;
                actor.currentSpeed = THREE.MathUtils.damp(
                  actor.currentSpeed,
                  targetRevSpeed,
                  rearBlocked ? 14 : 6,
                  stepDelta,
                );
                if (rearBlocked && actor.currentSpeed < 0.08) actor.currentSpeed = 0;
                actor.isYielding = rearBlocked;

                const step = actor.currentSpeed * stepDelta;
                const segLen = Math.max(0.5, actor.gasReverseSegDist ?? 1.5);
                const segProg = clamp(1 - dist / segLen, 0, 1);
                const startYaw = actor.gasReverseStartYaw ?? actor.rotationY;
                const endYaw = actor.gasExitLaneYaw ?? actor.rotationY;
                const overallFrac =
                  revIdx === 0 ? segProg * 0.12 : 0.12 + segProg * 0.88;
                let yawDelta = endYaw - startYaw;
                while (yawDelta > Math.PI) yawDelta -= Math.PI * 2;
                while (yawDelta < -Math.PI) yawDelta += Math.PI * 2;
                actor.rotationY = startYaw + yawDelta * overallFrac;

                if (!rearBlocked && dist <= step + 0.18) {
                  actor.x = wp.x;
                  actor.z = wp.z;
                  const nextRevIdx = revIdx + 1;
                  if (nextRevIdx < actor.gasReverseWaypoints.length) {
                    actor.gasReverseIdx = nextRevIdx;
                    const nextWp = actor.gasReverseWaypoints[nextRevIdx];
                    actor.gasReverseSegDist = Math.max(
                      0.5,
                      Math.hypot(nextWp.x - actor.x, nextWp.z - actor.z),
                    );
                  } else {
                    actor.rotationY = endYaw;
                    const station = actor.gasStationId
                      ? this.currentTargets.find(
                          (t) => t.id === actor.gasStationId && t.kind === 'building-gas-station',
                        )
                      : undefined;
                    const exitConn = station
                      ? this.findNearestRoadConnectionForGasStation(
                          station,
                          getActorHalfWidth(actor.kind),
                          1,
                        )
                      : null;
                    if (!station || !exitConn) {
                      this.clearActorGasState(actor);
                      actor.lastRefueledAt = this.simElapsedSeconds;
                      actor.gasTripTimer = this.sampleGasTripInterval();
                      this.assignInitialGraphRoute(actor);
                    } else {
                      const remPts = exitConn.edge.points.slice(exitConn.pIdx);
                      const firstRem = remPts[0];
                      const skipFirst =
                        firstRem &&
                        Math.hypot(firstRem.x - exitConn.point.x, firstRem.z - exitConn.point.z) <
                          0.7;
                      const cleanRem = skipFirst ? remPts.slice(1) : remPts;
                      actor.gasPhase = 'exiting-station';
                      actor.graphNodeId = exitConn.edge.toNodeId;
                      if (cleanRem.length > 0) {
                        actor.subPath = cleanRem;
                        actor.subPathIdx = 0;
                        actor.gasExitRejoinSubIdx = 1;
                      } else {
                        const fallbackEnd =
                          exitConn.edge.points[exitConn.edge.points.length - 1] ?? exitConn.point;
                        actor.subPath = [fallbackEnd];
                        actor.subPathIdx = 0;
                        actor.gasExitRejoinSubIdx = 1;
                      }
                    }
                  }
                } else if (!rearBlocked && dist > 1e-4) {
                  actor.x += revDirX * step;
                  actor.z += revDirZ * step;
                }

                const wheelPivots = group.userData.wheelPivots as THREE.Group[] | undefined;
                if (wheelPivots && actor.currentSpeed > 0) {
                  const wheelR = (group.userData.wheelRadius as number | undefined) ?? 0.32;
                  const spinAngle = (actor.currentSpeed * stepDelta) / wheelR;
                  for (const pivot of wheelPivots) {
                    pivot.rotation.z += spinAngle;
                  }
                }
              }
              group.position.x = actor.x;
              group.position.z = actor.z;
              group.position.y = THREE.MathUtils.damp(group.position.y, 0.015, 14, stepDelta);
              group.rotation.y = actor.rotationY;
              continue;
            }

            if (
              (actor.kind === 'sedan' || actor.kind === 'van') &&
              actor.parkingPhase === undefined &&
              actor.gasPhase === undefined &&
              !actor.seekingRoad &&
              actor.graphNodeId !== undefined
            ) {
              if (hasGasStations) {
                actor.gasTripTimer =
                  (actor.gasTripTimer ?? this.sampleInitialGasTripTimer()) - stepDelta;
              }
              if (hasParkingLots) {
                actor.parkingTripTimer =
                  (actor.parkingTripTimer ?? 420 + Math.random() * 180) - stepDelta;
              }

              if (hasGasStations && (actor.gasTripTimer ?? Infinity) <= 0) {
                if (!this.tryAssignGasTrip(id, actor)) {
                  actor.gasTripTimer = 20 + Math.random() * 20;
                }
              } else if (hasParkingLots && (actor.parkingTripTimer ?? Infinity) <= 0) {
                if (!this.tryAssignParkingTrip(id, actor)) {
                  actor.parkingTripTimer = 15 + Math.random() * 15;
                }
              }
            }

            actor.speedDriftTimer = (actor.speedDriftTimer ?? 4.0) - stepDelta;
            if (actor.speedDriftTimer <= 0) {
              actor.speedDriftTimer = 3.2 + Math.random() * 4.8;
              const aggression = actor.driverAggression ?? 1.0;
              actor.speed =
                getActorBaseSpeed(actor.kind, actor.rotationY) *
                aggression *
                (0.9 + Math.random() * 0.2);
            }
            const noisePhase = actor.speedNoisePhase ?? 0;
            const noiseFreq = actor.speedNoiseFreq ?? 0.45;
            const throttleRipple =
              1.0 +
              Math.sin(this.simElapsedSeconds * noiseFreq + noisePhase) * 0.045 +
              Math.sin(this.simElapsedSeconds * 0.23 + noisePhase * 1.7) * 0.025;
            const weatherSpeedScale =
              this.currentWeather === 'clear'
                ? 1.0
                : this.currentWeather === 'rainy'
                  ? 0.88
                  : this.currentWeather === 'foggy'
                    ? 0.82
                    : this.currentWeather === 'stormy'
                      ? 0.8
                      : 0.78;

            if (
              actor.subPath === undefined &&
              actor.parkingPhase === undefined &&
              actor.gasPhase === undefined &&
              this.roadGraph.nodes.length > 0
            ) {
              this.assignInitialGraphRoute(actor);
            }

            const onRoadNow = this.isPointInsideAnyRoadOrConnector(actor.x, actor.z);
            if (actor.seekingRoad && onRoadNow && (actor.subPathIdx ?? 0) > 0) {
              actor.seekingRoad = false;
            }

            let cornerScale = 1;
            const activeWp =
              actor.subPath &&
              (actor.graphNodeId !== undefined ||
                actor.parkingPhase === 'entering-lot' ||
                actor.parkingPhase === 'exiting-lot' ||
                actor.gasPhase === 'entering-station' ||
                actor.gasPhase === 'exiting-station')
                ? actor.subPath[actor.subPathIdx ?? 0]
                : undefined;
            const seekSteer =
              actor.seekingRoad && !onRoadNow && activeWp
                ? this.getOffRoadSteerDirection(actor, activeWp.x, activeWp.z)
                : null;
            if (activeWp) {
              const adx = seekSteer ? seekSteer.dirX : activeWp.x - actor.x;
              const adz = seekSteer ? seekSteer.dirZ : activeWp.z - actor.z;
              if (Math.hypot(adx, adz) > 1e-4) {
                const tRot = Math.atan2(-adz, adx);
                let diff = tRot - actor.rotationY;
                while (diff > Math.PI) diff -= Math.PI * 2;
                while (diff < -Math.PI) diff += Math.PI * 2;
                if (actor.seekingRoad && !onRoadNow) {
                  if (Math.abs(diff) > 0.75) {
                    cornerScale = 0.14;
                  } else if (Math.abs(diff) > 0.25) {
                    cornerScale = clamp(1 - Math.abs(diff) * 0.65, 0.28, 1);
                  }
                } else if (Math.abs(diff) > 0.2) {
                  const isDenseCurve =
                    (actor.subPath?.length ?? 0) >= 5 && !actor.parkingPhase && !actor.gasPhase;
                  const heavyPenalty =
                    isDenseCurve && (actor.kind === 'bus' || actor.kind === 'truck') ? 0.55 : 0.42;
                  const minTurnScale =
                    isDenseCurve && (actor.kind === 'bus' || actor.kind === 'truck') ? 0.38 : 0.48;
                  cornerScale = clamp(1 - Math.abs(diff) * heavyPenalty, minTurnScale, 1);
                }
              }
            }

            const traffic = this.getVehicleTrafficScale(id, actor);
            actor.isYielding = traffic.yieldingToPed || traffic.scale < 0.15;

            // Human reaction pause when rolling away from a full stop
            const trafficBlocked = traffic.hardStop || traffic.scale < 0.22;
            if (trafficBlocked && actor.currentSpeed <= 0.18) {
              actor.driveWasStopped = true;
              actor.driveReactionTimer = 0.16 + Math.random() * 0.38;
            } else if (!trafficBlocked && actor.driveWasStopped) {
              actor.driveReactionTimer = Math.max(
                0,
                (actor.driveReactionTimer ?? 0) - stepDelta,
              );
              if ((actor.driveReactionTimer ?? 0) <= 0) {
                actor.driveWasStopped = false;
              }
            }
            const driverReacting =
              !trafficBlocked && actor.driveWasStopped && (actor.driveReactionTimer ?? 0) > 0;

            if (traffic.hardStop) {
              actor.currentSpeed = 0;
              actor.isBraking = true;
            } else {
              let effectiveBaseSpeed =
                actor.seekingRoad && !onRoadNow
                  ? Math.min(actor.speed, 6.8)
                  : actor.speed * throttleRipple * weatherSpeedScale;
              if (actor.parkingPhase === 'entering-lot' || actor.gasPhase === 'entering-station') {
                effectiveBaseSpeed = Math.min(effectiveBaseSpeed, 3.3);
              } else if (actor.parkingPhase === 'exiting-lot' && (actor.subPathIdx ?? 0) <= 1) {
                effectiveBaseSpeed = Math.min(effectiveBaseSpeed, 3.6);
              } else if (actor.gasPhase === 'exiting-station' && (actor.subPathIdx ?? 0) <= 0) {
                effectiveBaseSpeed = Math.min(effectiveBaseSpeed, 5.2);
              } else if (actor.parkingOnFinalEdge || actor.gasOnFinalEdge) {
                effectiveBaseSpeed = Math.min(effectiveBaseSpeed, 6.2);
              }
              if (actor.kind === 'bus') {
                if ((actor.busStopCooldown ?? 0) > 0) {
                  actor.busStopCooldown = (actor.busStopCooldown ?? 0) - stepDelta;
                }
                const busFwdX = Math.cos(actor.rotationY);
                const busFwdZ = -Math.sin(actor.rotationY);
                const busRightX = -busFwdZ;
                const busRightZ = busFwdX;
                const prevBayOff = actor.busBayOffset ?? 0;
                let desiredSteerYaw = 0;
                let targetDoorOpen = 0;
                const ENTER_START_LON = 14.5;
                const ENTER_SPAN = 14.5; // Finishes straightening at lon = 0.0 centered inside the bay
                const EXIT_SPAN = 14.5;

                if (actor.busStopPhase === 'stopped') {
                  // Only creep the tiny remaining alignment if still moving forward — never slide while stopped
                  if (actor.currentSpeed > 0.08 && prevBayOff < BUS_BAY_PULL_OUT_OFFSET) {
                    const maxAlign = actor.currentSpeed * stepDelta * 0.42;
                    actor.busBayOffset = Math.min(BUS_BAY_PULL_OUT_OFFSET, prevBayOff + maxAlign);
                  }
                  desiredSteerYaw = 0;

                  actor.busStopDwellTimer = (actor.busStopDwellTimer ?? 0) - stepDelta;
                  const stopRiders = actor.busStopId
                    ? this.busStopWaitingRiders.get(actor.busStopId)
                    : undefined;
                  const stillBoarding = stopRiders?.some(
                    (r) => r.state === 'boarding' && r.targetBusId === id,
                  );

                  // Open door smoothly once bus has stopped inside the recessed bay
                  const settledInBay =
                    actor.currentSpeed < 0.35 &&
                    (actor.busBayOffset ?? 0) > BUS_BAY_PULL_OUT_OFFSET * 0.72;
                  const closingWindow =
                    (actor.busStopDwellTimer ?? 0) <= 1.25 &&
                    (!stillBoarding || (actor.busStopDwellTimer ?? 0) <= -2.2);
                  targetDoorOpen = settledInBay && !closingWindow ? 1 : 0;

                  // Release alighting & waiting boarding passengers once doors are open
                  if (
                    !actor.busPassengersTriggered &&
                    (actor.busDoorProgress ?? 0) >= 0.55 &&
                    actor.busStopId
                  ) {
                    const stopTgt = this.currentTargets.find((t) => t.id === actor.busStopId);
                    if (stopTgt) {
                      actor.busPassengersTriggered = true;
                      const bayOff = actor.busBayOffset ?? BUS_BAY_PULL_OUT_OFFSET;
                      const busVisX = actor.x + busRightX * bayOff;
                      const busVisZ = actor.z + busRightZ * bayOff;
                      this.spawnBusAlightingPassengers(id, busVisX, busVisZ, actor.rotationY, stopTgt);
                      if (stopRiders && stopRiders.length > 0) {
                        const doorX =
                          busVisX +
                          busFwdX * BUS_DOOR_LOCAL_X +
                          busRightX * (getActorHalfWidth('bus') + 0.42);
                        const doorZ =
                          busVisZ +
                          busFwdZ * BUS_DOOR_LOCAL_X +
                          busRightZ * (getActorHalfWidth('bus') + 0.42);
                        let boarded = 0;
                        for (const r of stopRiders) {
                          if (r.state === 'waiting' && boarded < 2) {
                            r.state = 'boarding';
                            r.targetBusId = id;
                            r.targetX = doorX;
                            r.targetZ = doorZ;
                            boarded++;
                          }
                        }
                      }
                    }
                  }

                  // Only depart once dwell timer expires, doors have finished closing, AND the adjacent travel lane is clear
                  if (
                    (actor.busStopDwellTimer ?? 0) <= 0 &&
                    (!stillBoarding || (actor.busStopDwellTimer ?? 0) <= -3.5) &&
                    (actor.busDoorProgress ?? 0) <= 0.06
                  ) {
                    let mergeLaneBlocked = false;
                    for (const vt of this.vehicleTargets) {
                      if (vt.id === id) continue;
                      const other = this.animatedActors.get(vt.id);
                      if (
                        other?.parkingPhase === 'parked' ||
                        other?.gasPhase === 'fueling' ||
                        isBusTuckedInBay(other)
                      ) {
                        continue;
                      }
                      const { x: vox, z: voz } = getActorVisualXZ(other, vt.position.x, vt.position.z);
                      const vdx = vox - actor.x;
                      const vdz = voz - actor.z;
                      const vLon = vdx * busFwdX + vdz * busFwdZ;
                      const vLat = Math.abs(vdx * busRightX + vdz * busRightZ);
                      if (vLat < 2.6 && vLon > -15.5 && vLon < 8.0) {
                        const voRot = other ? other.rotationY : vt.rotationY;
                        const headingDot =
                          Math.cos(voRot) * busFwdX + -Math.sin(voRot) * busFwdZ;
                        if (headingDot > 0.35) {
                          mergeLaneBlocked = true;
                          break;
                        }
                      }
                    }

                    if (!mergeLaneBlocked) {
                      actor.busStopPhase = undefined;
                      actor.lastBusStopId = actor.busStopId;
                      actor.busStopId = undefined;
                      actor.busApproachStopId = undefined;
                      actor.busPassengersTriggered = false;
                      actor.busStopCooldown = 14.0;
                      actor.busExitDist = 0;
                      actor.busExitStartOffset = actor.busBayOffset ?? BUS_BAY_PULL_OUT_OFFSET;
                    }
                  }
                } else if (actor.busExitDist !== undefined) {
                  // Steer smoothly LEFT out of the bay and straighten back into the active lane based on forward distance traveled
                  effectiveBaseSpeed = Math.min(effectiveBaseSpeed, 5.2);
                  actor.busExitDist += actor.currentSpeed * stepDelta;
                  const eu = clamp(actor.busExitDist / EXIT_SPAN, 0, 1);
                  const smoothEU = eu * eu * (3 - 2 * eu);
                  const exitStartOff = actor.busExitStartOffset ?? BUS_BAY_PULL_OUT_OFFSET;
                  actor.busBayOffset = exitStartOff * (1 - smoothEU);
                  const dOffDs = -(exitStartOff * (6 * eu * (1 - eu))) / EXIT_SPAN;
                  // Positive yaw turns nose LEFT toward the travel lane
                  desiredSteerYaw = actor.currentSpeed > 0.05 ? -clamp(Math.atan(dOffDs), -0.34, 0.34) : 0;
                  if (eu >= 1) {
                    actor.busBayOffset = 0;
                    actor.busExitDist = undefined;
                    actor.busExitStartOffset = undefined;
                    desiredSteerYaw = 0;
                  }
                } else if ((actor.busStopCooldown ?? 0) <= 0 && !actor.parkingPhase && !actor.gasPhase) {
                  let approachingStopId: string | undefined;
                  let approachU = -1;
                  for (const tgt of this.currentTargets) {
                    if (tgt.kind !== 'bus-stop' || tgt.id === actor.lastBusStopId) continue;
                    const dx = tgt.position.x - actor.x;
                    const dz = tgt.position.z - actor.z;
                    const distSq = dx * dx + dz * dz;
                    if (distSq > 260) continue;
                    const lat = dx * busRightX + dz * busRightZ;
                    const lon = dx * busFwdX + dz * busFwdZ;
                    if (lat < 2.2 || lat > 10.5) continue;
                    const stopFrontX = Math.sin(tgt.rotationY);
                    const stopFrontZ = Math.cos(tgt.rotationY);
                    if (stopFrontX * -busRightX + stopFrontZ * -busRightZ < 0.65) continue;

                    // Begin S-curve turn RIGHT into the recessed sidewalk bus bay ahead
                    if (lon > 0.9 && lon <= ENTER_START_LON) {
                      const u = clamp((ENTER_START_LON - lon) / ENTER_SPAN, 0, 1);
                      if (u > approachU) {
                        approachU = u;
                        approachingStopId = tgt.id;
                      }
                      continue;
                    }

                    // Stop centered inside the straight bay core so all 4 corners stay clear of curbs
                    if (lon >= -0.4 && lon <= 0.9) {
                      actor.busStopPhase = 'stopped';
                      actor.busStopId = tgt.id;
                      actor.busApproachStopId = tgt.id;
                      actor.busPassengersTriggered = false;
                      actor.busStopDwellTimer = 6.8 + Math.random() * 2.8;
                      approachingStopId = tgt.id;
                      approachU = 1;
                      break;
                    }
                  }
                  actor.busApproachStopId = approachingStopId;

                  if (approachU >= 0 && actor.busStopPhase !== 'stopped') {
                    effectiveBaseSpeed = Math.min(effectiveBaseSpeed, 4.6);
                    const smoothU = approachU * approachU * (3 - 2 * approachU);
                    const targetOff = BUS_BAY_PULL_OUT_OFFSET * smoothU;
                    // Couple lateral offset strictly to forward motion so the bus drives in rather than sliding sideways
                    const maxStep = Math.max(0, actor.currentSpeed * stepDelta * 0.62);
                    const nextOff =
                      targetOff > prevBayOff
                        ? Math.min(targetOff, prevBayOff + maxStep)
                        : Math.max(targetOff, prevBayOff - maxStep);
                    actor.busBayOffset = nextOff;
                    const dOffDs = (BUS_BAY_PULL_OUT_OFFSET * (6 * approachU * (1 - approachU))) / ENTER_SPAN;
                    // Negative yaw turns nose RIGHT toward the sidewalk bay
                    desiredSteerYaw =
                      actor.currentSpeed > 0.05 && nextOff < BUS_BAY_PULL_OUT_OFFSET - 0.015
                        ? -clamp(Math.atan(dOffDs), -0.34, 0.34)
                        : 0;
                  } else if (actor.busStopPhase !== 'stopped' && prevBayOff > 0.01) {
                    // Aborted approach: steer smoothly back into lane using forward travel distance
                    const maxBack = Math.max(0, actor.currentSpeed * stepDelta * 0.42);
                    actor.busBayOffset = Math.max(0, prevBayOff - maxBack);
                    desiredSteerYaw =
                      actor.currentSpeed > 0.05 && maxBack > 1e-4
                        ? clamp(Math.atan2(maxBack, actor.currentSpeed * stepDelta), 0, 0.32)
                        : 0;
                  } else if (actor.busStopPhase !== 'stopped') {
                    actor.busBayOffset = 0;
                  }
                } else {
                  actor.busApproachStopId = undefined;
                  if (prevBayOff > 0.01) {
                    const maxBack = Math.max(0, actor.currentSpeed * stepDelta * 0.42);
                    actor.busBayOffset = Math.max(0, prevBayOff - maxBack);
                    desiredSteerYaw =
                      actor.currentSpeed > 0.05 && maxBack > 1e-4
                        ? clamp(Math.atan2(maxBack, actor.currentSpeed * stepDelta), 0, 0.32)
                        : 0;
                  } else {
                    actor.busBayOffset = 0;
                  }
                }

                actor.busBaySteerYaw = THREE.MathUtils.damp(
                  actor.busBaySteerYaw ?? 0,
                  desiredSteerYaw,
                  actor.currentSpeed > 0.2 ? 9.0 : 5.5,
                  stepDelta,
                );
                if (Math.abs(actor.busBaySteerYaw) < 0.002 && desiredSteerYaw === 0) {
                  actor.busBaySteerYaw = 0;
                }

                actor.busDoorProgress = THREE.MathUtils.damp(
                  actor.busDoorProgress ?? 0,
                  targetDoorOpen,
                  targetDoorOpen > 0.5 ? 4.2 : 4.6,
                  stepDelta,
                );
                if (actor.busDoorProgress < 0.008 && targetDoorOpen === 0) actor.busDoorProgress = 0;
              }

              const targetSpeed =
                driverReacting || actor.busStopPhase === 'stopped'
                  ? 0
                  : effectiveBaseSpeed * traffic.scale * cornerScale;
              const accelRate =
                actor.kind === 'bus'
                  ? 2.2
                  : actor.kind === 'truck'
                    ? 2.5
                    : actor.kind === 'van'
                      ? 3.6
                      : actor.kind === 'motorcycle'
                        ? 6.2
                        : actor.kind === 'bike'
                          ? 5.6
                          : 4.5;
              const brakeRate =
                actor.kind === 'bus'
                  ? 6.6
                  : actor.kind === 'truck'
                    ? 7.0
                    : actor.kind === 'van'
                      ? 8.4
                      : 9.8;
              const urgencyBoost = traffic.scale < 0.15 ? 1.45 : 1.0;
              const dampRate =
                targetSpeed < actor.currentSpeed ? brakeRate * urgencyBoost : accelRate;
              const prevSpeed = actor.currentSpeed;
              actor.currentSpeed = THREE.MathUtils.damp(
                actor.currentSpeed,
                targetSpeed,
                dampRate,
                stepDelta,
              );
              if (targetSpeed === 0 && actor.currentSpeed < 0.08) {
                actor.currentSpeed = 0;
              }
              if (
                traffic.maxAdvanceDist < Infinity &&
                actor.currentSpeed * stepDelta > traffic.maxAdvanceDist
              ) {
                actor.currentSpeed =
                  traffic.maxAdvanceDist <= 0.015
                    ? 0
                    : traffic.maxAdvanceDist / Math.max(stepDelta, 1e-4);
              }
              actor.isBraking =
                driverReacting ||
                traffic.scale < 0.72 ||
                actor.currentSpeed < prevSpeed - 0.04 ||
                (actor.currentSpeed < 0.2 && traffic.scale < 0.9);
            }

            if (
              actor.subPath &&
              ((actor.graphNodeId !== undefined &&
                actor.graphNodeId < this.roadGraph.nodes.length) ||
                actor.parkingPhase === 'entering-lot' ||
                actor.parkingPhase === 'exiting-lot' ||
                actor.gasPhase === 'entering-station' ||
                actor.gasPhase === 'exiting-station')
            ) {
              const wp = actor.subPath[actor.subPathIdx ?? 0];
              if (wp) {
                const dx = wp.x - actor.x;
                const dz = wp.z - actor.z;
                const dist = Math.hypot(dx, dz);
                const step = Math.min(
                  actor.currentSpeed * stepDelta,
                  traffic.maxAdvanceDist,
                );

                const steerDirX = seekSteer ? seekSteer.dirX : dist > 1e-4 ? dx / dist : 0;
                const steerDirZ = seekSteer ? seekSteer.dirZ : dist > 1e-4 ? dz / dist : 0;

                if (dist > 1e-4) {
                  const targetRotY = Math.atan2(-steerDirZ, steerDirX);
                  let angleDiff = targetRotY - actor.rotationY;
                  while (angleDiff > Math.PI) angleDiff -= Math.PI * 2;
                  while (angleDiff < -Math.PI) angleDiff += Math.PI * 2;
                  const turnGain =
                    actor.parkingPhase === 'entering-lot' ||
                    actor.parkingPhase === 'exiting-lot' ||
                    actor.gasPhase === 'entering-station' ||
                    actor.gasPhase === 'exiting-station'
                      ? 14.5
                      : actor.seekingRoad && !onRoadNow
                        ? 14.0
                        : actor.subPath.length >= 5
                          ? 18.0
                          : actor.subPath.length >= 3
                            ? 13.5
                            : 10.0;
                  actor.rotationY += angleDiff * Math.min(1, turnGain * stepDelta);
                }

                const baseSnapTolerance =
                  actor.parkingPhase === 'entering-lot' ||
                  actor.parkingPhase === 'exiting-lot' ||
                  actor.gasPhase === 'entering-station' ||
                  actor.gasPhase === 'exiting-station'
                    ? 0.2
                    : actor.subPath.length >= 5
                      ? 0.18
                      : 0.35;
                const snapTolerance =
                  traffic.maxAdvanceDist < Infinity
                    ? Math.min(baseSnapTolerance, Math.max(0, traffic.maxAdvanceDist - step))
                    : baseSnapTolerance;

                const isOnFinalWrapSeg =
                  !actor.seekingRoad &&
                  actor.parkingPhase !== 'entering-lot' &&
                  actor.parkingPhase !== 'exiting-lot' &&
                  actor.gasPhase !== 'entering-station' &&
                  actor.gasPhase !== 'exiting-station' &&
                  actor.graphNodeId !== undefined &&
                  (actor.subPathIdx ?? 0) === actor.subPath.length - 1 &&
                  this.getWrapEdgeForNode(actor.graphNodeId) !== null;
                const wrapOutNode = isOnFinalWrapSeg
                  ? this.roadGraph.nodes[actor.graphNodeId!]
                  : undefined;
                const wrapAligned = wrapOutNode
                  ? Math.cos(actor.rotationY) * wrapOutNode.dirX +
                      -Math.sin(actor.rotationY) * wrapOutNode.dirZ >=
                    0.85
                  : false;
                const wrapTriggerDist =
                  isOnFinalWrapSeg && wrapAligned ? Math.min(actor.halfLen, 4.65) : 0;
                const reachedWrapTrigger =
                  isOnFinalWrapSeg &&
                  wrapAligned &&
                  dist <= wrapTriggerDist + Math.max(step, 0) + baseSnapTolerance;

                if (
                  reachedWrapTrigger ||
                  ((step > 1e-5 || dist < 0.02) && dist <= step + snapTolerance)
                ) {
                  if (
                    !reachedWrapTrigger &&
                    actor.currentSpeed > 0 &&
                    this.wouldCollideWithVehicleAhead(id, actor, wp.x, wp.z, actor.rotationY)
                  ) {
                    actor.currentSpeed = 0;
                    actor.isYielding = true;
                  } else {
                    if (reachedWrapTrigger) {
                      actor.subPathIdx = actor.subPath.length;
                    } else {
                      actor.x = wp.x;
                      actor.z = wp.z;
                      actor.subPathIdx = (actor.subPathIdx ?? 0) + 1;
                    }
                    if (
                      actor.seekingRoad &&
                      this.isPointInsideAnyRoadOrConnector(actor.x, actor.z)
                    ) {
                      actor.seekingRoad = false;
                    }

                    if (
                      actor.parkingPhase === 'exiting-lot' &&
                      (actor.subPathIdx ?? 0) >= (actor.parkingExitRejoinSubIdx ?? 3)
                    ) {
                      const needSeek = actor.graphNodeId === undefined;
                      this.clearActorParkingState(actor);
                      actor.lastParkedAt = this.simElapsedSeconds;
                      actor.parkingTripTimer = 420 + Math.random() * 180;
                      if (needSeek) {
                        this.assignInitialGraphRoute(actor);
                      }
                    }

                    if (
                      actor.gasPhase === 'exiting-station' &&
                      (actor.subPathIdx ?? 0) >= (actor.gasExitRejoinSubIdx ?? 1)
                    ) {
                      const needSeek = actor.graphNodeId === undefined;
                      this.clearActorGasState(actor);
                      actor.lastRefueledAt = this.simElapsedSeconds;
                      actor.gasTripTimer = this.sampleGasTripInterval();
                      if (needSeek) {
                        this.assignInitialGraphRoute(actor);
                      }
                    }

                    if (
                      actor.parkingPhase === 'entering-lot' &&
                      actor.subPath &&
                      (actor.subPathIdx ?? 0) >= actor.subPath.length
                    ) {
                      actor.parkingPhase = 'parked';
                      actor.parkingDwellTimer = 600 + Math.random() * 300;
                      actor.currentSpeed = 0;
                      actor.isYielding = false;
                      actor.subPath = undefined;
                      actor.subPathIdx = 0;
                      actor.graphNodeId = undefined;
                    } else if (
                      actor.parkingPhase === 'approaching-lot' &&
                      actor.parkingOnFinalEdge &&
                      actor.subPath &&
                      (actor.subPathIdx ?? 0) >= actor.subPath.length
                    ) {
                      if (actor.parkingEntryWaypoints && actor.parkingEntryWaypoints.length > 0) {
                        actor.parkingPhase = 'entering-lot';
                        actor.parkingOnFinalEdge = false;
                        actor.subPath = actor.parkingEntryWaypoints;
                        actor.subPathIdx = 0;
                        actor.graphNodeId = undefined;
                      } else {
                        this.clearActorParkingState(actor);
                        this.assignInitialGraphRoute(actor);
                      }
                    } else if (
                      actor.gasPhase === 'entering-station' &&
                      actor.subPath &&
                      (actor.subPathIdx ?? 0) >= actor.subPath.length
                    ) {
                      actor.gasPhase = 'fueling';
                      actor.gasDwellTimer = 14 + Math.random() * 10;
                      actor.currentSpeed = 0;
                      actor.isYielding = false;
                      actor.subPath = undefined;
                      actor.subPathIdx = 0;
                      actor.graphNodeId = undefined;
                    } else if (
                      actor.gasPhase === 'approaching-station' &&
                      actor.gasOnFinalEdge &&
                      actor.subPath &&
                      (actor.subPathIdx ?? 0) >= actor.subPath.length
                    ) {
                      if (actor.gasEntryWaypoints && actor.gasEntryWaypoints.length > 0) {
                        actor.gasPhase = 'entering-station';
                        actor.gasOnFinalEdge = false;
                        actor.subPath = actor.gasEntryWaypoints;
                        actor.subPathIdx = 0;
                        actor.graphNodeId = undefined;
                      } else {
                        this.clearActorGasState(actor);
                        actor.gasTripTimer = this.sampleGasTripInterval();
                        this.assignInitialGraphRoute(actor);
                      }
                    } else {
                      let hops = 0;
                      while (
                        actor.subPath &&
                        (actor.subPathIdx ?? 0) >= actor.subPath.length &&
                        actor.graphNodeId !== undefined &&
                        hops < 8
                      ) {
                        hops++;
                        const pick = this.pickNextGraphEdge(id, actor, actor.graphNodeId);
                        if (pick.waitForWrap) {
                          const holdNode = this.roadGraph.nodes[actor.graphNodeId];
                          if (holdNode && reachedWrapTrigger) {
                            // Keep holding inside the road right at wrapTriggerDist until destination clears
                            actor.subPath = [{ x: holdNode.x, z: holdNode.z }];
                            actor.subPathIdx = 0;
                          } else if (holdNode) {
                            actor.x = holdNode.x;
                            actor.z = holdNode.z;
                            actor.subPath = [{ x: holdNode.x, z: holdNode.z }];
                            actor.subPathIdx = 0;
                          }
                          actor.currentSpeed = 0;
                          actor.isYielding = true;
                          break;
                        }
                        const nextEdge = pick.edge;
                        if (!nextEdge) {
                          actor.subPath = undefined;
                          actor.graphNodeId = undefined;
                          break;
                        }
                        if (nextEdge.isRoundaboutStay) {
                          actor.roundaboutSteps = (actor.roundaboutSteps ?? 0) + 1;
                        } else if (nextEdge.isRoundaboutExit) {
                          actor.roundaboutSteps = 0;
                          actor.roundaboutTargetSteps = 1 + Math.floor(Math.random() * 8);
                        }
                        if (nextEdge.isWrap) {
                          const destNode = this.roadGraph.nodes[nextEdge.toNodeId];
                          if (destNode) {
                            const wrapPos = pick.wrapPos ?? { x: destNode.x, z: destNode.z };
                            actor.x = wrapPos.x;
                            actor.z = wrapPos.z;
                            actor.rotationY = Math.atan2(-destNode.dirZ, destNode.dirX);
                          }
                          actor.graphNodeId = nextEdge.toNodeId;
                          actor.subPath = [];
                          actor.subPathIdx = 0;
                          continue;
                        }
                        actor.graphNodeId = nextEdge.toNodeId;
                        actor.subPath =
                          actor.kind === 'bike' && nextEdge.bikePoints
                            ? nextEdge.bikePoints
                            : nextEdge.points;
                        actor.subPathIdx = 0;
                      }
                    }
                  }
                } else if (dist > 1e-4) {
                  const nx = actor.x + steerDirX * step;
                  const nz = actor.z + steerDirZ * step;
                  if (
                    step > 1e-4 &&
                    this.wouldCollideWithVehicleAhead(id, actor, nx, nz, actor.rotationY)
                  ) {
                    actor.currentSpeed = 0;
                    actor.isYielding = true;
                  } else {
                    actor.x = nx;
                    actor.z = nz;
                  }
                }
              }
            } else {
              // Off-graph random steering wander + periodic road network re-entry
              actor.offGraphTimer = (actor.offGraphTimer ?? 2.0) - stepDelta;
              if (actor.offGraphTimer <= 0) {
                actor.offGraphTimer = 1.5 + Math.random() * 3.0;
                actor.offGraphTurnRate = (Math.random() - 0.5) * 0.7;
                if (this.roadGraph.nodes.length > 0) {
                  this.assignInitialGraphRoute(actor);
                }
              }
              actor.rotationY += (actor.offGraphTurnRate ?? 0) * stepDelta;
              const fx = Math.cos(actor.rotationY);
              const fz = -Math.sin(actor.rotationY);

              const nx = actor.x + fx * actor.currentSpeed * stepDelta;
              const nz = actor.z + fz * actor.currentSpeed * stepDelta;
              if (
                actor.currentSpeed > 0 &&
                this.wouldCollideWithVehicleAhead(id, actor, nx, nz, actor.rotationY)
              ) {
                actor.currentSpeed = 0;
                actor.isYielding = true;
              } else {
                actor.x = nx;
                actor.z = nz;
              }

              if (
                Math.abs(actor.x) > FIXTURE_MAX_X - 3.0 ||
                Math.abs(actor.z) > FIXTURE_MAX_Z - 3.0
              ) {
                actor.x = clamp(actor.x, -FIXTURE_MAX_X + 2.5, FIXTURE_MAX_X - 2.5);
                actor.z = clamp(actor.z, -FIXTURE_MAX_Z + 2.5, FIXTURE_MAX_Z - 2.5);
                const inwardRot = Math.atan2(actor.z, -actor.x) + (Math.random() - 0.5) * 0.8;
                actor.rotationY = inwardRot;
              }
            }

            const baseGroundY = this.getGroundPlacementHeight(actor.x, actor.z, actor.kind);
            const targetY =
              actor.parkingPhase === 'entering-lot' ||
              actor.parkingPhase === 'reversing-out' ||
              actor.parkingPhase === 'exiting-lot' ||
              actor.gasPhase === 'entering-station' ||
              actor.gasPhase === 'reversing-out' ||
              actor.gasPhase === 'exiting-station'
                ? Math.max(0.015, baseGroundY)
                : baseGroundY;
            const { x: visX, z: visZ } = getActorVisualXZ(actor, actor.x, actor.z);
            group.position.x = visX;
            group.position.z = visZ;
            group.position.y = THREE.MathUtils.damp(group.position.y, targetY, 14, stepDelta);
            group.rotation.y =
              actor.rotationY + (actor.kind === 'bus' ? (actor.busBaySteerYaw ?? 0) : 0);

            const tailMat = group.userData.tailMat as THREE.MeshStandardMaterial | undefined;
            if (tailMat) {
              const targetBrakeEmissive = actor.isBraking ? 2.35 : 0.52;
              tailMat.emissiveIntensity = THREE.MathUtils.damp(
                tailMat.emissiveIntensity,
                targetBrakeEmissive,
                14,
                stepDelta,
              );
            }

            const wheelPivots = group.userData.wheelPivots as THREE.Group[] | undefined;
            if (wheelPivots && actor.currentSpeed > 0) {
              const wheelR = (group.userData.wheelRadius as number | undefined) ?? 0.32;
              const spinAngle = (actor.currentSpeed * stepDelta) / wheelR;
              for (const pivot of wheelPivots) {
                pivot.rotation.z -= spinAngle;
              }
            }

            const scanningCaution = actor.isYielding || traffic.scale < 0.78;
            const bikeRiderRefs = group.userData.bikeRiderRefs as BikeRiderRefs | undefined;
            if (bikeRiderRefs) {
              if (actor.currentSpeed > 0.08) {
                bikeRiderRefs.pedalPhase += (actor.currentSpeed * stepDelta) / 0.19;
                poseBikeRiderPedaling(bikeRiderRefs, bikeRiderRefs.pedalPhase);
              }
              const speedRatio = clamp(actor.currentSpeed / 4.0, 0, 1);
              bikeRiderRefs.upperBody.rotation.x =
                Math.sin(bikeRiderRefs.pedalPhase) * 0.032 * speedRatio;
              const lookPhase =
                this.simElapsedSeconds * (scanningCaution ? 1.3 : 0.65) + (actor.walkSeed ?? 0);
              bikeRiderRefs.head.rotation.y =
                Math.sin(lookPhase) * (scanningCaution ? 0.34 : 0.08);
            }

            const motoRiderRefs = group.userData.motoRiderRefs as MotoRiderRefs | undefined;
            if (motoRiderRefs) {
              const lookPhase =
                this.simElapsedSeconds * (scanningCaution ? 1.1 : 0.55) + (actor.walkSeed ?? 0);
              motoRiderRefs.head.rotation.y =
                Math.sin(lookPhase) * (scanningCaution ? 0.28 : 0.06);
            }
          }
        }
        keepAnimating = true;
      }

      // 4b. Spawn and animate passengers exiting cars parked in parking lots, bus stops, and ambient sidewalk walkers
      if (delta > 0) {
        const passengerStepDelta = Math.min(delta, 0.08);
        if (this.updateParkedCarPassengers(passengerStepDelta)) {
          keepAnimating = true;
        }
        if (this.updateBusStopsAndAmbientPeds(passengerStepDelta)) {
          keepAnimating = true;
        }
        if (this.updateAllVehicleDoors(passengerStepDelta)) {
          keepAnimating = true;
        }
      }

      // 5. Advance weather atmospheric particles & storm lightning
      if (delta > 0) {
        const weatherDelta = Math.min(delta, 0.08);
        if (this.currentWeather === 'rainy') {
          this.updateRainSystem(weatherDelta, false);
          keepAnimating = true;
        } else if (this.currentWeather === 'stormy') {
          this.updateRainSystem(weatherDelta, true);
          this.updateFogWisps(weatherDelta * 1.85);
          this.updateStormLightning(weatherDelta);
          keepAnimating = true;
        } else if (this.currentWeather === 'foggy') {
          this.updateFogWisps(weatherDelta);
          keepAnimating = true;
        } else if (this.currentWeather === 'snowing') {
          this.updateSnowSystem(weatherDelta);
          keepAnimating = true;
        }
      }

      this.updateSunSkyPosition();
      this.applySimulationDistanceCulling();
      this.camera.layers.mask = (1 << 0) | (1 << 2);
      this.renderer.render(this.scene, this.camera);

      const done = () => {
        this.renderBusy = false;
        if (this.renderDirty || keepAnimating) {
          this.requestRender();
        }
      };

      if (this.isSoftwareGl) {
        this.afterDraw(done);
      } else {
        done();
      }
    });
  }

  private updateSimulationFog(): void {
    const fog = this.scene.fog as THREE.Fog | null;
    if (!fog || !fog.isFog) return;
    const simDist = clamp(
      this.controlsConfig.simulationDistance ?? 250,
      25,
      250,
    );
    const weatherFar = this.baseFogDensity > 0.0005 ? 2.0 / this.baseFogDensity : 600;
    const effectiveFar = Math.min(simDist, weatherFar);
    const nearRatio = this.baseFogDensity > 0.016 ? 0.18 : 0.6;
    const effectiveNear = Math.min(
      effectiveFar - 2,
      Math.max(2, effectiveFar * nearRatio),
    );
    fog.near = effectiveNear;
    fog.far = effectiveFar;
  }

  private applySimulationDistanceCulling(): void {
    this.updateSimulationFog();
    const simDist = clamp(
      this.controlsConfig.simulationDistance ?? 250,
      25,
      250,
    );
    const camX = this.camera.position.x;
    const camY = this.camera.position.y;
    const camZ = this.camera.position.z;
    const hysteresis = 2.0;

    // 1. Street targets (buildings, roads, paths, props, vehicles, placed pedestrians)
    for (const [id, group] of this.targetGroups.entries()) {
      const keepLoaded = id === this.draggingTargetId;
      const radius = (group.userData.simRadius as number | undefined) ?? 2.0;
      const wasCulled = Boolean(group.userData.simCulled);
      const threshold = simDist + radius + (wasCulled ? 0 : hysteresis);
      const dx = group.position.x - camX;
      const dy = group.position.y - camY;
      const dz = group.position.z - camZ;
      const simCulled = !keepLoaded && dx * dx + dy * dy + dz * dz > threshold * threshold;
      group.userData.simCulled = simCulled;

      if (simCulled || group.userData.simDesiredHidden) {
        group.visible = false;
      } else {
        const actor = this.animatedActors.get(id);
        group.visible =
          actor && actor.motion === 'walk' ? actor.buildingVisitPhase !== 'inside' : true;
      }
    }

    // 2. Lighting poles & dynamic lights
    const fog = this.scene.fog as THREE.Fog | null;
    const beamFogNear = fog && fog.isFog ? fog.near : 140;
    const beamFogFar = fog && fog.isFog ? fog.far : 250;
    for (const [id, entry] of this.lightEntries.entries()) {
      const keepLoaded = id === this.draggingFixtureId;
      const root = entry.poleRefs.root;
      const beamUniforms = entry.poleRefs.beamMaterial.uniforms;
      if (beamUniforms.uFogNear) beamUniforms.uFogNear.value = beamFogNear;
      if (beamUniforms.uFogFar) beamUniforms.uFogFar.value = beamFogFar;
      const wasCulled = Boolean(root.userData.simCulled);
      const threshold = simDist + 2.0 + (wasCulled ? 0 : hysteresis);
      const dx = root.position.x - camX;
      const dy = root.position.y - camY;
      const dz = root.position.z - camZ;
      const simCulled = !keepLoaded && dx * dx + dy * dy + dz * dz > threshold * threshold;
      root.userData.simCulled = simCulled;
      root.visible = !simCulled;
      const spotDesired = Boolean(
        entry.spotLight.userData.simDesiredVisible ?? entry.spotLight.intensity > 0.001,
      );
      const pointDesired = Boolean(
        entry.pointLight.userData.simDesiredVisible ?? entry.pointLight.intensity > 0.001,
      );
      entry.spotLight.visible = !simCulled && spotDesired;
      entry.pointLight.visible = !simCulled && pointDesired;
    }

    // 3. Spawned parking-lot and bus-alighting pedestrians
    for (let i = 0; i < this.spawnedLotPedestrians.length; i++) {
      const ped = this.spawnedLotPedestrians[i];
      const wasCulled = Boolean(ped.group.userData.simCulled);
      const threshold = simDist + 1.5 + (wasCulled ? 0 : hysteresis);
      const dx = ped.x - camX;
      const dy = ped.group.position.y - camY;
      const dz = ped.z - camZ;
      const simCulled = dx * dx + dy * dy + dz * dz > threshold * threshold;
      ped.group.userData.simCulled = simCulled;
      ped.group.visible = !simCulled && ped.phase !== 'inside-building';
    }

    // 4. Waiting & boarding riders at bus stops
    for (const riders of this.busStopWaitingRiders.values()) {
      for (let i = 0; i < riders.length; i++) {
        const rider = riders[i];
        const wasCulled = Boolean(rider.group.userData.simCulled);
        const threshold = simDist + 1.5 + (wasCulled ? 0 : hysteresis);
        const dx = rider.x - camX;
        const dy = rider.group.position.y - camY;
        const dz = rider.z - camZ;
        const simCulled = dx * dx + dy * dy + dz * dz > threshold * threshold;
        rider.group.userData.simCulled = simCulled;
        rider.group.visible = !simCulled;
      }
    }
  }

  private updateSunSkyPosition(): void {
    if (!this.sunGroup || !this.sunSkyActive) return;
    const sunDist = 460;
    this.sunGroup.position.set(
      this.camera.position.x + this.sunDir.x * sunDist,
      this.camera.position.y + this.sunDir.y * sunDist,
      this.camera.position.z + this.sunDir.z * sunDist,
    );
  }

  public dispose(): void {
    this.disposed = true;
    cancelAnimationFrame(this.frameId);
    clearTimeout(this.frameId);
    if (this.fpsTimerId) {
      clearTimeout(this.fpsTimerId);
      this.fpsTimerId = 0;
    }
    this.unbindEvents();
    this.renderer.domElement.removeEventListener(
      'webglcontextlost',
      this.handleWebGLContextLost,
    );
    this.renderer.domElement.removeEventListener(
      'webglcontextrestored',
      this.handleWebGLContextRestored,
    );
    this.controls.dispose();
    this.parkedCarTimers.clear();
    this.spawnedLotPedestrians = [];
    this.busStopWaitingRiders.clear();
    this.busStopRefillTimers.clear();

    disposeObject3DResources(this.scene);

    for (const entry of this.lightEntries.values()) {
      entry.spotLight.map = null;
      entry.goboTex?.dispose();
      entry.poleRefs.shieldTex.dispose();
    }
    disposeLuxOverlayState(this.luxOverlayState);

    this.asphaltTex.dispose();
    this.sidewalkTex.dispose();
    this.sidewalkMaskTex.dispose();
    this.contactShadowTex.dispose();
    this.sunCoreTex?.dispose();
    this.sunCoronaTex?.dispose();
    this.curbMat.dispose();
    this.sidewalkMat.dispose();
    this.sidewalkPickerMat.dispose();
    this.selectedSidewalkMat.dispose();
    this.gasStationRoadMat.dispose();
    this.fogMistTex?.dispose();
    this.rainOffsets = null;
    this.rainSpeeds = null;
    this.rainRippleData = [];
    this.fogWispData = [];
    disposeCachedRoadTextures();
    this.renderer.dispose();
    if (this.renderer.domElement.parentNode === this.container) {
      this.container.removeChild(this.renderer.domElement);
    }
  }

  private updateRainSystem(dt: number, isStorm = false): void {
    const focusX = this.controls.target.x;
    const focusZ = this.controls.target.z;
    const speedScale = isStorm ? 1.45 : 1.0;
    const slantX = isStorm ? 0.24 : 0.09;
    const slantZ = isStorm ? 0.09 : 0.045;

    if (this.rainLines && this.rainOffsets && this.rainSpeeds) {
      const posAttr = this.rainLines.geometry.getAttribute(
        'position',
      ) as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const count = this.rainSpeeds.length;
      for (let i = 0; i < count; i++) {
        let rx = this.rainOffsets[i * 3] + dt * (isStorm ? 4.2 : 0.8);
        let ry = this.rainOffsets[i * 3 + 1] - this.rainSpeeds[i] * speedScale * dt;
        let rz = this.rainOffsets[i * 3 + 2] + dt * (isStorm ? 1.5 : 0.35);
        if (ry < 0) {
          ry += 26;
          rx = (Math.random() - 0.5) * 56;
          rz = (Math.random() - 0.5) * 56;
        }
        if (rx > 28) rx -= 56;
        if (rz > 28) rz -= 56;
        this.rainOffsets[i * 3] = rx;
        this.rainOffsets[i * 3 + 1] = ry;
        this.rainOffsets[i * 3 + 2] = rz;

        const wx = focusX + rx;
        const wz = focusZ + rz;
        const streakLen = (isStorm ? 1.15 : 0.85) + (this.rainSpeeds[i] - 19) * 0.04;
        const vIdx = i * 6;
        arr[vIdx] = wx;
        arr[vIdx + 1] = ry;
        arr[vIdx + 2] = wz;
        arr[vIdx + 3] = wx + streakLen * slantX;
        arr[vIdx + 4] = Math.max(0.02, ry - streakLen);
        arr[vIdx + 5] = wz + streakLen * slantZ;
      }
      posAttr.needsUpdate = true;
    }

    if (this.rainRipples && this.rainRippleData.length > 0) {
      const dummyPos = _vec3A;
      const dummyQuat = _quatA;
      const dummyScale = _vec3B;
      const rippleDt = dt * (isStorm ? 1.45 : 1.0);
      for (let i = 0; i < this.rainRippleData.length; i++) {
        const rip = this.rainRippleData[i];
        rip.age += rippleDt;
        if (rip.age >= rip.duration) {
          rip.age = 0;
          rip.duration = (isStorm ? 0.3 : 0.4) + Math.random() * 0.24;
          rip.x = focusX + (Math.random() - 0.5) * 44;
          rip.z = focusZ + (Math.random() - 0.5) * 44;
          rip.y = this.getGroundPlacementHeight(rip.x, rip.z, 'pedestrian') + 0.024;
        }
        const t = rip.age / rip.duration;
        const s = t < 0.85 ? 0.25 + t * 1.55 : Math.max(0.001, (1 - t) * 10);
        dummyPos.set(rip.x, rip.y, rip.z);
        dummyScale.set(s, 1, s);
        _mat4.compose(dummyPos, dummyQuat, dummyScale);
        this.rainRipples.setMatrixAt(i, _mat4);
      }
      this.rainRipples.instanceMatrix.needsUpdate = true;
    }
  }

  private updateFogWisps(dt: number): void {
    const tNow = this.simElapsedSeconds;
    const isStormy = this.currentWeather === 'stormy';
    for (const w of this.fogWispData) {
      w.sprite.position.x += w.vx * dt;
      w.sprite.position.z += w.vz * dt;
      if (w.sprite.position.x > 86) w.sprite.position.x = -86;
      if (w.sprite.position.x < -86) w.sprite.position.x = 86;
      if (w.sprite.position.z > 58) w.sprite.position.z = -58;
      if (w.sprite.position.z < -58) w.sprite.position.z = 58;
      const mat = w.sprite.material as THREE.SpriteMaterial;
      mat.opacity =
        w.baseOpacity *
        (isStormy ? 0.55 : 1.0) *
        (0.82 + 0.18 * Math.sin(tNow * 0.45 + w.phase));
    }
  }

  private updateSnowSystem(dt: number): void {
    if (!this.snowPoints || !this.snowOffsets || !this.snowSpeeds || !this.snowSwaySeeds) {
      return;
    }
    const focusX = this.controls.target.x;
    const focusZ = this.controls.target.z;
    const posAttr = this.snowPoints.geometry.getAttribute(
      'position',
    ) as THREE.BufferAttribute;
    const arr = posAttr.array as Float32Array;
    const count = this.snowSpeeds.length;
    const tNow = this.simElapsedSeconds;

    for (let i = 0; i < count; i++) {
      let sx = this.snowOffsets[i * 3];
      let sy = this.snowOffsets[i * 3 + 1] - this.snowSpeeds[i] * dt;
      let sz = this.snowOffsets[i * 3 + 2];
      const seed = this.snowSwaySeeds[i];

      sx += (0.55 + Math.sin(tNow * 0.9 + seed) * 0.65) * dt;
      sz += Math.cos(tNow * 0.75 + seed * 1.3) * 0.45 * dt;

      if (sy < 0.05) {
        sy += 24;
        sx = (Math.random() - 0.5) * 58;
        sz = (Math.random() - 0.5) * 58;
      }
      if (sx > 29) sx -= 58;
      if (sx < -29) sx += 58;
      if (sz > 29) sz -= 58;
      if (sz < -29) sz += 58;

      this.snowOffsets[i * 3] = sx;
      this.snowOffsets[i * 3 + 1] = sy;
      this.snowOffsets[i * 3 + 2] = sz;

      arr[i * 3] = focusX + sx;
      arr[i * 3 + 1] = sy;
      arr[i * 3 + 2] = focusZ + sz;
    }
    posAttr.needsUpdate = true;
  }

  private updateStormLightning(dt: number): void {
    this.stormFlashTimer -= dt;
    if (this.stormFlashTimer <= 0) {
      this.stormFlashIntensity = 1.0;
      this.stormFlashTimer = 4.2 + Math.random() * 5.2;
      if (this.stormLightningLight) {
        const angle = Math.random() * Math.PI * 2;
        this.stormLightningLight.position.set(
          Math.cos(angle) * 38,
          44,
          Math.sin(angle) * 38,
        );
      }
    }

    if (this.stormFlashIntensity > 0) {
      this.stormFlashIntensity = Math.max(0, this.stormFlashIntensity - dt * 2.8);
      // Double-flicker envelope on decay
      const flicker =
        this.stormFlashIntensity > 0.45 && this.stormFlashIntensity < 0.68
          ? this.stormFlashIntensity * 0.45
          : this.stormFlashIntensity;
      if (this.stormLightningLight) {
        this.stormLightningLight.intensity = flicker * 3.4;
      }
      const flashTint = _colorA.setHex(0xcbe0ff);
      (this.scene.background as THREE.Color)
        .copy(this.baseSkyColor)
        .lerp(flashTint, flicker * 0.45);
      const fog = this.scene.fog as THREE.Fog;
      fog.color.copy(this.baseFogColor).lerp(flashTint, flicker * 0.4);
      this.renderer.toneMappingExposure = this.baseExposure + flicker * 0.25;
    } else {
      if (this.stormLightningLight && this.stormLightningLight.intensity !== 0) {
        this.stormLightningLight.intensity = 0;
        (this.scene.background as THREE.Color).copy(this.baseSkyColor);
        (this.scene.fog as THREE.Fog).color.copy(this.baseFogColor);
        this.renderer.toneMappingExposure = this.baseExposure;
      }
    }
  }
}
