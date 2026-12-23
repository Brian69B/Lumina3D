import { StreetTarget, TargetKind } from '../types/lighting';

export const JUNCTION_HALF = 4.5;
export const TURN_90_TRIM = 6.0;
export const CROSSWALK_HALF = 3.0;
const MIN_ROAD_SPAN = 0.5;
const PERP_DOT_LIMIT = 0.26; // ~15 deg tolerance around 90 deg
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
  // Both road-turn-90 and corner path junctions have open local ports (-1, 0) and (0, +1).
  // Cross product of (-1, 0) x (0, +1) in XZ is -1.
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
    // 1) Upgrade any existing road T-junction hit on its closed back side
    for (const t of existing) {
      if (t.kind !== 'road-t-junction') continue;
      const { nx: jNx, nz: jNz } = getRoadAxes(t.rotationY);
      const closedX = -jNx;
      const closedZ = -jNz;
      const stemDot = tNx * closedX + tNz * closedZ;
      if (Math.abs(stemDot) < 0.9) continue;

      const dx = t.position.x - cN.x;
      const dz = t.position.z - cN.z;
      const perp = Math.abs(dx * nNx + dz * nNz);
      const u = dx * tNx + dz * tNz;
      if (perp > 1.2 || Math.abs(u) > halfLN + END_TOUCH_EPS) continue;

      const s = stemDot > 0 ? 1 : -1;
      const closedReach = Math.max((-halfLN - u) * s, (halfLN - u) * s);
      if (closedReach < JUNCTION_HALF + 0.3) continue;

      upgradedTargets.set(t.id, {
        ...t,
        kind: 'road-intersection',
        label: '4-Way Junction',
      });
      newCuts.push({ lo: u - JUNCTION_HALF, hi: u + JUNCTION_HALF });
      primaryId = t.id;
      formedJunction = true;
    }

    // 2) Road x Road junctions
    for (const e of existing) {
      if (!isStandardStraightRoad(e)) continue;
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

      if (
        Math.abs(u) > halfLN + END_TOUCH_EPS ||
        Math.abs(v) > halfLE + END_TOUCH_EPS
      ) {
        continue;
      }

      const px = round2(cN.x + u * tNx);
      const pz = round2(cN.z + u * tNz);
      if (isCoveredByJunction(px, pz, 5.5)) continue;

      const extNPos = halfLN - u;
      const extNNeg = halfLN + u;
      const extEPos = halfLE - v;
      const extENeg = halfLE + v;

      const hasNPos = extNPos > JUNCTION_HALF + 0.35;
      const hasNNeg = extNNeg > JUNCTION_HALF + 0.35;
      const hasEPos = extEPos > JUNCTION_HALF + 0.35;
      const hasENeg = extENeg > JUNCTION_HALF + 0.35;

      const nCount = (hasNPos ? 1 : 0) + (hasNNeg ? 1 : 0);
      const eCount = (hasEPos ? 1 : 0) + (hasENeg ? 1 : 0);
      const totalArms = nCount + eCount;
      if (totalArms < 2) continue;

      if (totalArms === 4) {
        const jId = makeId(`j${jIdx++}`);
        addedJunctions.push({
          id: jId,
          kind: 'road-intersection',
          label: '4-Way Junction',
          position: { x: px, z: pz },
          rotationY: normalizeAngle(e.rotationY),
        });
        newCuts.push({ lo: u - JUNCTION_HALF, hi: u + JUNCTION_HALF });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - JUNCTION_HALF, hi: v + JUNCTION_HALF });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      } else if (totalArms === 3) {
        const jId = makeId(`t${jIdx++}`);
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
          kind: 'road-t-junction',
          label: 'T-Junction',
          position: { x: px, z: pz },
          rotationY: jRot,
        });
        newCuts.push({ lo: u - JUNCTION_HALF, hi: u + JUNCTION_HALF });
        const cuts = existingCuts.get(e.id) ?? [];
        cuts.push({ lo: v - JUNCTION_HALF, hi: v + JUNCTION_HALF });
        existingCuts.set(e.id, cuts);
        primaryId = jId;
        formedJunction = true;
      } else if (totalArms === 2 && nCount === 1 && eCount === 1) {
        const extN = hasNPos ? extNPos : extNNeg;
        const extE = hasEPos ? extEPos : extENeg;
        if (extN <= TURN_90_TRIM + MIN_ROAD_SPAN || extE <= TURN_90_TRIM + MIN_ROAD_SPAN) {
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
          (t.kind === 'road-crosswalk' ||
            t.kind === 'road-intersection' ||
            t.kind === 'road-t-junction') &&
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
