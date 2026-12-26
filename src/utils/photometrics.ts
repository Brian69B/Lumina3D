import { CrossingWaypoint, getAdaptiveTurnMetrics, getStraightRoadWidth, LightFixture, MAP_HALF_X, MAP_HALF_Z, ScenePreset, SHIELD_SECTORS, StreetTarget } from '../types/lighting';

export interface RgbColor {
  r: number; // 0..1
  g: number; // 0..1
  b: number; // 0..1
}

export function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function degToRad(deg: number): number {
  return (deg * Math.PI) / 180;
}

/**
 * Converts Kelvin color temperature (1800K - 10000K) into normalized linear-ish RGB [0..1]
 * using Tanner Helland's blackbody Planckian locus approximation.
 */
export function kelvinToRgb(kelvin: number): RgbColor {
  const temp = clamp(kelvin, 1000, 40000) / 100;
  let r: number;
  let g: number;
  let b: number;

  if (temp <= 66) {
    r = 255;
    g = 99.4708025861 * Math.log(temp) - 161.1195681661;
    if (temp <= 19) {
      b = 0;
    } else {
      b = 138.5177312231 * Math.log(temp - 10) - 305.0447927307;
    }
  } else {
    r = 329.698727446 * Math.pow(temp - 60, -0.1332047592);
    g = 288.1221695283 * Math.pow(temp - 60, -0.0755148492);
    b = 255;
  }

  return {
    r: clamp(r, 0, 255) / 255,
    g: clamp(g, 0, 255) / 255,
    b: clamp(b, 0, 255) / 255,
  };
}

export function hexToRgb(hex: string): RgbColor {
  const clean = hex.replace('#', '');
  if (clean.length === 3) {
    const r = parseInt(clean[0] + clean[0], 16);
    const g = parseInt(clean[1] + clean[1], 16);
    const b = parseInt(clean[2] + clean[2], 16);
    return { r: r / 255, g: g / 255, b: b / 255 };
  }
  const num = parseInt(clean, 16);
  if (Number.isNaN(num)) return { r: 1, g: 0.95, b: 0.85 };
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export function rgbToHex(rgb: RgbColor): string {
  const toHex = (c: number) =>
    clamp(Math.round(c * 255), 0, 255)
      .toString(16)
      .padStart(2, '0');
  return `#${toHex(rgb.r)}${toHex(rgb.g)}${toHex(rgb.b)}`;
}

export function getFixtureRgb(fixture: LightFixture): RgbColor {
  return fixture.useCustomColor ? hexToRgb(fixture.customColor) : kelvinToRgb(fixture.kelvin);
}

export function getFixtureHex(fixture: LightFixture): string {
  return fixture.useCustomColor ? fixture.customColor : rgbToHex(kelvinToRgb(fixture.kelvin));
}

/**
 * Unit aim direction vector for a fixture:
 * - tiltAngle = 0 deg -> (0, -1, 0) straight down nadir
 * - tiltAngle = 90 deg, yawAngle = 0 deg -> (0, 0, 1) horizontal across street (+Z)
 * - tiltAngle = 90 deg, yawAngle = 90 deg -> (1, 0, 0) horizontal along street (+X)
 * - tiltAngle = 180 deg -> (0, +1, 0) straight up zenith
 */
export function getAimDirection(tiltAngleDeg: number, yawAngleDeg: number): { x: number; y: number; z: number } {
  const tilt = degToRad(clamp(tiltAngleDeg, 0, 180));
  const yaw = degToRad(yawAngleDeg);
  const sinT = Math.sin(tilt);
  return {
    x: Math.sin(yaw) * sinT,
    y: -Math.cos(tilt),
    z: Math.cos(yaw) * sinT,
  };
}

/**
 * Effective beam half-angle in radians.
 * Clamped to >= 0.85 deg so 0 deg straight beam produces a crisp concentrated ray without division by zero.
 */
export function getEffectiveHalfAngleRad(angleRangeDeg: number): number {
  return degToRad(clamp(angleRangeDeg, 0.85, 180));
}

/**
 * Computes peak axial luminous intensity (candela) from luminous flux (lumens) and beam half-angle.
 * Uses solid angle Omega = 2 * PI * (1 - cos(theta_max)), smoothly transitioning to 4 * PI at 180 deg.
 */
export function computePeakCandela(lumens: number, angleRangeDeg: number): number {
  const halfAngle = getEffectiveHalfAngleRad(angleRangeDeg);
  const solidAngle = Math.max(2 * Math.PI * (1 - Math.cos(halfAngle)), 0.0014);
  // Slight axial weighting boost for directional optics, converging cleanly to 1.0 at 180 deg (isotropic point source)
  const directionality = 1 + 0.35 * (1 - clamp(angleRangeDeg, 0, 180) / 180);
  return (lumens / solidAngle) * directionality;
}

const SECTOR_DEG = 360 / SHIELD_SECTORS;

/**
 * Returns optical transmittance [0..1] for a given world compass azimuth in degrees
 * (0° = North -Z, 90° = East +X, 180° = South +Z, 270° = West -X) with smooth 2.5° baffle edges.
 */
export function getShieldTransmittanceAtDeg(
  shieldMask: number | undefined,
  azimuthDeg: number,
): number {
  const mask = (shieldMask ?? 0) & ((1 << SHIELD_SECTORS) - 1);
  if (mask === 0) return 1;

  const deg = ((azimuthDeg % 360) + 360) % 360;
  const sector = Math.floor(deg / SECTOR_DEG) % SHIELD_SECTORS;
  const f = deg - sector * SECTOR_DEG;
  const curBlocked = ((mask >> sector) & 1) !== 0;
  const baseVal = curBlocked ? 0 : 1;

  const edgeWidth = 2.5;
  if (f < edgeWidth) {
    const prev = (sector + SHIELD_SECTORS - 1) % SHIELD_SECTORS;
    const prevBlocked = ((mask >> prev) & 1) !== 0;
    if (prevBlocked !== curBlocked) {
      const t = (f / edgeWidth + 1) * 0.5; // 0.5 at boundary -> 1.0 inside sector
      const smooth = t * t * (3 - 2 * t);
      return curBlocked ? 1 - smooth : smooth;
    }
  } else if (f > SECTOR_DEG - edgeWidth) {
    const next = (sector + 1) % SHIELD_SECTORS;
    const nextBlocked = ((mask >> next) & 1) !== 0;
    if (nextBlocked !== curBlocked) {
      const t = ((SECTOR_DEG - f) / edgeWidth + 1) * 0.5;
      const smooth = t * t * (3 - 2 * t);
      return curBlocked ? 1 - smooth : smooth;
    }
  }

  return baseVal;
}

export function getShieldTransmittance(
  fixture: LightFixture,
  dx: number,
  dz: number,
): number {
  const mask = (fixture.shieldSectors ?? 0) & ((1 << SHIELD_SECTORS) - 1);
  if (mask === 0) return 1;
  const horiz = Math.hypot(dx, dz);
  if (horiz < 0.06) {
    // Avoid singularity directly below luminaire nadir unless completely covered
    let openCount = 0;
    for (let i = 0; i < SHIELD_SECTORS; i++) {
      if (((mask >> i) & 1) === 0) openCount++;
    }
    return openCount / SHIELD_SECTORS;
  }
  const azimDeg = (Math.atan2(dx, -dz) * 180) / Math.PI;
  return getShieldTransmittanceAtDeg(mask, azimDeg);
}

export function getBlockedDegrees(shieldMask: number | undefined): number {
  const mask = (shieldMask ?? 0) & ((1 << SHIELD_SECTORS) - 1);
  let count = 0;
  for (let i = 0; i < SHIELD_SECTORS; i++) {
    if (((mask >> i) & 1) !== 0) count++;
  }
  return Math.round(count * SECTOR_DEG);
}

export function hasCustomSectorAngles(
  sectorAngles: Record<number, number> | undefined,
): boolean {
  if (!sectorAngles) return false;
  for (let i = 0; i < SHIELD_SECTORS; i++) {
    if (sectorAngles[i] !== undefined) return true;
  }
  return false;
}

export function getSectorAnglesSignature(
  sectorAngles: Record<number, number> | undefined,
): string {
  if (!sectorAngles) return '';
  let sig = '';
  for (let i = 0; i < SHIELD_SECTORS; i++) {
    const v = sectorAngles[i];
    if (v !== undefined) {
      sig += `${sig ? ',' : ''}${i}:${Math.round(clamp(v, 0, 180))}`;
    }
  }
  return sig;
}

export function getSectorAngle(
  baseAngleDeg: number,
  sectorAngles: Record<number, number> | undefined,
  sector: number,
): number {
  const raw = sectorAngles?.[sector];
  return raw !== undefined ? clamp(raw, 0, 180) : baseAngleDeg;
}

export function getMaxEffectiveAngle(
  fixture: Pick<LightFixture, 'angleRange' | 'shieldSectors' | 'sectorAngles'>,
): number {
  let maxA = fixture.angleRange;
  if (!fixture.sectorAngles) return maxA;
  const mask = (fixture.shieldSectors ?? 0) & ((1 << SHIELD_SECTORS) - 1);
  for (let i = 0; i < SHIELD_SECTORS; i++) {
    if (((mask >> i) & 1) !== 0) continue;
    const v = fixture.sectorAngles[i];
    if (v !== undefined && v > maxA) {
      maxA = clamp(v, 0, 180);
    }
  }
  return maxA;
}

export function getNadirEffectiveAngle(
  fixture: Pick<LightFixture, 'angleRange' | 'shieldSectors' | 'sectorAngles'>,
): number {
  if (!fixture.sectorAngles) return fixture.angleRange;
  const mask = (fixture.shieldSectors ?? 0) & ((1 << SHIELD_SECTORS) - 1);
  let sum = 0;
  let count = 0;
  for (let i = 0; i < SHIELD_SECTORS; i++) {
    if (((mask >> i) & 1) !== 0) continue;
    sum += getSectorAngle(fixture.angleRange, fixture.sectorAngles, i);
    count++;
  }
  return count > 0 ? sum / count : fixture.angleRange;
}

/**
 * Returns effective beam half-angle [0..180 deg] for a given world compass azimuth in degrees
 * with smooth 2.5° boundary blending between adjacent shield sectors.
 */
export function getEffectiveAngleAtDeg(
  baseAngleDeg: number,
  sectorAngles: Record<number, number> | undefined,
  azimuthDeg: number,
): number {
  if (!sectorAngles) return baseAngleDeg;
  const deg = ((azimuthDeg % 360) + 360) % 360;
  const sector = Math.floor(deg / SECTOR_DEG) % SHIELD_SECTORS;
  const f = deg - sector * SECTOR_DEG;
  const curAngle = getSectorAngle(baseAngleDeg, sectorAngles, sector);

  const edgeWidth = 2.5;
  if (f < edgeWidth) {
    const prev = (sector + SHIELD_SECTORS - 1) % SHIELD_SECTORS;
    const prevAngle = getSectorAngle(baseAngleDeg, sectorAngles, prev);
    if (Math.abs(prevAngle - curAngle) > 0.05) {
      const t = (f / edgeWidth + 1) * 0.5;
      const smooth = t * t * (3 - 2 * t);
      return prevAngle + (curAngle - prevAngle) * smooth;
    }
  } else if (f > SECTOR_DEG - edgeWidth) {
    const next = (sector + 1) % SHIELD_SECTORS;
    const nextAngle = getSectorAngle(baseAngleDeg, sectorAngles, next);
    if (Math.abs(nextAngle - curAngle) > 0.05) {
      const t = ((SECTOR_DEG - f) / edgeWidth + 1) * 0.5;
      const smooth = t * t * (3 - 2 * t);
      return nextAngle + (curAngle - nextAngle) * smooth;
    }
  }

  return curAngle;
}

export function computeAngularFactorFromDeg(cosTheta: number, angleDeg: number): number {
  if (angleDeg >= 179.5) return 1;
  const halfAngleRad = getEffectiveHalfAngleRad(angleDeg);
  const coneCos = Math.cos(halfAngleRad);
  if (cosTheta <= coneCos) return 0;
  const penumbraAngle = Math.max(halfAngleRad * 0.82, halfAngleRad - degToRad(4.5));
  const penumbraCos = Math.cos(Math.max(0, penumbraAngle));
  if (cosTheta < penumbraCos && penumbraCos > coneCos) {
    const t = (cosTheta - coneCos) / (penumbraCos - coneCos);
    return t * t * (3 - 2 * t);
  }
  return 1;
}

/**
 * Computes analytical inverse-square illuminance (in Lux = lm/m^2) at a 3D surface point with surface normal
 * across all enabled fixtures. Matches the GLSL ground lux overlay math.
 */
export function computeIlluminanceAtPoint(
  point: { x: number; y: number; z: number },
  normal: { x: number; y: number; z: number },
  fixtures: LightFixture[],
): number {
  let totalLux = 0;

  for (const f of fixtures) {
    if (!f.enabled) continue;

    const dx = point.x - f.position.x;
    const dy = point.y - f.height;
    const dz = point.z - f.position.z;
    const distSq = Math.max(dx * dx + dy * dy + dz * dz, 0.09);
    const dist = Math.sqrt(distSq);

    // Ray from fixture to surface point
    const ux = dx / dist;
    const uy = dy / dist;
    const uz = dz / dist;

    // Cosine of angle between surface normal and incoming light vector (-u)
    const cosIncidence = normal.x * -ux + normal.y * -uy + normal.z * -uz;
    if (cosIncidence <= 0) continue;

    const aim = getAimDirection(f.tiltAngle, f.yawAngle);
    const cosTheta = clamp(aim.x * ux + aim.y * uy + aim.z * uz, -1, 1);

    const hasCustom = hasCustomSectorAngles(f.sectorAngles);
    const horiz = Math.hypot(dx, dz);
    const azimDeg = horiz >= 0.06 ? (Math.atan2(dx, -dz) * 180) / Math.PI : 0;
    const effAngle = hasCustom
      ? horiz >= 0.06
        ? getEffectiveAngleAtDeg(f.angleRange, f.sectorAngles, azimDeg)
        : getNadirEffectiveAngle(f)
      : f.angleRange;

    const angularFactor = computeAngularFactorFromDeg(cosTheta, effAngle);
    if (angularFactor <= 0) continue;

    const shieldFactor = getShieldTransmittance(f, dx, dz);
    if (shieldFactor <= 0) continue;

    const peakCandela =
      effAngle > f.angleRange
        ? computePeakCandela(f.lumens, effAngle)
        : computePeakCandela(f.lumens, f.angleRange);
    totalLux += (peakCandela * angularFactor * shieldFactor * cosIncidence) / distSq;
  }

  return totalLux;
}

interface CompiledFixture {
  px: number;
  py: number;
  pz: number;
  aimX: number;
  aimY: number;
  aimZ: number;
  lumens: number;
  baseAngleDeg: number;
  isNarrowCone: boolean;
  coneCos: number;
  penumbraCos: number;
  hasPenumbraSpan: boolean;
  shieldMask: number;
  nadirOpen: number;
  hasCustomAngles: boolean;
  sectorAngles?: Record<number, number>;
  nadirAngle: number;
  peakCandela: number;
  maxRangeSq: number;
}

const FULL_SHIELD_BITS = (1 << SHIELD_SECTORS) - 1;

function compileFixtureForGrid(f: LightFixture): CompiledFixture {
  const aim = getAimDirection(f.tiltAngle, f.yawAngle);
  const isNarrowCone = f.angleRange < 179.5;
  const halfAngleRad = getEffectiveHalfAngleRad(f.angleRange);
  const coneCos = Math.cos(halfAngleRad);
  const penumbraAngle = Math.max(halfAngleRad * 0.82, halfAngleRad - degToRad(4.5));
  const penumbraCos = Math.cos(Math.max(0, penumbraAngle));
  const shieldMask = (f.shieldSectors ?? 0) & FULL_SHIELD_BITS;
  const hasCustom = hasCustomSectorAngles(f.sectorAngles);
  let openCount = 0;
  if (shieldMask !== 0) {
    for (let i = 0; i < SHIELD_SECTORS; i++) {
      if (((shieldMask >> i) & 1) === 0) openCount++;
    }
  }
  const peakCandela = computePeakCandela(f.lumens, f.angleRange);
  const minSampleLux = 0.02;
  const maxRangeSq = Math.pow(Math.max(1, (peakCandela * Math.max(f.height, 0.25)) / minSampleLux), 2 / 3);
  return {
    px: f.position.x,
    py: f.height,
    pz: f.position.z,
    aimX: aim.x,
    aimY: aim.y,
    aimZ: aim.z,
    lumens: f.lumens,
    baseAngleDeg: f.angleRange,
    isNarrowCone,
    coneCos,
    penumbraCos,
    hasPenumbraSpan: penumbraCos > coneCos,
    shieldMask,
    nadirOpen: shieldMask === 0 ? 1 : openCount / SHIELD_SECTORS,
    hasCustomAngles: hasCustom,
    sectorAngles: hasCustom ? f.sectorAngles : undefined,
    nadirAngle: hasCustom ? getNadirEffectiveAngle(f) : f.angleRange,
    peakCandela,
    maxRangeSq,
  };
}

/**
 * Samples a fine 0.5m grid across the street corridor to report peak ground lux,
 * illuminated area (>= luxThreshold), and beam center ground throw distance.
 */
export function computeScenePhotometrics(
  fixtures: LightFixture[],
  activeFixture: LightFixture | undefined,
  luxThreshold = 2.0,
): {
  peakGroundLux: number;
  footprintAreaSqM: number;
  centerThrowDistM: number | null;
} {
  let peakGroundLux = 0;
  let litCells = 0;
  const thresholdActive = luxThreshold > 0;
  const threshold = thresholdActive ? Math.max(0.1, luxThreshold) : Infinity;
  const step = 0.5;
  const compiled: CompiledFixture[] = [];
  for (const f of fixtures) {
    if (f.enabled && f.lumens > 0) {
      compiled.push(compileFixtureForGrid(f));
    }
  }

  if (compiled.length > 0) {
    const radToDeg = 180 / Math.PI;
    for (let x = -MAP_HALF_X; x <= MAP_HALF_X; x += step) {
      for (let z = -MAP_HALF_Z; z <= MAP_HALF_Z; z += step) {
        let lux = 0;
        for (let i = 0; i < compiled.length; i++) {
          const cf = compiled[i];
          const dx = x - cf.px;
          const dy = -cf.py;
          const dz = z - cf.pz;
          const rawDistSq = dx * dx + dy * dy + dz * dz;
          if (rawDistSq > cf.maxRangeSq) continue;
          const distSq = Math.max(rawDistSq, 0.09);
          const invDist = 1 / Math.sqrt(distSq);
          const ux = dx * invDist;
          const uy = dy * invDist;
          const uz = dz * invDist;

          const cosIncidence = -uy;
          if (cosIncidence <= 0) continue;

          const cosTheta = clamp(cf.aimX * ux + cf.aimY * uy + cf.aimZ * uz, -1, 1);
          const needAzim = cf.shieldMask !== 0 || cf.hasCustomAngles;
          const horizSq = needAzim ? dx * dx + dz * dz : 1;
          const azimDeg =
            needAzim && horizSq >= 0.0036 ? Math.atan2(dx, -dz) * radToDeg : 0;

          let angularFactor = 1;
          let effPeakCandela = cf.peakCandela;
          if (cf.hasCustomAngles) {
            const effAngle =
              horizSq < 0.0036
                ? cf.nadirAngle
                : getEffectiveAngleAtDeg(cf.baseAngleDeg, cf.sectorAngles, azimDeg);
            angularFactor = computeAngularFactorFromDeg(cosTheta, effAngle);
            if (angularFactor <= 0) continue;
            if (effAngle > cf.baseAngleDeg) {
              effPeakCandela = computePeakCandela(cf.lumens, effAngle);
            }
          } else if (cf.isNarrowCone) {
            if (cosTheta <= cf.coneCos) {
              continue;
            } else if (cosTheta < cf.penumbraCos && cf.hasPenumbraSpan) {
              const t = (cosTheta - cf.coneCos) / (cf.penumbraCos - cf.coneCos);
              angularFactor = t * t * (3 - 2 * t);
            }
          }

          let shieldFactor = 1;
          if (cf.shieldMask !== 0) {
            shieldFactor =
              horizSq < 0.0036
                ? cf.nadirOpen
                : getShieldTransmittanceAtDeg(cf.shieldMask, azimDeg);
            if (shieldFactor <= 0) continue;
          }

          lux += (effPeakCandela * angularFactor * shieldFactor * cosIncidence) / distSq;
        }
        if (lux > peakGroundLux) peakGroundLux = lux;
        if (thresholdActive && lux >= threshold) litCells++;
      }
    }
  }

  let centerThrowDistM: number | null = null;
  if (activeFixture && activeFixture.enabled) {
    const aim = getAimDirection(activeFixture.tiltAngle, activeFixture.yawAngle);
    if (aim.y < -0.02) {
      // Intersect center ray with ground y = 0
      centerThrowDistM = activeFixture.height / -aim.y;
    }
  }

  return {
    peakGroundLux,
    footprintAreaSqM: Math.round(litCells * step * step),
    centerThrowDistM,
  };
}

const CORRIDOR_SCENERY_TARGETS: StreetTarget[] = [
  // Spread-Out 4-Avenue × 3-Street City Grid (176×120m, zero-gap modular alignment)
  // Horizontal corridors: North Blvd (z = -36.0), Main Street (z = 0.0), South Blvd (z = +36.0)
  // Vertical avenues: 1st Ave W (x = -63.5), West Central (x = -27.5), East Central (x = +27.5), 4th Ave E (x = +63.5)

  // 1. Main Street (z = 0.0) — continuous full-width corridor across all 4 Avenues
  { id: 'env-road-main-w3', kind: 'road-2lane', label: 'Main St West Approach 3', position: { x: -85.0, z: 0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-main-w2', kind: 'road-2lane', label: 'Main St West Approach 2', position: { x: -79.0, z: 0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-main-w1', kind: 'road-2lane', label: 'Main St West Approach 1', position: { x: -72.0, z: 0 }, rotationY: 0 },
  { id: 'env-road-1w-int', kind: 'road-intersection', label: '1st Ave & Main St', position: { x: -63.5, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-wm1', kind: 'road-2lane', label: 'Main St West Block 1', position: { x: -54.5, z: 0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-main-wm2', kind: 'road-2lane', label: 'Main St West Block 2', position: { x: -45.5, z: 0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-main-wm3', kind: 'road-2lane', label: 'Main St West Block 3', position: { x: -36.5, z: 0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-w-int', kind: 'road-intersection', label: 'West Central & Main St', position: { x: -27.5, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-cw1', kind: 'road-2lane', label: 'Main St Civic West 1', position: { x: -19.5, z: 0 }, rotationY: 0, length: 7.0 },
  { id: 'env-road-main-cw2', kind: 'road-2lane', label: 'Main St Civic West 2', position: { x: -12.0, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-cw', kind: 'road-2lane', label: 'Main St Civic Mid-W', position: { x: -4.0, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-ce1', kind: 'road-2lane', label: 'Main St Civic Mid-E', position: { x: 4.0, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-ce2', kind: 'road-2lane', label: 'Main St Civic East 1', position: { x: 12.0, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-ce3', kind: 'road-2lane', label: 'Main St Civic East 2', position: { x: 19.5, z: 0 }, rotationY: 0, length: 7.0 },
  { id: 'env-road-e-int', kind: 'road-intersection', label: 'East Central & Main St', position: { x: 27.5, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-em1', kind: 'road-2lane', label: 'Main St East Block 1', position: { x: 36.5, z: 0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-main-em2', kind: 'road-2lane', label: 'Main St East Block 2', position: { x: 45.5, z: 0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-main-em3', kind: 'road-2lane', label: 'Main St East Block 3', position: { x: 54.5, z: 0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-4e-int', kind: 'road-intersection', label: '4th Ave & Main St', position: { x: 63.5, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-e1', kind: 'road-2lane', label: 'Main St East Approach 1', position: { x: 72.0, z: 0 }, rotationY: 0 },
  { id: 'env-road-main-e2', kind: 'road-2lane', label: 'Main St East Approach 2', position: { x: 79.0, z: 0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-main-e3', kind: 'road-2lane', label: 'Main St East Approach 3', position: { x: 85.0, z: 0 }, rotationY: 0, length: 6.0 },

  // 2. North Boulevard (z = -36.0) across all 4 Avenues & North Grand Roundabout
  { id: 'env-road-nb-fw3', kind: 'road-2lane', label: 'North Blvd West Approach 3', position: { x: -85.0, z: -36.0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-nb-fw2', kind: 'road-2lane', label: 'North Blvd West Approach 2', position: { x: -79.0, z: -36.0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-nb-fw1', kind: 'road-2lane', label: 'North Blvd West Approach 1', position: { x: -72.0, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-nw-int', kind: 'road-intersection', label: '1st Ave & North Blvd', position: { x: -63.5, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-nb-w1', kind: 'road-2lane', label: 'North Blvd West 1', position: { x: -54.5, z: -36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-nb-w2', kind: 'road-2lane', label: 'North Blvd West 2', position: { x: -45.5, z: -36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-nb-w3', kind: 'road-2lane', label: 'North Blvd West 3', position: { x: -36.5, z: -36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-wc-n-int', kind: 'road-intersection', label: 'West Central & North Blvd', position: { x: -27.5, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-n-1', kind: 'road-2lane', label: 'North Blvd Civic W1', position: { x: -19.75, z: -36.0 }, rotationY: 0, length: 6.5 },
  { id: 'env-road-n-2', kind: 'road-2lane', label: 'North Blvd Civic W2', position: { x: -13.25, z: -36.0 }, rotationY: 0, length: 6.5 },
  { id: 'env-road-n-roundabout', kind: 'road-roundabout', label: 'North Grand Roundabout', position: { x: 0, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-n-3', kind: 'road-2lane', label: 'North Blvd Civic E1', position: { x: 13.25, z: -36.0 }, rotationY: 0, length: 6.5 },
  { id: 'env-road-n-4', kind: 'road-2lane', label: 'North Blvd Civic E2', position: { x: 19.75, z: -36.0 }, rotationY: 0, length: 6.5 },
  { id: 'env-road-ec-n-int', kind: 'road-intersection', label: 'East Central & North Blvd', position: { x: 27.5, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-nb-e1', kind: 'road-2lane', label: 'North Blvd East 1', position: { x: 36.5, z: -36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-nb-e2', kind: 'road-2lane', label: 'North Blvd East 2', position: { x: 45.5, z: -36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-nb-e3', kind: 'road-2lane', label: 'North Blvd East 3', position: { x: 54.5, z: -36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-ne-int', kind: 'road-intersection', label: '4th Ave & North Blvd', position: { x: 63.5, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-nb-fe1', kind: 'road-2lane', label: 'North Blvd East Approach 1', position: { x: 72.0, z: -36.0 }, rotationY: 0 },
  { id: 'env-road-nb-fe2', kind: 'road-2lane', label: 'North Blvd East Approach 2', position: { x: 79.0, z: -36.0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-nb-fe3', kind: 'road-2lane', label: 'North Blvd East Approach 3', position: { x: 85.0, z: -36.0 }, rotationY: 0, length: 6.0 },

  // 3. South Boulevard (z = +36.0) across all 4 Avenues
  { id: 'env-road-sb-fw3', kind: 'road-2lane', label: 'South Blvd West Approach 3', position: { x: -85.0, z: 36.0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-sb-fw2', kind: 'road-2lane', label: 'South Blvd West Approach 2', position: { x: -79.0, z: 36.0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-sb-fw1', kind: 'road-2lane', label: 'South Blvd West Approach 1', position: { x: -72.0, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-sw-int', kind: 'road-intersection', label: '1st Ave & South Blvd', position: { x: -63.5, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-sb-w1', kind: 'road-2lane', label: 'South Blvd West 1', position: { x: -54.5, z: 36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-sb-w2', kind: 'road-2lane', label: 'South Blvd West 2', position: { x: -45.5, z: 36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-sb-w3', kind: 'road-2lane', label: 'South Blvd West 3', position: { x: -36.5, z: 36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-wc-s-int', kind: 'road-intersection', label: 'West Central & South Blvd', position: { x: -27.5, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-s-cw-w', kind: 'road-2lane', label: 'South Blvd Civic W1', position: { x: -19.5, z: 36.0 }, rotationY: 0, length: 7.0 },
  { id: 'env-road-s-1', kind: 'road-2lane', label: 'South Blvd Civic W2', position: { x: -12.0, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-s-2', kind: 'road-2lane', label: 'South Blvd Civic Mid-W', position: { x: -4.0, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-s-3', kind: 'road-2lane', label: 'South Blvd Civic Mid-E', position: { x: 4.0, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-s-4', kind: 'road-2lane', label: 'South Blvd Civic E1', position: { x: 12.0, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-s-cw', kind: 'road-2lane', label: 'South Blvd Civic E2', position: { x: 19.5, z: 36.0 }, rotationY: 0, length: 7.0 },
  { id: 'env-road-ec-s-int', kind: 'road-intersection', label: 'East Central & South Blvd', position: { x: 27.5, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-sb-e1', kind: 'road-2lane', label: 'South Blvd East 1', position: { x: 36.5, z: 36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-sb-e2', kind: 'road-2lane', label: 'South Blvd East 2', position: { x: 45.5, z: 36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-sb-e3', kind: 'road-2lane', label: 'South Blvd East 3', position: { x: 54.5, z: 36.0 }, rotationY: 0, length: 9.0 },
  { id: 'env-road-se-int', kind: 'road-intersection', label: '4th Ave & South Blvd', position: { x: 63.5, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-sb-fe1', kind: 'road-2lane', label: 'South Blvd East Approach 1', position: { x: 72.0, z: 36.0 }, rotationY: 0 },
  { id: 'env-road-sb-fe2', kind: 'road-2lane', label: 'South Blvd East Approach 2', position: { x: 79.0, z: 36.0 }, rotationY: 0, length: 6.0 },
  { id: 'env-road-sb-fe3', kind: 'road-2lane', label: 'South Blvd East Approach 3', position: { x: 85.0, z: 36.0 }, rotationY: 0, length: 6.0 },

  // 4. Vertical Avenues (continuous edge-to-edge corridors along x = -63.5, -27.5, +27.5, +63.5)
  // 1st Ave West (x = -63.5)
  { id: 'env-road-1w-n5', kind: 'road-2lane', label: '1st Ave W North Exit', position: { x: -63.5, z: -56.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-1w-n4', kind: 'road-2lane', label: '1st Ave W North 2', position: { x: -63.5, z: -50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-1w-n3', kind: 'road-2lane', label: '1st Ave W North 1', position: { x: -63.5, z: -43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-1w-n2', kind: 'road-2lane', label: '1st Ave W Midtown N3', position: { x: -63.5, z: -27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-1w-n1', kind: 'road-2lane', label: '1st Ave W Midtown N2', position: { x: -63.5, z: -18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-1w-n0', kind: 'road-2lane', label: '1st Ave W Midtown N1', position: { x: -63.5, z: -9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-1w-s0', kind: 'road-2lane', label: '1st Ave W Midtown S1', position: { x: -63.5, z: 9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-1w-s1', kind: 'road-2lane', label: '1st Ave W Midtown S2', position: { x: -63.5, z: 18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-1w-s2', kind: 'road-2lane', label: '1st Ave W Midtown S3', position: { x: -63.5, z: 27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-1w-s3', kind: 'road-2lane', label: '1st Ave W South 1', position: { x: -63.5, z: 43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-1w-s4', kind: 'road-2lane', label: '1st Ave W South 2', position: { x: -63.5, z: 50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-1w-s5', kind: 'road-2lane', label: '1st Ave W South Exit', position: { x: -63.5, z: 56.75 }, rotationY: Math.PI / 2, length: 6.5 },

  // West Central Ave (x = -27.5)
  { id: 'env-road-wc-n5', kind: 'road-2lane', label: 'West Central North Exit', position: { x: -27.5, z: -56.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-wc-n4', kind: 'road-2lane', label: 'West Central North 2', position: { x: -27.5, z: -50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-wc-n3', kind: 'road-2lane', label: 'West Central North 1', position: { x: -27.5, z: -43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-wn-3', kind: 'road-2lane', label: 'West Central Midtown N3', position: { x: -27.5, z: -27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-wn-2', kind: 'road-2lane', label: 'West Central Midtown N2', position: { x: -27.5, z: -18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-wn-1', kind: 'road-2lane', label: 'West Central Midtown N1', position: { x: -27.5, z: -9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-ws-1', kind: 'road-2lane', label: 'West Central Midtown S1', position: { x: -27.5, z: 9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-ws-2', kind: 'road-2lane', label: 'West Central Midtown S2', position: { x: -27.5, z: 18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-ws-3', kind: 'road-2lane', label: 'West Central Midtown S3', position: { x: -27.5, z: 27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-wc-s3', kind: 'road-2lane', label: 'West Central South 1', position: { x: -27.5, z: 43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-wc-s4', kind: 'road-2lane', label: 'West Central South 2', position: { x: -27.5, z: 50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-wc-s5', kind: 'road-2lane', label: 'West Central South Exit', position: { x: -27.5, z: 56.75 }, rotationY: Math.PI / 2, length: 6.5 },

  // East Central Ave (x = +27.5)
  { id: 'env-road-ec-n5', kind: 'road-2lane', label: 'East Central North Exit', position: { x: 27.5, z: -56.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-ec-n4', kind: 'road-2lane', label: 'East Central North 2', position: { x: 27.5, z: -50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-ec-n3', kind: 'road-2lane', label: 'East Central North 1', position: { x: 27.5, z: -43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-en-3', kind: 'road-2lane', label: 'East Central Midtown N3', position: { x: 27.5, z: -27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-en-2', kind: 'road-2lane', label: 'East Central Midtown N2', position: { x: 27.5, z: -18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-en-1', kind: 'road-2lane', label: 'East Central Midtown N1', position: { x: 27.5, z: -9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-es-1', kind: 'road-2lane', label: 'East Central Midtown S1', position: { x: 27.5, z: 9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-es-2', kind: 'road-2lane', label: 'East Central Midtown S2', position: { x: 27.5, z: 18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-es-3', kind: 'road-2lane', label: 'East Central Midtown S3', position: { x: 27.5, z: 27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-ec-s3', kind: 'road-2lane', label: 'East Central South 1', position: { x: 27.5, z: 43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-ec-s4', kind: 'road-2lane', label: 'East Central South 2', position: { x: 27.5, z: 50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-ec-s5', kind: 'road-2lane', label: 'East Central South Exit', position: { x: 27.5, z: 56.75 }, rotationY: Math.PI / 2, length: 6.5 },

  // 4th Ave East (x = +63.5)
  { id: 'env-road-4e-n5', kind: 'road-2lane', label: '4th Ave E North Exit', position: { x: 63.5, z: -56.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-4e-n4', kind: 'road-2lane', label: '4th Ave E North 2', position: { x: 63.5, z: -50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-4e-n3', kind: 'road-2lane', label: '4th Ave E North 1', position: { x: 63.5, z: -43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-4e-n2', kind: 'road-2lane', label: '4th Ave E Midtown N3', position: { x: 63.5, z: -27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-4e-n1', kind: 'road-2lane', label: '4th Ave E Midtown N2', position: { x: 63.5, z: -18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-4e-n0', kind: 'road-2lane', label: '4th Ave E Midtown N1', position: { x: 63.5, z: -9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-4e-s0', kind: 'road-2lane', label: '4th Ave E Midtown S1', position: { x: 63.5, z: 9.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-4e-s1', kind: 'road-2lane', label: '4th Ave E Midtown S2', position: { x: 63.5, z: 18.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-4e-s2', kind: 'road-2lane', label: '4th Ave E Midtown S3', position: { x: 63.5, z: 27.0 }, rotationY: Math.PI / 2, length: 9.0 },
  { id: 'env-road-4e-s3', kind: 'road-2lane', label: '4th Ave E South 1', position: { x: 63.5, z: 43.75 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-4e-s4', kind: 'road-2lane', label: '4th Ave E South 2', position: { x: 63.5, z: 50.25 }, rotationY: Math.PI / 2, length: 6.5 },
  { id: 'env-road-4e-s5', kind: 'road-2lane', label: '4th Ave E South Exit', position: { x: 63.5, z: 56.75 }, rotationY: Math.PI / 2, length: 6.5 },

  // 5. Organized City Architecture — 4 Buildings per City Block (20 blocks, varied urban skyline)

  // --- NORTH OUTER BLOCKS (z: -60.0 .. -43.5) ---
  // Block W-NO (Far West North Outer: x -88..-71)
  { id: 'env-bldg-wno-1', kind: 'building-warehouse', label: 'West Depot Hall A', position: { x: -83.8, z: -56.0 }, rotationY: 0, width: 6.6, length: 5.2, height: 7.4 },
  { id: 'env-bldg-wno-2', kind: 'building-apartments', label: '1st Ave North Flats', position: { x: -75.2, z: -55.8 }, rotationY: Math.PI / 2, width: 6.8, length: 5.4, height: 11.8 },
  { id: 'env-bldg-wno-3', kind: 'building-gas-station', label: 'North Blvd Fuel Station', position: { x: -83.6, z: -48.0 }, rotationY: 0, width: 8.6, length: 7.8, height: 5.0 },
  { id: 'env-bldg-wno-4', kind: 'building-commercial', label: 'North Blvd West Market', position: { x: -75.2, z: -48.0 }, rotationY: 0, width: 6.6, length: 4.8, height: 4.9 },

  // Block WM-NO (West-Mid North Outer: x -56..-35)
  { id: 'env-bldg-wmno-1', kind: 'building-warehouse', label: 'North Logistics Terminal', position: { x: -50.6, z: -55.8 }, rotationY: -Math.PI / 2, width: 7.4, length: 4.8, height: 5.6 },
  { id: 'env-bldg-wmno-2', kind: 'building-townhouse', label: 'West Central Townhouses', position: { x: -40.4, z: -55.8 }, rotationY: Math.PI / 2, width: 7.0, length: 5.0, height: 8.8 },
  { id: 'env-bldg-wmno-3', kind: 'building-school', label: 'Westgate Public School', position: { x: -50.6, z: -48.8 }, rotationY: 0, width: 7.8, length: 5.4, height: 8.8 },
  { id: 'env-bldg-wmno-4', kind: 'building-apartments', label: 'North Blvd Park Residences', position: { x: -40.4, z: -48.9 }, rotationY: 0, width: 7.6, length: 5.6, height: 15.2 },

  // Block C-NO (Central Civic North Outer: x -20..+20, clear of Roundabout N arm)
  { id: 'env-bldg-cno-1', kind: 'building-fire-station', label: 'Central Fire Station', position: { x: -11.4, z: -55.8 }, rotationY: -Math.PI / 2, width: 7.4, length: 5.2, height: 6.6 },
  { id: 'env-bldg-cno-2', kind: 'building-civic', label: 'North Civic Hall', position: { x: 11.4, z: -55.8 }, rotationY: Math.PI / 2, width: 7.8, length: 5.2, height: 8.0 },
  { id: 'env-bldg-6', kind: 'building-cafe', label: 'Roundabout Corner Cafe', position: { x: -13.8, z: -48.8 }, rotationY: 0, width: 5.8, length: 4.8, height: 4.8 },
  { id: 'env-bldg-7', kind: 'building-tall', label: 'Roundabout North-E Plaza', position: { x: 13.8, z: -48.8 }, rotationY: 0, width: 6.8, length: 5.2, height: 13.4 },

  // Block EM-NO (East-Mid North Outer: x +35..+56)
  { id: 'env-bldg-emno-1', kind: 'building-townhouse', label: 'East Central Townhouses', position: { x: 40.4, z: -55.8 }, rotationY: -Math.PI / 2, width: 7.0, length: 5.0, height: 8.8 },
  { id: 'env-bldg-emno-2', kind: 'building-warehouse', label: 'East Depot Storage', position: { x: 50.6, z: -55.8 }, rotationY: Math.PI / 2, width: 7.4, length: 4.8, height: 5.6 },
  { id: 'env-bldg-emno-3', kind: 'building-apartments', label: 'North Blvd East Commons', position: { x: 40.4, z: -48.8 }, rotationY: 0, width: 7.6, length: 5.4, height: 14.6 },
  { id: 'env-bldg-emno-4', kind: 'building-office', label: '4th Ave Glass Office', position: { x: 50.6, z: -48.8 }, rotationY: 0, width: 7.4, length: 5.4, height: 14.2 },

  // Block E-NO (Far East North Outer: x +71..+88)
  { id: 'env-bldg-eno-1', kind: 'building-tall', label: '4th Ave North Corner', position: { x: 75.2, z: -55.8 }, rotationY: -Math.PI / 2, width: 5.8, length: 5.6, height: 12.2 },
  { id: 'env-bldg-eno-2', kind: 'building-warehouse', label: 'Northeast Freight Depot', position: { x: 83.8, z: -56.0 }, rotationY: 0, width: 6.6, length: 5.2, height: 7.2 },
  { id: 'env-bldg-eno-3', kind: 'building-cafe', label: 'North Ave Bakery Cafe', position: { x: 75.2, z: -48.0 }, rotationY: 0, width: 6.0, length: 4.8, height: 4.8 },
  { id: 'env-bldg-eno-4', kind: 'building-small', label: 'Outer East Workshop', position: { x: 83.8, z: -48.0 }, rotationY: 0, width: 6.2, length: 5.0, height: 6.6 },

  // --- NORTH MIDTOWN BLOCKS (z: -28.5 .. -7.5) ---
  // Block W-NM (Far West North Midtown: x -88..-71)
  { id: 'env-bldg-wnm-1', kind: 'building-rowhouse', label: 'North Blvd Brownstones', position: { x: -83.8, z: -24.0 }, rotationY: Math.PI, width: 6.8, length: 4.8, height: 8.4 },
  { id: 'env-bldg-wnm-2', kind: 'building-apartments', label: '1st Ave West Lofts', position: { x: -75.2, z: -24.0 }, rotationY: Math.PI, width: 6.6, length: 5.6, height: 14.8 },
  { id: 'env-bldg-wnm-3', kind: 'building-commercial', label: 'Main St West Arcade', position: { x: -83.8, z: -12.0 }, rotationY: 0, width: 6.8, length: 4.8, height: 5.1 },
  { id: 'env-bldg-wnm-4', kind: 'building-office', label: '1st Ave Tech Office', position: { x: -75.2, z: -12.0 }, rotationY: 0, width: 6.8, length: 5.2, height: 13.8 },

  // Block WM-NM (West-Mid North Midtown: x -56..-35)
  { id: 'env-bldg-wmnm-1', kind: 'building-apartments', label: 'Midtown West Courtyard', position: { x: -50.6, z: -23.0 }, rotationY: Math.PI, width: 7.8, length: 5.8, height: 16.4 },
  { id: 'env-bldg-wmnm-2', kind: 'building-hotel', label: 'West Central Grand Hotel', position: { x: -40.4, z: -23.0 }, rotationY: Math.PI, width: 7.4, length: 5.8, height: 20.0 },
  { id: 'env-bldg-wmnm-3', kind: 'building-rowhouse', label: '1st Ave Brick Rowhouses', position: { x: -50.6, z: -12.0 }, rotationY: 0, width: 8.0, length: 4.8, height: 8.6 },
  { id: 'env-bldg-wmnm-4', kind: 'building-bank', label: 'Midtown Reserve Bank', position: { x: -40.4, z: -12.0 }, rotationY: 0, width: 7.8, length: 5.6, height: 9.2 },

  // Block C-NM (Central Civic North Midtown: x -20..+20)
  { id: 'env-bldg-1', kind: 'building-mixed-use', label: 'Civic Plaza Mixed-Use', position: { x: -13.8, z: -22.5 }, rotationY: Math.PI, width: 7.8, length: 5.8, height: 24.0 },
  { id: 'env-bldg-4', kind: 'building-supertall', label: 'Lumina Central Spire', position: { x: 13.8, z: -22.5 }, rotationY: Math.PI, width: 7.6, length: 6.0, height: 38.0 },
  { id: 'env-bldg-0', kind: 'building-apartments', label: 'Civic Plaza West Lofts', position: { x: -9.5, z: -12.0 }, rotationY: 0, width: 9.2, length: 5.8, height: 15.5 },
  { id: 'env-bldg-civic-n', kind: 'building-library', label: 'Civic Center Public Library', position: { x: 10.0, z: -12.0 }, rotationY: 0, width: 9.8, length: 5.8, height: 8.2 },

  // Block EM-NM (East-Mid North Midtown: x +35..+56)
  { id: 'env-bldg-5', kind: 'building-curtain-tower', label: 'Midtown East Curtain Tower', position: { x: 40.4, z: -23.0 }, rotationY: Math.PI, width: 7.4, length: 5.8, height: 27.5 },
  { id: 'env-bldg-emnm-2', kind: 'building-supertall', label: '4th Ave Apex Tower', position: { x: 50.6, z: -23.0 }, rotationY: Math.PI, width: 7.4, length: 5.8, height: 35.0 },
  { id: 'env-bldg-emnm-3', kind: 'building-hotel', label: 'Main St Meridian Hotel', position: { x: 40.4, z: -12.9 }, rotationY: 0, width: 7.6, length: 5.6, height: 19.5 },
  { id: 'env-bldg-emnm-4', kind: 'building-theater', label: 'Grand Marquee Cinema', position: { x: 50.6, z: -12.8 }, rotationY: 0, width: 8.0, length: 5.4, height: 9.8 },

  // Block E-NM (Far East North Midtown: x +71..+88)
  { id: 'env-bldg-enm-1', kind: 'building-apartments', label: '4th Ave Midtown Flats', position: { x: 75.2, z: -24.0 }, rotationY: Math.PI, width: 6.6, length: 5.6, height: 15.0 },
  { id: 'env-bldg-enm-2', kind: 'building-rowhouse', label: 'East Edge Townhomes', position: { x: 83.8, z: -24.0 }, rotationY: Math.PI, width: 6.8, length: 4.8, height: 8.2 },
  { id: 'env-bldg-fe-n', kind: 'building-mixed-use', label: '4th Ave East Podium', position: { x: 75.2, z: -12.0 }, rotationY: 0, width: 6.8, length: 5.6, height: 22.5 },
  { id: 'env-bldg-enm-4', kind: 'building-commercial', label: 'Main St East Market', position: { x: 83.8, z: -12.0 }, rotationY: 0, width: 6.8, length: 4.8, height: 5.0 },

  // --- SOUTH MIDTOWN BLOCKS (z: +7.5 .. +28.5) ---
  // Block W-SM (Far West South Midtown: x -88..-71)
  { id: 'env-bldg-wsm-1', kind: 'building-cafe', label: 'Main St West Espresso', position: { x: -83.8, z: 12.0 }, rotationY: Math.PI, width: 5.8, length: 4.8, height: 4.8 },
  { id: 'env-bldg-fw-s', kind: 'building-commercial', label: '1st Ave Corner Market', position: { x: -75.2, z: 12.0 }, rotationY: Math.PI, width: 6.8, length: 4.8, height: 4.9 },
  { id: 'env-bldg-wsm-3', kind: 'building-apartments', label: 'South Blvd West Flats', position: { x: -83.8, z: 24.0 }, rotationY: 0, width: 6.6, length: 5.6, height: 14.4 },
  { id: 'env-bldg-wsm-4', kind: 'building-rowhouse', label: '1st Ave South Rowhouses', position: { x: -75.2, z: 24.0 }, rotationY: 0, width: 6.8, length: 4.8, height: 8.4 },

  // Block WM-SM (West-Mid South Midtown: x -56..-35)
  { id: 'env-bldg-wmsm-1', kind: 'building-theater', label: 'Westside Art Deco Cinema', position: { x: -50.6, z: 12.0 }, rotationY: Math.PI, width: 8.0, length: 5.6, height: 9.6 },
  { id: 'env-bldg-wmsm-2', kind: 'building-apartments', label: 'West Central Residences', position: { x: -40.4, z: 12.0 }, rotationY: Math.PI, width: 7.6, length: 5.8, height: 15.2 },
  { id: 'env-bldg-12', kind: 'building-rowhouse', label: 'West Ave Brick Rowhouses', position: { x: -50.6, z: 23.5 }, rotationY: 0, width: 8.0, length: 4.8, height: 8.4 },
  { id: 'env-bldg-wmsm-4', kind: 'building-hospital', label: 'West Central Medical Center', position: { x: -40.4, z: 23.1 }, rotationY: 0, width: 7.8, length: 5.6, height: 15.8 },

  // Block C-SM (Central Civic South Midtown: x -20..+20, includes Main St Public Parking Lot)
  { id: 'env-bldg-10', kind: 'building-bank', label: 'Civic Plaza Trust Bank', position: { x: -16.4, z: 12.2 }, rotationY: Math.PI, width: 7.0, length: 5.6, height: 9.4 },
  { id: 'env-parking-main', kind: 'parking-lot', label: 'Main St Public Parking Lot', position: { x: 0.0, z: 13.4 }, rotationY: Math.PI },
  { id: 'env-bldg-11', kind: 'building-commercial', label: 'South Block Retail Strip', position: { x: 16.4, z: 12.2 }, rotationY: Math.PI, width: 7.0, length: 5.0, height: 5.2 },
  { id: 'env-bldg-csm-3', kind: 'building-apartments', label: 'South Civic Commons', position: { x: -10.2, z: 24.0 }, rotationY: 0, width: 9.8, length: 5.8, height: 16.0 },
  { id: 'env-bldg-csm-4', kind: 'building-curtain-tower', label: 'Central Exchange Glass Tower', position: { x: 10.2, z: 24.0 }, rotationY: 0, width: 8.2, length: 5.8, height: 26.5 },

  // Block EM-SM (East-Mid South Midtown: x +35..+56)
  { id: 'env-bldg-emsm-1', kind: 'building-apartments', label: 'East Central Lofts', position: { x: 40.4, z: 13.0 }, rotationY: Math.PI, width: 7.8, length: 5.8, height: 15.6 },
  { id: 'env-bldg-8', kind: 'building-garage', label: 'East Ave Parking Deck', position: { x: 50.6, z: 12.9 }, rotationY: Math.PI, width: 8.0, length: 5.6, height: 9.8 },
  { id: 'env-bldg-emsm-3', kind: 'building-office', label: 'South Blvd East Office', position: { x: 40.4, z: 23.2 }, rotationY: 0, width: 7.6, length: 5.4, height: 14.2 },
  { id: 'env-bldg-emsm-4', kind: 'building-rowhouse', label: 'East Ave Terrace Homes', position: { x: 50.6, z: 23.5 }, rotationY: 0, width: 8.0, length: 4.8, height: 8.4 },

  // Block E-SM (Far East South Midtown: x +71..+88)
  { id: 'env-bldg-fe-s', kind: 'building-rowhouse', label: '4th Ave South Rowhouses', position: { x: 75.2, z: 12.0 }, rotationY: Math.PI, width: 6.8, length: 4.8, height: 8.0 },
  { id: 'env-bldg-esm-2', kind: 'building-cafe', label: 'East Corner Roastery', position: { x: 83.8, z: 12.0 }, rotationY: Math.PI, width: 5.8, length: 4.8, height: 4.8 },
  { id: 'env-bldg-esm-3', kind: 'building-commercial', label: 'South Blvd East Market', position: { x: 75.2, z: 24.0 }, rotationY: 0, width: 6.8, length: 4.8, height: 4.9 },
  { id: 'env-bldg-esm-4', kind: 'building-apartments', label: 'Eastside South Flats', position: { x: 83.8, z: 24.0 }, rotationY: 0, width: 6.6, length: 5.6, height: 14.0 },

  // --- SOUTH OUTER BLOCKS (z: +43.5 .. +60.0) ---
  // Block W-SO (Far West South Outer: x -88..-71)
  { id: 'env-bldg-wso-1', kind: 'building-commercial', label: 'South Blvd West Strip', position: { x: -83.8, z: 48.0 }, rotationY: Math.PI, width: 6.8, length: 4.8, height: 5.0 },
  { id: 'env-bldg-wso-2', kind: 'building-gas-station', label: 'South Blvd Service Station', position: { x: -75.3, z: 48.0 }, rotationY: Math.PI, width: 8.6, length: 7.8, height: 5.0 },
  { id: 'env-bldg-wso-3', kind: 'building-warehouse', label: 'Southwest Freight Hall', position: { x: -83.8, z: 56.0 }, rotationY: 0, width: 6.6, length: 5.2, height: 7.4 },
  { id: 'env-bldg-sw', kind: 'building-apartments', label: 'Westgate Outer Residences', position: { x: -75.2, z: 55.8 }, rotationY: Math.PI / 2, width: 6.8, length: 5.4, height: 11.8 },

  // Block WM-SO (West-Mid South Outer: x -56..-35)
  { id: 'env-bldg-ws', kind: 'building-commercial', label: 'South Blvd Retail Plaza', position: { x: -50.6, z: 48.5 }, rotationY: Math.PI, width: 7.8, length: 4.8, height: 5.2 },
  { id: 'env-bldg-wmso-2', kind: 'building-apartments', label: 'South Gate Residences', position: { x: -40.4, z: 48.8 }, rotationY: Math.PI, width: 7.6, length: 5.4, height: 14.8 },
  { id: 'env-bldg-wmso-3', kind: 'building-warehouse', label: 'South Westside Warehouse', position: { x: -50.6, z: 55.8 }, rotationY: -Math.PI / 2, width: 7.4, length: 4.8, height: 5.6 },
  { id: 'env-bldg-wmso-4', kind: 'building-townhouse', label: 'West Central Brownstones', position: { x: -40.4, z: 55.8 }, rotationY: Math.PI / 2, width: 7.0, length: 5.0, height: 8.8 },

  // Block C-SO (Central Civic South Outer: x -20..+20, includes South Promenade Parking Lot)
  { id: 'env-bldg-9', kind: 'building-rowhouse', label: 'South District Townhomes', position: { x: -16.4, z: 48.2 }, rotationY: Math.PI, width: 7.0, length: 4.8, height: 8.8 },
  { id: 'env-parking-south', kind: 'parking-lot', label: 'South Promenade Parking Lot', position: { x: 0.0, z: 49.4 }, rotationY: Math.PI },
  { id: 'env-bldg-cso-2', kind: 'building-commercial', label: 'South Promenade Market', position: { x: 16.4, z: 48.2 }, rotationY: Math.PI, width: 7.0, length: 4.8, height: 5.1 },
  { id: 'env-bldg-cs2', kind: 'building-hospital', label: 'South District General Hospital', position: { x: -10.2, z: 57.7 }, rotationY: 0, width: 9.6, length: 4.0, height: 16.2 },
  { id: 'env-bldg-cso-4', kind: 'building-apartments', label: 'South Promenade Lofts', position: { x: 10.2, z: 57.7 }, rotationY: 0, width: 9.4, length: 4.0, height: 15.0 },

  // Block EM-SO (East-Mid South Outer: x +35..+56)
  { id: 'env-bldg-es', kind: 'building-apartments', label: 'South Blvd East Lofts', position: { x: 40.4, z: 48.8 }, rotationY: Math.PI, width: 7.6, length: 5.4, height: 15.0 },
  { id: 'env-bldg-emso-2', kind: 'building-fire-station', label: '4th Ave Fire Station #2', position: { x: 50.6, z: 48.9 }, rotationY: Math.PI, width: 8.0, length: 5.6, height: 7.6 },
  { id: 'env-bldg-emso-3', kind: 'building-rowhouse', label: 'East Central South Mews', position: { x: 40.4, z: 55.8 }, rotationY: -Math.PI / 2, width: 7.8, length: 4.0, height: 7.0 },
  { id: 'env-bldg-emso-4', kind: 'building-small', label: 'South East Studio', position: { x: 50.6, z: 55.8 }, rotationY: Math.PI / 2, width: 6.0, length: 5.6, height: 7.8 },

  // Block E-SO (Far East South Outer: x +71..+88)
  { id: 'env-bldg-eso-1', kind: 'building-school', label: 'Eastside Academy', position: { x: 75.2, z: 48.0 }, rotationY: Math.PI, width: 7.2, length: 5.2, height: 8.8 },
  { id: 'env-bldg-se', kind: 'building-commercial', label: '4th Ave East Market', position: { x: 83.8, z: 48.0 }, rotationY: Math.PI, width: 6.8, length: 4.8, height: 5.0 },
  { id: 'env-bldg-eso-3', kind: 'building-apartments', label: 'Eastgate Outer Residences', position: { x: 75.2, z: 55.8 }, rotationY: -Math.PI / 2, width: 6.8, length: 5.4, height: 11.8 },
  { id: 'env-bldg-eso-4', kind: 'building-warehouse', label: 'Southeast Depot Hall', position: { x: 83.8, z: 56.0 }, rotationY: 0, width: 6.6, length: 5.2, height: 7.4 },

  // 6. Symmetrical Street Trees & Park Plazas (clear of all buildings, roads, & parking aprons)
  { id: 'env-tree-0', kind: 'tree', label: 'Main St Tree West-Mid', position: { x: -45.5, z: 8.6 }, rotationY: 0.4 },
  { id: 'env-tree-1', kind: 'tree', label: 'Main St Tree Civic W', position: { x: -15.0, z: 17.8 }, rotationY: 0 },
  { id: 'env-tree-2', kind: 'tree', label: 'Main St Tree Civic E', position: { x: 15.0, z: 17.8 }, rotationY: 0.6 },
  { id: 'env-tree-5', kind: 'tree', label: 'Main St Tree Retail E', position: { x: 16.4, z: 8.5 }, rotationY: 1.5 },
  { id: 'env-tree-6', kind: 'tree', label: 'Promenade Courtyard Tree W', position: { x: -45.5, z: -18.0 }, rotationY: 0.9 },
  { id: 'env-tree-7', kind: 'tree', label: 'Promenade Courtyard Tree C', position: { x: -1.0, z: -18.0 }, rotationY: 2.4 },
  { id: 'env-tree-10', kind: 'tree', label: 'Promenade Courtyard Tree E', position: { x: 45.5, z: -18.0 }, rotationY: 1.1 },
  { id: 'env-tree-8', kind: 'tree', label: 'North Park Tree West', position: { x: -4.0, z: -56.0 }, rotationY: 0.3 },
  { id: 'env-tree-9', kind: 'tree', label: 'North Park Tree East', position: { x: 4.0, z: -56.0 }, rotationY: 1.7 },
  { id: 'env-tree-11', kind: 'tree', label: 'South Courtyard Tree W', position: { x: -45.5, z: 18.0 }, rotationY: 0.8 },
  { id: 'env-tree-12', kind: 'tree', label: 'South Courtyard Tree E', position: { x: 45.5, z: 18.0 }, rotationY: 2.1 },

  // 6b. Transit Bus Stops — 4 evenly spaced mirrored pairs (NW, NE, SW, SE), 2 stops per side on North & South Blvd, max 2 per crossroad
  { id: 'env-busstop-north-w-n', kind: 'bus-stop', label: 'North Blvd West Westbound Stop', position: { x: -45.5, z: -44.15 }, rotationY: 0 },
  { id: 'env-busstop-north-w-s', kind: 'bus-stop', label: 'North Blvd West Eastbound Stop', position: { x: -45.5, z: -27.85 }, rotationY: Math.PI },
  { id: 'env-busstop-north-e-n', kind: 'bus-stop', label: 'North Blvd East Westbound Stop', position: { x: 45.5, z: -44.15 }, rotationY: 0 },
  { id: 'env-busstop-north-e-s', kind: 'bus-stop', label: 'North Blvd East Eastbound Stop', position: { x: 45.5, z: -27.85 }, rotationY: Math.PI },
  { id: 'env-busstop-south-w-n', kind: 'bus-stop', label: 'South Blvd West Westbound Stop', position: { x: -45.5, z: 27.85 }, rotationY: 0 },
  { id: 'env-busstop-south-w-s', kind: 'bus-stop', label: 'South Blvd West Eastbound Stop', position: { x: -45.5, z: 44.15 }, rotationY: Math.PI },
  { id: 'env-busstop-south-e-n', kind: 'bus-stop', label: 'South Blvd East Westbound Stop', position: { x: 45.5, z: 27.85 }, rotationY: 0 },
  { id: 'env-busstop-south-e-s', kind: 'bus-stop', label: 'South Blvd East Eastbound Stop', position: { x: 45.5, z: 44.15 }, rotationY: Math.PI },

  // 7. Synchronized Individual Corner Traffic Signals (4 flush corner poles at ±5.01m around each intersection)
  ...(
    [
      { slug: '1w-main', label: '1st Ave & Main', x: -63.5, z: 0.0 },
      { slug: 'wc-main', label: 'West Central & Main', x: -27.5, z: 0.0 },
      { slug: 'ec-main', label: 'East Central & Main', x: 27.5, z: 0.0 },
      { slug: '4e-main', label: '4th Ave & Main', x: 63.5, z: 0.0 },
      { slug: '1w-north', label: '1st Ave & North', x: -63.5, z: -36.0 },
      { slug: 'wc-north', label: 'West Central & North', x: -27.5, z: -36.0 },
      { slug: 'ec-north', label: 'East Central & North', x: 27.5, z: -36.0 },
      { slug: '4e-north', label: '4th Ave & North', x: 63.5, z: -36.0 },
      { slug: '1w-south', label: '1st Ave & South', x: -63.5, z: 36.0 },
      { slug: 'wc-south', label: 'West Central & South', x: -27.5, z: 36.0 },
      { slug: 'ec-south', label: 'East Central & South', x: 27.5, z: 36.0 },
      { slug: '4e-south', label: '4th Ave & South', x: 63.5, z: 36.0 },
    ] as const
  ).flatMap((inter): StreetTarget[] => [
    {
      id: `env-tl-${inter.slug}-se`,
      kind: 'traffic-light',
      label: `Signal · ${inter.label} (SE)`,
      position: { x: Math.round((inter.x + 5.01) * 100) / 100, z: Math.round((inter.z + 5.01) * 100) / 100 },
      rotationY: 0,
    },
    {
      id: `env-tl-${inter.slug}-sw`,
      kind: 'traffic-light',
      label: `Signal · ${inter.label} (SW)`,
      position: { x: Math.round((inter.x - 5.01) * 100) / 100, z: Math.round((inter.z + 5.01) * 100) / 100 },
      rotationY: -Math.PI / 2,
    },
    {
      id: `env-tl-${inter.slug}-nw`,
      kind: 'traffic-light',
      label: `Signal · ${inter.label} (NW)`,
      position: { x: Math.round((inter.x - 5.01) * 100) / 100, z: Math.round((inter.z - 5.01) * 100) / 100 },
      rotationY: Math.PI,
    },
    {
      id: `env-tl-${inter.slug}-ne`,
      kind: 'traffic-light',
      label: `Signal · ${inter.label} (NE)`,
      position: { x: Math.round((inter.x + 5.01) * 100) / 100, z: Math.round((inter.z - 5.01) * 100) / 100 },
      rotationY: Math.PI / 2,
    },
  ]),
];

function withCorridorScenery(targets: StreetTarget[]): StreetTarget[] {
  return [
    ...targets.map((t) => ({
      ...t,
      position: { ...t.position },
      hiddenSidewalks: t.hiddenSidewalks ? [...t.hiddenSidewalks] : undefined,
      hiddenCrosswalks: t.hiddenCrosswalks ? [...t.hiddenCrosswalks] : undefined,
    })),
    ...CORRIDOR_SCENERY_TARGETS.map((t) => ({
      ...t,
      position: { ...t.position },
      hiddenSidewalks: t.hiddenSidewalks ? [...t.hiddenSidewalks] : undefined,
      hiddenCrosswalks: t.hiddenCrosswalks ? [...t.hiddenCrosswalks] : undefined,
    })),
  ];
}

export const SCENE_PRESETS: ScenePreset[] = [
  {
    id: 'highway-cobra',
    name: 'Highway Cobra-Head',
    subtitle: '8m pole · 22° tilt · 48° cone · 4000K LED',
    cameraPreset: 'perspective',
    fixtures: [
      {
        id: 'fix-1',
        name: 'Light 1',
        enabled: true,
        position: { x: -2.0, z: -3.2 },
        height: 8.0,
        tiltAngle: 22,
        yawAngle: 0,
        angleRange: 48,
        lumens: 14000,
        kelvin: 4000,
        useCustomColor: false,
        customColor: '#fff2e0',
      },
    ],
    targets: withCorridorScenery([
      { id: 'tgt-1', kind: 'sedan', label: 'Sedan Eastbound', position: { x: 1.6, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#3b526b' },
      { id: 'tgt-4', kind: 'sedan', label: 'Sedan Westbound', position: { x: 14.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#8a2b32' },
      { id: 'tgt-5', kind: 'van', label: 'Roundabout Van', position: { x: 0, z: -29.25 }, rotationY: 0, motion: 'drive', color: '#e2e8f0' },
      { id: 'tgt-6', kind: 'bus', label: 'City Transit Bus', position: { x: -25.35, z: -18.0 }, rotationY: Math.PI / 2, motion: 'drive' },
      { id: 'tgt-7', kind: 'motorcycle', label: 'South Blvd Moto', position: { x: 0, z: 33.85 }, rotationY: Math.PI, motion: 'drive', color: '#b91c1c' },
      { id: 'tgt-21', kind: 'bike', label: 'Main St West Cyclist', position: { x: -45.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#0ea5e9' },
      { id: 'tgt-22', kind: 'bike', label: 'Civic Mid Cyclist', position: { x: -5.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#10b981' },
      { id: 'tgt-23', kind: 'bike', label: 'South Blvd Cyclist', position: { x: 45.5, z: 38.15 }, rotationY: 0, motion: 'drive', color: '#f59e0b' },
      { id: 'tgt-24', kind: 'bike', label: 'West Central Cyclist', position: { x: -29.65, z: 18.0 }, rotationY: -Math.PI / 2, motion: 'drive', color: '#6366f1' },
      { id: 'tgt-25', kind: 'motorcycle', label: 'Main St Sport Moto', position: { x: -11.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#1d4ed8' },
      { id: 'tgt-26', kind: 'motorcycle', label: 'East Central Moto', position: { x: 25.35, z: -50.0 }, rotationY: -Math.PI / 2, motion: 'drive', color: '#0f766e' },
      { id: 'tgt-27', kind: 'sedan', label: 'Main St East Sedan', position: { x: 45.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#1e3a5f' },
      { id: 'tgt-28', kind: 'sedan', label: 'North Blvd Taxi', position: { x: -45.5, z: -33.85 }, rotationY: 0, motion: 'drive', color: '#d97706' },
      { id: 'tgt-29', kind: 'sedan', label: 'South Blvd Sedan', position: { x: -45.5, z: 38.15 }, rotationY: 0, motion: 'drive', color: '#334155' },
      { id: 'tgt-30', kind: 'sedan', label: '4th Ave Sedan', position: { x: 65.65, z: -18.0 }, rotationY: Math.PI / 2, motion: 'drive', color: '#0f766e' },
      { id: 'tgt-31', kind: 'van', label: 'Main St Delivery Van', position: { x: -45.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#f8fafc' },
      { id: 'tgt-32', kind: 'van', label: '1st Ave Courier Van', position: { x: -65.65, z: 50.0 }, rotationY: -Math.PI / 2, motion: 'drive', color: '#475569' },
      { id: 'tgt-33', kind: 'truck', label: 'Main St Cargo Truck', position: { x: 45.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#2b4c7e' },
      { id: 'tgt-34', kind: 'truck', label: 'East Central Freight Truck', position: { x: 29.65, z: 18.0 }, rotationY: Math.PI / 2, motion: 'drive', color: '#991b1b' },
      { id: 'tgt-35', kind: 'bus', label: 'East Central Express Bus', position: { x: 25.35, z: -18.0 }, rotationY: -Math.PI / 2, motion: 'drive' },
      { id: 'tgt-44', kind: 'bus', label: 'Main St Westbound Bus', position: { x: 6.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive' },
      { id: 'tgt-45', kind: 'bus', label: 'Main St Eastbound Bus', position: { x: -16.0, z: 2.15 }, rotationY: 0, motion: 'drive' },
      { id: 'tgt-46', kind: 'bus', label: 'South Blvd Transit Bus', position: { x: 10.0, z: 38.15 }, rotationY: 0, motion: 'drive' },
      { id: 'tgt-36', kind: 'sedan', label: 'Main St Far West Sedan', position: { x: -76.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#2563eb' },
      { id: 'tgt-37', kind: 'sedan', label: 'Main St Far East Sedan', position: { x: 76.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#475569' },
      { id: 'tgt-38', kind: 'sedan', label: 'North Blvd East Sedan', position: { x: 45.5, z: -33.85 }, rotationY: 0, motion: 'drive', color: '#7c2d12' },
      { id: 'tgt-39', kind: 'van', label: 'North Blvd West Van', position: { x: -45.5, z: -38.15 }, rotationY: Math.PI, motion: 'drive', color: '#cbd5e1' },
      { id: 'tgt-40', kind: 'sedan', label: 'South Blvd Mid Sedan', position: { x: 0.0, z: 38.15 }, rotationY: 0, motion: 'drive', color: '#0f4c5c' },
      { id: 'tgt-41', kind: 'sedan', label: 'South Blvd Westbound Sedan', position: { x: -45.5, z: 33.85 }, rotationY: Math.PI, motion: 'drive', color: '#374151' },
      { id: 'tgt-42', kind: 'sedan', label: '1st Ave Northbound Sedan', position: { x: -61.35, z: 18.0 }, rotationY: Math.PI / 2, motion: 'drive', color: '#1e293b' },
      { id: 'tgt-43', kind: 'van', label: '4th Ave Southbound Van', position: { x: 61.35, z: 18.0 }, rotationY: -Math.PI / 2, motion: 'drive', color: '#94a3b8' },
      { id: 'tgt-2', kind: 'pedestrian', label: 'West Central Walker', position: { x: -21.55, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#c26d38' },
      { id: 'tgt-8', kind: 'pedestrian', label: 'South Blvd Walker', position: { x: 21.55, z: 30.05 }, rotationY: Math.PI, motion: 'walk', color: '#2563eb' },
      { id: 'tgt-9', kind: 'pedestrian', label: 'Main St South Stroller', position: { x: -4.5, z: 5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#0d9488' },
      { id: 'tgt-10', kind: 'pedestrian', label: 'Main St North Pedestrian', position: { x: 8.5, z: -5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#b91c1c' },
      { id: 'tgt-11', kind: 'pedestrian', label: 'East Central NW Walker', position: { x: 21.55, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#7c3aed' },
      { id: 'tgt-12', kind: 'pedestrian', label: 'West Central NW Walker', position: { x: -33.45, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#ca8a04' },
      { id: 'tgt-13', kind: 'pedestrian', label: 'East Central SE Walker', position: { x: 33.45, z: 5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#059669' },
      { id: 'tgt-14', kind: 'pedestrian', label: 'West Midtown Walker', position: { x: -21.55, z: 18.0 }, rotationY: Math.PI, motion: 'walk', color: '#475569' },
      { id: 'tgt-15', kind: 'pedestrian', label: 'East Midtown Walker', position: { x: 21.55, z: -18.0 }, rotationY: 0, motion: 'walk', color: '#db2777' },
      { id: 'tgt-16', kind: 'pedestrian', label: 'Roundabout NE Walker', position: { x: 7.85, z: -43.85 }, rotationY: -Math.PI / 4, motion: 'walk', color: '#ea580c' },
      { id: 'tgt-17', kind: 'pedestrian', label: 'Roundabout SW Walker', position: { x: -7.85, z: -28.15 }, rotationY: Math.PI * 0.75, motion: 'walk', color: '#0284c7' },
      { id: 'tgt-18', kind: 'pedestrian', label: 'South Promenade Walker', position: { x: -12.0, z: 41.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#65a30d' },
      { id: 'tgt-19', kind: 'pedestrian', label: '1st Ave SE Walker', position: { x: -57.55, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#9333ea' },
      { id: 'tgt-20', kind: 'pedestrian', label: '4th Ave NW Walker', position: { x: 57.55, z: -5.95 }, rotationY: Math.PI, motion: 'walk', color: '#dc2626' },
      { id: 'tgt-47', kind: 'pedestrian', label: 'Main St Commuter A', position: { x: -10.0, z: -5.95 }, rotationY: Math.PI, motion: 'walk', color: '#0f766e' },
      { id: 'tgt-48', kind: 'pedestrian', label: 'Main St Commuter B', position: { x: 11.5, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#be123c' },
      { id: 'tgt-49', kind: 'pedestrian', label: 'Main St West Stroller', position: { x: -42.0, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#1d4ed8' },
      { id: 'tgt-50', kind: 'pedestrian', label: 'Main St East Stroller', position: { x: 13.2, z: -5.95 }, rotationY: Math.PI, motion: 'walk', color: '#c2410c' },
      { id: 'tgt-51', kind: 'pedestrian', label: 'North Blvd West Walker', position: { x: -14.0, z: -5.95 }, rotationY: Math.PI, motion: 'walk', color: '#4f46e5' },
      { id: 'tgt-52', kind: 'pedestrian', label: 'North Blvd East Walker', position: { x: 42.0, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#047857' },
      { id: 'tgt-53', kind: 'pedestrian', label: 'South Blvd West Walker', position: { x: 42.0, z: 5.95 }, rotationY: Math.PI, motion: 'walk', color: '#b45309' },
      { id: 'tgt-54', kind: 'pedestrian', label: 'South Blvd East Walker', position: { x: -42.0, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#6d28d9' },
      { id: 'tgt-55', kind: 'pedestrian', label: 'West Central South Walker', position: { x: -33.45, z: 18.0 }, rotationY: Math.PI / 2, motion: 'walk', color: '#0369a1' },
      { id: 'tgt-56', kind: 'pedestrian', label: 'East Central North Walker', position: { x: 33.45, z: -18.0 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#9d174d' },
      { id: 'tgt-57', kind: 'pedestrian', label: '1st Ave North Walker', position: { x: -69.45, z: -18.0 }, rotationY: Math.PI / 2, motion: 'walk', color: '#15803d' },
      { id: 'tgt-58', kind: 'pedestrian', label: '4th Ave South Walker', position: { x: 69.45, z: 18.0 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#7e22ce' },
      { id: 'tgt-3', kind: 'bollard', label: 'Curb Bollard', position: { x: -6.5, z: -4.6 }, rotationY: 0 },
    ]),
  },
  {
    id: 'narrow-beam',
    name: 'Collimated Spot (0–6°)',
    subtitle: 'Industrial test yard · warehouses · narrow 5° spot',
    cameraPreset: 'perspective',
    fixtures: [
      {
        id: 'fix-1',
        name: 'Spot Mast',
        enabled: true,
        position: { x: -4.0, z: -4.6 },
        height: 10.0,
        tiltAngle: 26,
        yawAngle: 25,
        angleRange: 5,
        lumens: 7500,
        kelvin: 5600,
        useCustomColor: false,
        customColor: '#eef5ff',
      },
    ],
    targets: [
      // Dedicated industrial test strip with turnaround bulb
      { id: 'nb-r1', kind: 'road-2lane', label: 'Test Strip West', position: { x: -16, z: 0 }, rotationY: 0, length: 12 },
      { id: 'nb-r2', kind: 'road-2lane', label: 'Test Strip Mid', position: { x: -4, z: 0 }, rotationY: 0, length: 12 },
      { id: 'nb-r3', kind: 'road-2lane', label: 'Test Strip East', position: { x: 8, z: 0 }, rotationY: 0, length: 12 },
      { id: 'nb-dead', kind: 'road-deadend', label: 'Test Yard Turnaround', position: { x: 20, z: 0 }, rotationY: 0 },
      { id: 'nb-lot', kind: 'parking-lot', label: 'Loading Apron', position: { x: -8, z: -15.5 }, rotationY: 0 },
      // Warehouses, garage, crates, gas station
      { id: 'nb-wh1', kind: 'building-warehouse', label: 'Optics Warehouse N', position: { x: 10, z: -13.5 }, rotationY: 0 },
      { id: 'nb-wh2', kind: 'building-warehouse', label: 'Logistics Depot S', position: { x: -11, z: 13.5 }, rotationY: Math.PI },
      { id: 'nb-gar', kind: 'building-garage', label: 'Service Garage S', position: { x: 6, z: 13.5 }, rotationY: Math.PI },
      { id: 'nb-cr1', kind: 'crate', label: 'Calibration Crate 1', position: { x: 2.2, z: -5.4 }, rotationY: 0.35 },
      { id: 'nb-cr2', kind: 'crate', label: 'Calibration Crate 2', position: { x: 4.0, z: -5.8 }, rotationY: -0.2 },
      { id: 'nb-bol', kind: 'bollard', label: 'Yard Bollard', position: { x: -2.0, z: 4.8 }, rotationY: 0 },
      { id: 'nb-t1', kind: 'tree', label: 'Perimeter Pine 1', position: { x: 20.5, z: -10.5 }, rotationY: 0.4 },
      { id: 'nb-t2', kind: 'tree', label: 'Perimeter Pine 2', position: { x: 20.5, z: 10.5 }, rotationY: 2.1 },
      // Animated vehicles & pedestrians
      { id: 'nb-trk1', kind: 'truck', label: 'Cargo Truck', position: { x: -12, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#2b4c7e' },
      { id: 'nb-van1', kind: 'van', label: 'Optics Van', position: { x: 10, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#e2e8f0' },
      { id: 'nb-sed1', kind: 'sedan', label: 'Inspector Sedan', position: { x: -1.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#334155' },
      { id: 'nb-bk1', kind: 'bike', label: 'Yard Cyclist', position: { x: 4.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#0ea5e9' },
      { id: 'nb-p1', kind: 'pedestrian', label: 'Technician North', position: { x: -6.0, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#2563eb' },
      { id: 'nb-p2', kind: 'pedestrian', label: 'Technician South', position: { x: 6.5, z: 5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#d97706' },
    ],
  },
  {
    id: 'plaza-globe',
    name: '360° Full-Sphere Globe',
    subtitle: 'Historic cobble square · 4.5m full-circle 2700K globe',
    cameraPreset: 'perspective',
    fixtures: [
      {
        id: 'fix-1',
        name: 'Plaza Globe',
        enabled: true,
        position: { x: 0, z: -4.8 },
        height: 4.5,
        tiltAngle: 0,
        yawAngle: 0,
        angleRange: 180,
        lumens: 9500,
        kelvin: 2700,
        useCustomColor: false,
        customColor: '#ffd4a3',
      },
    ],
    targets: [
      // Dedicated civic square with compact road + crosswalk
      { id: 'pg-r1', kind: 'road-2lane', label: 'Square West Road', position: { x: -15, z: 0 }, rotationY: 0, length: 12 },
      { id: 'pg-r2', kind: 'road-2lane', label: 'Square Approach W', position: { x: -6, z: 0 }, rotationY: 0, length: 6 },
      { id: 'pg-cw', kind: 'road-crosswalk', label: 'Square Crosswalk', position: { x: 0, z: 0 }, rotationY: 0 },
      { id: 'pg-r3', kind: 'road-2lane', label: 'Square Approach E', position: { x: 6, z: 0 }, rotationY: 0, length: 6 },
      { id: 'pg-r4', kind: 'road-2lane', label: 'Square East Road', position: { x: 15, z: 0 }, rotationY: 0, length: 12 },
      // Wide cobble pedestrian square north & south
      { id: 'pg-plz-n1', kind: 'path-cobble', label: 'North Plaza W', position: { x: -6, z: -9.5 }, rotationY: 0 },
      { id: 'pg-plz-n2', kind: 'path-cobble', label: 'North Plaza Center', position: { x: 0, z: -9.5 }, rotationY: 0 },
      { id: 'pg-plz-n3', kind: 'path-cobble', label: 'North Plaza E', position: { x: 6, z: -9.5 }, rotationY: 0 },
      { id: 'pg-plz-s1', kind: 'path-cobble', label: 'South Plaza W', position: { x: -6, z: 9.5 }, rotationY: 0 },
      { id: 'pg-plz-s2', kind: 'path-cobble', label: 'South Plaza Center', position: { x: 0, z: 9.5 }, rotationY: 0 },
      { id: 'pg-plz-s3', kind: 'path-cobble', label: 'South Plaza E', position: { x: 6, z: 9.5 }, rotationY: 0 },
      // Civic buildings, seating, trees, bollards
      { id: 'pg-lib', kind: 'building-library', label: 'Square Library', position: { x: -9.5, z: -17.5 }, rotationY: 0 },
      { id: 'pg-th', kind: 'building-theater', label: 'Old Town Theater', position: { x: 8.5, z: -17.5 }, rotationY: 0 },
      { id: 'pg-cafe', kind: 'building-cafe', label: 'Plaza Bakery', position: { x: -9.0, z: 16.5 }, rotationY: Math.PI },
      { id: 'pg-bank', kind: 'building-bank', label: 'Corner Bank', position: { x: 8.5, z: 17.5 }, rotationY: Math.PI },
      { id: 'pg-bn1', kind: 'bench', label: 'Square Bench N', position: { x: -3.2, z: -11.2 }, rotationY: 0 },
      { id: 'pg-bn2', kind: 'bench', label: 'Square Bench S', position: { x: 3.2, z: 11.2 }, rotationY: Math.PI },
      { id: 'pg-t1', kind: 'tree', label: 'Plaza Oak NW', position: { x: -13.5, z: -9.5 }, rotationY: 0.4 },
      { id: 'pg-t2', kind: 'tree', label: 'Plaza Oak NE', position: { x: 13.5, z: -9.5 }, rotationY: 1.7 },
      { id: 'pg-t3', kind: 'tree', label: 'Plaza Oak SW', position: { x: -13.5, z: 9.5 }, rotationY: 2.3 },
      { id: 'pg-t4', kind: 'tree', label: 'Plaza Oak SE', position: { x: 13.5, z: 9.5 }, rotationY: 3.1 },
      { id: 'pg-bol1', kind: 'bollard', label: 'Plaza Bollard 1', position: { x: 3.5, z: -5.2 }, rotationY: 0 },
      { id: 'pg-bol2', kind: 'bollard', label: 'Plaza Bollard 2', position: { x: -3.5, z: 5.2 }, rotationY: 0 },
      // Animated vehicles & pedestrians
      { id: 'pg-sed1', kind: 'sedan', label: 'Square Sedan', position: { x: -10, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#8a2b32' },
      { id: 'pg-bus1', kind: 'bus', label: 'Old Town Shuttle', position: { x: 10, z: -2.15 }, rotationY: Math.PI, motion: 'drive' },
      { id: 'pg-bk1', kind: 'bike', label: 'Plaza Cyclist', position: { x: 3.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#10b981' },
      { id: 'pg-p1', kind: 'pedestrian', label: 'North Plaza Stroller', position: { x: -2.8, z: -6.2 }, rotationY: Math.PI / 2, motion: 'walk', color: '#c26d38' },
      { id: 'pg-p2', kind: 'pedestrian', label: 'South Plaza Walker', position: { x: 6.5, z: 5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#2563eb' },
      { id: 'pg-p3', kind: 'pedestrian', label: 'Library Visitor', position: { x: -10.5, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#7c3aed' },
      { id: 'pg-p4', kind: 'pedestrian', label: 'Bakery Visitor', position: { x: -8.0, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#059669' },
    ],
  },
  {
    id: 'dual-corridor',
    name: 'Dual Opposing Poles',
    subtitle: 'Apartment avenue · warm 2800K vs cool 5200K beams',
    cameraPreset: 'top',
    fixtures: [
      {
        id: 'fix-1',
        name: 'West Pole (Warm)',
        enabled: true,
        position: { x: -7.5, z: -4.8 },
        height: 7.5,
        tiltAngle: 24,
        yawAngle: 12,
        angleRange: 54,
        lumens: 11500,
        kelvin: 2800,
        useCustomColor: false,
        customColor: '#ffd9b0',
      },
      {
        id: 'fix-2',
        name: 'East Pole (Cool)',
        enabled: true,
        position: { x: 7.5, z: 4.8 },
        height: 8.5,
        tiltAngle: 24,
        yawAngle: -168,
        angleRange: 54,
        lumens: 12500,
        kelvin: 5200,
        useCustomColor: false,
        customColor: '#edf4ff',
      },
    ],
    targets: [
      // Dedicated residential avenue flanked by opposing shops & apartments
      { id: 'dc-r1', kind: 'road-2lane', label: 'Avenue Far West', position: { x: -24, z: 0 }, rotationY: 0, length: 12 },
      { id: 'dc-cw1', kind: 'road-crosswalk', label: 'West Crosswalk', position: { x: -15, z: 0 }, rotationY: 0 },
      { id: 'dc-r2', kind: 'road-2lane', label: 'Avenue Mid West', position: { x: -6, z: 0 }, rotationY: 0, length: 12 },
      { id: 'dc-r3', kind: 'road-2lane', label: 'Avenue Mid East', position: { x: 6, z: 0 }, rotationY: 0, length: 12 },
      { id: 'dc-cw2', kind: 'road-crosswalk', label: 'East Crosswalk', position: { x: 15, z: 0 }, rotationY: 0 },
      { id: 'dc-r4', kind: 'road-2lane', label: 'Avenue Far East', position: { x: 24, z: 0 }, rotationY: 0, length: 12 },
      // North & South streetwall
      { id: 'dc-ap1', kind: 'building-apartments', label: 'North Flats W', position: { x: -12, z: -14.0 }, rotationY: 0 },
      { id: 'dc-com1', kind: 'building-commercial', label: 'North Market', position: { x: 0, z: -13.0 }, rotationY: 0 },
      { id: 'dc-ap2', kind: 'building-apartments', label: 'North Flats E', position: { x: 12, z: -14.0 }, rotationY: 0 },
      { id: 'dc-rh1', kind: 'building-rowhouse', label: 'South Rowhouse W', position: { x: -11, z: 13.5 }, rotationY: Math.PI },
      { id: 'dc-ho1', kind: 'building-hotel', label: 'Avenue Hotel', position: { x: 1, z: 14.0 }, rotationY: Math.PI },
      { id: 'dc-rh2', kind: 'building-rowhouse', label: 'South Rowhouse E', position: { x: 13, z: 13.5 }, rotationY: Math.PI },
      { id: 'dc-bs1', kind: 'bus-stop', label: 'Westbound Stop', position: { x: -2.0, z: -8.15 }, rotationY: 0 },
      { id: 'dc-bs2', kind: 'bus-stop', label: 'Eastbound Stop', position: { x: 2.0, z: 8.15 }, rotationY: Math.PI },
      { id: 'dc-t1', kind: 'tree', label: 'Avenue Tree W', position: { x: -22, z: -10.5 }, rotationY: 0.4 },
      { id: 'dc-t2', kind: 'tree', label: 'Avenue Tree E', position: { x: 22, z: 10.5 }, rotationY: 1.9 },
      // Animated vehicles & pedestrians
      { id: 'dc-sed1', kind: 'sedan', label: 'Eastbound Sedan', position: { x: -14, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#1e40af' },
      { id: 'dc-sed2', kind: 'sedan', label: 'Westbound Sedan', position: { x: 12, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#8a2b32' },
      { id: 'dc-van1', kind: 'van', label: 'Express Van', position: { x: 2, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#e2e8f0' },
      { id: 'dc-moto1', kind: 'motorcycle', label: 'Sport Moto', position: { x: -6, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#0f766e' },
      { id: 'dc-p1', kind: 'pedestrian', label: 'North Walker', position: { x: -11.0, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#2563eb' },
      { id: 'dc-p2', kind: 'pedestrian', label: 'South Walker', position: { x: 11.5, z: 5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#0d9488' },
      { id: 'dc-p3', kind: 'pedestrian', label: 'Commuter', position: { x: 15.0, z: -5.95 }, rotationY: Math.PI, motion: 'walk', color: '#b91c1c' },
    ],
  },
  {
    id: 'low-bollard',
    name: 'Low Grazing Bollard',
    subtitle: 'Twilight park trail · bikeway · 1.3m 2200K bollard',
    cameraPreset: 'side',
    fixtures: [
      {
        id: 'fix-1',
        name: 'Sidewalk Bollard',
        enabled: true,
        position: { x: -6.0, z: -4.8 },
        height: 1.3,
        tiltAngle: 62,
        yawAngle: 35,
        angleRange: 42,
        lumens: 3200,
        kelvin: 2200,
        useCustomColor: false,
        customColor: '#ffb870',
      },
    ],
    targets: [
      // Dedicated quiet park access road + bikeway + gravel trail
      { id: 'lb-r1', kind: 'road-2lane', label: 'Park Lane W', position: { x: -14, z: 0 }, rotationY: 0, length: 12 },
      { id: 'lb-r2', kind: 'road-2lane', label: 'Park Lane Mid W', position: { x: -5.5, z: 0 }, rotationY: 0, length: 5 },
      { id: 'lb-cw', kind: 'road-crosswalk', label: 'Trail Crossing', position: { x: 0, z: 0 }, rotationY: 0 },
      { id: 'lb-r3', kind: 'road-2lane', label: 'Park Lane Mid E', position: { x: 5.5, z: 0 }, rotationY: 0, length: 5 },
      { id: 'lb-r4', kind: 'road-2lane', label: 'Park Lane E', position: { x: 14, z: 0 }, rotationY: 0, length: 12 },
      { id: 'lb-tr1', kind: 'path-gravel', label: 'Park Trail W', position: { x: -8, z: -10.0 }, rotationY: 0 },
      { id: 'lb-tr2', kind: 'path-gravel', label: 'Park Trail E', position: { x: 8, z: -10.0 }, rotationY: 0 },
      { id: 'lb-bk1', kind: 'path-bike', label: 'Park Bikeway W', position: { x: -8, z: 10.2 }, rotationY: 0 },
      { id: 'lb-bk2', kind: 'path-bike', label: 'Park Bikeway E', position: { x: 8, z: 10.2 }, rotationY: 0 },
      { id: 'lb-kiosk', kind: 'building-kiosk', label: 'Park Kiosk', position: { x: 0, z: -14.8 }, rotationY: 0 },
      { id: 'lb-bn1', kind: 'bench', label: 'Trail Bench W', position: { x: -5.5, z: -12.2 }, rotationY: 0 },
      { id: 'lb-bn2', kind: 'bench', label: 'Trail Bench E', position: { x: 5.5, z: -12.2 }, rotationY: 0 },
      { id: 'lb-h1', kind: 'hedge', label: 'Trail Hedge W', position: { x: -11.5, z: -8.0 }, rotationY: 0 },
      { id: 'lb-h2', kind: 'hedge', label: 'Trail Hedge E', position: { x: 11.5, z: -8.0 }, rotationY: 0 },
      { id: 'lb-t1', kind: 'tree', label: 'Park Oak 1', position: { x: -14.5, z: -12.5 }, rotationY: 0.4 },
      { id: 'lb-t2', kind: 'tree', label: 'Park Oak 2', position: { x: -3.5, z: -16.0 }, rotationY: 1.4 },
      { id: 'lb-t3', kind: 'tree', label: 'Park Oak 3', position: { x: 12.5, z: -13.5 }, rotationY: 2.3 },
      { id: 'lb-t4', kind: 'tree', label: 'South Pine 1', position: { x: -11.5, z: 14.5 }, rotationY: 0.8 },
      { id: 'lb-t5', kind: 'tree', label: 'South Pine 2', position: { x: 10.5, z: 14.5 }, rotationY: 2.7 },
      { id: 'lb-b2', kind: 'bollard', label: 'Trail Bollard', position: { x: -1.5, z: -4.8 }, rotationY: 0 },
      // Animated vehicles & pedestrians
      { id: 'lb-sed1', kind: 'sedan', label: 'Park Cruiser', position: { x: -9.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#0f4c5c' },
      { id: 'lb-bk-a', kind: 'bike', label: 'Evening Cyclist', position: { x: 9.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#f59e0b' },
      { id: 'lb-p1', kind: 'pedestrian', label: 'Trail Walker W', position: { x: -6.5, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#2563eb' },
      { id: 'lb-p2', kind: 'pedestrian', label: 'Trail Walker E', position: { x: 6.5, z: 5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#059669' },
      { id: 'lb-p3', kind: 'pedestrian', label: 'Kiosk Stroller', position: { x: -1.5, z: -5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#c26d38' },
    ],
  },
  {
    id: 'coastal-promenade',
    name: 'Waterfront Promenade',
    subtitle: '4-lane boulevard · bikeway · cobble plaza & parking',
    cameraPreset: 'perspective',
    fixtures: [
      {
        id: 'cp-fix-1',
        name: 'Boulevard Mast W',
        enabled: true,
        position: { x: -10.5, z: -8.8 },
        height: 9.5,
        tiltAngle: 24,
        yawAngle: 0,
        angleRange: 52,
        lumens: 18500,
        kelvin: 4200,
        useCustomColor: false,
        customColor: '#eef5ff',
      },
      {
        id: 'cp-fix-2',
        name: 'Promenade Pole E',
        enabled: true,
        position: { x: 10.5, z: 9.2 },
        height: 7.5,
        tiltAngle: 18,
        yawAngle: 180,
        angleRange: 50,
        lumens: 13500,
        kelvin: 3000,
        useCustomColor: false,
        customColor: '#ffd9b0',
      },
      {
        id: 'cp-fix-3',
        name: 'Plaza Accent Bollard',
        enabled: true,
        position: { x: 0, z: 13.8 },
        height: 2.2,
        tiltAngle: 28,
        yawAngle: 0,
        angleRange: 62,
        lumens: 4200,
        kelvin: 2400,
        useCustomColor: false,
        customColor: '#ffc987',
      },
    ],
    targets: [
      // Wide 4-lane boulevard (width 16m, z: -8..+8) with central crosswalk
      { id: 'cp-rd-w3', kind: 'road-2lane', label: 'Boulevard West 3', position: { x: -31, z: 0 }, rotationY: 0, length: 12, lanesPerDirection: 2 },
      { id: 'cp-rd-w2', kind: 'road-2lane', label: 'Boulevard West 2', position: { x: -19, z: 0 }, rotationY: 0, length: 12, lanesPerDirection: 2 },
      { id: 'cp-rd-w1', kind: 'road-2lane', label: 'Boulevard West 1', position: { x: -8, z: 0 }, rotationY: 0, length: 10, lanesPerDirection: 2 },
      { id: 'cp-rd-cw', kind: 'road-crosswalk', label: 'Promenade Crosswalk', position: { x: 0, z: 0 }, rotationY: 0, lanesPerDirection: 2 },
      { id: 'cp-rd-e1', kind: 'road-2lane', label: 'Boulevard East 1', position: { x: 8, z: 0 }, rotationY: 0, length: 10, lanesPerDirection: 2 },
      { id: 'cp-rd-e2', kind: 'road-2lane', label: 'Boulevard East 2', position: { x: 19, z: 0 }, rotationY: 0, length: 12, lanesPerDirection: 2 },
      { id: 'cp-rd-e3', kind: 'road-2lane', label: 'Boulevard East 3', position: { x: 31, z: 0 }, rotationY: 0, length: 12, lanesPerDirection: 2 },
      // South bike lane & cobble promenade plaza
      { id: 'cp-bike-w', kind: 'path-bike', label: 'Bikeway West', position: { x: -18, z: 12.6 }, rotationY: 0 },
      { id: 'cp-bike-e', kind: 'path-bike', label: 'Bikeway East', position: { x: 18, z: 12.6 }, rotationY: 0 },
      { id: 'cp-plaza-c', kind: 'path-cobble', label: 'Harbor Plaza Center', position: { x: 0, z: 16.5 }, rotationY: 0 },
      { id: 'cp-plaza-w', kind: 'path-cobble', label: 'Harbor Plaza West', position: { x: -6, z: 16.5 }, rotationY: 0 },
      { id: 'cp-plaza-e', kind: 'path-cobble', label: 'Harbor Plaza East', position: { x: 6, z: 16.5 }, rotationY: 0 },
      { id: 'cp-walk-w', kind: 'path-sidewalk', label: 'Boardwalk West', position: { x: -18, z: 16.5 }, rotationY: 0 },
      { id: 'cp-walk-e', kind: 'path-sidewalk', label: 'Boardwalk East', position: { x: 18, z: 16.5 }, rotationY: 0 },
      { id: 'cp-trail-s', kind: 'path-gravel', label: 'Shoreline Trail', position: { x: 0, z: 22.8 }, rotationY: 0 },
      // North hotel/theater/cafe district + commuter parking lot
      { id: 'cp-lot', kind: 'parking-lot', label: 'Waterfront Lot', position: { x: -20, z: -20.5 }, rotationY: 0 },
      { id: 'cp-bldg-theater', kind: 'building-theater', label: 'Bayview Theater', position: { x: 3.5, z: -18.5 }, rotationY: 0 },
      { id: 'cp-bldg-hotel', kind: 'building-hotel', label: 'Harbor Hotel', position: { x: 16.5, z: -18.5 }, rotationY: 0 },
      { id: 'cp-bldg-cafe', kind: 'building-cafe', label: 'Boardwalk Roastery', position: { x: 27.5, z: -17.5 }, rotationY: 0 },
      { id: 'cp-bldg-kiosk', kind: 'building-kiosk', label: 'Ticket Kiosk', position: { x: -8.5, z: 20.5 }, rotationY: Math.PI },
      // Promenade greenery & seating
      { id: 'cp-bn-1', kind: 'bench', label: 'Plaza Bench W', position: { x: -3.2, z: 19.2 }, rotationY: Math.PI },
      { id: 'cp-bn-2', kind: 'bench', label: 'Plaza Bench E', position: { x: 3.2, z: 19.2 }, rotationY: Math.PI },
      { id: 'cp-h-1', kind: 'hedge', label: 'Promenade Hedge W', position: { x: -12.5, z: 19.2 }, rotationY: 0 },
      { id: 'cp-h-2', kind: 'hedge', label: 'Promenade Hedge E', position: { x: 12.5, z: 19.2 }, rotationY: 0 },
      { id: 'cp-t-1', kind: 'tree', label: 'Harbor Tree W', position: { x: -24.5, z: 19.5 }, rotationY: 0.4 },
      { id: 'cp-t-2', kind: 'tree', label: 'Harbor Tree C', position: { x: 8.5, z: 21.0 }, rotationY: 1.7 },
      { id: 'cp-t-3', kind: 'tree', label: 'Harbor Tree E', position: { x: 24.5, z: 19.5 }, rotationY: 2.5 },
      { id: 'cp-t-4', kind: 'tree', label: 'Theater Oak', position: { x: -4.2, z: -16.0 }, rotationY: 0.9 },
      { id: 'cp-t-5', kind: 'tree', label: 'Hotel Oak', position: { x: 23.0, z: -14.5 }, rotationY: 2.1 },
      { id: 'cp-bol-1', kind: 'bollard', label: 'Plaza Bollard W', position: { x: -6.5, z: 14.0 }, rotationY: 0 },
      { id: 'cp-bol-2', kind: 'bollard', label: 'Plaza Bollard E', position: { x: 6.5, z: 14.0 }, rotationY: 0 },
      // Animated vehicles & pedestrians
      { id: 'cp-car-1', kind: 'sedan', label: 'Eastbound Sedan', position: { x: -14, z: 2.2 }, rotationY: 0, motion: 'drive', color: '#1e40af' },
      { id: 'cp-car-2', kind: 'van', label: 'Westbound Shuttle', position: { x: 13, z: -5.5 }, rotationY: Math.PI, motion: 'drive', color: '#e2e8f0' },
      { id: 'cp-car-3', kind: 'bus', label: 'Coastal Express Bus', position: { x: 4, z: 5.5 }, rotationY: 0, motion: 'drive' },
      { id: 'cp-car-4', kind: 'sedan', label: 'Harbor Taxi', position: { x: 20, z: -2.2 }, rotationY: Math.PI, motion: 'drive', color: '#d97706' },
      { id: 'cp-bike-1', kind: 'bike', label: 'Coastal Cyclist', position: { x: -10, z: 5.5 }, rotationY: 0, motion: 'drive', color: '#0ea5e9' },
      { id: 'cp-ped-1', kind: 'pedestrian', label: 'Plaza Stroller', position: { x: -6.0, z: 9.5 }, rotationY: 0, motion: 'walk', color: '#d97706' },
      { id: 'cp-ped-2', kind: 'pedestrian', label: 'North Sidewalk Walker', position: { x: 4.5, z: -9.5 }, rotationY: Math.PI, motion: 'walk', color: '#0d9488' },
      { id: 'cp-ped-3', kind: 'pedestrian', label: 'Boardwalk Walker', position: { x: 12.0, z: 9.5 }, rotationY: Math.PI, motion: 'walk', color: '#7c3aed' },
    ],
  },
  {
    id: 'campus-courtyard',
    name: 'University Quad',
    subtitle: 'Grand roundabout · civic halls · cobble walkways',
    cameraPreset: 'perspective',
    fixtures: [
      {
        id: 'cc-fix-1',
        name: 'Roundabout North',
        enabled: true,
        position: { x: 0, z: -10.8 },
        height: 8.5,
        tiltAngle: 20,
        yawAngle: 0,
        angleRange: 48,
        lumens: 15000,
        kelvin: 3800,
        useCustomColor: false,
        customColor: '#fff2df',
      },
      {
        id: 'cc-fix-2',
        name: 'Roundabout South',
        enabled: true,
        position: { x: 0, z: 10.8 },
        height: 8.5,
        tiltAngle: 20,
        yawAngle: 180,
        angleRange: 48,
        lumens: 15000,
        kelvin: 3800,
        useCustomColor: false,
        customColor: '#fff2df',
      },
      {
        id: 'cc-fix-3',
        name: 'Quad Globe NE',
        enabled: true,
        position: { x: 14.5, z: -14.5 },
        height: 4.5,
        tiltAngle: 0,
        yawAngle: 0,
        angleRange: 180,
        lumens: 8500,
        kelvin: 2700,
        useCustomColor: false,
        customColor: '#ffd4a3',
      },
      {
        id: 'cc-fix-4',
        name: 'Quad Spot SW',
        enabled: true,
        position: { x: -14.5, z: 14.5 },
        height: 7.0,
        tiltAngle: 28,
        yawAngle: 45,
        angleRange: 40,
        lumens: 11000,
        kelvin: 5000,
        useCustomColor: false,
        customColor: '#ebf3ff',
      },
    ],
    targets: [
      // Central grand roundabout + 4 cardinal roads
      { id: 'cc-rb', kind: 'road-roundabout', label: 'Quad Roundabout', position: { x: 0, z: 0 }, rotationY: 0 },
      { id: 'cc-rn-1', kind: 'road-2lane', label: 'North Ave 1', position: { x: 0, z: -14.5 }, rotationY: Math.PI / 2, length: 9 },
      { id: 'cc-rn-2', kind: 'road-crosswalk', label: 'North Crosswalk', position: { x: 0, z: -22 }, rotationY: Math.PI / 2 },
      { id: 'cc-rn-3', kind: 'road-2lane', label: 'North Ave 2', position: { x: 0, z: -29.5 }, rotationY: Math.PI / 2, length: 9 },
      { id: 'cc-rs-1', kind: 'road-2lane', label: 'South Ave 1', position: { x: 0, z: 14.5 }, rotationY: Math.PI / 2, length: 9 },
      { id: 'cc-rs-2', kind: 'road-crosswalk', label: 'South Crosswalk', position: { x: 0, z: 22 }, rotationY: Math.PI / 2 },
      { id: 'cc-rs-3', kind: 'road-2lane', label: 'South Ave 2', position: { x: 0, z: 29.5 }, rotationY: Math.PI / 2, length: 9 },
      { id: 'cc-rw-1', kind: 'road-2lane', label: 'West Ave 1', position: { x: -14.5, z: 0 }, rotationY: 0, length: 9 },
      { id: 'cc-rw-2', kind: 'road-crosswalk', label: 'West Crosswalk', position: { x: -22, z: 0 }, rotationY: 0 },
      { id: 'cc-rw-3', kind: 'road-2lane', label: 'West Ave 2', position: { x: -29.5, z: 0 }, rotationY: 0, length: 9 },
      { id: 'cc-re-1', kind: 'road-2lane', label: 'East Ave 1', position: { x: 14.5, z: 0 }, rotationY: 0, length: 9 },
      { id: 'cc-re-2', kind: 'road-crosswalk', label: 'East Crosswalk', position: { x: 22, z: 0 }, rotationY: 0 },
      { id: 'cc-re-3', kind: 'road-2lane', label: 'East Ave 2', position: { x: 29.5, z: 0 }, rotationY: 0, length: 9 },
      // 4 Distinct Campus Quadrants
      { id: 'cc-lib', kind: 'building-library', label: 'Main Library', position: { x: -20.5, z: -20.5 }, rotationY: Math.PI / 4 },
      { id: 'cc-civic', kind: 'building-civic', label: 'Founders Hall', position: { x: 20.5, z: -20.5 }, rotationY: -Math.PI / 4 },
      { id: 'cc-school', kind: 'building-school', label: 'Science Building', position: { x: -20.5, z: 20.5 }, rotationY: -Math.PI / 4 },
      { id: 'cc-apts', kind: 'building-apartments', label: 'Student Residence', position: { x: 20.5, z: 20.5 }, rotationY: Math.PI / 4 },
      // Diagonal cobble quads & benches
      { id: 'cc-plz-nw', kind: 'path-cobble', label: 'Library Plaza', position: { x: -13.5, z: -13.5 }, rotationY: Math.PI / 4 },
      { id: 'cc-plz-ne', kind: 'path-cobble', label: 'Founders Plaza', position: { x: 13.5, z: -13.5 }, rotationY: Math.PI / 4 },
      { id: 'cc-plz-sw', kind: 'path-cobble', label: 'Science Plaza', position: { x: -13.5, z: 13.5 }, rotationY: Math.PI / 4 },
      { id: 'cc-plz-se', kind: 'path-cobble', label: 'Residence Plaza', position: { x: 13.5, z: 13.5 }, rotationY: Math.PI / 4 },
      { id: 'cc-bn-nw', kind: 'bench', label: 'Library Bench', position: { x: -11.8, z: -15.2 }, rotationY: Math.PI / 4 },
      { id: 'cc-bn-ne', kind: 'bench', label: 'Founders Bench', position: { x: 15.2, z: -11.8 }, rotationY: -Math.PI / 4 },
      { id: 'cc-bn-sw', kind: 'bench', label: 'Science Bench', position: { x: -15.2, z: 11.8 }, rotationY: Math.PI * 0.75 },
      { id: 'cc-bn-se', kind: 'bench', label: 'Residence Bench', position: { x: 11.8, z: 15.2 }, rotationY: -Math.PI * 0.75 },
      { id: 'cc-t-1', kind: 'tree', label: 'Quad Oak NW', position: { x: -24.5, z: -12.5 }, rotationY: 0.4 },
      { id: 'cc-t-2', kind: 'tree', label: 'Quad Oak NE', position: { x: 12.5, z: -24.5 }, rotationY: 1.5 },
      { id: 'cc-t-3', kind: 'tree', label: 'Quad Oak SW', position: { x: -12.5, z: 24.5 }, rotationY: 2.3 },
      { id: 'cc-t-4', kind: 'tree', label: 'Quad Oak SE', position: { x: 24.5, z: 12.5 }, rotationY: 3.1 },
      { id: 'cc-h-1', kind: 'hedge', label: 'North Quad Hedge', position: { x: -14.5, z: -23.0 }, rotationY: Math.PI / 4 },
      { id: 'cc-h-2', kind: 'hedge', label: 'South Quad Hedge', position: { x: 14.5, z: 23.0 }, rotationY: Math.PI / 4 },
      // Animated campus traffic & students
      { id: 'cc-car-1', kind: 'sedan', label: 'Ring Sedan', position: { x: 0, z: 7.2 }, rotationY: 0, motion: 'drive', color: '#3b526b' },
      { id: 'cc-car-2', kind: 'van', label: 'Campus Shuttle', position: { x: -7.2, z: 0 }, rotationY: Math.PI / 2, motion: 'drive', color: '#f8fafc' },
      { id: 'cc-car-3', kind: 'bus', label: 'Campus Loop Bus', position: { x: 0, z: -7.2 }, rotationY: Math.PI, motion: 'drive' },
      { id: 'cc-bike-1', kind: 'bike', label: 'Student Cyclist', position: { x: 15.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#059669' },
      { id: 'cc-ped-1', kind: 'pedestrian', label: 'Library Student', position: { x: -14.5, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#2563eb' },
      { id: 'cc-ped-2', kind: 'pedestrian', label: 'Founders Student', position: { x: 14.5, z: -5.95 }, rotationY: Math.PI, motion: 'walk', color: '#b91c1c' },
      { id: 'cc-ped-3', kind: 'pedestrian', label: 'Quad Walker', position: { x: -5.95, z: 15.0 }, rotationY: 0, motion: 'walk', color: '#ca8a04' },
      { id: 'cc-ped-4', kind: 'pedestrian', label: 'Residence Walker', position: { x: 5.95, z: 15.0 }, rotationY: Math.PI, motion: 'walk', color: '#0d9488' },
    ],
  },
];

function isPointInsideRoadAsphalt(
  px: number,
  pz: number,
  t: StreetTarget,
): boolean {
  const dx = px - t.position.x;
  const dz = pz - t.position.z;
  const cos = Math.cos(t.rotationY);
  const sin = Math.sin(t.rotationY);
  const lx = dx * cos - dz * sin;
  const lz = dx * sin + dz * cos;

  switch (t.kind) {
    case 'road-2lane': {
      const halfL = t.length && t.length > 0 ? t.length * 0.5 : 4.0;
      const halfW = getStraightRoadWidth(t.lanesPerDirection) * 0.5;
      return Math.abs(lx) <= halfL + 0.04 && Math.abs(lz) <= halfW + 0.04;
    }
    case 'road-intersection':
      return Math.abs(lx) <= 4.54 && Math.abs(lz) <= 4.54;
    case 'road-crosswalk': {
      const halfW = getStraightRoadWidth(t.lanesPerDirection) * 0.5;
      return Math.abs(lx) <= 3.04 && Math.abs(lz) <= halfW + 0.04;
    }
    case 'road-turn-90': {
      const tm = getAdaptiveTurnMetrics(t.junctionAngle);
      const cx = lx - tm.pivotX;
      const cz = -(lz - tm.pivotZ);
      const r = Math.hypot(cx, cz);
      if (r < tm.rInner - 0.04 || r > tm.rOuter + 0.04) return false;
      const ang = Math.atan2(cz, cx);
      return ang >= tm.startAng - 0.02 && ang <= tm.endAng + 0.02;
    }
    case 'road-curve-45': {
      const cx = lx + 4.95;
      const cz = -(lz - 11.95);
      const r = Math.hypot(cx, cz);
      if (r < 9.46 || r > 18.54) return false;
      const ang = Math.atan2(cz, cx);
      return ang >= Math.PI / 4 - 0.02 && ang <= Math.PI / 2 + 0.02;
    }
    case 'road-roundabout':
      if (Math.hypot(lx, lz) <= 9.68) return true;
      return (
        (Math.abs(lx) <= 10.04 && Math.abs(lz) <= 4.54) ||
        (Math.abs(lz) <= 10.04 && Math.abs(lx) <= 4.54)
      );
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

export function isPointOnSidewalkSegment(
  px: number,
  pz: number,
  targets: StreetTarget[],
): boolean {
  for (const t of targets) {
    if (t.kind.startsWith('road-') && isPointInsideRoadAsphalt(px, pz, t)) {
      return false;
    }
  }

  for (const t of targets) {
    const dx = px - t.position.x;
    const dz = pz - t.position.z;
    const cos = Math.cos(t.rotationY);
    const sin = Math.sin(t.rotationY);
    const lx = dx * cos - dz * sin;
    const lz = dx * sin + dz * cos;
    const ax = Math.abs(lx);
    const az = Math.abs(lz);
    const hidden = t.hiddenSidewalks;

    if (t.kind === 'path-sidewalk') {
      if (ax <= 4.35 && az <= 1.85) return true;
      continue;
    }

    if (t.kind === 'road-2lane') {
      const halfL = t.length && t.length > 0 ? t.length * 0.5 : 4.0;
      const halfW = getStraightRoadWidth(t.lanesPerDirection) * 0.5;
      if (ax <= halfL + 0.35 && az >= halfW + 0.05 && az <= halfW + 3.05) {
        const key = lz < 0 ? 'north' : 'south';
        if (!hidden?.includes(key)) return true;
      }
    } else if (t.kind === 'road-crosswalk') {
      const halfW = getStraightRoadWidth(t.lanesPerDirection) * 0.5;
      if (ax <= 3.35 && az >= halfW + 0.05 && az <= halfW + 3.05) {
        const key = lz < 0 ? 'north' : 'south';
        if (!hidden?.includes(key)) return true;
      }
    } else if (t.kind === 'road-intersection') {
      if (ax >= 4.5 && ax <= 7.55 && az >= 4.5 && az <= 7.55 && !(ax < 4.74 && az < 4.74)) {
        const key = `${lz < 0 ? 'n' : 's'}${lx < 0 ? 'w' : 'e'}`;
        if (!hidden?.includes(key)) return true;
      }
    } else if (t.kind === 'road-turn-90') {
      const tm = getAdaptiveTurnMetrics(t.junctionAngle);
      const cx = lx - tm.pivotX;
      const cz = -(lz - tm.pivotZ);
      const r = Math.hypot(cx, cz);
      const ang = Math.atan2(cz, cx);
      if (ang >= tm.startAng - 0.05 && ang <= tm.endAng + 0.05) {
        if (r >= tm.rOuter + 0.1 && r <= tm.rOuter + 2.95 && !hidden?.includes('outer')) return true;
        if (r >= Math.max(0, tm.rInner - 2.95) && r <= tm.rInner - 0.12 && !hidden?.includes('inner')) return true;
      }
    } else if (t.kind === 'road-curve-45') {
      const cx = lx + 4.95;
      const cz = -(lz - 11.95);
      const r = Math.hypot(cx, cz);
      const ang = Math.atan2(cz, cx);
      if (ang >= Math.PI / 4 - 0.05 && ang <= Math.PI / 2 + 0.05) {
        if (r >= 6.6 && r <= 9.4 && !hidden?.includes('inner')) return true;
        if (r >= 18.6 && r <= 21.45 && !hidden?.includes('outer')) return true;
      }
    } else if (t.kind === 'road-roundabout') {
      const r = Math.hypot(lx, lz);
      if (r >= 9.7 && r <= 12.55) {
        const key = `${lz < 0 ? 'n' : 's'}${lx < 0 ? 'w' : 'e'}`;
        if (!hidden?.includes(key)) return true;
      }
    } else if (t.kind === 'road-culdesac') {
      const r = Math.hypot(lx, lz);
      if (r >= 6.1 && r <= 8.85 && !hidden?.includes('ring')) return true;
    } else if (t.kind === 'road-deadend') {
      if (lx >= -6.2 && lx <= -3.96 && az >= 4.55 && az <= 7.55 && !hidden?.includes('ring')) {
        return true;
      }
      const r = Math.hypot(lx, lz);
      if (lx >= -3.96 && r >= 6.1 && r <= 8.85 && !hidden?.includes('ring')) return true;
    }
  }

  return false;
}

/**
 * Generates an automatic 'Crossing' waypoint path when a pedestrian is placed
 * on a sidewalk segment near a `road-crosswalk` road tile:
 * walk along sidewalk to near curb -> pause at curb -> cross zebra stripes -> opposite sidewalk.
 */
export function generatePedestrianCrossingPath(
  pedPos: { x: number; z: number },
  targets: StreetTarget[],
  maxSearchDist = 16.0,
): CrossingWaypoint[] | null {
  if (!isPointOnSidewalkSegment(pedPos.x, pedPos.z, targets)) {
    return null;
  }

  let bestPath: CrossingWaypoint[] | null = null;
  let bestScore = Infinity;

  for (const cw of targets) {
    if (cw.kind !== 'road-crosswalk') continue;
    const centerDist = Math.hypot(pedPos.x - cw.position.x, pedPos.z - cw.position.z);
    if (centerDist > maxSearchDist) continue;

    const cos = Math.cos(cw.rotationY);
    const sin = Math.sin(cw.rotationY);
    const dx = pedPos.x - cw.position.x;
    const dz = pedPos.z - cw.position.z;
    const pedLx = dx * cos - dz * sin;
    const pedLz = dx * sin + dz * cos;

    // Crosswalk corridor approach spans roughly along the street block (-maxSearchDist..+maxSearchDist)
    if (Math.abs(pedLz) < 4.55) continue;

    const startSide = pedLz <= 0 ? -1 : 1;
    const destSide = -startSide;
    const lateralJitter = (Math.random() - 0.5) * 1.1;
    const laneLx = clamp(
      Math.abs(pedLx) > 1.85 ? Math.sign(pedLx) * 0.85 + lateralJitter : pedLx + lateralJitter * 0.65,
      -1.95,
      1.95,
    );

    const toWorld = (lx: number, lz: number) => ({
      x: Math.round((cw.position.x + lx * cos + lz * sin) * 100) / 100,
      z: Math.round((cw.position.z - lx * sin + lz * cos) * 100) / 100,
    });

    const curbStartW = toWorld(laneLx, startSide * 4.94);
    const curbEndW = toWorld(laneLx, destSide * 5.05);
    const exitWalkW = toWorld(laneLx, destSide * 5.95);

    // Ensure the sidewalk walk-up path to the near curb doesn't cut across an unmarked road
    let blockedByRoadway = false;
    for (const u of [0.25, 0.5, 0.75]) {
      const sx = pedPos.x + (curbStartW.x - pedPos.x) * u;
      const sz = pedPos.z + (curbStartW.z - pedPos.z) * u;
      for (const road of targets) {
        if (!road.kind.startsWith('road-')) continue;
        if (isPointInsideRoadAsphalt(sx, sz, road)) {
          blockedByRoadway = true;
          break;
        }
      }
      if (blockedByRoadway) break;
    }
    if (blockedByRoadway) continue;

    const score = Math.hypot(curbStartW.x - pedPos.x, curbStartW.z - pedPos.z);
    if (score >= bestScore) continue;
    bestScore = score;

    const waypoints: CrossingWaypoint[] = [];
    if (Math.abs(pedLx) > 2.35) {
      const apronApproachW = toWorld(clamp(pedLx, -2.6, 2.6), startSide * 5.95);
      if (Math.hypot(apronApproachW.x - pedPos.x, apronApproachW.z - pedPos.z) > 1.1) {
        waypoints.push({
          x: apronApproachW.x,
          z: apronApproachW.z,
          action: 'walk',
        });
      }
    }

    waypoints.push(
      {
        x: curbStartW.x,
        z: curbStartW.z,
        action: 'pause-at-curb',
        pauseSec: 1.4,
      },
      {
        x: curbEndW.x,
        z: curbEndW.z,
        action: 'cross',
      },
      {
        x: exitWalkW.x,
        z: exitWalkW.z,
        action: 'walk',
      },
    );

    bestPath = waypoints;
  }

  return bestPath;
}

