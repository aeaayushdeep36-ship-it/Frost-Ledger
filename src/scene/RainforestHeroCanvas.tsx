import { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { Canvas, useFrame, useThree } from '@react-three/fiber';
import { ErrorBoundary } from '../components/ErrorBoundary';
import {
  buildPhotoFoliageLayers,
  computeCursorBrushForce,
  computeNaturalWind,
  createInitialSpringState,
  stepFoliageSpring,
  updateHoverWake,
  type FoliageSpringState,
  type HoverWakePoint,
  type PhotoFoliageLayerSpec,
} from './foliagePhysics';

function detectWebGLSupport(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl =
      canvas.getContext('webgl2') ||
      canvas.getContext('webgl') ||
      canvas.getContext('experimental-webgl');
    if (gl && 'getExtension' in gl) {
      (gl as WebGLRenderingContext).getExtension('WEBGL_lose_context')?.loseContext();
    }
    return Boolean(gl);
  } catch {
    return false;
  }
}

function detectSoftwareWebGL(): boolean {
  if (typeof window === 'undefined' || typeof document === 'undefined') return false;
  try {
    const canvas = document.createElement('canvas');
    const gl = canvas.getContext('webgl2') || canvas.getContext('webgl');
    if (!gl) return true;
    const ext = gl.getExtension('WEBGL_debug_renderer_info');
    const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
    const gpu = String(gl.getParameter(param) ?? '');
    gl.getExtension('WEBGL_lose_context')?.loseContext();
    return /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
  } catch {
    return false;
  }
}

function detectReducedMotion(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return false;
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

/**
 * Generates a curved 3D stem-pivoted mesh for a photographic foliage bough/fern sub-region.
 * Vertices sit at (0,0,0) at the stem pivot (`pivotUv`) and bow naturally in 3D space.
 * Stores `aFlex` (0 at woody stem -> 1 at outer leaf tips) and `aLocalUv` (0..1 within sub-rect)
 * for smooth organic edge feathering and cantilever tip-bend.
 */
function createPhotoBoughGeometry(spec: PhotoFoliageLayerSpec): THREE.BufferGeometry {
  const segX = 14;
  const segY = 14;
  const geo = new THREE.PlaneGeometry(1, 1, segX, segY);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;

  const [uMin, vMin, uMax, vMax] = spec.uvRect;
  const [px, py] = spec.pivotUv;

  const localUvs = new Float32Array(pos.count * 2);
  const flexArr = new Float32Array(pos.count);

  for (let i = 0; i < pos.count; i++) {
    const lu = uv.getX(i); // 0..1 inside sub-rect
    const lv = uv.getY(i); // 0..1 inside sub-rect

    localUvs[i * 2] = lu;
    localUvs[i * 2 + 1] = lv;

    // Remap UV attribute to exact photographic sub-region of tree-left / tree-right
    const su = uMin + lu * (uMax - uMin);
    const sv = vMin + lv * (vMax - vMin);
    uv.setXY(i, su, sv);

    // Shift geometry so (0, 0, 0) is the exact woody stem pivot
    const x = lu - px;
    const y = lv - py;
    const distFromPivot = Math.min(Math.hypot(x, y) / 0.92, 1.0);

    // Gentle 3D botanical arch + slight tip droop toward camera for true volumetric feel
    const archZ =
      Math.sin(distFromPivot * Math.PI * 0.85) * spec.curveArch -
      Math.pow(distFromPivot, 2.2) * spec.curveArch * 0.35;

    pos.setXYZ(i, x, y, archZ);
    flexArr[i] = Math.pow(distFromPivot, 1.25);
  }

  pos.needsUpdate = true;
  uv.needsUpdate = true;
  geo.setAttribute('aLocalUv', new THREE.BufferAttribute(localUvs, 2));
  geo.setAttribute('aFlex', new THREE.BufferAttribute(flexArr, 1));
  geo.computeVertexNormals();
  return geo;
}

const QUAD_VERT = /* glsl */ `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

// Deep sunlit rainforest clearing backdrop with atmospheric depth & gentle dappled shimmer
const BG_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec2 uMouse;
  uniform float uTime;
  uniform float uScroll;
  varying vec2 vUv;

  void main() {
    // Subtle overscan crop to keep edges clean and hide any corner marks
    vec2 uv = (vUv - 0.5) * (0.90 - uScroll * 0.05) + 0.5;
    uv.y += 0.015;
    uv = clamp(uv, 0.01, 0.96);

    // Delicate organic distant canopy breeze in upper sunlit leaves only
    float upperCanopy = smoothstep(0.32, 0.88, vUv.y);
    float breeze = sin(uTime * 0.72 + vUv.x * 11.0 + vUv.y * 5.0) * 0.0014 * upperCanopy;
    uv.x += breeze;

    vec4 col = texture2D(uMap, uv);

    // Subtle upper-left readability vignette for FrostLedger wordmark
    float topLeftVig = smoothstep(0.54, 0.0, length((vUv - vec2(0.08, 0.92)) * vec2(1.1, 1.5)));
    col.rgb *= (1.0 - topLeftVig * 0.28);

    // Warm morning sun glow breathing in the upper clearing
    float sunGlow = exp(-length((vUv - vec2(0.45 + uMouse.x * 0.04, 0.87 + uMouse.y * 0.02)) * vec2(1.25, 1.85)) * 2.2);
    col.rgb += vec3(0.20, 0.16, 0.08) * sunGlow * (0.90 + 0.10 * sin(uTime * 0.42));

    // Seamless sunlit emerald-mist transition at bottom into Understory (#10261C)
    float bottomFade = smoothstep(0.0, 0.19, vUv.y);
    col.rgb = mix(vec3(0.063, 0.149, 0.110), col.rgb, bottomFade);

    gl_FragColor = vec4(col.rgb, 1.0);
  }
`;

// Soft drifting Pacific Northwest valley mist between background clearing and foreground trees
const MIST_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouse;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = p * 2.04 + vec2(3.1, 1.7);
      a *= 0.5;
    }
    return v;
  }

  void main() {
    vec2 p = vUv * vec2(3.2, 2.2);
    p.x -= uTime * 0.022 + uMouse.x * 0.08;
    p.y += sin(uTime * 0.18) * 0.04;

    float m1 = fbm(p);
    float m2 = fbm(p * 1.7 + vec2(uTime * 0.015, -0.8));
    float mist = smoothstep(0.36, 0.78, m1 * 0.65 + m2 * 0.35);

    float verticalBand = smoothstep(0.04, 0.35, vUv.y) * smoothstep(0.88, 0.32, vUv.y);
    float centerOpen = smoothstep(0.0, 0.38, 1.0 - abs(vUv.x - 0.5) * 1.45);
    float alpha = mist * verticalBand * (0.45 + 0.55 * centerOpen) * 0.17;

    vec3 mistCol = mix(vec3(0.55, 0.72, 0.62), vec3(0.92, 0.88, 0.72), vUv.y * 0.65);
    gl_FragColor = vec4(mistCol, alpha);
  }
`;

// Volumetric morning sunbeams filtering down through swaying canopy boughs
const SUNBEAM_FRAG = /* glsl */ `
  uniform vec2 uMouse;
  uniform float uTime;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 origin = vec2(0.45 + uMouse.x * 0.05, 1.15);
    vec2 delta = vUv - origin;
    float angle = atan(delta.y, delta.x);
    float dist = length(delta);

    float ray1 = noise(vec2(angle * 7.8 + uTime * 0.06, dist * 1.35));
    float ray2 = noise(vec2(angle * 15.2 - uTime * 0.04, dist * 2.15));
    float shafts = pow(clamp(ray1 * 0.62 + ray2 * 0.38, 0.0, 1.0), 2.3);

    float cone = smoothstep(0.90, 0.16, abs(vUv.x - (0.47 + (1.0 - vUv.y) * 0.12 + uMouse.x * 0.04)));
    float verticalFade = smoothstep(0.06, 0.82, vUv.y) * smoothstep(1.04, 0.66, vUv.y);

    float intensity = shafts * cone * verticalFade * 0.34;
    vec3 warmSun = vec3(1.0, 0.93, 0.72);
    gl_FragColor = vec4(warmSun * intensity, intensity);
  }
`;

// Trunk-anchored Sitka spruce & cedar living foliage vertex shader:
// Keeps mossy tree trunks 100% solid & rooted while outer boughs, moss & ferns sway
// naturally in traveling gusts and visibly part/rustle locally when hovered!
const LIVING_TREE_VERT = /* glsl */ `
  uniform float uTime;
  uniform float uSide;
  uniform vec4 uWake0; // xy = world pos, zw = vel
  uniform vec4 uWake1;
  uniform vec4 uWake2;
  uniform vec4 uWake3;
  uniform vec4 uWakeStrength; // x, y, z, w strengths for slots 0..3

  varying vec2 vUv;
  varying float vHoverGlow;
  varying float vFlex;

  float getFoliageFlex(vec2 uv, float side) {
    float distFromTrunk = side < 0.0 ? uv.x : (1.0 - uv.x);
    // Rigid bark core sits in [0.0 .. 0.21]; zero stretch or rubbery wobble on trunk!
    float branchMask = smoothstep(0.20, 0.54, distFromTrunk);
    // Protruding trunk ferns along mid-lower trunk edge also flex gently
    float fernZone = smoothstep(0.14, 0.35, distFromTrunk) *
                     smoothstep(0.08, 0.26, uv.y) *
                     smoothstep(0.76, 0.46, uv.y) * 0.78;
    return clamp(max(branchMask, fernZone), 0.0, 1.0);
  }

  vec3 evalWake(vec3 worldPos, vec4 wake, float strength, float flex, inout float glowAccum) {
    if (strength <= 0.002) return vec3(0.0);
    vec2 diff = worldPos.xy - wake.xy;
    float d2 = dot(diff, diff);
    float radius = 1.75;
    float influence = exp(-d2 / (radius * radius)) * strength * flex;
    if (influence <= 0.001) return vec3(0.0);

    glowAccum += influence;
    vec2 dir = normalize(diff + vec2(0.0001, 0.0001));
    // Natural parting away from cursor + directional carry with pointer sweep
    vec2 xyDisp = (dir * 0.24 + wake.zw * 0.28) * influence;
    // Slight Z push gives genuine volumetric depth as leaves give way
    float zDisp = -0.32 * influence + sin(uTime * 11.0 + worldPos.y * 5.0) * 0.03 * influence;
    return vec3(xyDisp, zDisp);
  }

  void main() {
    vUv = uv;
    float flex = getFoliageFlex(uv, uSide);
    vFlex = flex;

    vec4 worldPos4 = modelMatrix * vec4(position, 1.0);
    vec3 worldPos = worldPos4.xyz;

    // 1. Multi-harmonic traveling rainforest breeze
    float wavePhase = uTime * 0.85 - worldPos.x * 0.44 + worldPos.y * 0.34;
    float slowSway = sin(wavePhase) * 0.075 + cos(uTime * 0.50 + worldPos.y * 0.8) * 0.042;
    float tipFlutter = sin(uTime * 2.9 + worldPos.x * 2.4 + worldPos.y * 3.2) * 0.018 * flex;

    vec3 disp = vec3(
      (slowSway + tipFlutter) * flex,
      (cos(wavePhase * 0.9 + 0.7) * 0.036 + tipFlutter * 0.65) * flex,
      sin(wavePhase * 1.15 + 1.2) * 0.08 * flex
    );

    // 2. Localized hover/brush spring wake across bough tips & ferns
    float glowAccum = 0.0;
    disp += evalWake(worldPos, uWake0, uWakeStrength.x, flex, glowAccum);
    disp += evalWake(worldPos, uWake1, uWakeStrength.y * 0.72, flex, glowAccum);
    disp += evalWake(worldPos, uWake2, uWakeStrength.z * 0.46, flex, glowAccum);
    disp += evalWake(worldPos, uWake3, uWakeStrength.w * 0.26, flex, glowAccum);

    // High-frequency needle rustle right where the cursor brushes the foliage
    float rustle = clamp(glowAccum, 0.0, 1.0);
    disp.x += sin(uTime * 14.0 + worldPos.y * 8.0 + worldPos.x * 4.5) * 0.032 * rustle;
    disp.y += cos(uTime * 11.5 + worldPos.x * 6.8) * 0.022 * rustle;

    vHoverGlow = rustle;
    worldPos4.xyz += disp;

    gl_Position = projectionMatrix * viewMatrix * worldPos4;
  }
`;

const LIVING_TREE_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform float uSide;
  varying vec2 vUv;
  varying float vHoverGlow;
  varying float vFlex;

  void main() {
    // Slight inset on right tree bottom-right edge to cleanly crop source corner mark
    vec2 sampleUv = vUv;
    if (uSide > 0.0) {
      sampleUv.x = sampleUv.x * 0.965;
      sampleUv.y = sampleUv.y * 0.97 + 0.03;
    }

    vec4 tex = texture2D(uMap, sampleUv);
    if (tex.a < 0.06) discard;

    // Warm golden sunlit translucency along inner foliage tips & wherever cursor parts boughs
    float innerEdge = uSide < 0.0 ? smoothstep(0.42, 0.96, vUv.x) : smoothstep(0.58, 0.04, vUv.x);
    vec3 sunBacklight = vec3(0.18, 0.16, 0.05) * (innerEdge * 0.36 + vHoverGlow * 0.95 * vFlex);
    vec3 col = tex.rgb + sunBacklight;

    // Gentle atmospheric emerald mist integration near forest floor
    float floorBlend = smoothstep(0.0, 0.12, vUv.y);
    col = mix(vec3(0.063, 0.149, 0.110), col, 0.38 + 0.62 * floorBlend);

    gl_FragColor = vec4(col, tex.a);
  }
`;

// Real 3D Curved Photographic Bough & Fern Layer Shader:
// Samples the ultra-crisp Sitka spruce / sword fern photography directly, feathers
// cropped stem edges organically so there are zero hard rectangular seams, bends
// flexibly along its length, and glows subtly with morning backlight when brushed!
const PHOTO_BOUGH_VERT = /* glsl */ `
  attribute float aFlex;
  attribute vec2 aLocalUv;

  uniform float uTime;
  uniform float uRustle;
  uniform float uWindPhase;
  uniform vec2 uBend;

  varying vec2 vUv;
  varying vec2 vLocalUv;
  varying float vFlex;

  void main() {
    vUv = uv;
    vLocalUv = aLocalUv;
    vFlex = aFlex;

    vec3 pos = position;

    // Natural organic tip-bend & high-frequency needle shimmer
    float ambientFlutter = sin(uTime * 2.4 + uWindPhase + pos.x * 4.5 + pos.y * 3.8) * 0.022;
    float activeRustle = sin(uTime * 15.0 + uWindPhase * 2.0 + pos.y * 10.0 + pos.x * 8.0) * 0.042 * uRustle;

    pos.x += (uBend.x * 0.14 + ambientFlutter * 0.55 + activeRustle * 0.85) * aFlex;
    pos.y += (uBend.y * 0.11 + cos(uTime * 2.0 + uWindPhase + pos.x * 3.0) * 0.016) * aFlex;
    pos.z += (ambientFlutter + activeRustle + (uBend.x - uBend.y) * 0.10) * aFlex;

    gl_Position = projectionMatrix * modelViewMatrix * vec4(pos, 1.0);
  }
`;

const PHOTO_BOUGH_FRAG = /* glsl */ `
  uniform sampler2D uMap;
  uniform vec3 uTint;
  uniform float uHoverGlow;
  uniform float uOpacity;
  uniform float uSide;
  uniform float uKind; // 0 = bough, 1 = fern, 2 = moss

  varying vec2 vUv;
  varying vec2 vLocalUv;
  varying float vFlex;

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.08) discard;

    // Smooth organic feathering ONLY along cropped interior sub-rect borders
    // so boughs emerge seamlessly from the tree trunks with zero hard rectangular seams!
    float stemFade = uSide < 0.0
      ? smoothstep(0.0, 0.24, vLocalUv.x)
      : smoothstep(1.0, 0.76, vLocalUv.x);
    float outerFade = uSide < 0.0
      ? smoothstep(1.0, 0.92, vLocalUv.x)
      : smoothstep(0.0, 0.08, vLocalUv.x);
    float topFade = smoothstep(1.0, 0.82, vLocalUv.y);
    float botFade = smoothstep(0.0, 0.18, vLocalUv.y);

    // Extra soft elliptical vignette for cropped fern rosettes so bark behind them vanishes cleanly
    float edgeMask = stemFade * outerFade * topFade * botFade;
    if (uKind > 0.5 && uKind < 1.5) {
      vec2 centered = (vLocalUv - vec2(uSide < 0.0 ? 0.56 : 0.44, 0.5)) * vec2(1.9, 2.0);
      float ellipse = smoothstep(1.08, 0.52, length(centered));
      edgeMask *= ellipse;
    }

    float finalAlpha = tex.a * edgeMask * uOpacity;
    if (finalAlpha < 0.03) discard;

    vec3 col = tex.rgb * uTint;

    // Warm morning sunlit rim-translucency as overhanging needles/ferns twist into the light on hover
    float sunRim = (0.06 + uHoverGlow * 0.42) * (0.35 + 0.65 * vFlex);
    col += vec3(0.24, 0.23, 0.08) * sunRim;

    gl_FragColor = vec4(col, finalAlpha);
  }
`;

// Komorebi dappled canopy leaf shadows drifting across the lower forest floor
const SHADOW_FRAG = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouse;
  varying vec2 vUv;

  float hash(vec2 p) {
    return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  float fbm(vec2 p) {
    float v = 0.0;
    float a = 0.5;
    mat2 rot = mat2(0.8, 0.6, -0.6, 0.8);
    for (int i = 0; i < 4; i++) {
      v += a * noise(p);
      p = rot * p * 2.05;
      a *= 0.5;
    }
    return v;
  }

  void main() {
    float bottomBand = smoothstep(0.30, 0.0, vUv.y);
    if (bottomBand <= 0.001) discard;

    vec2 p = vUv * vec2(7.0, 4.0);
    p += vec2(uTime * 0.045 + uMouse.x * 0.16, sin(uTime * 0.3) * 0.05 + uMouse.y * 0.08);

    float canopy = fbm(p + fbm(p * 0.65 - uTime * 0.025));
    float shadowMask = smoothstep(0.46, 0.69, canopy);
    float fringe = smoothstep(0.39, 0.49, canopy) * (1.0 - smoothstep(0.49, 0.61, canopy));

    vec3 shadowCol = vec3(0.03, 0.09, 0.06);
    vec3 warmFringe = vec3(0.92, 0.78, 0.46);
    vec3 finalCol = mix(shadowCol, warmFringe, fringe * 0.44);

    float alpha = (shadowMask * 0.28 + fringe * 0.12) * bottomBand;
    gl_FragColor = vec4(finalCol, alpha);
  }
`;

// 3D sunlit pollen / mist motes floating through the clearing & parting around cursor
const MOTE_VERT = /* glsl */ `
  uniform float uTime;
  uniform vec2 uMouseWorld;
  attribute float aPhase;
  attribute float aSize;
  varying float vAlpha;

  void main() {
    vec3 pos = position;
    pos.x += sin(uTime * 0.32 + aPhase) * 0.36;
    pos.y += mod(uTime * 0.08 + aPhase * 0.35, 1.2) * 0.75 - 0.45;
    pos.z += cos(uTime * 0.25 + aPhase * 1.4) * 0.18;

    vec2 diff = pos.xy - uMouseWorld;
    float d = length(diff);
    float push = exp(-(d * d) / 2.6) * 0.42;
    if (d > 0.001) {
      pos.xy += normalize(diff) * push;
    }

    vAlpha = 0.22 + 0.34 * (0.5 + 0.5 * sin(uTime * 0.95 + aPhase * 3.0));
    vec4 mvPos = modelViewMatrix * vec4(pos, 1.0);
    gl_PointSize = aSize * (7.8 / max(-mvPos.z, 1.5));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const MOTE_FRAG = /* glsl */ `
  varying float vAlpha;
  void main() {
    float d = length(gl_PointCoord - vec2(0.5));
    if (d > 0.5) discard;
    float soft = smoothstep(0.5, 0.06, d);
    gl_FragColor = vec4(0.97, 0.92, 0.74, soft * vAlpha);
  }
`;

// Delicate shaken-loose spruce needles / golden mist spores that drift down when brushing boughs
interface FallingNeedleParticle {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  rot: number;
  vRot: number;
  life: number;
  maxLife: number;
  size: number;
}

const NEEDLE_PARTICLE_COUNT = 20;

const NEEDLE_PARTICLE_VERT = /* glsl */ `
  attribute float aSize;
  attribute float aAlpha;
  attribute float aRot;
  varying float vAlpha;
  varying float vRot;

  void main() {
    vAlpha = aAlpha;
    vRot = aRot;
    vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
    gl_PointSize = aSize * (8.2 / max(-mvPos.z, 1.5));
    gl_Position = projectionMatrix * mvPos;
  }
`;

const NEEDLE_PARTICLE_FRAG = /* glsl */ `
  varying float vAlpha;
  varying float vRot;

  void main() {
    if (vAlpha <= 0.01) discard;
    vec2 p = gl_PointCoord - vec2(0.5);
    float c = cos(vRot);
    float s = sin(vRot);
    vec2 rp = vec2(c * p.x - s * p.y, s * p.x + c * p.y);
    // Fine slender hemlock/spruce needle silhouette
    float shape = length(vec2(rp.x * 2.2, rp.y * 6.5));
    if (shape > 0.5) discard;
    float soft = smoothstep(0.5, 0.14, shape);
    vec3 col = mix(vec3(0.38, 0.52, 0.22), vec3(0.76, 0.74, 0.42), clamp(rp.x + 0.5, 0.0, 1.0));
    gl_FragColor = vec4(col, soft * vAlpha);
  }
`;

function getFrustumSizeAtZ(camera: THREE.PerspectiveCamera, planeZ: number): [number, number] {
  const dist = Math.max(camera.position.z - planeZ, 0.5);
  const vFovRad = THREE.MathUtils.degToRad(camera.fov);
  const height = 2 * Math.tan(vFovRad * 0.5) * dist;
  const width = height * camera.aspect;
  return [width, height];
}

// Pre-allocated scratch helpers for zero GC inside useFrame
const _scratchRayDir = new THREE.Vector3();
const _scratchUnproj = new THREE.Vector3();

interface InteractiveRainforestSceneProps {
  scrollProgressRef: React.MutableRefObject<number>;
  containerRef: React.RefObject<HTMLDivElement>;
  isSoftwareGl: boolean;
  paused: boolean;
}

function InteractiveRainforestScene({
  scrollProgressRef,
  containerRef,
  isSoftwareGl,
  paused,
}: InteractiveRainforestSceneProps) {
  const { camera, gl, size, invalidate } = useThree();
  const perspCam = camera as THREE.PerspectiveCamera;

  const mouseTarget = useRef(new THREE.Vector2(0, 0));
  const mouseSmooth = useRef(new THREE.Vector2(0, 0));
  const mousePrevWorld = useRef(new THREE.Vector2(0, 0));
  const mouseWorldVel = useRef(new THREE.Vector2(0, 0));
  const pointerActiveRef = useRef(false);
  const lastMoveTimeRef = useRef(0);
  const lastTelemetryRef = useRef(0);

  const hoverWakeRef = useRef<HoverWakePoint[]>(
    Array.from({ length: 4 }, () => ({ x: 0, y: 0, vx: 0, vy: 0, strength: 0 })),
  );

  const [photoTextures, setPhotoTextures] = useState<{
    bg: THREE.Texture;
    left: THREE.Texture;
    right: THREE.Texture;
  } | null>(null);

  useEffect(() => {
    const loader = new THREE.TextureLoader();
    let cancelled = false;
    const loaded: THREE.Texture[] = [];
    const maxAniso = Math.min(gl.capabilities.getMaxAnisotropy(), 8);

    Promise.all([
      loader.loadAsync('/assets/rainforest/canopy-bg.webp'),
      loader.loadAsync('/assets/rainforest/tree-left.webp'),
      loader.loadAsync('/assets/rainforest/tree-right.webp'),
    ])
      .then(([bg, left, right]) => {
        if (cancelled) {
          bg.dispose();
          left.dispose();
          right.dispose();
          return;
        }
        [bg, left, right].forEach((t) => {
          t.colorSpace = THREE.SRGBColorSpace;
          t.minFilter = THREE.LinearMipmapLinearFilter;
          t.magFilter = THREE.LinearFilter;
          t.anisotropy = maxAniso;
          t.needsUpdate = true;
          loaded.push(t);
        });
        setPhotoTextures({ bg, left, right });
        invalidate();
      })
      .catch(() => {
        // PhotoParallaxFallback remains visible beneath canvas
      });

    return () => {
      cancelled = true;
      loaded.forEach((t) => t.dispose());
    };
  }, [gl, invalidate]);

  const isNarrow = size.width < 768;
  const photoLayers: PhotoFoliageLayerSpec[] = useMemo(
    () => buildPhotoFoliageLayers(isNarrow),
    [isNarrow],
  );

  // Curved 3D photographic bough/fern geometries
  const layerGeos = useMemo(
    () => photoLayers.map((spec) => createPhotoBoughGeometry(spec)),
    [photoLayers],
  );

  // Per-layer independent spring physics states & mesh refs
  const springStatesRef = useRef<FoliageSpringState[]>([]);
  if (springStatesRef.current.length !== photoLayers.length) {
    springStatesRef.current = photoLayers.map(() => createInitialSpringState());
  }
  const layerMeshRefs = useRef<Array<THREE.Mesh | null>>([]);

  // Individual ShaderMaterials for each photographic 3D bough/fern layer
  const layerMaterials = useMemo(() => {
    return photoLayers.map(
      (spec) =>
        new THREE.ShaderMaterial({
          vertexShader: PHOTO_BOUGH_VERT,
          fragmentShader: PHOTO_BOUGH_FRAG,
          uniforms: {
            uMap: { value: null },
            uTime: { value: 0 },
            uRustle: { value: 0 },
            uWindPhase: { value: spec.windPhase },
            uBend: { value: new THREE.Vector2(0, 0) },
            uTint: { value: new THREE.Vector3(spec.tint[0], spec.tint[1], spec.tint[2]) },
            uHoverGlow: { value: 0 },
            uOpacity: { value: spec.opacity },
            uSide: { value: spec.side },
            uKind: { value: spec.kind === 'fern' ? 1.0 : spec.kind === 'moss' ? 2.0 : 0.0 },
          },
          transparent: true,
          side: THREE.DoubleSide,
          depthWrite: false,
        }),
    );
  }, [photoLayers]);

  const quadGeo = useMemo(() => new THREE.PlaneGeometry(1, 1, 1, 1), []);
  // High-resolution subdivided mesh for localized bough & fern flexing on the main trees
  const treePlaneGeo = useMemo(() => new THREE.PlaneGeometry(1, 1, 44, 60), []);

  const moteGeo = useMemo(() => {
    const count = 64;
    const positions = new Float32Array(count * 3);
    const phases = new Float32Array(count);
    const sizes = new Float32Array(count);
    for (let i = 0; i < count; i++) {
      const h1 = ((i * 0.6180339887) % 1) * 2 - 1;
      const h2 = ((i * 0.3819660113 + 0.17) % 1) * 2 - 1;
      const h3 = ((i * 0.7548776662 + 0.41) % 1) * 2 - 1;
      positions[i * 3] = h1 * 5.8;
      positions[i * 3 + 1] = h2 * 3.2;
      positions[i * 3 + 2] = h3 * 1.4 - 0.1;
      phases[i] = i * 1.37;
      sizes[i] = 3.2 + (i % 5) * 1.3;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aPhase', new THREE.BufferAttribute(phases, 1));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    return g;
  }, []);

  const needleParticlesRef = useRef<FallingNeedleParticle[]>(
    Array.from({ length: NEEDLE_PARTICLE_COUNT }, () => ({
      x: 0,
      y: -10,
      z: 0,
      vx: 0,
      vy: 0,
      vz: 0,
      rot: 0,
      vRot: 0,
      life: 0,
      maxLife: 1,
      size: 6,
    })),
  );
  const nextNeedleCursorRef = useRef(0);
  const lastNeedleSpawnRef = useRef(0);

  const needleParticleGeo = useMemo(() => {
    const positions = new Float32Array(NEEDLE_PARTICLE_COUNT * 3);
    const sizes = new Float32Array(NEEDLE_PARTICLE_COUNT);
    const alphas = new Float32Array(NEEDLE_PARTICLE_COUNT);
    const rots = new Float32Array(NEEDLE_PARTICLE_COUNT);
    const g = new THREE.BufferGeometry();
    g.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    g.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    g.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    g.setAttribute('aRot', new THREE.BufferAttribute(rots, 1));
    return g;
  }, []);

  const bgMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: BG_FRAG,
        uniforms: {
          uMap: { value: null },
          uMouse: { value: new THREE.Vector2(0, 0) },
          uTime: { value: 0 },
          uScroll: { value: 0 },
        },
        depthWrite: false,
      }),
    [],
  );

  const mistMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: MIST_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uMouse: { value: new THREE.Vector2(0, 0) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const sunbeamMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: SUNBEAM_FRAG,
        uniforms: {
          uMouse: { value: new THREE.Vector2(0, 0) },
          uTime: { value: 0 },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );

  const leftTreeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: LIVING_TREE_VERT,
        fragmentShader: LIVING_TREE_FRAG,
        uniforms: {
          uMap: { value: null },
          uTime: { value: 0 },
          uSide: { value: -1.0 },
          uWake0: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWake1: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWake2: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWake3: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWakeStrength: { value: new THREE.Vector4(0, 0, 0, 0) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const rightTreeMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: LIVING_TREE_VERT,
        fragmentShader: LIVING_TREE_FRAG,
        uniforms: {
          uMap: { value: null },
          uTime: { value: 0 },
          uSide: { value: 1.0 },
          uWake0: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWake1: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWake2: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWake3: { value: new THREE.Vector4(0, 0, 0, 0) },
          uWakeStrength: { value: new THREE.Vector4(0, 0, 0, 0) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const shadowMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: QUAD_VERT,
        fragmentShader: SHADOW_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uMouse: { value: new THREE.Vector2(0, 0) },
        },
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  const moteMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: MOTE_VERT,
        fragmentShader: MOTE_FRAG,
        uniforms: {
          uTime: { value: 0 },
          uMouseWorld: { value: new THREE.Vector2(0, 0) },
        },
        transparent: true,
        blending: THREE.AdditiveBlending,
        depthWrite: false,
      }),
    [],
  );

  const needleParticleMat = useMemo(
    () =>
      new THREE.ShaderMaterial({
        vertexShader: NEEDLE_PARTICLE_VERT,
        fragmentShader: NEEDLE_PARTICLE_FRAG,
        transparent: true,
        depthWrite: false,
      }),
    [],
  );

  // Bind photographic textures to backdrop, main trees, and all 3D photographic bough layers
  useEffect(() => {
    if (!photoTextures) return;
    bgMat.uniforms.uMap.value = photoTextures.bg;
    leftTreeMat.uniforms.uMap.value = photoTextures.left;
    rightTreeMat.uniforms.uMap.value = photoTextures.right;
    photoLayers.forEach((spec, idx) => {
      const mat = layerMaterials[idx];
      if (mat) {
        mat.uniforms.uMap.value = spec.sourceSide < 0 ? photoTextures.left : photoTextures.right;
      }
    });
    invalidate();
  }, [photoTextures, photoLayers, layerMaterials, bgMat, leftTreeMat, rightTreeMat, invalidate]);

  useEffect(() => {
    return () => {
      quadGeo.dispose();
      treePlaneGeo.dispose();
      moteGeo.dispose();
      needleParticleGeo.dispose();
      bgMat.dispose();
      mistMat.dispose();
      sunbeamMat.dispose();
      leftTreeMat.dispose();
      rightTreeMat.dispose();
      shadowMat.dispose();
      moteMat.dispose();
      needleParticleMat.dispose();
    };
  }, [
    quadGeo,
    treePlaneGeo,
    moteGeo,
    needleParticleGeo,
    bgMat,
    mistMat,
    sunbeamMat,
    leftTreeMat,
    rightTreeMat,
    shadowMat,
    moteMat,
    needleParticleMat,
  ]);

  useEffect(() => {
    return () => {
      layerGeos.forEach((g) => g.dispose());
      layerMaterials.forEach((m) => m.dispose());
    };
  }, [layerGeos, layerMaterials]);

  useEffect(() => {
    const onPointerMove = (e: PointerEvent) => {
      const nx = (e.clientX / Math.max(window.innerWidth, 1)) * 2 - 1;
      const ny = -((e.clientY / Math.max(window.innerHeight, 1)) * 2 - 1);
      mouseTarget.current.set(nx, ny);
      pointerActiveRef.current = true;
      lastMoveTimeRef.current = performance.now();
      if (isSoftwareGl) invalidate();
    };
    const onPointerLeave = () => {
      pointerActiveRef.current = false;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerleave', onPointerLeave, { passive: true });
    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerleave', onPointerLeave);
    };
  }, [isSoftwareGl, invalidate]);

  // Software-WebGL paced frame scheduler (prevents SwiftShader CPU starvation)
  useEffect(() => {
    if (!isSoftwareGl || paused) return;
    let alive = true;
    let timerId = 0;

    const scheduleNext = () => {
      if (!alive) return;
      const ctx = gl.getContext() as WebGL2RenderingContext;
      if (typeof ctx.fenceSync === 'function') {
        const sync = ctx.fenceSync(ctx.SYNC_GPU_COMMANDS_COMPLETE, 0);
        ctx.flush();
        const poll = () => {
          if (!alive) {
            if (sync) ctx.deleteSync(sync);
            return;
          }
          const status = sync ? ctx.getSyncParameter(sync, ctx.SYNC_STATUS) : ctx.SIGNALED;
          if (status === ctx.UNSIGNALED) {
            timerId = window.setTimeout(poll, 8);
          } else {
            if (sync) ctx.deleteSync(sync);
            timerId = window.setTimeout(() => {
              if (!alive) return;
              invalidate();
              scheduleNext();
            }, 80);
          }
        };
        timerId = window.setTimeout(poll, 8);
      } else {
        timerId = window.setTimeout(() => {
          if (!alive) return;
          invalidate();
          scheduleNext();
        }, 90);
      }
    };

    invalidate();
    scheduleNext();

    return () => {
      alive = false;
      window.clearTimeout(timerId);
    };
  }, [isSoftwareGl, paused, gl, invalidate]);

  const leftTreeRef = useRef<THREE.Mesh>(null);
  const rightTreeRef = useRef<THREE.Mesh>(null);

  const projectMouseToZ = (ndcX: number, ndcY: number, targetZ: number): [number, number] => {
    _scratchUnproj.set(ndcX, ndcY, 0.5).unproject(perspCam);
    _scratchRayDir.copy(_scratchUnproj).sub(perspCam.position).normalize();
    const t = (targetZ - perspCam.position.z) / (_scratchRayDir.z || -1);
    return [perspCam.position.x + _scratchRayDir.x * t, perspCam.position.y + _scratchRayDir.y * t];
  };

  useFrame((state, delta) => {
    const dt = Math.min(Math.max(delta, 0.001), 0.05);
    const t = state.clock.elapsedTime;
    const scroll = scrollProgressRef.current;

    // 1. Subtle 3D perspective camera parallax (genuine depth, not flat sideways screen shifting)
    mouseSmooth.current.x = THREE.MathUtils.damp(mouseSmooth.current.x, mouseTarget.current.x, 5.2, dt);
    mouseSmooth.current.y = THREE.MathUtils.damp(mouseSmooth.current.y, mouseTarget.current.y, 5.2, dt);

    const targetCamX = mouseSmooth.current.x * 0.28;
    const targetCamY = mouseSmooth.current.y * 0.16;
    const targetCamZ = 8.2 - scroll * 1.45;
    perspCam.position.x = THREE.MathUtils.damp(perspCam.position.x, targetCamX, 4.0, dt);
    perspCam.position.y = THREE.MathUtils.damp(perspCam.position.y, targetCamY, 4.0, dt);
    perspCam.position.z = THREE.MathUtils.damp(perspCam.position.z, targetCamZ, 5.0, dt);
    perspCam.lookAt(mouseSmooth.current.x * 0.05, mouseSmooth.current.y * 0.03, -2.5);

    // 2. Project pointer into world coordinates at canopy depth & compute smooth velocity
    const [curWorldX, curWorldY] = projectMouseToZ(mouseSmooth.current.x, mouseSmooth.current.y, 0.25);
    const rawVx = (curWorldX - mousePrevWorld.current.x) / dt;
    const rawVy = (curWorldY - mousePrevWorld.current.y) / dt;
    mouseWorldVel.current.x = THREE.MathUtils.damp(mouseWorldVel.current.x, rawVx, 9.0, dt);
    mouseWorldVel.current.y = THREE.MathUtils.damp(mouseWorldVel.current.y, rawVy, 9.0, dt);
    mousePrevWorld.current.set(curWorldX, curWorldY);

    const nowMs = performance.now();
    const isHoverActive = pointerActiveRef.current && nowMs - lastMoveTimeRef.current < 1600;

    // 3. Update 4-slot hover wake for the main photographic Sitka spruce trees (z ≈ -1.0)
    const [treeCurX, treeCurY] = projectMouseToZ(mouseSmooth.current.x, mouseSmooth.current.y, -0.98);
    const wake = hoverWakeRef.current;
    updateHoverWake(
      wake,
      treeCurX,
      treeCurY,
      mouseWorldVel.current.x,
      mouseWorldVel.current.y,
      dt,
      pointerActiveRef.current,
    );

    const syncTreeWakeUniforms = (mat: THREE.ShaderMaterial) => {
      mat.uniforms.uTime.value = t;
      (mat.uniforms.uWake0.value as THREE.Vector4).set(wake[0].x, wake[0].y, wake[0].vx, wake[0].vy);
      (mat.uniforms.uWake1.value as THREE.Vector4).set(wake[1].x, wake[1].y, wake[1].vx, wake[1].vy);
      (mat.uniforms.uWake2.value as THREE.Vector4).set(wake[2].x, wake[2].y, wake[2].vx, wake[2].vy);
      (mat.uniforms.uWake3.value as THREE.Vector4).set(wake[3].x, wake[3].y, wake[3].vx, wake[3].vy);
      (mat.uniforms.uWakeStrength.value as THREE.Vector4).set(
        wake[0].strength,
        wake[1].strength,
        wake[2].strength,
        wake[3].strength,
      );
    };

    syncTreeWakeUniforms(leftTreeMat);
    syncTreeWakeUniforms(rightTreeMat);

    // 4. Update atmospheric backdrop, mist, sunbeams, shadows & motes
    bgMat.uniforms.uTime.value = t;
    bgMat.uniforms.uMouse.value.copy(mouseSmooth.current);
    bgMat.uniforms.uScroll.value = scroll;

    mistMat.uniforms.uTime.value = t;
    mistMat.uniforms.uMouse.value.copy(mouseSmooth.current);

    sunbeamMat.uniforms.uTime.value = t;
    sunbeamMat.uniforms.uMouse.value.copy(mouseSmooth.current);

    shadowMat.uniforms.uTime.value = t;
    shadowMat.uniforms.uMouse.value.copy(mouseSmooth.current);

    moteMat.uniforms.uTime.value = t;
    (moteMat.uniforms.uMouseWorld.value as THREE.Vector2).set(curWorldX, curWorldY);

    // 5. Scroll canopy parting on the framing photographic Sitka spruce trunks
    const [treeVpW, treeVpH] = getFrustumSizeAtZ(perspCam, -0.98);
    const treeW = treeVpW * (isNarrow ? 0.56 : 0.44);
    const treeH = Math.max(treeVpH * 1.18, treeW * 1.48);
    const baseOffset = treeVpW * 0.5 - treeW * 0.43;
    const scrollPart = scroll * 1.15;

    if (leftTreeRef.current) {
      leftTreeRef.current.scale.set(treeW, treeH, 1);
      leftTreeRef.current.position.set(-baseOffset - scrollPart, -0.05, -1.05);
    }
    if (rightTreeRef.current) {
      rightTreeRef.current.scale.set(treeW, treeH, 1);
      rightTreeRef.current.position.set(baseOffset + scrollPart, -0.05, -0.92);
    }

    // 6. Step physical 3D photographic bough, fern & moss layers
    let peakHoverEnergy = 0;

    for (let i = 0; i < photoLayers.length; i++) {
      const spec = photoLayers[i];
      const mesh = layerMeshRefs.current[i];
      const spring = springStatesRef.current[i];
      const mat = layerMaterials[i];
      if (!mesh || !spring || !mat) continue;

      const [planeW, planeH] = getFrustumSizeAtZ(perspCam, spec.z);
      const anchorX = spec.normX * (planeW * 0.5) + spec.side * scroll * 1.45;
      const anchorY = spec.normY * (planeH * 0.5);
      mesh.position.set(anchorX, anchorY, spec.z);

      const scaleW = planeH * spec.widthFactor * (isNarrow ? 0.85 : 1.0);
      const scaleH = planeH * spec.heightFactor;
      mesh.scale.set(scaleW, scaleH, 1.0);

      // Estimate world-space foliage mass center from stem pivot
      const massX = anchorX + spec.tipDir[0] * scaleW * 0.46;
      const massY = anchorY + spec.tipDir[1] * scaleH * 0.42;

      const [cX, cY] = projectMouseToZ(mouseSmooth.current.x, mouseSmooth.current.y, spec.z);

      const wind = computeNaturalWind(t, massX, massY, spec.windPhase);
      const windRotZ = wind.gustX * 0.044 * spec.windAmp;
      const windRotY = wind.gustY * 0.062 * spec.windAmp;
      const windRotX = (wind.gustY * 0.036 + wind.flutter * 0.025) * spec.windAmp;

      const brush = pointerActiveRef.current
        ? computeCursorBrushForce(
            massX,
            massY,
            cX,
            cY,
            mouseWorldVel.current.x,
            mouseWorldVel.current.y,
            spec.reach * 1.15 + 0.5,
            spec.side,
          )
        : { torqueX: 0, torqueY: 0, torqueZ: 0, rustleImpulse: 0, proximity: 0 };

      stepFoliageSpring(
        spring,
        windRotX + brush.torqueX,
        windRotY + brush.torqueY,
        windRotZ + brush.torqueZ,
        brush.rustleImpulse,
        brush.proximity,
        spec.stiffness,
        spec.damping,
        dt,
      );

      mesh.rotation.set(
        spec.baseRot[0] + spring.rx,
        spec.baseRot[1] + spring.ry,
        spec.baseRot[2] + spring.rz,
      );

      mat.uniforms.uTime.value = t;
      mat.uniforms.uRustle.value = spring.rustle;
      mat.uniforms.uHoverGlow.value = spring.hoverGlow;
      (mat.uniforms.uBend.value as THREE.Vector2).set(
        spring.vrz * 0.28 + spring.rz * 1.1,
        spring.vrx * 0.25 + spring.rx * 1.1,
      );

      if (spring.rustle > peakHoverEnergy) {
        peakHoverEnergy = spring.rustle;
      }

      // Gently shake loose occasional delicate hemlock needles when brushing firmly across a bough
      if (
        isHoverActive &&
        brush.rustleImpulse > 0.45 &&
        nowMs - lastNeedleSpawnRef.current > 240
      ) {
        lastNeedleSpawnRef.current = nowMs;
        const p = needleParticlesRef.current[nextNeedleCursorRef.current % NEEDLE_PARTICLE_COUNT];
        nextNeedleCursorRef.current += 1;
        p.x = massX + Math.sin(t * 7.3 + i) * 0.45;
        p.y = massY + Math.cos(t * 5.9 + i) * 0.3;
        p.z = spec.z + 0.1;
        p.vx =
          THREE.MathUtils.clamp(mouseWorldVel.current.x * 0.12, -0.7, 0.7) +
          Math.sin(t * 3.1 + i) * 0.16;
        p.vy = -0.32 - Math.abs(Math.cos(t * 2.7)) * 0.24;
        p.vz = 0.06;
        p.rot = t * 2.0 + i;
        p.vRot = (i % 2 === 0 ? 1 : -1) * (1.6 + (i % 3) * 0.65);
        p.life = 0;
        p.maxLife = 3.0 + (i % 4) * 0.6;
        p.size = 6.2 + (i % 4) * 1.6;
      }
    }

    // 7. Step shaken-loose drifting needles
    const posAttr = needleParticleGeo.attributes.position as THREE.BufferAttribute;
    const sizeAttr = needleParticleGeo.attributes.aSize as THREE.BufferAttribute;
    const alphaAttr = needleParticleGeo.attributes.aAlpha as THREE.BufferAttribute;
    const rotAttr = needleParticleGeo.attributes.aRot as THREE.BufferAttribute;
    let anyAlive = false;

    for (let i = 0; i < NEEDLE_PARTICLE_COUNT; i++) {
      const p = needleParticlesRef.current[i];
      if (p.life < p.maxLife && p.maxLife > 1.1) {
        anyAlive = true;
        p.life += dt;
        const f = p.life / p.maxLife;
        p.x += (p.vx + Math.sin(t * 2.6 + i * 1.3) * 0.3) * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vx *= Math.exp(-0.9 * dt);
        p.rot += p.vRot * dt;

        const alpha = Math.sin(Math.min(f, 1) * Math.PI) * 0.76;
        posAttr.setXYZ(i, p.x, p.y, p.z);
        sizeAttr.setX(i, p.size);
        alphaAttr.setX(i, alpha);
        rotAttr.setX(i, p.rot);
      } else {
        alphaAttr.setX(i, 0);
      }
    }
    if (anyAlive) {
      posAttr.needsUpdate = true;
      sizeAttr.needsUpdate = true;
      alphaAttr.needsUpdate = true;
      rotAttr.needsUpdate = true;
    }

    if (containerRef.current && nowMs - lastTelemetryRef.current > 125) {
      lastTelemetryRef.current = nowMs;
      containerRef.current.dataset.hoverEnergy = peakHoverEnergy.toFixed(2);
    }
  });

  const [bgVpW, bgVpH] = getFrustumSizeAtZ(perspCam, -5.6);
  const bgAspect = 16 / 9;
  const vpAspect = bgVpW / Math.max(bgVpH, 0.001);
  const bgScale: [number, number, number] =
    vpAspect > bgAspect
      ? [bgVpW * 1.18, (bgVpW / bgAspect) * 1.18, 1]
      : [bgVpH * bgAspect * 1.18, bgVpH * 1.18, 1];

  const [mistVpW, mistVpH] = getFrustumSizeAtZ(perspCam, -3.4);
  const [beamVpW, beamVpH] = getFrustumSizeAtZ(perspCam, -2.2);
  const [treeVpW, treeVpH] = getFrustumSizeAtZ(perspCam, -0.98);
  const initTreeW = treeVpW * (isNarrow ? 0.56 : 0.44);
  const initTreeH = Math.max(treeVpH * 1.18, initTreeW * 1.48);
  const initTreeOffset = treeVpW * 0.5 - initTreeW * 0.43;
  const [shadowVpW, shadowVpH] = getFrustumSizeAtZ(perspCam, 1.65);

  if (!photoTextures) return null;

  return (
    <>
      {/* Layer 1: Deep sunlit rainforest clearing */}
      <mesh geometry={quadGeo} material={bgMat} scale={bgScale} position={[0, 0, -5.6]} renderOrder={0} />

      {/* Layer 2: Drifting valley mist separating background clearing from foreground canopy */}
      <mesh
        geometry={quadGeo}
        material={mistMat}
        scale={[mistVpW * 1.16, mistVpH * 1.16, 1]}
        position={[0, 0, -3.4]}
        renderOrder={1}
      />

      {/* Layer 3: Volumetric morning sunbeams */}
      <mesh
        geometry={quadGeo}
        material={sunbeamMat}
        scale={[beamVpW * 1.15, beamVpH * 1.15, 1]}
        position={[0, 0, -2.2]}
        renderOrder={2}
      />

      {/* Layer 4: Photographic ancient Sitka spruce & cedar framing trees with trunk-anchored living boughs */}
      <mesh
        ref={leftTreeRef}
        geometry={treePlaneGeo}
        material={leftTreeMat}
        scale={[initTreeW, initTreeH, 1]}
        position={[-initTreeOffset, -0.05, -1.05]}
        renderOrder={3}
      />
      <mesh
        ref={rightTreeRef}
        geometry={treePlaneGeo}
        material={rightTreeMat}
        scale={[initTreeW, initTreeH, 1]}
        position={[initTreeOffset, -0.05, -0.92]}
        renderOrder={4}
      />

      {/* Layer 5: 10 photorealistic 3D depth-curved overhanging bough, moss & fern layers */}
      {photoLayers.map((spec, idx) => (
        <mesh
          key={spec.id}
          ref={(el) => {
            layerMeshRefs.current[idx] = el;
          }}
          geometry={layerGeos[idx]}
          material={layerMaterials[idx]}
          position={[spec.normX * 4, spec.normY * 2.5, spec.z]}
          rotation={spec.baseRot}
          renderOrder={10 + idx}
          frustumCulled={false}
        />
      ))}

      {/* Layer 6: Sunlit floating pollen motes & delicate shaken-loose spruce needles */}
      <points geometry={moteGeo} material={moteMat} renderOrder={45} frustumCulled={false} />
      <points
        geometry={needleParticleGeo}
        material={needleParticleMat}
        renderOrder={46}
        frustumCulled={false}
      />

      {/* Layer 7: Forest-floor komorebi dappled shadow wash */}
      <mesh
        geometry={quadGeo}
        material={shadowMat}
        scale={[shadowVpW * 1.15, shadowVpH * 1.15, 1]}
        position={[0, 0, 1.65]}
        renderOrder={50}
      />
    </>
  );
}

function PhotoParallaxFallback() {
  return (
    <div className="pointer-events-none absolute inset-0 overflow-hidden bg-canopy" aria-hidden="true">
      <img
        src="/assets/rainforest/canopy-bg.webp"
        alt=""
        className="h-full w-full scale-105 object-cover object-center"
      />
      <img
        src="/assets/rainforest/tree-left.webp"
        alt=""
        className="absolute -left-6 -top-8 h-[112%] w-auto max-w-[43%] object-contain object-left"
      />
      <img
        src="/assets/rainforest/tree-right.webp"
        alt=""
        className="absolute -right-6 -top-8 h-[112%] w-auto max-w-[43%] object-contain object-right"
      />
      <div
        className="absolute inset-x-0 bottom-0 h-44"
        style={{
          background:
            'linear-gradient(to top, #10261C 0%, rgba(16, 38, 28, 0.42) 55%, transparent 100%)',
        }}
      />
    </div>
  );
}

export function RainforestHeroCanvas({
  scrollProgressRef,
}: {
  scrollProgressRef: React.MutableRefObject<number>;
}) {
  const containerRef = useRef<HTMLDivElement>(null);
  const [webglSupported] = useState<boolean>(() => detectWebGLSupport());
  const [isSoftwareGl] = useState<boolean>(() => detectSoftwareWebGL());
  const [reducedMotion, setReducedMotion] = useState<boolean>(() => detectReducedMotion());
  const [contextLost, setContextLost] = useState(false);
  const [inView, setInView] = useState(true);
  const [tabHidden, setTabHidden] = useState(false);

  const canvasElRef = useRef<HTMLCanvasElement | null>(null);
  const lostHandlerRef = useRef<((e: Event) => void) | null>(null);

  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    const onChange = (e: MediaQueryListEvent) => setReducedMotion(e.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    if (typeof document === 'undefined') return;
    const onVis = () => setTabHidden(document.hidden);
    document.addEventListener('visibilitychange', onVis);
    return () => document.removeEventListener('visibilitychange', onVis);
  }, []);

  useEffect(() => {
    if (typeof IntersectionObserver === 'undefined' || !containerRef.current) return;
    const obs = new IntersectionObserver(([entry]) => setInView(entry.isIntersecting), {
      threshold: 0.02,
    });
    obs.observe(containerRef.current);
    return () => obs.disconnect();
  }, []);

  useEffect(() => {
    return () => {
      if (canvasElRef.current && lostHandlerRef.current) {
        canvasElRef.current.removeEventListener('webglcontextlost', lostHandlerRef.current);
      }
    };
  }, []);

  const useWebGL = webglSupported && !contextLost && !reducedMotion;
  const paused = !inView || tabHidden;
  const frameloop = paused ? 'never' : isSoftwareGl ? 'demand' : 'always';

  return (
    <div
      ref={containerRef}
      data-testid="rainforest-canvas"
      data-hover-energy="0.00"
      className="absolute inset-0 overflow-hidden bg-canopy"
    >
      <PhotoParallaxFallback />

      {useWebGL && (
        <ErrorBoundary fallback={null}>
          <div className="absolute inset-0">
            <Canvas
              dpr={isSoftwareGl ? 1 : [1, 1.75]}
              frameloop={frameloop}
              camera={{ fov: 42, position: [0, 0, 8.2], near: 0.1, far: 40 }}
              gl={{
                antialias: !isSoftwareGl,
                alpha: true,
                powerPreference: 'high-performance',
              }}
              onCreated={({ gl }) => {
                gl.outputColorSpace = THREE.SRGBColorSpace;
                gl.toneMapping = THREE.ACESFilmicToneMapping;
                gl.toneMappingExposure = 1.04;
                const dom = gl.domElement;
                const onLost = (e: Event) => {
                  e.preventDefault();
                  setContextLost(true);
                };
                canvasElRef.current = dom;
                lostHandlerRef.current = onLost;
                dom.addEventListener('webglcontextlost', onLost, false);
              }}
            >
              <InteractiveRainforestScene
                scrollProgressRef={scrollProgressRef}
                containerRef={containerRef}
                isSoftwareGl={isSoftwareGl}
                paused={paused}
              />
            </Canvas>
          </div>
        </ErrorBoundary>
      )}
    </div>
  );
}
