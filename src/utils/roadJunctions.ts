import {
  getAdaptiveTurnMetrics,
  getJunctionGeometryMetrics,
  MAX_TURN_ANGLE,
  MIN_TURN_ANGLE,
  StreetTarget,
  TargetKind,
} from '../types/lighting';

export const JUNCTION_HALF = 4.5;
export const TURN_90_TRIM = 6.0;
export const CROSSWALK_HALF = 3.0;
const MIN_ROAD_SPAN = 0.5;
const MIN_TURN_ARM = 2.0; // allow shorter road segments to form a clean corner when ends meet
const END_OVERHANG_EPS = 2.0; // treat a road as ending at the meeting point if overhang <= 2m
const PERP_DOT_LIMIT = 0.26; // ~15 deg tolerance around 90 deg (paths)
const JUNCTION_DOT_LIMIT = 0.71; // ~45 deg tolerance around 90 deg (junctions)
const TURN_DOT_LIMIT = 0.97; // ~14 deg from straight (allows adaptive bends from 15° to 135°)
const END_TOUCH_EPS = 4.75; // allows snapping right to a perpendicular road's curb (4.5m)

const PATH_HALF_WIDTH: Partial<Record<TargetKind, number>> = {
  'path-sidewalk': 1.5,
  'path-raised-sidewalk': 1.25,
  'path-bike': 1.2,
  'path-gravel': 1.1,
};

const PATH_LABELS: Partial<Record<TargetKind, string>> = {
  'path-sidewalk': 'Concrete Path Junction',
  'path-raised-sidewalk': 'Sidewalk Junction',
  'path-bike': 'Bike Lane Junction',
  'path-gravel': 'Park Trail Junction',
};

function round2(n: number): number {
  const r = Math.round(n * 100) / 100;
  return r === 0 ? 0 : r;
}

function normalizeAngle(rad: number): number {
  let a = rad % (Math.PI * 2);
  if (a > Math.PI) a -= Math.PI * 2;
  if (a <= -Math.PI) a += Math.PI * 2;
  const r = Math.round(a * 10000) / 10000;
  return r === 0 ? 0 : r;
}

function getRoadAxes(rotationY: number): {
  tx: number;
  tz: number;
  nx: number;
  nz: number;
} {
  const c = Math.cos(rotationY);
  const s = Math.sin(rotationY);
  return { tx: c, tz: -s, nx: s, nz: c };
}

/**
 * Returns the junctionAngle (in degrees, 45..135) describing how branchDir meets
 * a through road whose local +X/+Z axes are (tX,tZ)/(nX,nZ). Returns undefined
 * when within 1 deg of 90 deg (default right-angle junction).
 */
function computeJunctionAngleDeg(
  tX: number,
  tZ: number,
  nX: number,
  nZ: number,
  branchX: number,
  branchZ: number,
): number | undefined {
  const sSign = branchX * nX + branchZ * nZ >= 0 ? 1 : -1;
  const bx = branchX * sSign;
  const bz = branchZ * sSign;
  const cosTheta = bx * tX + bz * tZ;
  const sinTheta = Math.max(0, bx * nX + bz * nZ);
  const rawDeg = Math.round((Math.atan2(sinTheta, cosTheta) * 180) / Math.PI);
  const clamped = Math.max(45, Math.min(135, rawDeg));
  return Math.abs(clamped - 90) <= 1 ? undefined : clamped;
}

function getSegmentHalfLen(t: StreetTarget): number {
  if (t.junctionType) {
    return PATH_HALF_WIDTH[t.kind] ?? 1.5;
  }
  return (t.length && t.length > 0 ? t.length : 8.0) * 0.5;
}

function isStandardStraightRoad(t: StreetTarget): boolean {
  return t.kind === 'road-2lane' && (t.lanesPerDirection ?? 1) === 1;
}

export function isLinearPathKind(kind: TargetKind): boolean {
  return PATH_HALF_WIDTH[kind] !== undefined;
}

function isStraightLinearPath(t: StreetTarget): boolean {
  return isLinearPathKind(t.kind) && !t.junctionType;
}

function subtractIntervals(
  start: number,
  end: number,
  cuts: Array<{ lo: number; hi: number }>,
): Array<[number, number]> {
  if (cuts.length === 0) return [[start, end]];
  const sorted = [...cuts].sort((a, b) => a.lo - b.lo);
  const merged: Array<{ lo: number; hi: number }> = [];
  for (const c of sorted) {
    const prev = merged[merged.length - 1];
    if (prev && c.lo <= prev.hi + 0.01) {
      prev.hi = Math.max(prev.hi, c.hi);
    } else {
      merged.push({ lo: c.lo, hi: c.hi });
    }
  }
  const spans: Array<[number, number]> = [];
  let cursor = start;
  for (const m of merged) {
    if (m.lo > cursor + MIN_ROAD_SPAN) {
      spans.push([cursor, Math.min(m.lo, end)]);
    }
    cursor = Math.max(cursor, m.hi);
  }
  if (end > cursor + MIN_ROAD_SPAN) {
    spans.push([cursor, end]);
  }
  return spans;
}

function makeTrimmedSegment(
  base: StreetTarget,
  id: string,
  cx: number,
  cz: number,
  uLo: number,
  uHi: number,
  tx: number,
  tz: number,
): StreetTarget | null {
  const len = round2(uHi - uLo);
  if (len < MIN_ROAD_SPAN) return null;
  const mid = (uLo + uHi) * 0.5;
  return {
    ...base,
    id,
    position: {
      x: round2(cx + mid * tx),
      z: round2(cz + mid * tz),
    },
    length: len,
    junctionType: undefined,
  };
}

function makeCornerRotation(
  dirAx: number,
  dirAz: number,
  dirBx: number,
  dirBz: number,
): number {
  // Adaptive road-turn-90 and corner path junctions have open local Port A (-trim, 0)
  // and Port B with +Z component, so cross(PortA, PortB) < 0 for every bend in (0°, 180°).
  const cross = dirAx * dirBz - dirAz * dirBx;
  const negX = cross < 0 ? { x: dirAx, z: dirAz } : { x: dirBx, z: dirBz };
  return normalizeAngle(Math.atan2(negX.z, -negX.x));
}

export interface AutoJoinResult {
  targets: StreetTarget[];
  primaryId: string;
  formedJunction: boolean;
}

/**
 * Automatically splits/trims intersecting or touching standard 2-lane roads, paths,
 * and sidewalks to insert matching junctions:
 * - Road x Road: 4-way intersection, T-junction, or 90-degree turn (plus T -> 4-way upgrade)
 * - Path x Path: square cross/tee/corner junction pad (plus tee -> cross upgrade)
 * - Path x Road: trims path flush to road edge and places a road crosswalk if space allows
 */
export function autoJoinRoads(
  existing: StreetTarget[],
  newSeg: StreetTarget,
  makeId: (suffix: string) => string,
): AutoJoinResult {
  const newIsRoad = isStandardStraightRoad(newSeg);
  const newIsPath = isStraightLinearPath(newSeg);
  if (!newIsRoad && !newIsPath) {
    return {
      targets: [...existing, newSeg],
      primaryId: newSeg.id,
      formedJunction: false,
    };
  }

  const cN = newSeg.position;
  const { tx: tNx, tz: tNz, nx: nNx, nz: nNz } = getRoadAxes(newSeg.rotationY);
  const halfLN = getSegmentHalfLen(newSeg);
  const newPathHalfW = PATH_HALF_WIDTH[newSeg.kind] ?? 1.5;

  const newCuts: Array<{ lo: number; hi: number }> = [];
  const upgradedTargets = new Map<string, StreetTarget>();
  const addedJunctions: StreetTarget[] = [];
  const replacedExisting = new Map<string, StreetTarget[]>();
  const existingCuts = new Map<string, Array<{ lo: number; hi: number }>>();
  let primaryId = newSeg.id;
  let formedJunction = false;

  const isCoveredByJunction = (px: number, pz: number, radius: number): boolean => {
    for (const uj of upgradedTargets.values()) {
      if (Math.hypot(uj.position.x - px, uj.position.z - pz) < radius) return true;
    }
    for (const aj of addedJunctions) {
      if (Math.hypot(aj.position.x - px, aj.position.z - pz) < radius) return true;
    }
    return false;
  };

  let jIdx = 0;

  if (newIsRoad) {
    // 0) Trim any new road touching or crossing an existing junction so its ports snap flush
    for (const j of existing) {
      if (j.kind !== 'road-intersection') continue;
      const m = getJunctionGeometryMetrics(j.junctionAngle, JUNCTION_HALF);
      const cosJ = Math.cos(j.rotationY);
      const sinJ = Math.sin(j.rotationY);
      const axes: Array<[number, number]> = [
        [cosJ, -sinJ],
        [cosJ * m.ux + sinJ * m.uz, -sinJ * m.ux + cosJ * m.uz],
      ];
      const dx = j.position.x - cN.x;
      const dz = j.position.z - cN.z;
      const u = dx * tNx + dz * tNz;
      const perp = Math.abs(dx * nNx + dz * nNz);
      if (perp > 2.2 || Math.abs(u) > halfLN + m.armDist + 0.65) continue;
      const aligned = axes.some(([ax, az]) => Math.abs(tNx * ax + tNz * az) >= 0.94);
      if (!aligned) continue;
      newCuts.push({ lo: u - m.armDist, hi: u + m.armDist });
      primaryId = j.id;
      formedJunction = true;
    }

    // 2) Road x Road junctions
    for (const e of existing) {
      if (!isStandardStraightRoad(e)) continue;
      const { tx: tEx, tz: tEz, nx: nEx, nz: nEz } = getRoadAxes(e.rotationY);
      const dot = tNx * tEx + tNz * tEz;
      if (Math.abs(dot) > TURN_DOT_LIMIT) continue;

      const cross = tNx * tEz - tNz * tEx;
      if (Math.abs(cross) < 1e-4) continue;

      const dx = e.position.x - cN.x;
      const dz = e.position.z - cN.z;
      const u = (dx * tEz - dz * tEx) / cross;
      const v = (dx * tNz - dz * tNx) / cross;
      const halfLE = getSegmentHalfLen(e);

      const estAngleDeg = computeJunctionAngleDeg(tEx, tEz, nEx, nEz, tNx, tNz);
      const estMetrics = getJunctionGeometryMetrics(estAngleDeg, JUNCTION_HALF);
      const touchEps = Math.max(END_TOUCH_EPS, estMetrics.armDist + 0.35);

      const extNPos = halfLN - u;
      const extNNeg = halfLN + u;
      const extEPos = halfLE - v;
      const extENeg = halfLE + v;

      const px = round2(cN.x + u * tNx);
      const pz = round2(cN.z + u * tNz);

      // End-to-end adaptive road turn detection (exact bend angle from 15° to 135°)
      const nearEndTouch =
        Math.abs(u) <= halfLN + END_TOUCH_EPS && Math.abs(v) <= halfLE + END_TOUCH_EPS;
      const minExtN = Math.min(extNPos, extNNeg);
      const maxExtN = Math.max(extNPos, extNNeg);
      const minExtE = Math.min(extEPos, extENeg);
      const maxExtE = Math.max(extEPos, extENeg);
      const isEndMeetingN = minExtN <= END_OVERHANG_EPS && maxExtN >= MIN_TURN_ARM;
      const isEndMeetingE = minExtE <= END_OVERHANG_EPS && maxExtE >= MIN_TURN_ARM;

      if (nearEndTouch && isEndMeetingN && isEndMeetingE && !isCoveredByJunction(px, pz, 5.5)) {
        const dirNx = extNPos >= extNNeg ? tNx : -tNx;
        const dirNz = extNPos >= extNNeg ? tNz : -tNz;
        const dirEx = extEPos >= extENeg ? tEx : -tEx;
        const dirEz = extEPos >= extENeg ? tEz : -tEz;
        const outDot = Math.max(-1, Math.min(1, dirNx * dirEx + dirNz * dirEz));
        const interiorDeg = (Math.acos(outDot) * 180) / Math.PI;
        const rawBendDeg = Math.round(180 - interiorDeg);

        if (rawBendDeg >= MIN_TURN_ANGLE && rawBendDeg <= MAX_TURN_ANGLE) {
          const bendDeg = Math.abs(rawBendDeg - 90) <= 1 ? 90 : rawBendDeg;
          const tm = getAdaptiveTurnMetrics(bendDeg);
          const trim = round2(tm.trimDist);
          const jId = makeId(`c${jIdx++}`);
          addedJunctions.push({
            id: jId,
            kind: 'road-turn-90',
            label: `${bendDeg}° Turn`,
            position: { x: px, z: pz },
            rotationY: makeCornerRotation(dirNx, dirNz, dirEx, dirEz),
            ...(bendDeg !== 90 ? { junctionAngle: bendDeg } : {}),
          });
          newCuts.push({ lo: u - trim, hi: u + trim });
          const cuts = existingCuts.get(e.id) ?? [];
          cuts.push({ lo: v - trim, hi: v + trim });
          existingCuts.set(e.id, cuts);
          primaryId = jId;
          formedJunction = true;
          continue;
        }
      }

      if (Math.abs(dot) > JUNCTION_DOT_LIMIT) continue;

      if (
        Math.abs(u) > halfLN + touchEps ||
        Math.abs(v) > halfLE + touchEps
      ) {
        continue;
      }

      if (isCoveredByJunction(px, pz, Math.max(5.5, estMetrics.armDist + 1.0))) continue;

      const armTrim = estMetrics.armDist;
      const hasNPos = extNPos > armTrim + 0.35;
      const hasNNeg = extNNeg > armTrim + 0.35;
      const hasEPos = extEPos > armTrim + 0.35;
      const hasENeg = extENeg > armTrim + 0.35;

      const nCount = (hasNPos ? 1 : 0) + (hasNNeg ? 1 : 0);
      const eCount = (hasEPos ? 1 : 0) + (hasENeg ? 1 : 0);
      const totalArms = nCount + eCount;
      if (totalArms < 2) continue;

      if (totalArms === 4) {
        const jId = makeId(`j${jIdx++}`);
        addedJunctions.push({
          id: jId,
          kind: 'road-intersection',
          label: 'Junction',
          position: { x: px, z: pz },
          rotationY: normalizeAngle(e.rotationY),
          ...(estAngleDeg !== undefined ? { junctionAngle: estAngleDeg } : {}),
        });
        newCuts.push({ lo: u - armTrim, hi: u + armTrim });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - armTrim, hi: v + armTrim });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      } else if (totalArms === 3) {
        const jId = makeId(`t${jIdx++}`);
        let jRot: number;
        let tAngleDeg: number | undefined;
        if (eCount === 2) {
          const stemDirX = hasNPos ? tNx : -tNx;
          const stemDirZ = hasNPos ? tNz : -tNz;
          const sideDot = stemDirX * nEx + stemDirZ * nEz;
          jRot = normalizeAngle(sideDot >= 0 ? e.rotationY : e.rotationY + Math.PI);
          const ja = getRoadAxes(jRot);
          tAngleDeg = computeJunctionAngleDeg(ja.tx, ja.tz, ja.nx, ja.nz, stemDirX, stemDirZ);
        } else {
          const stemDirX = hasEPos ? tEx : -tEx;
          const stemDirZ = hasEPos ? tEz : -tEz;
          const sideDot = stemDirX * nNx + stemDirZ * nNz;
          jRot = normalizeAngle(sideDot >= 0 ? newSeg.rotationY : newSeg.rotationY + Math.PI);
          const ja = getRoadAxes(jRot);
          tAngleDeg = computeJunctionAngleDeg(ja.tx, ja.tz, ja.nx, ja.nz, stemDirX, stemDirZ);
        }
        const tTrim = getJunctionGeometryMetrics(tAngleDeg, JUNCTION_HALF).armDist;
        addedJunctions.push({
          id: jId,
          kind: 'road-intersection',
          label: 'Junction',
          position: { x: px, z: pz },
          rotationY: jRot,
          ...(tAngleDeg !== undefined ? { junctionAngle: tAngleDeg } : {}),
        });
        newCuts.push({ lo: u - tTrim, hi: u + tTrim });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - tTrim, hi: v + tTrim });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      } else if (totalArms === 2 && nCount === 1 && eCount === 1) {
        if (Math.abs(dot) > PERP_DOT_LIMIT) continue;
        const extN = hasNPos ? extNPos : extNNeg;
        const extE = hasEPos ? extEPos : extENeg;
        if (extN < MIN_TURN_ARM || extE < MIN_TURN_ARM) {
          continue;
        }
        const dirNx = hasNPos ? tNx : -tNx;
        const dirNz = hasNPos ? tNz : -tNz;
        const dirEx = hasEPos ? tEx : -tEx;
        const dirEz = hasEPos ? tEz : -tEz;
        const jId = makeId(`c${jIdx++}`);
        addedJunctions.push({
          id: jId,
          kind: 'road-turn-90',
          label: '90° Turn',
          position: { x: px, z: pz },
          rotationY: makeCornerRotation(dirNx, dirNz, dirEx, dirEz),
        });
        newCuts.push({ lo: u - TURN_90_TRIM, hi: u + TURN_90_TRIM });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - TURN_90_TRIM, hi: v + TURN_90_TRIM });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      }
    }
  } else if (newIsPath) {
    // 1) Upgrade any existing path T-junction hit on its closed back side
    for (const t of existing) {
      if (!isLinearPathKind(t.kind) || t.junctionType !== 'tee') continue;
      const halfW = PATH_HALF_WIDTH[t.kind] ?? 1.5;
      const { nx: jNx, nz: jNz } = getRoadAxes(t.rotationY);
      const closedX = -jNx;
      const closedZ = -jNz;
      const stemDot = tNx * closedX + tNz * closedZ;
      if (Math.abs(stemDot) < 0.9) continue;

      const dx = t.position.x - cN.x;
      const dz = t.position.z - cN.z;
      const perp = Math.abs(dx * nNx + dz * nNz);
      const u = dx * tNx + dz * tNz;
      if (perp > 0.9 || Math.abs(u) > halfLN + halfW + 0.3) continue;

      const s = stemDot > 0 ? 1 : -1;
      const closedReach = Math.max((-halfLN - u) * s, (halfLN - u) * s);
      if (closedReach < halfW + 0.25) continue;

      upgradedTargets.set(t.id, {
        ...t,
        junctionType: 'cross',
      });
      newCuts.push({ lo: u - halfW, hi: u + halfW });
      primaryId = t.id;
      formedJunction = true;
    }

    // 2) Path/Sidewalk x Path/Sidewalk junctions
    for (const e of existing) {
      if (!isStraightLinearPath(e)) continue;
      const { tx: tEx, tz: tEz, nx: nEx, nz: nEz } = getRoadAxes(e.rotationY);
      const dot = tNx * tEx + tNz * tEz;
      if (Math.abs(dot) > PERP_DOT_LIMIT) continue;

      const cross = tNx * tEz - tNz * tEx;
      if (Math.abs(cross) < 1e-4) continue;

      const dx = e.position.x - cN.x;
      const dz = e.position.z - cN.z;
      const u = (dx * tEz - dz * tEx) / cross;
      const v = (dx * tNz - dz * tNx) / cross;
      const halfLE = getSegmentHalfLen(e);
      const ePathHalfW = PATH_HALF_WIDTH[e.kind] ?? 1.5;
      const jKind = ePathHalfW >= newPathHalfW ? e.kind : newSeg.kind;
      const jHalfW = Math.max(ePathHalfW, newPathHalfW);
      const touchEps = jHalfW + 0.3;

      if (Math.abs(u) > halfLN + touchEps || Math.abs(v) > halfLE + touchEps) {
        continue;
      }

      const px = round2(cN.x + u * tNx);
      const pz = round2(cN.z + u * tNz);
      if (isCoveredByJunction(px, pz, jHalfW + 0.75)) continue;

      const extNPos = halfLN - u;
      const extNNeg = halfLN + u;
      const extEPos = halfLE - v;
      const extENeg = halfLE + v;

      const hasNPos = extNPos > jHalfW + 0.25;
      const hasNNeg = extNNeg > jHalfW + 0.25;
      const hasEPos = extEPos > jHalfW + 0.25;
      const hasENeg = extENeg > jHalfW + 0.25;

      const nCount = (hasNPos ? 1 : 0) + (hasNNeg ? 1 : 0);
      const eCount = (hasEPos ? 1 : 0) + (hasENeg ? 1 : 0);
      const totalArms = nCount + eCount;
      if (totalArms < 2) continue;

      if (totalArms === 4) {
        const jId = makeId(`pj${jIdx++}`);
        addedJunctions.push({
          id: jId,
          kind: jKind,
          label: PATH_LABELS[jKind] ?? 'Path Junction',
          position: { x: px, z: pz },
          rotationY: normalizeAngle(e.rotationY),
          length: round2(jHalfW * 2),
          junctionType: 'cross',
        });
        newCuts.push({ lo: u - jHalfW, hi: u + jHalfW });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - jHalfW, hi: v + jHalfW });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      } else if (totalArms === 3) {
        const jId = makeId(`pt${jIdx++}`);
        let jRot: number;
        if (eCount === 2) {
          const stemDirX = hasNPos ? tNx : -tNx;
          const stemDirZ = hasNPos ? tNz : -tNz;
          const sideDot = stemDirX * nEx + stemDirZ * nEz;
          jRot = normalizeAngle(sideDot >= 0 ? e.rotationY : e.rotationY + Math.PI);
        } else {
          const stemDirX = hasEPos ? tEx : -tEx;
          const stemDirZ = hasEPos ? tEz : -tEz;
          const sideDot = stemDirX * nNx + stemDirZ * nNz;
          jRot = normalizeAngle(sideDot >= 0 ? newSeg.rotationY : newSeg.rotationY + Math.PI);
        }
        addedJunctions.push({
          id: jId,
          kind: jKind,
          label: PATH_LABELS[jKind] ?? 'Path Junction',
          position: { x: px, z: pz },
          rotationY: jRot,
          length: round2(jHalfW * 2),
          junctionType: 'tee',
        });
        newCuts.push({ lo: u - jHalfW, hi: u + jHalfW });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - jHalfW, hi: v + jHalfW });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      } else if (totalArms === 2 && nCount === 1 && eCount === 1) {
        const dirNx = hasNPos ? tNx : -tNx;
        const dirNz = hasNPos ? tNz : -tNz;
        const dirEx = hasEPos ? tEx : -tEx;
        const dirEz = hasEPos ? tEz : -tEz;
        const jId = makeId(`pc${jIdx++}`);
        addedJunctions.push({
          id: jId,
          kind: jKind,
          label: PATH_LABELS[jKind] ?? 'Path Junction',
          position: { x: px, z: pz },
          rotationY: makeCornerRotation(dirNx, dirNz, dirEx, dirEz),
          length: round2(jHalfW * 2),
          junctionType: 'corner',
        });
        newCuts.push({ lo: u - jHalfW, hi: u + jHalfW });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - jHalfW, hi: v + jHalfW });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      }
    }

    // 3) Path/Sidewalk crossing a standard 2-lane road -> trim path flush & place crosswalk
    for (const e of existing) {
      if (!isStandardStraightRoad(e)) continue;
      const { tx: tEx, tz: tEz } = getRoadAxes(e.rotationY);
      const dot = tNx * tEx + tNz * tEz;
      if (Math.abs(dot) > PERP_DOT_LIMIT) continue;

      const cross = tNx * tEz - tNz * tEx;
      if (Math.abs(cross) < 1e-4) continue;

      const dx = e.position.x - cN.x;
      const dz = e.position.z - cN.z;
      const u = (dx * tEz - dz * tEx) / cross;
      const v = (dx * tNz - dz * tNx) / cross;
      const halfLE = getSegmentHalfLen(e);

      if (
        Math.abs(u) > halfLN + END_TOUCH_EPS ||
        Math.abs(v) > halfLE + 0.35
      ) {
        continue;
      }

      const px = round2(cN.x + u * tNx);
      const pz = round2(cN.z + u * tNz);
      const hasNearbyCrosswalk = existing.some(
        (t) =>
          (t.kind === 'road-crosswalk' || t.kind === 'road-intersection') &&
          Math.hypot(t.position.x - px, t.position.z - pz) < 4.2,
      );
      if (hasNearbyCrosswalk || isCoveredByJunction(px, pz, 4.2)) continue;

      // Only place a crosswalk if the road has room on both sides or meets the path cleanly
      const canInsertCrosswalk =
        halfLE - v >= CROSSWALK_HALF + 0.25 && halfLE + v >= CROSSWALK_HALF + 0.25;
      newCuts.push({ lo: u - JUNCTION_HALF, hi: u + JUNCTION_HALF });
      if (canInsertCrosswalk) {
        const cwId = makeId(`cw${jIdx++}`);
        addedJunctions.push({
          id: cwId,
          kind: 'road-crosswalk',
          label: 'Crosswalk',
          position: { x: px, z: pz },
          rotationY: normalizeAngle(e.rotationY),
        });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - CROSSWALK_HALF, hi: v + CROSSWALK_HALF });
        existingCuts.set(e.id, cuts);
        primaryId = cwId;
      }
      formedJunction = true;
    }
  }

  if (!formedJunction) {
    return {
      targets: [...existing, newSeg],
      primaryId: newSeg.id,
      formedJunction: false,
    };
  }

  // Trim any existing segments that got cut by junctions
  for (const e of existing) {
    const cuts = existingCuts.get(e.id);
    if (!cuts || cuts.length === 0) continue;
    const { tx: tEx, tz: tEz } = getRoadAxes(e.rotationY);
    const halfLE = getSegmentHalfLen(e);
    const spans = subtractIntervals(-halfLE, halfLE, cuts);
    let longestIdx = 0;
    for (let i = 1; i < spans.length; i++) {
      if (spans[i][1] - spans[i][0] > spans[longestIdx][1] - spans[longestIdx][0]) {
        longestIdx = i;
      }
    }
    const pieces: StreetTarget[] = [];
    spans.forEach(([lo, hi], idx) => {
      const pieceId = idx === longestIdx ? e.id : makeId(`${e.id}-s${idx}`);
      const p = makeTrimmedSegment(e, pieceId, e.position.x, e.position.z, lo, hi, tEx, tEz);
      if (p) pieces.push(p);
    });
    replacedExisting.set(e.id, pieces);
  }

  // Build final target list
  const out: StreetTarget[] = [];
  for (const t of existing) {
    const upgraded = upgradedTargets.get(t.id);
    if (upgraded) {
      out.push(upgraded);
      continue;
    }
    const replaced = replacedExisting.get(t.id);
    if (replaced) {
      out.push(...replaced);
      continue;
    }
    out.push(t);
  }

  out.push(...addedJunctions);

  const newSpans = subtractIntervals(-halfLN, halfLN, newCuts);
  newSpans.forEach(([lo, hi], idx) => {
    const pieceId = idx === 0 ? newSeg.id : makeId(`n${idx}`);
    const p = makeTrimmedSegment(newSeg, pieceId, cN.x, cN.z, lo, hi, tNx, tNz);
    if (p) out.push(p);
  });

  return {
    targets: out,
    primaryId,
    formedJunction: true,
  };
}

/**
 * Trims/splits existing standard 2-lane roads flush to a newly placed junction
 * so every touching or overlapping road cleanly connects to its ports and spawns crosswalks.
 */
export function autoJoinIntersection(
  existing: StreetTarget[],
  newInter: StreetTarget,
  makeId: (suffix: string) => string,
): AutoJoinResult {
  if (newInter.kind !== 'road-intersection') {
    return {
      targets: [...existing, newInter],
      primaryId: newInter.id,
      formedJunction: false,
    };
  }

  const m = getJunctionGeometryMetrics(newInter.junctionAngle, JUNCTION_HALF);
  const cosJ = Math.cos(newInter.rotationY);
  const sinJ = Math.sin(newInter.rotationY);
  const axes: Array<[number, number]> = [
    [cosJ, -sinJ],
    [cosJ * m.ux + sinJ * m.uz, -sinJ * m.ux + cosJ * m.uz],
  ];

  const replacedExisting = new Map<string, StreetTarget[]>();
  let formedJunction = false;

  for (const e of existing) {
    if (!isStandardStraightRoad(e)) continue;
    const { tx: tEx, tz: tEz, nx: nEx, nz: nEz } = getRoadAxes(e.rotationY);
    const aligned = axes.some(([ax, az]) => Math.abs(tEx * ax + tEz * az) >= 0.94);
    if (!aligned) continue;

    const dx = newInter.position.x - e.position.x;
    const dz = newInter.position.z - e.position.z;
    const v = dx * tEx + dz * tEz;
    const perp = Math.abs(dx * nEx + dz * nEz);
    const halfLE = getSegmentHalfLen(e);
    if (perp > 2.2 || Math.abs(v) > halfLE + m.armDist + 0.65) continue;

    const spans = subtractIntervals(-halfLE, halfLE, [{ lo: v - m.armDist, hi: v + m.armDist }]);
    let longestIdx = 0;
    for (let i = 1; i < spans.length; i++) {
      if (spans[i][1] - spans[i][0] > spans[longestIdx][1] - spans[longestIdx][0]) {
        longestIdx = i;
      }
    }
    const pieces: StreetTarget[] = [];
    spans.forEach(([lo, hi], idx) => {
      const pieceId = idx === longestIdx ? e.id : makeId(`${e.id}-s${idx}`);
      const p = makeTrimmedSegment(e, pieceId, e.position.x, e.position.z, lo, hi, tEx, tEz);
      if (p) pieces.push(p);
    });
    replacedExisting.set(e.id, pieces);
    formedJunction = true;
  }

  if (!formedJunction) {
    return {
      targets: [...existing, newInter],
      primaryId: newInter.id,
      formedJunction: false,
    };
  }

  const out: StreetTarget[] = [];
  for (const t of existing) {
    const replaced = replacedExisting.get(t.id);
    if (replaced) {
      out.push(...replaced);
    } else {
      out.push(t);
    }
  }
  out.push(newInter);

  return {
    targets: out,
    primaryId: newInter.id,
    formedJunction: true,
  };
}
