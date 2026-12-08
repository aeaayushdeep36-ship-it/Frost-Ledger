import { describe, expect, it } from 'vitest';
import { createDemoSeedData, DEMO_AS_OF_DATE } from '../../db/seed';
import { buildComplianceBinderPdf } from '../../export/compliancePdf';
import {
  buildFleetCsv,
  buildServiceLogCsv,
  escapeCsvCell,
  parseWorkspaceJson,
  serializeWorkspaceJson,
} from '../../export/csvJson';
import { computeFleetState } from '../../store/useAuditStore';
import { addCalendarDays, calculateLeakRate } from '../calculator';
import { getRetrofitOptions, REFRIGERANTS } from '../refrigerants';
import { simulateRetrofitScenario } from '../simulator';
import { evaluateComplianceStatus } from '../stateMachine';
import type { Appliance, Facility, ServiceEvent } from '../types';

describe('FrostLedger Chaos, Boundary, Scale & SNAP Matrix Tests', () => {
  it('handles an empty facility (0 appliances, 0 events, 0 tests) across engine, CSV, JSON, and PDF', () => {
    const emptyFacility: Facility = {
      id: 'fac-empty',
      name: 'Empty Basin Facility',
      leakMethod: 'ANNUALIZING',
      methodSwitchLog: [],
    };

    const { statusesById, fleetRollup } = computeFleetState(
      emptyFacility,
      [],
      [],
      [],
      DEMO_AS_OF_DATE,
    );

    expect(Object.keys(statusesById)).toHaveLength(0);
    expect(fleetRollup.totalFleetChargeLbs).toBe(0);
    expect(fleetRollup.totalAnnualizedCo2eMt).toBe(0);
    expect(fleetRollup.preventableCo2eMt).toBe(0);
    expect(fleetRollup.openBreachCount).toBe(0);
    expect(fleetRollup.plumeSeverity).toBe(0);

    const fleetCsv = buildFleetCsv(emptyFacility, [], statusesById, DEMO_AS_OF_DATE);
    expect(fleetCsv.trim().split('\r\n')).toHaveLength(1);

    const logCsv = buildServiceLogCsv([], []);
    expect(logCsv.trim().split('\r\n')).toHaveLength(1);

    const json = serializeWorkspaceJson(emptyFacility, [], [], []);
    const parsed = parseWorkspaceJson(json);
    expect(parsed.ok).toBe(true);

    const pdf = buildComplianceBinderPdf({
      facility: emptyFacility,
      appliances: [],
      serviceEvents: [],
      verificationTests: [],
      statusesById,
      fleetRollup,
      asOfDate: DEMO_AS_OF_DATE,
    });
    expect(pdf.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    expect(pdf.output('arraybuffer').byteLength).toBeGreaterThan(1500);
  });

  it('scales cleanly to 100 appliances and 1,000 service events with zero NaN/Infinity', () => {
    const facility: Facility = {
      id: 'fac-scale',
      name: 'Cascadia Regional Cold Chain',
      leakMethod: 'ANNUALIZING',
      methodSwitchLog: [],
    };
    const refIds = Object.keys(REFRIGERANTS);
    const appliances: Appliance[] = Array.from({ length: 100 }, (_, i) => ({
      id: `unit-${String(i).padStart(3, '0')}`,
      facilityId: facility.id,
      name: `Circuit #${i + 1}`,
      category: i % 3 === 0 ? 'COMMERCIAL_REFRIGERATION' : i % 3 === 1 ? 'IPR' : 'COMFORT_COOLING',
      refrigerantId: refIds[i % refIds.length],
      fullChargeLbs: 15 + (i % 85) * 2,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: i % 5 === 0,
    }));

    const serviceEvents: ServiceEvent[] = Array.from({ length: 1000 }, (_, j) => ({
      id: `evt-${j}`,
      applianceId: appliances[j % 100].id,
      date: addCalendarDays('2026-01-01', (j * 11) % 340),
      type: j % 10 === 0 ? 'PURGE_DESTROYED' : 'LEAK_ADDITION',
      pounds: Number(((j % 17) * 0.75 + 0.5).toFixed(2)),
      ...(j % 10 === 0 ? { purgeDestructionEfficiencyPct: 99.1 } : {}),
    }));

    const start = performance.now();
    const { statusesById, fleetRollup } = computeFleetState(
      facility,
      appliances,
      serviceEvents,
      [],
      '2026-12-07',
    );
    const elapsedMs = performance.now() - start;

    expect(elapsedMs).toBeLessThan(1500);
    expect(Object.keys(statusesById)).toHaveLength(100);
    expect(Number.isFinite(fleetRollup.totalAnnualizedCo2eMt)).toBe(true);
    expect(Number.isFinite(fleetRollup.preventableCo2eMt)).toBe(true);
    expect(fleetRollup.plumeSeverity).toBeGreaterThanOrEqual(0);
    expect(fleetRollup.plumeSeverity).toBeLessThanOrEqual(1);
  });

  it('handles leap year dates, year rollovers, same-day additions, and out-of-order logs', () => {
    expect(addCalendarDays('2028-02-28', 1)).toBe('2028-02-29');
    expect(addCalendarDays('2028-02-29', 1)).toBe('2028-03-01');
    expect(addCalendarDays('2026-12-31', 1)).toBe('2027-01-01');

    const app: Appliance = {
      id: 'leap-unit',
      facilityId: 'fac-1',
      name: 'Leap Year Rack',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-404A',
      fullChargeLbs: 100,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: false,
    };

    // Out-of-order events including two on the same day and one in the future
    const events: ServiceEvent[] = [
      { id: 'e3', applianceId: app.id, date: '2028-04-01', type: 'LEAK_ADDITION', pounds: 20 }, // future relative to asOfDate
      { id: 'e2', applianceId: app.id, date: '2028-02-29', type: 'LEAK_ADDITION', pounds: 6 },
      { id: 'e1', applianceId: app.id, date: '2028-02-29', type: 'LEAK_ADDITION', pounds: 4 },
      { id: 'e0', applianceId: app.id, date: '2028-01-30', type: 'LEAK_ADDITION', pounds: 5 },
    ];

    const result = calculateLeakRate(app, events, [], 'ANNUALIZING', '2028-02-29');
    expect(result.leakRatePct).not.toBeNull();
    expect(Number.isFinite(result.leakRatePct ?? NaN)).toBe(true);
    // 10 lbs added on 2028-02-29 over 30 days since 2028-01-30 -> (10/100) * (365/30) * 100 = 121.67%
    expect(result.leakRatePct!).toBeCloseTo(121.67, 1);

    const status = evaluateComplianceStatus(app, events, [], 'ANNUALIZING', '2028-02-29');
    expect(status.state).toBe('BREACH_OPEN');
    expect(status.repairDeadlineDate).toBe('2028-03-30');
  });

  it('enforces EPA SNAP (86 FR 24444) safety guardrails and zero-NaN math across EVERY refrigerant', () => {
    const allRefs = Object.values(REFRIGERANTS);

    for (const ref of allRefs) {
      const options = getRetrofitOptions(ref.id);
      for (const opt of options) {
        const target = REFRIGERANTS[opt.targetId];
        expect(target).toBeDefined();

        // EPA SNAP rule: A1 equipment must NEVER allow A2L or A3 as FIELD_RETROFIT
        if (ref.safetyClass === 'A1' && opt.transitionType === 'FIELD_RETROFIT') {
          expect(target.safetyClass).toBe('A1');
        }

        const app: Appliance = {
          id: `snap-${ref.id}`,
          facilityId: 'fac-snap',
          name: `Unit ${ref.id}`,
          category: 'COMMERCIAL_REFRIGERATION',
          refrigerantId: ref.id,
          fullChargeLbs: 50,
          fullChargeMethod: 'MANUFACTURER',
          hasAld: false,
        };

        for (const [baseLeak, targetLeak, capex] of [
          [0, 0, 0],
          [50, 10, 8500],
          [200, 5, 100000],
        ]) {
          const sim = simulateRetrofitScenario({
            appliance: app,
            toRefrigerantId: opt.targetId,
            baselineLeakRatePct: baseLeak,
            targetLeakRatePct: targetLeak,
            estimatedTransitionCostUsd: capex,
            annualAvoidedInspectionCostUsd: 1200,
          });
          expect(Number.isFinite(sim.annualCo2eBeforeMt)).toBe(true);
          expect(Number.isFinite(sim.annualCo2eAfterMt)).toBe(true);
          expect(Number.isFinite(sim.annualCo2eSavedMt)).toBe(true);
          expect(Number.isFinite(sim.annualTotalSavingsUsd)).toBe(true);
          if (sim.simplePaybackYears !== null) {
            expect(Number.isFinite(sim.simplePaybackYears)).toBe(true);
            expect(sim.simplePaybackYears).toBeGreaterThanOrEqual(0);
          }
        }
      }
    }
  });

  it('neutralizes malicious strings in CSV exports and rejects poisoned JSON backups', () => {
    expect(escapeCsvCell('=HYPERLINK("http://evil.com","click")')).toBe(
      '"\'=HYPERLINK(""http://evil.com"",""click"")"',
    );
    expect(escapeCsvCell('line1\nline2')).toBe('"line1\nline2"');

    const seed = createDemoSeedData();
    const raw = JSON.parse(
      serializeWorkspaceJson(
        seed.facility,
        seed.appliances,
        seed.serviceEvents,
        seed.verificationTests,
      ),
    );

    // Poisoned refrigerant ID
    const badRef = structuredClone(raw);
    badRef.appliances[0].refrigerantId = 'R-FAKE-999';
    expect(parseWorkspaceJson(JSON.stringify(badRef)).ok).toBe(false);

    // Negative charge
    const badCharge = structuredClone(raw);
    badCharge.appliances[0].fullChargeLbs = -50;
    expect(parseWorkspaceJson(JSON.stringify(badCharge)).ok).toBe(false);

    // Invalid leak method
    const badMethod = structuredClone(raw);
    badMethod.facility.leakMethod = 'RANDOM_METHOD';
    expect(parseWorkspaceJson(JSON.stringify(badMethod)).ok).toBe(false);
  });
});
