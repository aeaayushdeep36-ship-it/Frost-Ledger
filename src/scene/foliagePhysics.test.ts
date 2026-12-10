import { describe, expect, it } from 'vitest';
import {
  buildPhotoFoliageLayers,
  computeCursorBrushForce,
  computeNaturalWind,
  createInitialSpringState,
  stepFoliageSpring,
  updateHoverWake,
  type HoverWakePoint,
} from './foliagePhysics';

describe('Botanical Foliage Spring Physics & Photorealistic 3D Canopy Layers', () => {
  it('responds locally near leaves and drops to zero far away', () => {
    const near = computeCursorBrushForce(-2.0, 1.0, -2.1, 0.9, 4.5, -1.2, 1.5, -1);
    expect(near.proximity).toBeGreaterThan(0.85);
    expect(near.rustleImpulse).toBeGreaterThan(0.3);
    expect(Math.abs(near.torqueX) + Math.abs(near.torqueY) + Math.abs(near.torqueZ)).toBeGreaterThan(0.1);

    const far = computeCursorBrushForce(-2.0, 1.0, 5.0, -3.5, 4.5, -1.2, 1.5, -1);
    expect(far.proximity).toBe(0);
    expect(far.torqueX).toBe(0);
    expect(far.torqueY).toBe(0);
    expect(far.torqueZ).toBe(0);
  });

  it('converges smoothly to brush target and returns to rest without exploding', () => {
    const state = createInitialSpringState();

    for (let i = 0; i < 15; i++) {
      stepFoliageSpring(state, 0.28, -0.24, 0.22, 0.9, 0.95, 16, 3.8, 1 / 60);
    }
    expect(Math.abs(state.rx)).toBeGreaterThan(0.08);
    expect(state.rustle).toBeGreaterThan(0.5);
    expect(state.hoverGlow).toBeGreaterThan(0.4);

    for (let i = 0; i < 180; i++) {
      stepFoliageSpring(state, 0, 0, 0, 0, 0, 16, 3.8, 1 / 60);
    }
    expect(Math.abs(state.rx)).toBeLessThan(0.01);
    expect(Math.abs(state.ry)).toBeLessThan(0.01);
    expect(Math.abs(state.rz)).toBeLessThan(0.01);
    expect(state.rustle).toBeLessThan(0.01);
  });

  it('remains numerically bounded even under large frame-time spikes', () => {
    const state = createInitialSpringState();
    for (let i = 0; i < 20; i++) {
      stepFoliageSpring(state, 0.4, -0.4, 0.35, 1.0, 1.0, 22, 3.5, 0.5);
    }
    expect(Number.isFinite(state.rx) && Math.abs(state.rx) <= 0.45).toBe(true);
    expect(Number.isFinite(state.ry) && Math.abs(state.ry) <= 0.55).toBe(true);
    expect(Number.isFinite(state.rz) && Math.abs(state.rz) <= 0.38).toBe(true);
  });

  it('varies natural wind organically across space and time', () => {
    const w1 = computeNaturalWind(1.0, -3.0, 1.0, 0.5);
    const w2 = computeNaturalWind(2.5, -3.0, 1.0, 0.5);
    const w3 = computeNaturalWind(1.0, 3.0, 1.0, 0.5);
    expect(w1.gustX).not.toBe(w2.gustX);
    expect(w1.gustX).not.toBe(w3.gustX);
  });

  it('propagates smooth trailing hover wake waves and decays when inactive', () => {
    const wake: HoverWakePoint[] = Array.from({ length: 4 }, () => ({
      x: 0,
      y: 0,
      vx: 0,
      vy: 0,
      strength: 0,
    }));

    for (let i = 0; i < 20; i++) {
      updateHoverWake(wake, -2.5, 1.2, 5.0, -1.5, 1 / 60, true);
    }
    expect(wake[0].strength).toBeGreaterThan(0.6);
    expect(wake[1].strength).toBeGreaterThan(0.25);
    expect(Math.abs(wake[0].x - -2.5)).toBeLessThan(0.15);

    for (let i = 0; i < 120; i++) {
      updateHoverWake(wake, -2.5, 1.2, 0, 0, 1 / 60, false);
    }
    expect(wake[0].strength).toBeLessThan(0.05);
    expect(wake[3].strength).toBeLessThan(0.05);
  });

  it('stages balanced photorealistic left & right 3D layers with valid UV sub-rects and open central clearing', () => {
    const layers = buildPhotoFoliageLayers(false);
    expect(layers.length).toBeGreaterThanOrEqual(8);

    const leftCount = layers.filter((c) => c.side === -1).length;
    const rightCount = layers.filter((c) => c.side === 1).length;
    expect(leftCount).toBeGreaterThanOrEqual(4);
    expect(rightCount).toBeGreaterThanOrEqual(4);

    for (const layer of layers) {
      const [u0, v0, u1, v1] = layer.uvRect;
      expect(u0 >= 0 && u1 <= 1 && u1 > u0).toBe(true);
      expect(v0 >= 0 && v1 <= 1 && v1 > v0).toBe(true);
      const insideCenterClearing = Math.abs(layer.normX) < 0.65 && layer.normY < 0.45;
      expect(insideCenterClearing).toBe(false);
    }
  });
});
