export type PhotoFoliageKind = 'bough' | 'fern' | 'moss';

export interface PhotoFoliageLayerSpec {
  id: string;
  kind: PhotoFoliageKind;
  /** Which photographic source texture to sample: -1 = tree-left.webp, 1 = tree-right.webp */
  sourceSide: -1 | 1;
  /** Which side of the viewport this 3D foliage frames */
  side: -1 | 1;
  /** UV sub-rectangle [uMin, vMin, uMax, vMax] extracted from the real photographic tree texture */
  uvRect: [number, number, number, number];
  /** Normalized pivot inside the UV sub-rect [px, py] (0..1) where the woody stem attaches */
  pivotUv: [number, number];
  /** Normalized viewport anchor position (-1..1) */
  normX: number;
  normY: number;
  /** True 3D Z depth (foreground layers sit closer to camera for rich perspective parallax) */
  z: number;
  /** World width and height scale relative to viewport height */
  widthFactor: number;
  heightFactor: number;
  /** Base 3D Euler rotation [rx, ry, rz] */
  baseRot: [number, number, number];
  /** 3D curvature arch & droop intensity */
  curveArch: number;
  /** Approximate direction from stem pivot to foliage mass center in world XY */
  tipDir: [number, number];
  /** Reach radius for hover brush physics */
  reach: number;
  /** Second-order spring stiffness & damping */
  stiffness: number;
  damping: number;
  /** Natural forest wind phase & responsiveness */
  windPhase: number;
  windAmp: number;
  /** Subtle tonal grading [r, g, b] to seat foreground layers naturally in depth */
  tint: [number, number, number];
  /** Opacity multiplier (0.78..0.98) */
  opacity: number;
}

export interface FoliageSpringState {
  rx: number;
  ry: number;
  rz: number;
  vrx: number;
  vry: number;
  vrz: number;
  /** 0..1 flutter/rustle excitation excited by pointer motion */
  rustle: number;
  /** 0..1 hover proximity for subtle golden backlit translucency */
  hoverGlow: number;
}

export interface HoverWakePoint {
  x: number;
  y: number;
  vx: number;
  vy: number;
  strength: number;
}

export interface CursorBrushResult {
  torqueX: number;
  torqueY: number;
  torqueZ: number;
  rustleImpulse: number;
  proximity: number;
}

export interface NaturalWindSample {
  gustX: number;
  gustY: number;
  flutter: number;
}

export function createInitialSpringState(): FoliageSpringState {
  return {
    rx: 0,
    ry: 0,
    rz: 0,
    vrx: 0,
    vry: 0,
    vrz: 0,
    rustle: 0,
    hoverGlow: 0,
  };
}

/**
 * Multi-harmonic traveling forest breeze.
 * Combines slow canopy swells, medium bough waves traveling across X,
 * and delicate needle/frond micro-shimmer.
 */
export function computeNaturalWind(
  time: number,
  x: number,
  y: number,
  phase: number,
): NaturalWindSample {
  const wavePos = time * 0.62 - x * 0.3 + y * 0.14;
  const slowSwell = Math.sin(wavePos * 0.52 + phase) * 0.65;
  const gust =
    Math.sin(wavePos * 1.28 + phase * 1.7) * 0.26 + Math.cos(time * 0.36 + phase * 0.6) * 0.22;
  const micro = Math.sin(time * 2.8 + phase * 2.3 + x * 0.9) * 0.14;

  return {
    gustX: slowSwell + gust,
    gustY: Math.cos(wavePos * 0.82 + phase * 1.2) * 0.45 + micro * 0.5,
    flutter: micro + Math.sin(time * 4.3 + phase * 3.1) * 0.08,
  };
}

/**
 * Computes natural physical brush & parting torques when the user's pointer hovers
 * near or sweeps across a 3D photographic foliage bough or fern cluster.
 */
export function computeCursorBrushForce(
  massX: number,
  massY: number,
  cursorX: number,
  cursorY: number,
  cursorVx: number,
  cursorVy: number,
  radius: number,
  side: -1 | 1,
): CursorBrushResult {
  const dx = massX - cursorX;
  const dy = massY - cursorY;
  const distSq = dx * dx + dy * dy;
  const safeRadius = Math.max(radius, 0.3);
  const invR2 = 1 / (safeRadius * safeRadius);

  const proximity = Math.exp(-distSq * invR2 * 1.35);
  if (proximity < 0.004) {
    return { torqueX: 0, torqueY: 0, torqueZ: 0, rustleImpulse: 0, proximity: 0 };
  }

  const dist = Math.sqrt(distSq) + 0.001;
  const nx = dx / dist;
  const ny = dy / dist;

  const rawSpeed = Math.hypot(cursorVx, cursorVy);
  const speed = Math.min(rawSpeed, 16);
  const vxClamped = rawSpeed > 0.001 ? (cursorVx / rawSpeed) * speed : 0;
  const vyClamped = rawSpeed > 0.001 ? (cursorVy / rawSpeed) * speed : 0;

  // 1. Gentle radial parting when hovering directly over boughs/ferns
  const partStrength = proximity * 0.19;
  // 2. Directional brush sweep when moving cursor through the leaves
  const brushStrength = proximity * 0.042;

  // Z-rotation swings the bough/frond around its woody stem pivot
  const rawTorqueZ =
    ny * partStrength -
    nx * side * partStrength * 0.6 +
    (vyClamped * brushStrength * 0.85 - vxClamped * side * brushStrength * 0.5);

  // Y-rotation twists the branch toward/away from viewer in 3D space
  const rawTorqueY = nx * partStrength * 1.1 + vxClamped * brushStrength * 1.05;

  // X-rotation gently pitches the overhanging tips in Z
  const rawTorqueX = -ny * partStrength * 0.65 - vyClamped * brushStrength * 0.58;

  const rustleImpulse = Math.min(1, proximity * (0.3 + speed * 0.14));

  return {
    torqueX: clamp(rawTorqueX, -0.42, 0.42),
    torqueY: clamp(rawTorqueY, -0.52, 0.52),
    torqueZ: clamp(rawTorqueZ, -0.36, 0.36),
    rustleImpulse,
    proximity,
  };
}

/**
 * Unconditionally stable semi-implicit Euler damped spring step for 3-axis foliage motion.
 */
export function stepFoliageSpring(
  state: FoliageSpringState,
  targetX: number,
  targetY: number,
  targetZ: number,
  rustleTarget: number,
  hoverProximity: number,
  stiffness: number,
  damping: number,
  dt: number,
): FoliageSpringState {
  const safeDt = clamp(dt, 0.0001, 0.045);
  const steps = safeDt > 0.022 ? 2 : 1;
  const h = safeDt / steps;

  let { rx, ry, rz, vrx, vry, vrz, rustle, hoverGlow } = state;

  for (let i = 0; i < steps; i++) {
    const ax = (targetX - rx) * stiffness - vrx * damping;
    const ay = (targetY - ry) * stiffness - vry * damping;
    const az = (targetZ - rz) * stiffness - vrz * damping;

    vrx += ax * h;
    vry += ay * h;
    vrz += az * h;

    rx += vrx * h;
    ry += vry * h;
    rz += vrz * h;
  }

  rx = clamp(rx, -0.45, 0.45);
  ry = clamp(ry, -0.55, 0.55);
  rz = clamp(rz, -0.38, 0.38);

  const rustleRate = rustleTarget > rustle ? 14 : 2.5;
  rustle += (rustleTarget - rustle) * (1 - Math.exp(-rustleRate * safeDt));

  const glowRate = hoverProximity > hoverGlow ? 8 : 3.2;
  hoverGlow += (hoverProximity - hoverGlow) * (1 - Math.exp(-glowRate * safeDt));

  state.rx = rx;
  state.ry = ry;
  state.rz = rz;
  state.vrx = vrx;
  state.vry = vry;
  state.vrz = vrz;
  state.rustle = clamp(rustle, 0, 1);
  state.hoverGlow = clamp(hoverGlow, 0, 1);

  return state;
}

/**
 * Updates a 4-slot ring buffer of smooth hover wake impulses passed to the photographic
 * Sitka spruce shaders so branches & ferns right under the cursor bend and recoil naturally.
 */
export function updateHoverWake(
  wake: HoverWakePoint[],
  cursorX: number,
  cursorY: number,
  cursorVx: number,
  cursorVy: number,
  dt: number,
  active: boolean,
): void {
  const safeDt = clamp(dt, 0.0001, 0.05);
  const speed = Math.min(Math.hypot(cursorVx, cursorVy), 14);

  const lead = wake[0];
  if (lead) {
    const follow = 1 - Math.exp(-15 * safeDt);
    lead.x += (cursorX - lead.x) * follow;
    lead.y += (cursorY - lead.y) * follow;
    const targetStrength = active ? clamp(0.45 + speed * 0.095, 0.45, 1.0) : 0;
    lead.strength +=
      (targetStrength - lead.strength) * (1 - Math.exp(-(active ? 11 : 3.4) * safeDt));
    const velLerp = 1 - Math.exp(-11 * safeDt);
    lead.vx += (clamp(cursorVx * 0.14, -1.35, 1.35) - lead.vx) * velLerp;
    lead.vy += (clamp(cursorVy * 0.14, -1.35, 1.35) - lead.vy) * velLerp;
  }

  for (let i = 1; i < wake.length; i++) {
    const prev = wake[i - 1];
    const curr = wake[i];
    const lag = Math.max(2.6, 8.0 - i * 1.9);
    const alpha = 1 - Math.exp(-lag * safeDt);
    curr.x += (prev.x - curr.x) * alpha;
    curr.y += (prev.y - curr.y) * alpha;
    curr.vx += (prev.vx * 0.72 - curr.vx) * alpha;
    curr.vy += (prev.vy * 0.72 - curr.vy) * alpha;
    curr.strength += (prev.strength * 0.7 - curr.strength) * (1 - Math.exp(-3.0 * safeDt));
  }
}

/**
 * Composes 10 photorealistic 3D depth-curved bough, fern & hanging-moss layers
 * extracted directly from the real Sitka spruce & Western redcedar textures
 * (`tree-left.webp` and `tree-right.webp`).
 *
 * Layered across staggered foreground Z depths (-0.25 to +0.92), they create authentic
 * 3D parallax overlap and independent spring-damped hover response while staying
 * 100% visually seamless with the photographic rainforest — zero synthetic sticker artifacts.
 */
export function buildPhotoFoliageLayers(isNarrow: boolean): PhotoFoliageLayerSpec[] {
  const s = isNarrow ? 0.78 : 1.0;

  return [
    // === LEFT SIDE FOREGROUND PHOTOGRAPHIC BOUGHS & FERNS ===
    {
      id: 'L-photo-upper-bough',
      kind: 'bough',
      sourceSide: -1,
      side: -1,
      uvRect: [0.22, 0.56, 0.99, 0.94],
      pivotUv: [0.04, 0.62],
      normX: -0.92,
      normY: 0.68,
      z: 0.22,
      widthFactor: 0.56 * s,
      heightFactor: 0.46 * s,
      baseRot: [0.06, 0.16, -0.04],
      curveArch: 0.24,
      tipDir: [0.85, -0.25],
      reach: 1.85 * s,
      stiffness: 18,
      damping: 4.1,
      windPhase: 0.4,
      windAmp: 1.05,
      tint: [1.02, 1.03, 0.96],
      opacity: 0.92,
    },
    {
      id: 'L-photo-mid-moss-bough',
      kind: 'moss',
      sourceSide: -1,
      side: -1,
      uvRect: [0.34, 0.21, 0.96, 0.63],
      pivotUv: [0.08, 0.82],
      normX: -0.78,
      normY: 0.34,
      z: 0.54,
      widthFactor: 0.48 * s,
      heightFactor: 0.44 * s,
      baseRot: [0.08, 0.22, -0.1],
      curveArch: 0.28,
      tipDir: [0.74, -0.45],
      reach: 1.65 * s,
      stiffness: 13,
      damping: 3.3,
      windPhase: 1.75,
      windAmp: 1.35,
      tint: [1.04, 1.03, 0.92],
      opacity: 0.88,
    },
    {
      id: 'L-photo-fern-upper',
      kind: 'fern',
      sourceSide: -1,
      side: -1,
      uvRect: [0.03, 0.43, 0.44, 0.67],
      pivotUv: [0.2, 0.38],
      normX: -0.9,
      normY: 0.02,
      z: 0.45,
      widthFactor: 0.34 * s,
      heightFactor: 0.3 * s,
      baseRot: [0.12, 0.2, -0.06],
      curveArch: 0.22,
      tipDir: [0.82, 0.18],
      reach: 1.25 * s,
      stiffness: 16,
      damping: 3.7,
      windPhase: 2.9,
      windAmp: 1.15,
      tint: [0.96, 1.02, 0.95],
      opacity: 0.94,
    },
    {
      id: 'L-photo-fern-lower',
      kind: 'fern',
      sourceSide: -1,
      side: -1,
      uvRect: [0.06, 0.17, 0.48, 0.43],
      pivotUv: [0.22, 0.32],
      normX: -0.88,
      normY: -0.52,
      z: 0.78,
      widthFactor: 0.42 * s,
      heightFactor: 0.36 * s,
      baseRot: [0.16, 0.24, 0.06],
      curveArch: 0.26,
      tipDir: [0.78, 0.26],
      reach: 1.42 * s,
      stiffness: 14,
      damping: 3.5,
      windPhase: 4.1,
      windAmp: 1.25,
      tint: [0.9, 0.96, 0.9],
      opacity: 0.94,
    },
    {
      id: 'L-photo-fore-canopy',
      kind: 'bough',
      sourceSide: -1,
      side: -1,
      uvRect: [0.36, 0.62, 0.99, 0.96],
      pivotUv: [0.05, 0.72],
      normX: -1.04,
      normY: 0.95,
      z: 0.92,
      widthFactor: 0.48 * s,
      heightFactor: 0.36 * s,
      baseRot: [0.14, 0.24, -0.14],
      curveArch: 0.26,
      tipDir: [0.86, -0.28],
      reach: 1.55 * s,
      stiffness: 15,
      damping: 3.6,
      windPhase: 5.2,
      windAmp: 1.28,
      tint: [0.82, 0.88, 0.82],
      opacity: 0.86,
    },

    // === RIGHT SIDE FOREGROUND PHOTOGRAPHIC BOUGHS & FERNS ===
    {
      id: 'R-photo-upper-bough',
      kind: 'bough',
      sourceSide: 1,
      side: 1,
      uvRect: [0.02, 0.56, 0.75, 0.94],
      pivotUv: [0.96, 0.64],
      normX: 0.92,
      normY: 0.68,
      z: 0.26,
      widthFactor: 0.58 * s,
      heightFactor: 0.46 * s,
      baseRot: [0.06, -0.16, 0.04],
      curveArch: 0.24,
      tipDir: [-0.85, -0.24],
      reach: 1.88 * s,
      stiffness: 18,
      damping: 4.1,
      windPhase: 1.15,
      windAmp: 1.05,
      tint: [1.02, 1.03, 0.95],
      opacity: 0.92,
    },
    {
      id: 'R-photo-mid-moss-bough',
      kind: 'moss',
      sourceSide: 1,
      side: 1,
      uvRect: [0.05, 0.32, 0.72, 0.68],
      pivotUv: [0.92, 0.74],
      normX: 0.82,
      normY: 0.26,
      z: 0.58,
      widthFactor: 0.52 * s,
      heightFactor: 0.42 * s,
      baseRot: [0.08, -0.22, 0.08],
      curveArch: 0.28,
      tipDir: [-0.78, -0.38],
      reach: 1.72 * s,
      stiffness: 13.5,
      damping: 3.4,
      windPhase: 2.55,
      windAmp: 1.32,
      tint: [1.04, 1.03, 0.92],
      opacity: 0.88,
    },
    {
      id: 'R-photo-lower-bough',
      kind: 'bough',
      sourceSide: 1,
      side: 1,
      uvRect: [0.06, 0.13, 0.7, 0.44],
      pivotUv: [0.92, 0.68],
      normX: 0.88,
      normY: -0.34,
      z: 0.68,
      widthFactor: 0.5 * s,
      heightFactor: 0.38 * s,
      baseRot: [0.12, -0.22, 0.12],
      curveArch: 0.26,
      tipDir: [-0.82, -0.34],
      reach: 1.62 * s,
      stiffness: 15,
      damping: 3.6,
      windPhase: 3.85,
      windAmp: 1.2,
      tint: [0.94, 0.98, 0.92],
      opacity: 0.92,
    },
    {
      id: 'R-photo-fern-trunk',
      kind: 'fern',
      sourceSide: 1,
      side: 1,
      uvRect: [0.56, 0.44, 0.95, 0.73],
      pivotUv: [0.78, 0.42],
      normX: 0.94,
      normY: -0.66,
      z: 0.82,
      widthFactor: 0.38 * s,
      heightFactor: 0.34 * s,
      baseRot: [0.16, -0.22, -0.06],
      curveArch: 0.24,
      tipDir: [-0.78, 0.26],
      reach: 1.35 * s,
      stiffness: 14.5,
      damping: 3.5,
      windPhase: 0.95,
      windAmp: 1.22,
      tint: [0.88, 0.95, 0.88],
      opacity: 0.92,
    },
    {
      id: 'R-photo-fore-canopy',
      kind: 'bough',
      sourceSide: 1,
      side: 1,
      uvRect: [0.02, 0.62, 0.62, 0.96],
      pivotUv: [0.95, 0.72],
      normX: 1.04,
      normY: 0.96,
      z: 0.94,
      widthFactor: 0.46 * s,
      heightFactor: 0.36 * s,
      baseRot: [0.14, -0.24, 0.14],
      curveArch: 0.26,
      tipDir: [-0.86, -0.28],
      reach: 1.55 * s,
      stiffness: 15,
      damping: 3.6,
      windPhase: 4.8,
      windAmp: 1.26,
      tint: [0.82, 0.88, 0.82],
      opacity: 0.86,
    },
  ];
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}
