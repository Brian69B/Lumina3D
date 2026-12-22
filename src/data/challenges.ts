import {
  BuilderLimits,
  LightFixture,
  StreetTarget,
  VictoryCondition,
  ViewportSettings,
} from '../types/lighting';
import { ImportedSceneData } from '../components/MainMenuPage';
import { EXTRA_CHALLENGE_MAPS } from './extraChallenges';

export type ChallengeDifficulty = 'Starter' | 'Intermediate' | 'Advanced' | 'Expert';

export interface ChallengeMap {
  id: string;
  order: number;
  title: string;
  tagline: string;
  description: string;
  difficulty: ChallengeDifficulty;
  streetSensorCount: number;
  darkSensorCount: number;
  extraLightsAllowed: number;
  tip: string;
  scene: ImportedSceneData;
}

const COMPLETED_STORAGE_KEY = 'luminastreet_completed_challenges_v1';

export function getCompletedChallengeIds(): Set<string> {
  if (typeof window === 'undefined') return new Set();
  try {
    const raw = window.localStorage.getItem(COMPLETED_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(parsed.filter((id): id is string => typeof id === 'string'));
  } catch {
    return new Set();
  }
}

export function markChallengeCompleted(challengeId: string): void {
  if (typeof window === 'undefined') return;
  try {
    const current = getCompletedChallengeIds();
    current.add(challengeId);
    window.localStorage.setItem(COMPLETED_STORAGE_KEY, JSON.stringify([...current]));
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

export function resetChallengeProgress(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(COMPLETED_STORAGE_KEY);
  } catch {
    // Ignore storage quota or private-mode errors
  }
}

function nightSettings(luxThreshold = 10): Partial<ViewportSettings> {
  return {
    ambientMode: 'night',
    timeOfDay: 23.0,
    weather: 'clear',
    showLuxHeatmap: true,
    showBeamEnvelope: true,
    showGrid: false,
    luxThreshold,
  };
}

function lightCap(count: number): BuilderLimits {
  return { light: count };
}

function makeFixture(
  id: string,
  name: string,
  x: number,
  z: number,
  opts: Partial<Omit<LightFixture, 'id' | 'name' | 'position'>> = {},
): LightFixture {
  return {
    id,
    name,
    enabled: true,
    position: { x, z },
    height: opts.height ?? 8.0,
    tiltAngle: opts.tiltAngle ?? 20,
    yawAngle: opts.yawAngle ?? 0,
    poleYawAngle: opts.poleYawAngle,
    angleRange: opts.angleRange ?? 58,
    lumens: opts.lumens ?? 14000,
    kelvin: opts.kelvin ?? 3000,
    useCustomColor: opts.useCustomColor ?? false,
    customColor: opts.customColor ?? '#ffdca8',
    shieldSectors: opts.shieldSectors ?? 0,
    sectorAngles: opts.sectorAngles,
  };
}

function makeSensor(id: string, label: string, x: number, z: number): StreetTarget {
  return {
    id,
    kind: 'light-sensor',
    label,
    position: { x, z },
    rotationY: 0,
  };
}

function makeStraightRoadRow(
  prefix: string,
  startX: number,
  z: number,
  lengths: number[],
  crosswalkIndex?: number,
): StreetTarget[] {
  const out: StreetTarget[] = [];
  let cursorX = startX;
  lengths.forEach((len, idx) => {
    const cx = cursorX + len * 0.5;
    out.push({
      id: `${prefix}-seg-${idx}`,
      kind: idx === crosswalkIndex ? 'road-crosswalk' : 'road-2lane',
      label: idx === crosswalkIndex ? 'Crosswalk' : `Road ${idx + 1}`,
      position: { x: cx, z },
      rotationY: 0,
      ...(idx === crosswalkIndex ? {} : { length: len }),
    });
    cursorX += len;
  });
  return out;
}

function buildVictory(
  title: string,
  message: string,
  sensors: VictoryCondition['sensors'],
): VictoryCondition {
  return {
    enabled: true,
    title,
    message,
    mode: 'all',
    holdSeconds: 0.45,
    sensors,
  };
}

export const CHALLENGE_MAPS: ChallengeMap[] = [
  {
    id: 'backyard-spill',
    order: 1,
    title: 'Backyard Spill',
    tagline: 'Stop two residential poles from flooding the front yards.',
    description:
      'A quiet neighborhood street sits between rowhouses on both sides. Reshape the two existing fixtures so the crosswalk and both travel lanes stay brightly lit while the north and south front yards stay dark.',
    difficulty: 'Starter',
    streetSensorCount: 3,
    darkSensorCount: 2,
    extraLightsAllowed: 0,
    tip: 'Tighten Beam Spread, adjust Tilt toward the street center, or shield the sectors facing the houses.',
    scene: {
      activePresetId: 'highway-cobra',
      settings: nightSettings(12),
      builderLimits: lightCap(0),
      fixtures: [
        makeFixture('ch1-fix-1', 'West Pole', -6.5, -5.2, {
          height: 8.5,
          tiltAngle: 12,
          yawAngle: 0,
          angleRange: 68,
          lumens: 18000,
          kelvin: 3200,
        }),
        makeFixture('ch1-fix-2', 'East Pole', 6.5, 5.2, {
          height: 8.5,
          tiltAngle: 12,
          yawAngle: 180,
          angleRange: 68,
          lumens: 18000,
          kelvin: 3200,
        }),
      ],
      targets: [
        ...makeStraightRoadRow('ch1-rd', -19, 0, [8, 8, 6, 8, 8], 2),
        { id: 'ch1-b1', kind: 'building-rowhouse', label: 'North Rowhouse W', position: { x: -11, z: -13.5 }, rotationY: 0 },
        { id: 'ch1-b2', kind: 'building-townhouse', label: 'North Townhouse E', position: { x: 10.5, z: -13.5 }, rotationY: 0 },
        { id: 'ch1-b3', kind: 'building-townhouse', label: 'South Townhouse W', position: { x: -10.5, z: 13.5 }, rotationY: Math.PI },
        { id: 'ch1-b4', kind: 'building-rowhouse', label: 'South Rowhouse E', position: { x: 11, z: 13.5 }, rotationY: Math.PI },
        { id: 'ch1-t1', kind: 'tree', label: 'North Yard Tree', position: { x: -1.5, z: -11.5 }, rotationY: 0.4 },
        { id: 'ch1-t2', kind: 'tree', label: 'South Yard Tree', position: { x: 2.0, z: 11.5 }, rotationY: 1.9 },
        { id: 'ch1-h1', kind: 'hedge', label: 'North Hedge', position: { x: -5.5, z: -10.8 }, rotationY: 0 },
        { id: 'ch1-h2', kind: 'hedge', label: 'South Hedge', position: { x: 5.5, z: 10.8 }, rotationY: 0 },
        { id: 'ch1-c1', kind: 'sedan', label: 'Westbound Sedan', position: { x: -11, z: -2.15 }, rotationY: Math.PI, color: '#3b526b' },
        { id: 'ch1-p1', kind: 'pedestrian', label: 'Crosswalk Pedestrian', position: { x: 0, z: 5.6 }, rotationY: -Math.PI / 2, color: '#d97706' },
        makeSensor('ch1-s-west', 'Street: West Lane', -7.5, 0),
        makeSensor('ch1-s-mid', 'Street: Crosswalk', 0, 0),
        makeSensor('ch1-s-east', 'Street: East Lane', 7.5, 0),
        makeSensor('ch1-d-north', 'Dark: North Front Yard', 0, -9.2),
        makeSensor('ch1-d-south', 'Dark: South Front Yard', 0, 9.2),
      ],
      victoryCondition: buildVictory(
        'Backyard Spill Eliminated',
        'Both front yards are resting in dark-sky shadow while the street and crosswalk remain clearly lit.',
        [
          { sensorId: 'ch1-s-west', minLux: 16 },
          { sensorId: 'ch1-s-mid', minLux: 18 },
          { sensorId: 'ch1-s-east', minLux: 16 },
          { sensorId: 'ch1-d-north', maxLux: 2.5 },
          { sensorId: 'ch1-d-south', maxLux: 2.5 },
        ],
      ),
    },
  },
  {
    id: 'quiet-park-corner',
    order: 2,
    title: 'Quiet Park Corner',
    tagline: 'Wrap light around a 90° bend without lighting the pocket park.',
    description:
      'A curving street borders a dark pocket park on the inside corner and a library lawn on the outside. Illuminate both straight legs and the corner turn while keeping the park benches and outer lawn dark.',
    difficulty: 'Starter',
    streetSensorCount: 3,
    darkSensorCount: 2,
    extraLightsAllowed: 2,
    tip: 'Shield the park-facing sectors on your corner light and place up to 2 extra lamps along the bend.',
    scene: {
      activePresetId: 'highway-cobra',
      settings: nightSettings(10),
      builderLimits: lightCap(2),
      fixtures: [
        makeFixture('ch2-fix-1', 'Corner Mast', 3.5, -3.5, {
          height: 9.0,
          tiltAngle: 18,
          yawAngle: -45,
          angleRange: 72,
          lumens: 20000,
          kelvin: 3000,
        }),
      ],
      targets: [
        // 90° turn connects west arm at (-6, 0) and south arm at (0, 6)
        { id: 'ch2-turn', kind: 'road-turn-90', label: 'Park Corner Curve', position: { x: 0, z: 0 }, rotationY: 0 },
        { id: 'ch2-rw1', kind: 'road-2lane', label: 'West Leg 1', position: { x: -10, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch2-rw2', kind: 'road-2lane', label: 'West Leg 2', position: { x: -18, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch2-rs1', kind: 'road-2lane', label: 'South Leg 1', position: { x: 0, z: 10 }, rotationY: Math.PI / 2, length: 8 },
        { id: 'ch2-rs2', kind: 'road-2lane', label: 'South Leg 2', position: { x: 0, z: 18 }, rotationY: Math.PI / 2, length: 8 },
        // Inner pocket park (SW quadrant around x < -6, z > 6)
        { id: 'ch2-park-path', kind: 'path-gravel', label: 'Park Trail', position: { x: -13.5, z: 13.5 }, rotationY: Math.PI / 4 },
        { id: 'ch2-bn1', kind: 'bench', label: 'Park Bench', position: { x: -11.5, z: 11.2 }, rotationY: -Math.PI / 4 },
        { id: 'ch2-t1', kind: 'tree', label: 'Park Oak 1', position: { x: -15.5, z: 10.5 }, rotationY: 0.3 },
        { id: 'ch2-t2', kind: 'tree', label: 'Park Oak 2', position: { x: -10.5, z: 16.0 }, rotationY: 2.1 },
        // Outer library lawn (NE corner)
        { id: 'ch2-lib', kind: 'building-library', label: 'Corner Library', position: { x: 11.5, z: -11.5 }, rotationY: -Math.PI / 4 },
        { id: 'ch2-h1', kind: 'hedge', label: 'Library Hedge', position: { x: 8.2, z: -8.0 }, rotationY: -Math.PI / 4 },
        { id: 'ch2-c1', kind: 'van', label: 'Corner Van', position: { x: -12, z: 2.15 }, rotationY: 0, color: '#cbd5e1' },
        makeSensor('ch2-s-west', 'Street: West Leg', -11.5, 0),
        makeSensor('ch2-s-curve', 'Street: Corner Bend', -1.8, 1.8),
        makeSensor('ch2-s-south', 'Street: South Leg', 0, 11.5),
        makeSensor('ch2-d-park', 'Dark: Pocket Park', -11.5, 11.5),
        makeSensor('ch2-d-lawn', 'Dark: Library Lawn', 8.5, -8.5),
      ],
      victoryCondition: buildVictory(
        'Park Corner Protected',
        'Drivers have a clear view around the bend while the pocket park and library lawn stay dark.',
        [
          { sensorId: 'ch2-s-west', minLux: 15 },
          { sensorId: 'ch2-s-curve', minLux: 16 },
          { sensorId: 'ch2-s-south', minLux: 15 },
          { sensorId: 'ch2-d-park', maxLux: 2.0 },
          { sensorId: 'ch2-d-lawn', maxLux: 2.0 },
        ],
      ),
    },
  },
  {
    id: 'apartment-canyon',
    order: 3,
    title: 'Apartment Canyon',
    tagline: 'Carve a tight corridor of light between bedroom windows.',
    description:
      'Three tall apartment blocks press close against a narrow street. Using only the three existing poles, light the entire roadway and crosswalk above 20 lux while keeping all four ground-floor window sensors under 2 lux.',
    difficulty: 'Intermediate',
    streetSensorCount: 3,
    darkSensorCount: 4,
    extraLightsAllowed: 0,
    tip: 'Narrow Beam Spread (25–38°) paired with full North/South 360° Shield Sectors cuts window glare cleanly.',
    scene: {
      activePresetId: 'highway-cobra',
      settings: nightSettings(14),
      builderLimits: lightCap(0),
      fixtures: [
        makeFixture('ch3-fix-1', 'West Pole', -10.0, -4.8, {
          height: 7.5,
          tiltAngle: 24,
          yawAngle: 0,
          angleRange: 66,
          lumens: 16000,
          kelvin: 4000,
        }),
        makeFixture('ch3-fix-2', 'Center Pole', 0, 4.8, {
          height: 7.5,
          tiltAngle: 24,
          yawAngle: 180,
          angleRange: 66,
          lumens: 16000,
          kelvin: 4000,
        }),
        makeFixture('ch3-fix-3', 'East Pole', 10.0, -4.8, {
          height: 7.5,
          tiltAngle: 24,
          yawAngle: 0,
          angleRange: 66,
          lumens: 16000,
          kelvin: 4000,
        }),
      ],
      targets: [
        ...makeStraightRoadRow('ch3-rd', -19, 0, [8, 8, 6, 8, 8], 2),
        { id: 'ch3-b1', kind: 'building-apartments', label: 'North Apts W', position: { x: -10.5, z: -12.6 }, rotationY: 0 },
        { id: 'ch3-b2', kind: 'building-apartments', label: 'North Apts E', position: { x: 10.5, z: -12.6 }, rotationY: 0 },
        { id: 'ch3-b3', kind: 'building-apartments', label: 'South Apts W', position: { x: -10.5, z: 12.6 }, rotationY: Math.PI },
        { id: 'ch3-b4', kind: 'building-apartments', label: 'South Apts E', position: { x: 10.5, z: 12.6 }, rotationY: Math.PI },
        { id: 'ch3-c1', kind: 'sedan', label: 'Canyon Sedan', position: { x: 6.5, z: 2.15 }, rotationY: 0, color: '#1e3a5f' },
        { id: 'ch3-c2', kind: 'bike', label: 'Evening Cyclist', position: { x: -5.5, z: -2.15 }, rotationY: Math.PI, color: '#10b981' },
        makeSensor('ch3-s-west', 'Street: West Block', -9.5, 0),
        makeSensor('ch3-s-mid', 'Street: Center Crosswalk', 0, 0),
        makeSensor('ch3-s-east', 'Street: East Block', 9.5, 0),
        makeSensor('ch3-d-nw', 'Dark: NW Windows', -9.5, -7.8),
        makeSensor('ch3-d-ne', 'Dark: NE Windows', 9.5, -7.8),
        makeSensor('ch3-d-sw', 'Dark: SW Windows', -9.5, 7.8),
        makeSensor('ch3-d-se', 'Dark: SE Windows', 9.5, 7.8),
      ],
      victoryCondition: buildVictory(
        'Bedroom Glare Cleared',
        'Sharp optical cut-off keeps the apartment windows dark while lighting the canyon street clearly.',
        [
          { sensorId: 'ch3-s-west', minLux: 20 },
          { sensorId: 'ch3-s-mid', minLux: 22 },
          { sensorId: 'ch3-s-east', minLux: 20 },
          { sensorId: 'ch3-d-nw', maxLux: 2.0 },
          { sensorId: 'ch3-d-ne', maxLux: 2.0 },
          { sensorId: 'ch3-d-sw', maxLux: 2.0 },
          { sensorId: 'ch3-d-se', maxLux: 2.0 },
        ],
      ),
    },
  },
  {
    id: 'crosswalk-sanctuary',
    order: 4,
    title: 'Crosswalk Sanctuary',
    tagline: 'Light every crosswalk of a 4-way intersection, zero corner spill.',
    description:
      'An intersection joins four quiet residential corners—a rowhouse lawn, a cafe patio, a pocket park, and a reading garden. Bring all four crosswalks up to safe visibility without spilling past 2 lux into any corner.',
    difficulty: 'Intermediate',
    streetSensorCount: 4,
    darkSensorCount: 4,
    extraLightsAllowed: 2,
    tip: 'A cross-shaped shield pattern leaves the 4 cardinal road axes wide open while blocking all 4 diagonal corners.',
    scene: {
      activePresetId: 'highway-cobra',
      settings: nightSettings(10),
      builderLimits: lightCap(2),
      fixtures: [
        makeFixture('ch4-fix-1', 'Center Tower', 0, 0, {
          height: 11.5,
          tiltAngle: 0,
          yawAngle: 0,
          angleRange: 75,
          lumens: 24000,
          kelvin: 3500,
        }),
      ],
      targets: [
        { id: 'ch4-int', kind: 'road-intersection', label: 'Sanctuary Crossroads', position: { x: 0, z: 0 }, rotationY: 0 },
        { id: 'ch4-rw1', kind: 'road-2lane', label: 'West Approach', position: { x: -11.9, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch4-re1', kind: 'road-2lane', label: 'East Approach', position: { x: 11.9, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch4-rn1', kind: 'road-2lane', label: 'North Approach', position: { x: 0, z: -11.9 }, rotationY: Math.PI / 2, length: 8 },
        { id: 'ch4-rs1', kind: 'road-2lane', label: 'South Approach', position: { x: 0, z: 11.9 }, rotationY: Math.PI / 2, length: 8 },
        // Four quiet corner lots
        { id: 'ch4-b-nw', kind: 'building-rowhouse', label: 'NW Rowhouse', position: { x: -14.5, z: -14.0 }, rotationY: 0 },
        { id: 'ch4-b-ne', kind: 'building-cafe', label: 'NE Corner Cafe', position: { x: 13.5, z: -13.5 }, rotationY: 0 },
        { id: 'ch4-bn-sw', kind: 'bench', label: 'SW Park Bench', position: { x: -11.5, z: 11.5 }, rotationY: Math.PI / 4 },
        { id: 'ch4-t-sw', kind: 'tree', label: 'SW Oak Tree', position: { x: -14.5, z: 14.0 }, rotationY: 0.9 },
        { id: 'ch4-t-se', kind: 'tree', label: 'SE Garden Tree', position: { x: 14.0, z: 14.0 }, rotationY: 2.3 },
        { id: 'ch4-h-se', kind: 'hedge', label: 'SE Garden Hedge', position: { x: 10.5, z: 13.0 }, rotationY: 0 },
        { id: 'ch4-p1', kind: 'pedestrian', label: 'North Crosswalk Walker', position: { x: -1.5, z: -6.2 }, rotationY: 0, color: '#2563eb' },
        { id: 'ch4-c1', kind: 'sedan', label: 'Eastbound Sedan', position: { x: -11.5, z: 2.15 }, rotationY: 0, color: '#8a2b32' },
        makeSensor('ch4-s-n', 'Crosswalk: North', 0, -6.2),
        makeSensor('ch4-s-s', 'Crosswalk: South', 0, 6.2),
        makeSensor('ch4-s-w', 'Crosswalk: West', -6.2, 0),
        makeSensor('ch4-s-e', 'Crosswalk: East', 6.2, 0),
        makeSensor('ch4-d-nw', 'Dark: NW Lawn', -10.5, -10.5),
        makeSensor('ch4-d-ne', 'Dark: NE Patio', 10.5, -10.5),
        makeSensor('ch4-d-sw', 'Dark: SW Park', -10.5, 10.5),
        makeSensor('ch4-d-se', 'Dark: SE Garden', 10.5, 10.5),
      ],
      victoryCondition: buildVictory(
        'Four Corners Dark',
        'Every crosswalk gleams with clear contrast while all four diagonal corners stay peacefully dark.',
        [
          { sensorId: 'ch4-s-n', minLux: 16 },
          { sensorId: 'ch4-s-s', minLux: 16 },
          { sensorId: 'ch4-s-w', minLux: 16 },
          { sensorId: 'ch4-s-e', minLux: 16 },
          { sensorId: 'ch4-d-nw', maxLux: 2.0 },
          { sensorId: 'ch4-d-ne', maxLux: 2.0 },
          { sensorId: 'ch4-d-sw', maxLux: 2.0 },
          { sensorId: 'ch4-d-se', maxLux: 2.0 },
        ],
      ),
    },
  },
  {
    id: 'culdesac-dark-sky',
    order: 5,
    title: 'Cul-de-Sac Dark Sky',
    tagline: 'Brighten the turnaround bulb while shielding the woods behind it.',
    description:
      'A dead-end lane opens into a circular turnaround tucked against a dark wooded trail and family homes. Reach 18 lux down the lane and across the turnaround while holding all five surrounding backyard and woods sensors at or below 1.5 lux.',
    difficulty: 'Advanced',
    streetSensorCount: 4,
    darkSensorCount: 5,
    extraLightsAllowed: 1,
    tip: 'Use the 1 extra lamp for the bulb center with a tight downward cone so it never spills onto the woods trail.',
    scene: {
      activePresetId: 'highway-cobra',
      settings: nightSettings(12),
      builderLimits: lightCap(1),
      fixtures: [
        makeFixture('ch5-fix-1', 'Entry Lamp', -14.0, -5.0, {
          height: 8.0,
          tiltAngle: 20,
          yawAngle: 0,
          angleRange: 64,
          lumens: 15000,
          kelvin: 2700,
        }),
        makeFixture('ch5-fix-2', 'Neck Lamp', -3.0, 5.0, {
          height: 8.5,
          tiltAngle: 22,
          yawAngle: 145,
          angleRange: 68,
          lumens: 18000,
          kelvin: 2700,
        }),
      ],
      targets: [
        { id: 'ch5-r1', kind: 'road-2lane', label: 'Lane Entry', position: { x: -16, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch5-r2', kind: 'road-2lane', label: 'Lane Mid', position: { x: -8, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch5-r3', kind: 'road-2lane', label: 'Lane Approach', position: { x: -1, z: 0 }, rotationY: 0, length: 6 },
        { id: 'ch5-dead', kind: 'road-deadend', label: 'Turnaround Bulb', position: { x: 8, z: 0 }, rotationY: 0 },
        // Homes and woods ring
        { id: 'ch5-b1', kind: 'building-townhouse', label: 'North House W', position: { x: -12, z: -13.5 }, rotationY: 0 },
        { id: 'ch5-b2', kind: 'building-townhouse', label: 'South House W', position: { x: -12, z: 13.5 }, rotationY: Math.PI },
        { id: 'ch5-b3', kind: 'building-rowhouse', label: 'Bulb North Home', position: { x: 8, z: -14.5 }, rotationY: 0 },
        { id: 'ch5-b4', kind: 'building-rowhouse', label: 'Bulb South Home', position: { x: 8, z: 14.5 }, rotationY: Math.PI },
        { id: 'ch5-trail', kind: 'path-gravel', label: 'Rear Woods Trail', position: { x: 18.5, z: 0 }, rotationY: Math.PI / 2 },
        { id: 'ch5-t1', kind: 'tree', label: 'Woods Pine 1', position: { x: 20.5, z: -5.5 }, rotationY: 0.4 },
        { id: 'ch5-t2', kind: 'tree', label: 'Woods Pine 2', position: { x: 21.0, z: 0.8 }, rotationY: 1.8 },
        { id: 'ch5-t3', kind: 'tree', label: 'Woods Pine 3', position: { x: 20.0, z: 6.0 }, rotationY: 2.7 },
        { id: 'ch5-c1', kind: 'sedan', label: 'Parked Sedan', position: { x: -6.5, z: -2.15 }, rotationY: Math.PI, color: '#0f4c5c' },
        makeSensor('ch5-s-entry', 'Street: Entry Lane', -12.0, 0),
        makeSensor('ch5-s-mid', 'Street: Approach', -2.5, 0),
        makeSensor('ch5-s-bulb-c', 'Street: Bulb Center', 7.5, 0),
        makeSensor('ch5-s-bulb-e', 'Street: Bulb East Rim', 11.2, 0),
        makeSensor('ch5-d-nw', 'Dark: North Yard W', -10.0, -9.2),
        makeSensor('ch5-d-sw', 'Dark: South Yard W', -10.0, 9.2),
        makeSensor('ch5-d-ne', 'Dark: Bulb North Yard', 8.0, -9.8),
        makeSensor('ch5-d-se', 'Dark: Bulb South Yard', 8.0, 9.8),
        makeSensor('ch5-d-woods', 'Dark: Woods Trail', 17.5, 0),
      ],
      victoryCondition: buildVictory(
        'Dark-Sky Cul-de-Sac Certified',
        'Zero backyard glare and a pitch-dark woods trail surround a crisp, evenly lit turnaround.',
        [
          { sensorId: 'ch5-s-entry', minLux: 18 },
          { sensorId: 'ch5-s-mid', minLux: 18 },
          { sensorId: 'ch5-s-bulb-c', minLux: 18 },
          { sensorId: 'ch5-s-bulb-e', minLux: 16 },
          { sensorId: 'ch5-d-nw', maxLux: 1.5 },
          { sensorId: 'ch5-d-sw', maxLux: 1.5 },
          { sensorId: 'ch5-d-ne', maxLux: 1.5 },
          { sensorId: 'ch5-d-se', maxLux: 1.5 },
          { sensorId: 'ch5-d-woods', maxLux: 1.5 },
        ],
      ),
    },
  },
  {
    id: 'observatory-roundabout',
    order: 6,
    title: 'Observatory Roundabout',
    tagline: 'Light the circular ring while protecting both core and outer sky.',
    description:
      'A grand roundabout serves a hilltop dark-sky observatory. Illuminate all four compass points of the driving ring above 15 lux while keeping the inner garden sanctuary below 1.0 lux and all four outer observatory meadows below 1.2 lux.',
    difficulty: 'Expert',
    streetSensorCount: 4,
    darkSensorCount: 5,
    extraLightsAllowed: 3,
    tip: 'Don’t light across the circle—place or move lamps around the outer ring edge aimed tightly downward with narrow cones and side shields.',
    scene: {
      activePresetId: 'highway-cobra',
      settings: nightSettings(10),
      builderLimits: lightCap(3),
      fixtures: [
        makeFixture('ch6-fix-1', 'West Mast', -10.5, 0, {
          height: 10.5,
          tiltAngle: 35,
          yawAngle: 90,
          angleRange: 72,
          lumens: 24000,
          kelvin: 2700,
        }),
        makeFixture('ch6-fix-2', 'East Mast', 10.5, 0, {
          height: 10.5,
          tiltAngle: 35,
          yawAngle: -90,
          angleRange: 72,
          lumens: 24000,
          kelvin: 2700,
        }),
      ],
      targets: [
        { id: 'ch6-rb', kind: 'road-roundabout', label: 'Observatory Roundabout', position: { x: 0, z: 0 }, rotationY: 0 },
        { id: 'ch6-rn', kind: 'road-2lane', label: 'North Road', position: { x: 0, z: -14 }, rotationY: Math.PI / 2, length: 8 },
        { id: 'ch6-rs', kind: 'road-2lane', label: 'South Road', position: { x: 0, z: 14 }, rotationY: Math.PI / 2, length: 8 },
        { id: 'ch6-rw', kind: 'road-2lane', label: 'West Road', position: { x: -14, z: 0 }, rotationY: 0, length: 8 },
        { id: 'ch6-re', kind: 'road-2lane', label: 'East Road', position: { x: 14, z: 0 }, rotationY: 0, length: 8 },
        // Four dark-sky observatory corners
        { id: 'ch6-b-nw', kind: 'building-civic', label: 'North Dome Hall', position: { x: -18.5, z: -18.5 }, rotationY: Math.PI / 4 },
        { id: 'ch6-t-ne1', kind: 'tree', label: 'NE Meadow Pine', position: { x: 16.5, z: -15.5 }, rotationY: 0.7 },
        { id: 'ch6-t-sw1', kind: 'tree', label: 'SW Meadow Pine', position: { x: -16.5, z: 15.5 }, rotationY: 1.9 },
        { id: 'ch6-bn-se', kind: 'bench', label: 'Stargazer Bench', position: { x: 15.5, z: 15.5 }, rotationY: -Math.PI * 0.75 },
        { id: 'ch6-c1', kind: 'van', label: 'Observatory Van', position: { x: 0, z: 7.1 }, rotationY: 0, color: '#e2e8f0' },
        // Driving ring sits around radius ~7.2m
        makeSensor('ch6-s-n', 'Ring: North Lane', 0, -7.2),
        makeSensor('ch6-s-e', 'Ring: East Lane', 7.2, 0),
        makeSensor('ch6-s-s', 'Ring: South Lane', 0, 7.2),
        makeSensor('ch6-s-w', 'Ring: West Lane', -7.2, 0),
        // Central island sanctuary + 4 surrounding observatory lawns
        makeSensor('ch6-d-center', 'Dark: Center Garden', 0, 0),
        makeSensor('ch6-d-nw', 'Dark: NW Observatory', -13.5, -13.5),
        makeSensor('ch6-d-ne', 'Dark: NE Meadow', 13.5, -13.5),
        makeSensor('ch6-d-sw', 'Dark: SW Meadow', -13.5, 13.5),
        makeSensor('ch6-d-se', 'Dark: SE Stargazing Pad', 13.5, 13.5),
      ],
      victoryCondition: buildVictory(
        'Observatory Skies Preserved',
        'A razor-sharp ring of light guides traffic around the roundabout while the garden core and outer observatory stay pitch dark.',
        [
          { sensorId: 'ch6-s-n', minLux: 15 },
          { sensorId: 'ch6-s-e', minLux: 15 },
          { sensorId: 'ch6-s-s', minLux: 15 },
          { sensorId: 'ch6-s-w', minLux: 15 },
          { sensorId: 'ch6-d-center', maxLux: 1.0 },
          { sensorId: 'ch6-d-nw', maxLux: 1.2 },
          { sensorId: 'ch6-d-ne', maxLux: 1.2 },
          { sensorId: 'ch6-d-sw', maxLux: 1.2 },
          { sensorId: 'ch6-d-se', maxLux: 1.2 },
        ],
      ),
    },
  },
  ...EXTRA_CHALLENGE_MAPS,
];

const EXTRA_ANIMATED_ACTORS: Record<string, StreetTarget[]> = {
  'backyard-spill': [
    { id: 'ch1-anim-car2', kind: 'van', label: 'Eastbound Van', position: { x: 10.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#e2e8f0' },
  ],
  'quiet-park-corner': [
    { id: 'ch2-anim-ped1', kind: 'pedestrian', label: 'Park Walker', position: { x: -12.0, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#0d9488' },
    { id: 'ch2-anim-ped2', kind: 'pedestrian', label: 'South Walker', position: { x: 5.95, z: 12.0 }, rotationY: 0, motion: 'walk', color: '#d97706' },
  ],
  'apartment-canyon': [
    { id: 'ch3-anim-ped1', kind: 'pedestrian', label: 'North Sidewalk Walker', position: { x: -6.0, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#2563eb' },
    { id: 'ch3-anim-ped2', kind: 'pedestrian', label: 'South Sidewalk Walker', position: { x: 7.0, z: 5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#b91c1c' },
  ],
  'crosswalk-sanctuary': [
    { id: 'ch4-anim-car2', kind: 'bike', label: 'Northbound Cyclist', position: { x: 2.15, z: 11.5 }, rotationY: Math.PI / 2, motion: 'drive', color: '#10b981' },
  ],
  'culdesac-dark-sky': [
    { id: 'ch5-anim-car2', kind: 'bike', label: 'Evening Cyclist', position: { x: -12.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#0ea5e9' },
    { id: 'ch5-anim-ped1', kind: 'pedestrian', label: 'Neighborhood Walker', position: { x: -9.0, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#7c3aed' },
  ],
  'observatory-roundabout': [
    { id: 'ch6-anim-car2', kind: 'sedan', label: 'Stargazer Sedan', position: { x: 0, z: -7.2 }, rotationY: Math.PI, motion: 'drive', color: '#1e3a5f' },
    { id: 'ch6-anim-ped1', kind: 'pedestrian', label: 'Ring Walker', position: { x: -13.5, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#059669' },
  ],
  'porchlight-patrol': [
    { id: 'ch7-anim-car2', kind: 'bike', label: 'Cottage Cyclist', position: { x: 9.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#f59e0b' },
    { id: 'ch7-anim-ped1', kind: 'pedestrian', label: 'Dog Walker', position: { x: -6.5, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#c26d38' },
  ],
  'school-zone-crossing': [
    { id: 'ch8-anim-car2', kind: 'sedan', label: 'Parent Sedan', position: { x: 10.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#0f766e' },
  ],
  'bakery-patio': [
    { id: 'ch9-anim-car1', kind: 'sedan', label: 'Morning Sedan', position: { x: -8.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#8a2b32' },
    { id: 'ch9-anim-car2', kind: 'van', label: 'Bakery Van', position: { x: 8.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#f8fafc' },
    { id: 'ch9-anim-ped1', kind: 'pedestrian', label: 'Bakery Customer', position: { x: -7.5, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#d97706' },
  ],
  'library-reading-path': [
    { id: 'ch10-anim-car2', kind: 'sedan', label: 'Library Sedan', position: { x: 10.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#3b526b' },
    { id: 'ch10-anim-ped1', kind: 'pedestrian', label: 'Evening Reader', position: { x: 6.5, z: -5.95 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#7c3aed' },
  ],
  'side-alley-split': [
    { id: 'ch11-anim-car2', kind: 'sedan', label: 'Alley Sedan', position: { x: 10.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#475569' },
    { id: 'ch11-anim-ped1', kind: 'pedestrian', label: 'Resident Walker', position: { x: -4.5, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#059669' },
  ],
  'hospital-quiet-wing': [
    { id: 'ch12-anim-car2', kind: 'sedan', label: 'Doctor Sedan', position: { x: -10.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#1e293b' },
    { id: 'ch12-anim-ped1', kind: 'pedestrian', label: 'Night Nurse', position: { x: -5.5, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#0ea5e9' },
  ],
  'bus-stop-beacon': [
    { id: 'ch13-anim-car2', kind: 'sedan', label: 'Commuter Sedan', position: { x: -12.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#2563eb' },
    { id: 'ch13-anim-ped1', kind: 'pedestrian', label: 'Transit Rider', position: { x: -10.0, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#d97706' },
  ],
  'parking-lot-border': [
    { id: 'ch14-anim-car2', kind: 'van', label: 'Shuttle Van', position: { x: 12.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#cbd5e1' },
    { id: 'ch14-anim-ped1', kind: 'pedestrian', label: 'Commuter Walker', position: { x: -4.0, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#0d9488' },
  ],
  'riverbank-trail': [
    { id: 'ch15-anim-car1', kind: 'sedan', label: 'Riverbend Sedan', position: { x: -12.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#0f4c5c' },
    { id: 'ch15-anim-car2', kind: 'bike', label: 'Night Cyclist', position: { x: 2.15, z: 12.5 }, rotationY: Math.PI / 2, motion: 'drive', color: '#10b981' },
    { id: 'ch15-anim-ped1', kind: 'pedestrian', label: 'Trail Jogger', position: { x: -11.5, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#ca8a04' },
  ],
  'twin-t-junctions': [
    { id: 'ch16-anim-car1', kind: 'sedan', label: 'Eastbound Sedan', position: { x: -16.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#1e40af' },
    { id: 'ch16-anim-car2', kind: 'van', label: 'Westbound Van', position: { x: 16.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#e2e8f0' },
    { id: 'ch16-anim-ped1', kind: 'pedestrian', label: 'Courtyard Walker', position: { x: 0, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#b91c1c' },
  ],
  'four-lane-avenue': [
    { id: 'ch17-anim-ped1', kind: 'pedestrian', label: 'Avenue Walker N', position: { x: -6.0, z: -9.5 }, rotationY: Math.PI / 2, motion: 'walk', color: '#2563eb' },
    { id: 'ch17-anim-ped2', kind: 'pedestrian', label: 'Avenue Walker S', position: { x: 7.0, z: 9.5 }, rotationY: -Math.PI / 2, motion: 'walk', color: '#d97706' },
  ],
  'hotel-balcony-shield': [
    { id: 'ch18-anim-car2', kind: 'bus', label: 'Theater Shuttle', position: { x: -11.0, z: 2.15 }, rotationY: 0, motion: 'drive' },
    { id: 'ch18-anim-ped1', kind: 'pedestrian', label: 'Theater Guest', position: { x: -5.0, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#7c3aed' },
  ],
  'owl-woods-curve': [
    { id: 'ch19-anim-car1', kind: 'sedan', label: 'Highway Sedan', position: { x: -8.5, z: 0.1 }, rotationY: 0, motion: 'drive', color: '#334155' },
    { id: 'ch19-anim-car2', kind: 'van', label: 'Ranger Van', position: { x: 6.0, z: 3.1 }, rotationY: Math.PI * 0.75, motion: 'drive', color: '#e2e8f0' },
    { id: 'ch19-anim-ped1', kind: 'pedestrian', label: 'Ranger Walker', position: { x: -9.0, z: -8.0 }, rotationY: Math.PI / 2, motion: 'walk', color: '#059669' },
  ],
  'market-square-cutoff': [
    { id: 'ch20-anim-car1', kind: 'sedan', label: 'Market Sedan', position: { x: -11.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#8a2b32' },
    { id: 'ch20-anim-car2', kind: 'bike', label: 'Courier Cyclist', position: { x: 11.5, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#0ea5e9' },
    { id: 'ch20-anim-ped1', kind: 'pedestrian', label: 'Market Shopper', position: { x: -6.5, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#c26d38' },
  ],
  'botanical-culdesac': [
    { id: 'ch21-anim-car1', kind: 'van', label: 'Botanical Van', position: { x: -13.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#f8fafc' },
    { id: 'ch21-anim-car2', kind: 'bike', label: 'Garden Cyclist', position: { x: -5.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive', color: '#10b981' },
    { id: 'ch21-anim-ped1', kind: 'pedestrian', label: 'Botanist', position: { x: -10.5, z: 5.95 }, rotationY: 0, motion: 'walk', color: '#0d9488' },
  ],
  'stargazer-crossroads': [
    { id: 'ch22-anim-car1', kind: 'sedan', label: 'Eastbound Sedan', position: { x: -12.0, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#1e3a5f' },
    { id: 'ch22-anim-car2', kind: 'van', label: 'Southbound Van', position: { x: -2.15, z: -12.0 }, rotationY: -Math.PI / 2, motion: 'drive', color: '#cbd5e1' },
    { id: 'ch22-anim-ped1', kind: 'pedestrian', label: 'Stargazer', position: { x: -12.0, z: -5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#2563eb' },
  ],
  'transit-hub-canyon': [
    { id: 'ch23-anim-car2', kind: 'sedan', label: 'Hub Sedan', position: { x: -12.0, z: -2.2 }, rotationY: Math.PI, motion: 'drive', color: '#3b526b' },
    { id: 'ch23-anim-ped1', kind: 'pedestrian', label: 'Hub Commuter', position: { x: -6.0, z: 9.5 }, rotationY: 0, motion: 'walk', color: '#b91c1c' },
  ],
  'twin-roundabout-link': [
    { id: 'ch24-anim-car1', kind: 'sedan', label: 'Link Sedan', position: { x: -2.5, z: 2.15 }, rotationY: 0, motion: 'drive', color: '#0f4c5c' },
    { id: 'ch24-anim-car2', kind: 'bus', label: 'Connector Bus', position: { x: 21.0, z: -2.15 }, rotationY: Math.PI, motion: 'drive' },
    { id: 'ch24-anim-ped1', kind: 'pedestrian', label: 'Link Walker', position: { x: 0, z: 5.95 }, rotationY: Math.PI / 2, motion: 'walk', color: '#ca8a04' },
  ],
  'dark-sky-reserve-ring': [
    { id: 'ch25-anim-car1', kind: 'sedan', label: 'Reserve Cruiser', position: { x: 0, z: 7.2 }, rotationY: 0, motion: 'drive', color: '#334155' },
    { id: 'ch25-anim-car2', kind: 'van', label: 'Observatory Van', position: { x: 0, z: -7.2 }, rotationY: Math.PI, motion: 'drive', color: '#f8fafc' },
    { id: 'ch25-anim-ped1', kind: 'pedestrian', label: 'Reserve Ranger', position: { x: -14.0, z: -5.95 }, rotationY: 0, motion: 'walk', color: '#059669' },
  ],
};

function isMovableTargetKind(kind: StreetTarget['kind']): boolean {
  return (
    kind === 'sedan' ||
    kind === 'van' ||
    kind === 'truck' ||
    kind === 'bus' ||
    kind === 'bike' ||
    kind === 'motorcycle' ||
    kind === 'pedestrian'
  );
}

for (const challenge of CHALLENGE_MAPS) {
  challenge.scene.activePresetId = challenge.id;
  challenge.scene.targets = [
    ...challenge.scene.targets.map((t) => {
      if (!isMovableTargetKind(t.kind)) return t;
      return {
        ...t,
        motion: (t.kind === 'pedestrian' ? 'walk' : 'drive') as 'walk' | 'drive',
      };
    }),
    ...(EXTRA_ANIMATED_ACTORS[challenge.id] ?? []),
  ];
}
