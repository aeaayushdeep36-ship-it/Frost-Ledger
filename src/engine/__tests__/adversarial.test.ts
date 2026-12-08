import { describe, expect, it } from 'vitest';
import {
  calculateLeakRate,
  getPart84Applicability,
  normalizeLeakAdditions,
  resolveFullChargeLbs,
} from '../calculator';
import { getTransitionType } from '../refrigerants';
import { simulateRetrofitScenario } from '../simulator';
import { evaluateComplianceStatus } from '../stateMachine';
import type { Appliance, ServiceEvent, VerificationTest } from '../types';

function makeAppliance(overrides: Partial<Appliance> = {}): Appliance {
  return {
    id: 'app-1',
    facilityId: 'fac-1',
    name: 'Test Rack A',
    category: 'COMMERCIAL_REFRIGERATION',
    refrigerantId: 'R-404A',
    fullChargeLbs: 100,
    fullChargeMethod: 'MANUFACTURER',
    hasAld: false,
    ...overrides,
  };
}

function makeEvent(
  id: string,
  date: string,
  type: ServiceEvent['type'],
  pounds: number,
  extra: Partial<ServiceEvent> = {},
): ServiceEvent {
  return {
    id,
    applianceId: 'app-1',
    date,
    type,
    pounds,
    ...extra,
  };
}

describe('FrostLedger 40 CFR 84.106 Adversarial Edge Cases', () => {
  it('resolves RANGE_MIDPOINT full charge and enforces the 15.0 lb applicability boundary', () => {
    const coveredUnit = makeAppliance({
      fullChargeLbs: 0,
      fullChargeMethod: 'RANGE_MIDPOINT',
      fullChargeRangeLbs: [12, 18],
    });
    const exemptUnit = makeAppliance({
      fullChargeLbs: 0,
      fullChargeMethod: 'RANGE_MIDPOINT',
      fullChargeRangeLbs: [10, 18],
    });

    expect(resolveFullChargeLbs(coveredUnit)).toBe(15);
    expect(getPart84Applicability(coveredUnit)).toBe('COVERED');

    expect(resolveFullChargeLbs(exemptUnit)).toBe(14);
    expect(getPart84Applicability(exemptUnit)).toBe('EXEMPT_BELOW_15LB');
  });

  it('counts PURGE_DESTROYED at 97.9% efficiency as a leak addition but excludes 98.0%', () => {
    const unit = makeAppliance({ fullChargeLbs: 100 });

    const failedPurgeEvents = [
      makeEvent('p-fail', '2026-03-01', 'PURGE_DESTROYED', 25, {
        purgeDestructionEfficiencyPct: 97.9,
      }),
    ];
    const passedPurgeEvents = [
      makeEvent('p-pass', '2026-03-01', 'PURGE_DESTROYED', 25, {
        purgeDestructionEfficiencyPct: 98.0,
      }),
    ];

    expect(normalizeLeakAdditions(failedPurgeEvents, '2026-03-01')).toHaveLength(1);
    const failedStatus = evaluateComplianceStatus(
      unit,
      failedPurgeEvents,
      [],
      'ANNUALIZING',
      '2026-03-01',
    );
    expect(failedStatus.leakRatePct).toBeCloseTo(25, 2);
    expect(failedStatus.exceedsThreshold).toBe(true);
    expect(failedStatus.state).toBe('BREACH_OPEN');

    expect(normalizeLeakAdditions(passedPurgeEvents, '2026-03-01')).toHaveLength(0);
    const passedStatus = evaluateComplianceStatus(
      unit,
      passedPurgeEvents,
      [],
      'ANNUALIZING',
      '2026-03-01',
    );
    expect(passedStatus.leakRatePct).toBeNull();
    expect(passedStatus.exceedsThreshold).toBe(false);
    expect(passedStatus.state).toBe('COMPLIANT');
  });

  it('coalesces multi-day additions sharing leakEventGroupId into one leak event on the latest date', () => {
    const unit = makeAppliance({ fullChargeLbs: 100 });
    const events: ServiceEvent[] = [
      makeEvent('e1', '2026-03-01', 'LEAK_ADDITION', 5),
      makeEvent('e2', '2026-06-01', 'LEAK_ADDITION', 5, { leakEventGroupId: 'grp-june' }),
      makeEvent('e3', '2026-06-02', 'LEAK_ADDITION', 10, { leakEventGroupId: 'grp-june' }),
    ];

    const normalized = normalizeLeakAdditions(events, '2026-06-02');
    expect(normalized).toHaveLength(2);
    expect(normalized[1]).toEqual({
      date: '2026-06-02',
      pounds: 15,
      groupKey: 'grp-june',
    });

    const rate = calculateLeakRate(unit, events, [], 'ANNUALIZING', '2026-06-02');
    expect(rate.lastLeakEventDate).toBe('2026-06-02');
    expect(rate.leakRatePct).toBeCloseTo(58.87, 2);
  });

  it('rejects expired Seasonal Variance credits older than 365 days (366 days old)', () => {
    const unit = makeAppliance({ fullChargeLbs: 200 });
    const events: ServiceEvent[] = [
      makeEvent('sr1', '2025-05-09', 'SEASONAL_REMOVAL', 50),
      makeEvent('sa1', '2026-05-10', 'SEASONAL_ADDITION', 50),
    ];

    const normalized = normalizeLeakAdditions(events, '2026-05-10');
    expect(normalized).toHaveLength(1);
    expect(normalized[0].pounds).toBe(50);

    const status = evaluateComplianceStatus(unit, events, [], 'ANNUALIZING', '2026-05-10');
    expect(status.leakRatePct).toBeCloseTo(25, 2);
    expect(status.exceedsThreshold).toBe(true);
    expect(status.state).toBe('BREACH_OPEN');
  });

  it('resets Rolling Average window after a successful Follow-up Verification Test', () => {
    const unit = makeAppliance({ fullChargeLbs: 100 });
    const events: ServiceEvent[] = [
      makeEvent('e1', '2026-02-15', 'LEAK_ADDITION', 25),
      makeEvent('e2', '2026-07-01', 'LEAK_ADDITION', 10),
    ];
    const verifications: VerificationTest[] = [
      {
        id: 'v1',
        applianceId: 'app-1',
        repairDate: '2026-03-20',
        initialTestDate: '2026-03-20',
        initialPassed: true,
        followUpTestDate: '2026-04-01',
        followUpPassed: true,
      },
    ];

    const status = evaluateComplianceStatus(
      unit,
      events,
      verifications,
      'ROLLING_AVERAGE',
      '2026-07-01',
    );
    expect(status.leakRatePct).toBeCloseTo(10, 2);
    expect(status.exceedsThreshold).toBe(false);
    expect(status.state).toBe('COMPLIANT');
  });

  it('grants a 120-day repair window for IPR appliances requiring an industrial shutdown', () => {
    const iprUnit = makeAppliance({
      category: 'IPR',
      fullChargeLbs: 500,
      industrialShutdownRequired: true,
    });
    const events: ServiceEvent[] = [makeEvent('e1', '2026-03-01', 'LEAK_ADDITION', 160)];

    const status = evaluateComplianceStatus(iprUnit, events, [], 'ANNUALIZING', '2026-03-01');
    expect(status.thresholdPct).toBe(30);
    expect(status.leakRatePct).toBeCloseTo(32, 2);
    expect(status.state).toBe('BREACH_OPEN');
    expect(status.repairWindowDays).toBe(120);
    expect(status.repairDeadlineDate).toBe('2026-06-29');
  });

  it('transitions to RETROFIT_RETIRE_PLAN on failed verification past deadline or overdue unrepaired breach', () => {
    const unit = makeAppliance({ fullChargeLbs: 100 });
    const events: ServiceEvent[] = [makeEvent('e1', '2026-03-01', 'LEAK_ADDITION', 25)];

    const failedInitial: VerificationTest[] = [
      {
        id: 'v-init-fail',
        applianceId: 'app-1',
        repairDate: '2026-03-28',
        initialTestDate: '2026-04-02',
        initialPassed: false,
      },
    ];
    expect(
      evaluateComplianceStatus(unit, events, failedInitial, 'ANNUALIZING', '2026-04-02').state,
    ).toBe('RETROFIT_RETIRE_PLAN');

    const failedFollowUp: VerificationTest[] = [
      {
        id: 'v-fvt-fail',
        applianceId: 'app-1',
        repairDate: '2026-03-25',
        initialTestDate: '2026-03-25',
        initialPassed: true,
        followUpTestDate: '2026-04-02',
        followUpPassed: false,
      },
    ];
    expect(
      evaluateComplianceStatus(unit, events, failedFollowUp, 'ANNUALIZING', '2026-04-02').state,
    ).toBe('RETROFIT_RETIRE_PLAN');

    // Audit Bug #1 regression: overdue unrepaired breach escalates to RETROFIT_RETIRE_PLAN
    expect(evaluateComplianceStatus(unit, events, [], 'ANNUALIZING', '2026-04-15').state).toBe(
      'RETROFIT_RETIRE_PLAN',
    );
  });

  it('suspends clocks on MOTHBALL_START and resumes normal evaluation after MOTHBALL_END', () => {
    const unit = makeAppliance({ fullChargeLbs: 100 });
    const events: ServiceEvent[] = [
      makeEvent('e1', '2026-03-01', 'LEAK_ADDITION', 25),
      makeEvent('m1', '2026-03-10', 'MOTHBALL_START', 0),
      makeEvent('m2', '2026-03-20', 'MOTHBALL_END', 0),
    ];

    const whileMothballed = evaluateComplianceStatus(unit, events, [], 'ANNUALIZING', '2026-03-15');
    expect(whileMothballed.state).toBe('MOTHBALLED');
    expect(whileMothballed.repairDeadlineDate).toBeNull();

    const afterResuming = evaluateComplianceStatus(unit, events, [], 'ANNUALIZING', '2026-03-25');
    expect(afterResuming.state).toBe('BREACH_OPEN');
    expect(afterResuming.repairDeadlineDate).toBe('2026-03-31');
  });

  it('returns simplePaybackYears === null when annualTotalSavingsUsd is zero or negative', () => {
    const unit = makeAppliance({ fullChargeLbs: 100, refrigerantId: 'R-404A' });

    const zeroSavings = simulateRetrofitScenario({
      appliance: unit,
      toRefrigerantId: 'R-404A',
      baselineLeakRatePct: 10,
      targetLeakRatePct: 10,
      estimatedTransitionCostUsd: 5000,
      annualAvoidedInspectionCostUsd: 0,
    });
    expect(getTransitionType('R-404A', 'R-404A')).toBe('SAME_REFRIGERANT');
    expect(zeroSavings.annualTotalSavingsUsd).toBe(0);
    expect(zeroSavings.simplePaybackYears).toBeNull();

    const negativeSavings = simulateRetrofitScenario({
      appliance: unit,
      toRefrigerantId: 'R-449A',
      baselineLeakRatePct: 20,
      targetLeakRatePct: 20,
      estimatedTransitionCostUsd: 8000,
      annualAvoidedInspectionCostUsd: 0,
    });
    expect(negativeSavings.annualTotalSavingsUsd).toBeLessThan(0);
    expect(negativeSavings.simplePaybackYears).toBeNull();
  });

  it('strictly ignores future service events and future follow-up tests after asOfDate', () => {
    const unit = makeAppliance({ fullChargeLbs: 100 });
    const events: ServiceEvent[] = [
      makeEvent('e1', '2026-03-01', 'LEAK_ADDITION', 10),
      makeEvent('e-future', '2026-09-15', 'LEAK_ADDITION', 120),
    ];

    const midYearStatus = evaluateComplianceStatus(unit, events, [], 'ANNUALIZING', '2026-06-01');
    expect(midYearStatus.leakRatePct).toBeCloseTo(10, 2);
    expect(midYearStatus.exceedsThreshold).toBe(false);
    expect(midYearStatus.state).toBe('COMPLIANT');
    expect(midYearStatus.calendarYearLossPct).toBeCloseTo(10, 2);
    expect(midYearStatus.isChronicLeaker).toBe(false);

    // Audit Bug #3 regression: future followUpTestDate does not prematurely mark POST_REPAIR_INSPECTION
    const breachEvents: ServiceEvent[] = [makeEvent('b1', '2026-03-01', 'LEAK_ADDITION', 25)];
    const futureFvt: VerificationTest[] = [
      {
        id: 'v-fut',
        applianceId: 'app-1',
        repairDate: '2026-03-10',
        initialTestDate: '2026-03-10',
        initialPassed: true,
        followUpTestDate: '2026-03-18',
        followUpPassed: true,
      },
    ];
    expect(
      evaluateComplianceStatus(unit, breachEvents, futureFvt, 'ANNUALIZING', '2026-03-14').state,
    ).toBe('INITIAL_VERIFIED');

    // Audit Bug #4 regression: voluntary verification on a non-breaching 10% leak stays COMPLIANT
    const voluntaryVerif: VerificationTest[] = [
      {
        id: 'v-vol',
        applianceId: 'app-1',
        repairDate: '2026-03-05',
        initialTestDate: '2026-03-05',
        initialPassed: true,
      },
    ];
    expect(
      evaluateComplianceStatus(unit, [events[0]], voluntaryVerif, 'ANNUALIZING', '2026-03-06').state,
    ).toBe('COMPLIANT');
  });
});
