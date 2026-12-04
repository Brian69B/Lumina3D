import * as THREE from 'three';
import { LightFixture, SHIELD_SECTORS } from '../types/lighting';
import {
  computePeakCandela,
  degToRad,
  getAimDirection,
  getEffectiveAngleAtDeg,
  getEffectiveHalfAngleRad,
  getNadirEffectiveAngle,
  getShieldTransmittanceAtDeg,
  hasCustomSectorAngles,
} from '../utils/photometrics';

const INITIAL_HEATMAP_CAPACITY = 32;
const MAX_HEATMAP_SHADER_ITERATIONS = 512;
const SHIELD_LUT_WIDTH = 256;
const LIGHT_DATA_WIDTH = 4;

export interface LuxOverlayUniformState {
  uLuxOverlayEnabled: { value: number };
  uLightCount: { value: number };
  uLightCapacity: { value: number };
  uLightDataTex: { value: THREE.DataTexture };
  uShieldTex: { value: THREE.DataTexture };
  uLuxThreshold: { value: number };
}

function createLightDataTexture(capacity: number): THREE.DataTexture {
  const data = new Float32Array(LIGHT_DATA_WIDTH * capacity * 4);
  const tex = new THREE.DataTexture(
    data,
    LIGHT_DATA_WIDTH,
    capacity,
    THREE.RGBAFormat,
    THREE.FloatType,
  );
  tex.wrapS = THREE.ClampToEdgeWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

function createShieldTexture(capacity: number): THREE.DataTexture {
  const data = new Uint8Array(SHIELD_LUT_WIDTH * capacity * 4);
  data.fill(255);
  const tex = new THREE.DataTexture(
    data,
    SHIELD_LUT_WIDTH,
    capacity,
    THREE.RGBAFormat,
  );
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.ClampToEdgeWrapping;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export function createLuxOverlayUniformState(): LuxOverlayUniformState {
  return {
    uLuxOverlayEnabled: { value: 0 },
    uLightCount: { value: 0 },
    uLightCapacity: { value: INITIAL_HEATMAP_CAPACITY },
    uLightDataTex: { value: createLightDataTexture(INITIAL_HEATMAP_CAPACITY) },
    uShieldTex: { value: createShieldTexture(INITIAL_HEATMAP_CAPACITY) },
    uLuxThreshold: { value: 2.0 },
  };
}

export function disposeLuxOverlayState(state: LuxOverlayUniformState): void {
  state.uLightDataTex.value.dispose();
  state.uShieldTex.value.dispose();
}

const LUX_OVERLAY_VERT_PARS = /* glsl */ `
#include <normal_pars_vertex>
varying vec3 vLuxWorldPos;
varying vec3 vLuxWorldNormal;
`;

const LUX_OVERLAY_VERT_BODY = /* glsl */ `
#include <project_vertex>
vec4 luxWp = modelMatrix * vec4( transformed, 1.0 );
vLuxWorldPos = luxWp.xyz;
vec3 luxVn = normalize( transformedNormal + vec3( 0.0, 1e-5, 0.0 ) );
vLuxWorldNormal = normalize( vec3(
  dot( viewMatrix[0].xyz, luxVn ),
  dot( viewMatrix[1].xyz, luxVn ),
  dot( viewMatrix[2].xyz, luxVn )
) );
`;

const LUX_OVERLAY_FRAG_PARS = /* glsl */ `
#include <fog_pars_fragment>
uniform float uLuxOverlayEnabled;
uniform float uLightCount;
uniform float uLightCapacity;
uniform sampler2D uLightDataTex;
uniform sampler2D uShieldTex;
uniform float uLuxThreshold;
varying vec3 vLuxWorldPos;
varying vec3 vLuxWorldNormal;

vec3 luxOverlayPalette(float t) {
  vec3 c0 = vec3(0.06, 0.42, 0.88); // ~1 lx vibrant cerulean
  vec3 c1 = vec3(0.04, 0.78, 0.90); // ~10 lx cyan
  vec3 c2 = vec3(0.14, 0.84, 0.48); // ~35 lx emerald
  vec3 c3 = vec3(0.98, 0.66, 0.08); // ~90 lx amber
  vec3 c4 = vec3(1.00, 0.95, 0.78); // ~250+ lx warm white

  if (t < 0.25) return mix(c0, c1, t / 0.25);
  if (t < 0.50) return mix(c1, c2, (t - 0.25) / 0.25);
  if (t < 0.75) return mix(c2, c3, (t - 0.50) / 0.25);
  return mix(c3, c4, (t - 0.75) / 0.25);
}

float luxOverlaySectorAngular(float cosTheta, float degAngle) {
  if (degAngle >= 179.5) return 1.0;
  float halfRad = radians(clamp(degAngle, 0.85, 180.0));
  float coneCos = cos(halfRad);
  float penAngle = max(halfRad * 0.82, halfRad - 0.078539816);
  float penCos = cos(max(0.0, penAngle));
  return smoothstep(coneCos, penCos, cosTheta);
}
`;

const LUX_OVERLAY_FRAG_BODY = /* glsl */ `
if (uLuxOverlayEnabled > 0.5 && uLightCount > 0.5) {
  float luxTotal = 0.0;
  vec3 luxSurfNormal = normalize(vLuxWorldNormal + vec3(0.0, 1e-5, 0.0));

  for (int i = 0; i < ${MAX_HEATMAP_SHADER_ITERATIONS}; i++) {
    if (float(i) >= uLightCount) break;

    float rowV = (float(i) + 0.5) / uLightCapacity;
    vec4 params = texture2D(uLightDataTex, vec2(0.625, rowV));
    if (params.x < 0.5) continue;

    vec4 posData = texture2D(uLightDataTex, vec2(0.125, rowV));
    vec4 aimData = texture2D(uLightDataTex, vec2(0.375, rowV));

    vec3 delta = vLuxWorldPos - posData.xyz;
    float distSq = max(dot(delta, delta), 0.09);
    vec3 ray = delta / sqrt(distSq);

    float cosIncidence = max(0.0, dot(luxSurfNormal, -ray));
    if (cosIncidence <= 0.0) continue;

    float cosTheta = clamp(dot(aimData.xyz, ray), -1.0, 1.0);
    float angular = 1.0;
    float shield = 1.0;
    float candelaRatio = 1.0;
    float hasShield = posData.w;
    float nadirAngle = aimData.w;

    if (hasShield > 0.5) {
      float horiz = length(delta.xz);
      if (horiz < 0.06) {
        shield = texture2D(uShieldTex, vec2(0.0, rowV)).g;
        if (hasShield > 1.5) {
          angular = luxOverlaySectorAngular(cosTheta, nadirAngle);
        } else if (params.y > -1.5) {
          angular = smoothstep(params.y, params.z, cosTheta);
        }
      } else {
        float azimU = atan(delta.x, -delta.z) / 6.28318530718;
        vec4 lut = texture2D(uShieldTex, vec2(azimU, rowV));
        shield = lut.r;
        if (hasShield > 1.5) {
          angular = luxOverlaySectorAngular(cosTheta, lut.b * 180.0);
          candelaRatio = lut.a;
        } else if (params.y > -1.5) {
          angular = smoothstep(params.y, params.z, cosTheta);
        }
      }
    } else if (params.y > -1.5) {
      angular = smoothstep(params.y, params.z, cosTheta);
    }

    luxTotal += (params.w * candelaRatio * angular * shield * cosIncidence) / distSq;
  }

  float threshold = max(0.1, uLuxThreshold);
  if (luxTotal >= threshold * 0.99) {
    float minLog = log2(threshold);
    float maxLog = log2(max(threshold * 16.0, 250.0));
    float curLog = log2(max(luxTotal, threshold));
    float t = clamp((curLog - minLog) / max(maxLog - minLog, 0.5), 0.0, 1.0);
    vec3 col = luxOverlayPalette(t);

    // Subtle photometric contour isolines every 1.0 log2 step inside the highlighted footprint
    float frac = abs(fract(log2(luxTotal + 1.0)) - 0.5);
    float isoline = 1.0 - smoothstep(0.43, 0.485, frac);
    col = mix(col, vec3(1.0), isoline * 0.24);

    // Crisp cyan perimeter contour right at the active Lux Threshold boundary
    float threshDist = abs(log2(max(luxTotal, 0.01)) - minLog);
    float threshMask = smoothstep(threshold * 0.99, threshold * 1.005, luxTotal);
    float threshContour = (1.0 - smoothstep(0.015, 0.08, threshDist)) * threshMask;

    float edgeFade = smoothstep(threshold * 0.992, threshold * 1.012, luxTotal);
    float fillBlend = clamp((0.44 + 0.14 * t) * edgeFade, 0.0, 0.58);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, col, fillBlend);
    gl_FragColor.rgb = mix(gl_FragColor.rgb, vec3(0.55, 0.98, 1.0), threshContour * 0.72);
  }
}
#include <fog_fragment>
`;

export function attachLuxOverlayToMaterial(
  mat: THREE.Material,
  state: LuxOverlayUniformState,
): void {
  if (!(mat as THREE.MeshStandardMaterial).isMeshStandardMaterial) return;
  if (mat.transparent || mat.userData.skipLuxOverlay) return;

  if (mat.userData.luxOverlayTargetState === state) return;
  mat.userData.luxOverlayTargetState = state;

  if (mat.userData.luxOverlayAttached) {
    mat.needsUpdate = true;
    return;
  }

  mat.userData.luxOverlayAttached = true;

  const prevOnBeforeCompile = mat.onBeforeCompile;
  const prevCacheKey = mat.customProgramCacheKey;

  mat.customProgramCacheKey = () => {
    const base = prevCacheKey ? prevCacheKey.call(mat) : '';
    return base ? `${base}|lux-overlay-v2` : 'lux-overlay-v2';
  };

  mat.onBeforeCompile = (shader, renderer) => {
    if (prevOnBeforeCompile) {
      prevOnBeforeCompile.call(mat, shader, renderer);
    }

    const activeState = (mat.userData.luxOverlayTargetState as LuxOverlayUniformState | undefined) ?? state;
    shader.uniforms.uLuxOverlayEnabled = activeState.uLuxOverlayEnabled;
    shader.uniforms.uLightCount = activeState.uLightCount;
    shader.uniforms.uLightCapacity = activeState.uLightCapacity;
    shader.uniforms.uLightDataTex = activeState.uLightDataTex;
    shader.uniforms.uShieldTex = activeState.uShieldTex;
    shader.uniforms.uLuxThreshold = activeState.uLuxThreshold;

    shader.vertexShader = shader.vertexShader
      .replace('#include <normal_pars_vertex>', LUX_OVERLAY_VERT_PARS)
      .replace('#include <project_vertex>', LUX_OVERLAY_VERT_BODY);

    shader.fragmentShader = shader.fragmentShader
      .replace('#include <fog_pars_fragment>', LUX_OVERLAY_FRAG_PARS)
      .replace('#include <fog_fragment>', LUX_OVERLAY_FRAG_BODY);
  };

  mat.needsUpdate = true;
}

export function attachLuxOverlayToObject(
  root: THREE.Object3D,
  state: LuxOverlayUniformState,
): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (!mesh.isMesh || mesh.userData.skipLuxOverlay) return;
    const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
    for (const mat of mats) {
      if (mat) {
        attachLuxOverlayToMaterial(mat, state);
      }
    }
  });
}

export function updateLuxOverlayUniforms(
  state: LuxOverlayUniformState,
  fixtures: LightFixture[],
  enabled: boolean,
  luxThreshold = 2.0,
): void {
  const active = enabled && luxThreshold > 0;
  state.uLuxOverlayEnabled.value = active ? 1.0 : 0.0;
  state.uLuxThreshold.value = Math.max(0.1, luxThreshold);
  if (!active) return;

  const activeFixtures = fixtures
    .filter((f) => f.enabled && f.lumens > 0)
    .slice(0, MAX_HEATMAP_SHADER_ITERATIONS);

  if (activeFixtures.length > state.uLightCapacity.value) {
    let nextCap = state.uLightCapacity.value;
    while (nextCap < activeFixtures.length) {
      nextCap = Math.min(MAX_HEATMAP_SHADER_ITERATIONS, nextCap * 2);
    }
    state.uLightDataTex.value.dispose();
    state.uShieldTex.value.dispose();
    state.uLightDataTex.value = createLightDataTexture(nextCap);
    state.uShieldTex.value = createShieldTexture(nextCap);
    state.uLightCapacity.value = nextCap;
  }

  state.uLightCount.value = activeFixtures.length;

  const lightDataTex = state.uLightDataTex.value;
  const lightData = lightDataTex.image.data as Float32Array;
  const shieldTex = state.uShieldTex.value;
  const texData = shieldTex.image.data as Uint8Array;
  let shieldDirty = false;

  for (let i = 0; i < activeFixtures.length; i++) {
    const f = activeFixtures[i];
    const aim = getAimDirection(f.tiltAngle, f.yawAngle);
    const aimLen = Math.hypot(aim.x, aim.y, aim.z) || 1;

    let coneCos = -2.0;
    let penumbraCos = -2.0;
    if (f.angleRange < 179.5) {
      const halfRad = getEffectiveHalfAngleRad(f.angleRange);
      coneCos = Math.cos(halfRad);
      const penAngle = Math.max(halfRad * 0.82, halfAngleMinusMargin(halfRad));
      penumbraCos = Math.cos(Math.max(0, penAngle));
    }

    const peakCandela = computePeakCandela(f.lumens, f.angleRange);
    const mask = (f.shieldSectors ?? 0) & ((1 << SHIELD_SECTORS) - 1);
    const hasCustom = hasCustomSectorAngles(f.sectorAngles);
    const hasShield = mask === 0 && !hasCustom ? 0.0 : hasCustom ? 2.0 : 1.0;
    const nadirAngle = hasCustom ? getNadirEffectiveAngle(f) : f.angleRange;

    const baseFloat = i * LIGHT_DATA_WIDTH * 4;
    // Col 0: pos.xyz, hasShield
    lightData[baseFloat] = f.position.x;
    lightData[baseFloat + 1] = f.height;
    lightData[baseFloat + 2] = f.position.z;
    lightData[baseFloat + 3] = hasShield;
    // Col 1: aim.xyz, nadirAngle
    lightData[baseFloat + 4] = aim.x / aimLen;
    lightData[baseFloat + 5] = aim.y / aimLen;
    lightData[baseFloat + 6] = aim.z / aimLen;
    lightData[baseFloat + 7] = nadirAngle;
    // Col 2: active, coneCos, penumbraCos, peakCandela
    lightData[baseFloat + 8] = 1.0;
    lightData[baseFloat + 9] = coneCos;
    lightData[baseFloat + 10] = penumbraCos;
    lightData[baseFloat + 11] = peakCandela;

    if (hasShield > 0.5) {
      let openCount = 0;
      for (let s = 0; s < SHIELD_SECTORS; s++) {
        if (((mask >> s) & 1) === 0) openCount++;
      }
      const avgByte = Math.round((openCount / SHIELD_SECTORS) * 255);
      const baseUnitCandela = computePeakCandela(1, f.angleRange);
      const rowOffset = i * SHIELD_LUT_WIDTH * 4;
      for (let col = 0; col < SHIELD_LUT_WIDTH; col++) {
        const deg = (col / SHIELD_LUT_WIDTH) * 360;
        const val = mask === 0 ? 255 : Math.round(getShieldTransmittanceAtDeg(mask, deg) * 255);
        const effAngle = hasCustom
          ? getEffectiveAngleAtDeg(f.angleRange, f.sectorAngles, deg)
          : f.angleRange;
        const angleByte = Math.round((Math.max(0, Math.min(180, effAngle)) / 180) * 255);
        const candelaRatio =
          effAngle > f.angleRange
            ? Math.min(1, computePeakCandela(1, effAngle) / baseUnitCandela)
            : 1;
        const ratioByte = Math.round(candelaRatio * 255);

        const idx = rowOffset + col * 4;
        if (
          texData[idx] !== val ||
          texData[idx + 1] !== avgByte ||
          texData[idx + 2] !== angleByte ||
          texData[idx + 3] !== ratioByte
        ) {
          texData[idx] = val;
          texData[idx + 1] = avgByte;
          texData[idx + 2] = angleByte;
          texData[idx + 3] = ratioByte;
          shieldDirty = true;
        }
      }
    }
  }

  lightDataTex.needsUpdate = true;
  if (shieldDirty) {
    shieldTex.needsUpdate = true;
  }
}

function halfAngleMinusMargin(halfRad: number): number {
  return halfRad - degToRad(4.5);
}
