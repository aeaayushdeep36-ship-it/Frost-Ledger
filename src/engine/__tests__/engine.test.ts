import { describe, expect, it } from 'vitest';
import {
  calculateCalendarYearLoss,
  calculateLeakRate,
  getPart84Applicability,
} from '../calculator';
import { simulateRetrofitScenario } from '../simulator';
import { evaluateComplianceStatus } from '../stateMachine';
import type { Appliance, ServiceEvent, VerificationTest } from '../types';

function makeAppliance(overrides: Partial<Appliance> = {}): Appliance {
  return {
    id: 'app-1',
    facilityId: 'fac-1',
    name: 'Test Rack',
    category: 'COMMERCIAL_REFRIGERATION',
    refrigerantId: 'R-404A',
    fullChargeLbs: 200,
    fullChargeMethod: 'MANUFACTURER',
    hasAld: false,
    ...overrides,
  };
}

describe('40 CFR 84.106 Deterministic Test Vectors', () => {
  it('TV-01: Annualizing vs. Rolling Average divergence on 200 lb R-404A Commercial Refrigeration', () => {
    const app = makeAppliance({ id: 'tv-01', fullChargeLbs: 200, refrigerantId: 'R-404A' });
    const events: ServiceEvent[] = [
      { id: 'e1', applianceId: 'tv-01', date: '2026-03-01', type: 'LEAK_ADDITION', pounds: 10 },
      { id: 'e2', applianceId: 'tv-01', date: '2026-05-30', type: 'LEAK_ADDITION', pounds: 15 },
    ];

    const annualizing = evaluateComplianceStatus(app, events, [], 'ANNUALIZING', '2026-05-30');
    expect(annualizing.leakRatePct).toBeCloseTo(30.42, 2);
    expect(annualizing.exceedsThreshold).toBe(true);
    expect(annualizing.state).toBe('BREACH_OPEN');
    expect(annualizing.repairDeadlineDate).toBe('2026-06-29');
    expect(annualizing.inspectionCadence).toBe('ANNUAL');

    const rolling = evaluateComplianceStatus(app, events, [], 'ROLLING_AVERAGE', '2026-05-30');
    expect(rolling.leakRatePct).toBeCloseTo(12.5, 2);
    expect(rolling.exceedsThreshold).toBe(false);
    expect(rolling.state).toBe('COMPLIANT');
  });

  it('TV-02: 15-lb boundary, strict > threshold, Section 608 ODS, low-GWP, and residential AC gates', () => {
    expect(
      getPart84Applicability(
        makeAppliance({ category: 'COMFORT_COOLING', refrigerantId: 'R-410A', fullChargeLbs: 14.9 }),
      ),
    ).toBe('EXEMPT_BELOW_15LB');

    const chiller15 = makeAppliance({
      id: 'tv-02b',
      category: 'COMFORT_COOLING',
      refrigerantId: 'R-410A',
      fullChargeLbs: 15.0,
    });
    const exact10 = evaluateComplianceStatus(
      chiller15,
      [{ id: 'e1', applianceId: 'tv-02b', date: '2026-04-01', type: 'LEAK_ADDITION', pounds: 1.5 }],
      [],
      'ANNUALIZING',
      '2026-04-01',
    );
    expect(exact10.leakRatePct).toBeCloseTo(10.0, 2);
    expect(exact10.exceedsThreshold).toBe(false);
    expect(exact10.state).toBe('COMPLIANT');

    const over10 = evaluateComplianceStatus(
      chiller15,
      [{ id: 'e1', applianceId: 'tv-02b', date: '2026-04-01', type: 'LEAK_ADDITION', pounds: 1.51 }],
      [],
      'ANNUALIZING',
      '2026-04-01',
    );
    expect(over10.leakRatePct).toBeCloseTo(10.07, 2);
    expect(over10.exceedsThreshold).toBe(true);
    expect(over10.state).toBe('BREACH_OPEN');

    expect(
      getPart84Applicability(makeAppliance({ refrigerantId: 'R-22', fullChargeLbs: 50 })),
    ).toBe('EXEMPT_SECTION_608_ODS');
    expect(
      getPart84Applicability(makeAppliance({ refrigerantId: 'R-744', fullChargeLbs: 50 })),
    ).toBe('EXEMPT_LOW_GWP');
    expect(
      getPart84Applicability(
        makeAppliance({
          category: 'COMFORT_COOLING',
          refrigerantId: 'R-410A',
          fullChargeLbs: 30,
          isResidentialOrLightCommAC: true,
        }),
      ),
    ).toBe('EXEMPT_RESIDENTIAL_LIGHT_COMM');
  });

  it('TV-03: Chronic Leaker 125% calendar-year trigger excluding retrofit and >=98% destroyed purge', () => {
    const app = makeAppliance({ id: 'tv-03', fullChargeLbs: 100, refrigerantId: 'R-404A' });
    const events: ServiceEvent[] = [
      { id: 'e1', applianceId: 'tv-03', date: '2026-01-15', type: 'LEAK_ADDITION', pounds: 40 },
      { id: 'e2', applianceId: 'tv-03', date: '2026-04-10', type: 'LEAK_ADDITION', pounds: 35 },
      { id: 'e3', applianceId: 'tv-03', date: '2026-07-20', type: 'RETROFIT_CHARGE', pounds: 20 },
      {
        id: 'e4',
        applianceId: 'tv-03',
        date: '2026-08-05',
        type: 'PURGE_DESTROYED',
        pounds: 15,
        purgeDestructionEfficiencyPct: 99.2,
      },
      { id: 'e5', applianceId: 'tv-03', date: '2026-10-12', type: 'LEAK_ADDITION', pounds: 50 },
    ];

    const loss = calculateCalendarYearLoss(app, events, 2026);
    expect(loss.lossLbs).toBe(125);
    expect(loss.lossPct).toBeCloseTo(125.0, 2);
    expect(loss.isChronicLeaker).toBe(true);
    expect(loss.chronicReportDueDate).toBe('2027-03-01');
  });

  it('TV-04: Seasonal Variance FIFO exemption and partial-overflow split', () => {
    const app = makeAppliance({
      id: 'tv-04',
      category: 'IPR',
      refrigerantId: 'R-134a',
      fullChargeLbs: 300,
    });

    const exemptEvents: ServiceEvent[] = [
      { id: 'e1', applianceId: 'tv-04', date: '2025-11-15', type: 'SEASONAL_REMOVAL', pounds: 40 },
      { id: 'e2', applianceId: 'tv-04', date: '2026-05-10', type: 'SEASONAL_ADDITION', pounds: 35 },
    ];
    const exemptRes = calculateLeakRate(app, exemptEvents, [], 'ANNUALIZING', '2026-05-10');
    expect(exemptRes.leakRatePct).toBeNull();

    const overflowEvents: ServiceEvent[] = [
      { id: 'e1', applianceId: 'tv-04', date: '2025-11-15', type: 'SEASONAL_REMOVAL', pounds: 40 },
      { id: 'e2', applianceId: 'tv-04', date: '2026-05-10', type: 'SEASONAL_ADDITION', pounds: 55 },
    ];
    const overflowStatus = evaluateComplianceStatus(
      app,
      overflowEvents,
      [],
      'ANNUALIZING',
      '2026-05-10',
    );
    expect(overflowStatus.leakRatePct).toBeCloseTo(5.0, 2);
    expect(overflowStatus.state).toBe('COMPLIANT');
  });

  it('TV-05: 600 lb R-404A -> R-448A retrofit CO2e savings and payback math', () => {
    const app = makeAppliance({ id: 'tv-05', fullChargeLbs: 600, refrigerantId: 'R-404A' });
    const sim = simulateRetrofitScenario({
      appliance: app,
      toRefrigerantId: 'R-448A',
      baselineLeakRatePct: 25,
      targetLeakRatePct: 10,
      estimatedTransitionCostUsd: 12000,
      annualAvoidedInspectionCostUsd: 2400,
      currentUsdPerLb: 15,
      targetUsdPerLb: 14,
    });

    expect(sim.transitionType).toBe('FIELD_RETROFIT');
    expect(sim.projectedChargeLbs).toBeCloseTo(570, 2);
    expect(sim.annualCo2eBeforeMt).toBeCloseTo(266.85, 2);
    expect(sim.annualCo2eAfterMt).toBeCloseTo(35.83, 2);
    expect(sim.annualCo2eSavedMt).toBeCloseTo(231.01, 2);
    expect(sim.annualTotalSavingsUsd).toBeCloseTo(3852, 2);
    expect(sim.simplePaybackYears).toBeCloseTo(3.12, 2);
  });

  it('WLK-01 Demo Unit: 100 lb R-404A, 25 lb over 180 days -> 50.69% annualized, 54.61 tCO2e/yr avoidable to 20%', () => {
    const wlk01 = makeAppliance({ id: 'wlk-01', fullChargeLbs: 100, refrigerantId: 'R-404A' });
    const events: ServiceEvent[] = [
      { id: 'e0', applianceId: 'wlk-01', date: '2026-06-01', type: 'LEAK_ADDITION', pounds: 5 },
      { id: 'e1', applianceId: 'wlk-01', date: '2026-11-28', type: 'LEAK_ADDITION', pounds: 25 },
    ];
    const status = evaluateComplianceStatus(wlk01, events, [], 'ANNUALIZING', '2026-11-28');
    expect(status.leakRatePct).toBeCloseTo(50.69, 2);
    expect(status.state).toBe('BREACH_OPEN');

    const repairSim = simulateRetrofitScenario({
      appliance: wlk01,
      toRefrigerantId: 'R-404A',
      baselineLeakRatePct: status.leakRatePct as number,
      targetLeakRatePct: 20,
      estimatedTransitionCostUsd: 1500,
    });
    expect(repairSim.annualCo2eBeforeMt).toBeCloseTo(90.18, 2);
    expect(repairSim.annualCo2eAfterMt).toBeCloseTo(35.58, 2);
    expect(repairSim.annualCo2eSavedMt).toBeCloseTo(54.61, 2);
  });
});

describe('40 CFR 84.106 State Machine Lifecycles', () => {
  it('tracks INITIAL_VERIFIED -> 10-day FVT clock -> POST_REPAIR_INSPECTION (quarterly >= 500 lb & ALD bypass)', () => {
    const bigRack = makeAppliance({ id: 'rack-500', fullChargeLbs: 500 });
    const events: ServiceEvent[] = [
      { id: 'e1', applianceId: 'rack-500', date: '2026-02-01', type: 'LEAK_ADDITION', pounds: 120 },
    ];
    const ivtOnly: VerificationTest[] = [
      {
        id: 'v1',
        applianceId: 'rack-500',
        repairDate: '2026-02-10',
        initialTestDate: '2026-02-10',
        initialPassed: true,
      },
    ];
    const s1 = evaluateComplianceStatus(bigRack, events, ivtOnly, 'ANNUALIZING', '2026-02-12');
    expect(s1.state).toBe('INITIAL_VERIFIED');
    expect(s1.followUpVerificationDueDate).toBe('2026-02-20');

    const fvtPassed: VerificationTest[] = [
      { ...ivtOnly[0], followUpTestDate: '2026-02-18', followUpPassed: true },
    ];
    const s2 = evaluateComplianceStatus(bigRack, events, fvtPassed, 'ANNUALIZING', '2026-02-20');
    expect(s2.state).toBe('POST_REPAIR_INSPECTION');
    expect(s2.inspectionCadence).toBe('QUARTERLY');

    const withAld = evaluateComplianceStatus(
      { ...bigRack, hasAld: true },
      events,
      fvtPassed,
      'ANNUALIZING',
      '2026-02-20',
    );
    expect(withAld.inspectionCadence).toBe('ALD_BYPASS');
  });

  it('suspends clocks when MOTHBALLED and flags pending TRU notice for refrigerated transport', () => {
    const tru = makeAppliance({
      id: 'tru-1',
      category: 'REFRIGERATED_TRANSPORT',
      refrigerantId: 'R-404A',
      fullChargeLbs: 25,
    });
    const events: ServiceEvent[] = [
      { id: 'e1', applianceId: 'tru-1', date: '2026-05-01', type: 'LEAK_ADDITION', pounds: 5 },
      { id: 'e2', applianceId: 'tru-1', date: '2026-05-05', type: 'MOTHBALL_START', pounds: 0 },
    ];
    const status = evaluateComplianceStatus(tru, events, [], 'ANNUALIZING', '2026-05-10');
    expect(status.state).toBe('MOTHBALLED');
    expect(status.repairDeadlineDate).toBeNull();
    expect(status.pendingTruRuleNotice).toBe(true);
  });
});
