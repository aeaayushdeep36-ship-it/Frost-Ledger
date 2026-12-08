import { describe, expect, it } from 'vitest';
import {
  REFRIGERANTS,
  getRefrigerant,
  getRetrofitOptions,
  getTransitionType,
  lbsToMetricTonsCo2e,
} from '../refrigerants';

describe('EPA AIM Act Refrigerant Registry (40 CFR 84.64(b))', () => {
  const expectedGwps: ReadonlyArray<[string, number]> = [
    ['R-507A', 3985],
    ['R-404A', 3922],
    ['R-410A', 2088],
    ['R-22', 1810],
    ['R-407C', 1774],
    ['R-134a', 1430],
    ['R-449A', 1396],
    ['R-448A', 1386],
    ['R-32', 675],
    ['R-513A', 630],
    ['R-450A', 601],
    ['R-454B', 465],
    ['R-454C', 146],
    ['R-290', 3.3],
    ['R-744', 1],
  ];

  it('contains exact codified IPCC AR4 100-year GWP values for all 15 refrigerants', () => {
    expect(Object.keys(REFRIGERANTS)).toHaveLength(15);
    for (const [id, gwp] of expectedGwps) {
      expect(getRefrigerant(id).gwpAr4).toBe(gwp);
    }
  });

  it('throws a clear error for unknown refrigerant IDs', () => {
    expect(() => getRefrigerant('R-999Z')).toThrow(/Unknown refrigerant ID: "R-999Z"/);
  });

  it('sets coveredByPart84 accurately (true for HFC/blends with GWP > 53; false for R-22, R-290, R-744)', () => {
    const excluded = new Set(['R-22', 'R-290', 'R-744']);
    for (const spec of Object.values(REFRIGERANTS)) {
      if (excluded.has(spec.id)) {
        expect(spec.coveredByPart84).toBe(false);
      } else {
        expect(spec.gwpAr4).toBeGreaterThan(53);
        expect(spec.coveredByPart84).toBe(true);
      }
    }
  });
});

describe('EPA SNAP Retrofit & Replacement Guardrails', () => {
  it('allows FIELD_RETROFIT for approved A1-to-A1 transitions', () => {
    expect(getTransitionType('R-404A', 'R-448A')).toBe('FIELD_RETROFIT');
    expect(getTransitionType('R-404A', 'R-449A')).toBe('FIELD_RETROFIT');
    expect(getTransitionType('R-507A', 'R-448A')).toBe('FIELD_RETROFIT');
    expect(getTransitionType('R-507A', 'R-449A')).toBe('FIELD_RETROFIT');
    expect(getTransitionType('R-134a', 'R-513A')).toBe('FIELD_RETROFIT');
    expect(getTransitionType('R-134a', 'R-450A')).toBe('FIELD_RETROFIT');
    expect(getTransitionType('R-22', 'R-407C')).toBe('FIELD_RETROFIT');
  });

  it('strictly enforces EQUIPMENT_REPLACEMENT for A2L, A3, and CO2 transitions', () => {
    expect(getTransitionType('R-410A', 'R-454B')).toBe('EQUIPMENT_REPLACEMENT');
    expect(getTransitionType('R-410A', 'R-32')).toBe('EQUIPMENT_REPLACEMENT');
    expect(getTransitionType('R-404A', 'R-454C')).toBe('EQUIPMENT_REPLACEMENT');
    expect(getTransitionType('R-404A', 'R-744')).toBe('EQUIPMENT_REPLACEMENT');
    expect(getTransitionType('R-134a', 'R-290')).toBe('EQUIPMENT_REPLACEMENT');
    expect(getTransitionType('R-134a', 'R-744')).toBe('EQUIPMENT_REPLACEMENT');
    expect(getTransitionType('R-22', 'R-454B')).toBe('EQUIPMENT_REPLACEMENT');

    const r410aOptions = getRetrofitOptions('R-410A');
    expect(r410aOptions.every((opt) => opt.transitionType === 'EQUIPMENT_REPLACEMENT')).toBe(true);
  });

  it('returns SAME_REFRIGERANT when source and target IDs match', () => {
    expect(getTransitionType('R-404A', 'R-404A')).toBe('SAME_REFRIGERANT');
  });

  it('exposes expected charge ratios for retrofit options', () => {
    const r404a = Object.fromEntries(
      getRetrofitOptions('R-404A').map((opt) => [opt.targetId, opt.chargeRatio]),
    );
    expect(r404a).toEqual({
      'R-448A': 0.95,
      'R-449A': 0.95,
      'R-454C': 0.95,
      'R-744': 0.75,
    });

    const r410a = Object.fromEntries(
      getRetrofitOptions('R-410A').map((opt) => [opt.targetId, opt.chargeRatio]),
    );
    expect(r410a).toEqual({
      'R-454B': 0.92,
      'R-32': 0.85,
    });
  });
});

describe('lbsToMetricTonsCo2e', () => {
  it('converts pounds and AR4 GWP to metric tons CO2e accurately', () => {
    expect(lbsToMetricTonsCo2e(150, 3922)).toBeCloseTo(266.85, 2);
    expect(lbsToMetricTonsCo2e(100, 3922)).toBeCloseTo(177.9, 2);
  });
});
