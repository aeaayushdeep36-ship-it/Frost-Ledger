import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { evaluateComplianceStatus } from '../../engine/stateMachine';
import type { Appliance, ServiceEvent } from '../../engine/types';
import {
  FrostLedgerDB,
  loadDatabaseSnapshot,
  resetToDemoFleet,
  seedIfEmpty,
  startBlankFacility,
} from '../schema';
import { DEMO_AS_OF_DATE, DEMO_FACILITY_ID } from '../seed';

let dbCounter = 0;

function nextTestDbName(): string {
  dbCounter += 1;
  return `FrostLedgerDB-test-${dbCounter}`;
}

function requireAppliance(appliances: Appliance[], id: string): Appliance {
  const found = appliances.find((item) => item.id === id);
  if (!found) {
    throw new Error(`Expected seeded appliance "${id}" to exist`);
  }
  return found;
}

describe('FrostLedgerDB schema, seed, and persistence', () => {
  let dbName: string;
  let testDb: FrostLedgerDB;

  beforeEach(() => {
    dbName = nextTestDbName();
    testDb = new FrostLedgerDB(dbName);
  });

  afterEach(async () => {
    await testDb.delete();
  });

  it('seeds the 5-unit demo fleet once and prevents duplicate seeding', async () => {
    const firstSeed = await seedIfEmpty(testDb);
    const secondSeed = await seedIfEmpty(testDb);

    expect(firstSeed).toBe(true);
    expect(secondSeed).toBe(false);

    const snapshot = await loadDatabaseSnapshot(testDb);
    expect(snapshot.facilities).toHaveLength(1);
    expect(snapshot.facilities[0]?.id).toBe(DEMO_FACILITY_ID);
    expect(snapshot.appliances).toHaveLength(5);
    expect(snapshot.serviceEvents).toHaveLength(8);
    expect(snapshot.verificationTests).toHaveLength(1);
  });

  it('serializes concurrent seedIfEmpty calls without duplicating rows', async () => {
    const results = await Promise.all([
      seedIfEmpty(testDb),
      seedIfEmpty(testDb),
      seedIfEmpty(testDb),
    ]);

    expect(results.filter(Boolean)).toHaveLength(1);

    const snapshot = await loadDatabaseSnapshot(testDb);
    expect(snapshot.facilities).toHaveLength(1);
    expect(snapshot.appliances).toHaveLength(5);
    expect(snapshot.serviceEvents).toHaveLength(8);
    expect(snapshot.verificationTests).toHaveLength(1);
  });

  it('persists new service events across database close and reopen', async () => {
    await seedIfEmpty(testDb);

    const addedEvent: ServiceEvent = {
      id: 'evt-ice-02-persist',
      applianceId: 'ice-02',
      date: '2026-12-05',
      type: 'LEAK_ADDITION',
      pounds: 1,
      notes: 'Persistence check top-off.',
    };

    await testDb.serviceEvents.put(addedEvent);
    testDb.close();

    const reopenedDb = new FrostLedgerDB(dbName);
    try {
      const persisted = await reopenedDb.serviceEvents.get(addedEvent.id);
      expect(persisted).toEqual(addedEvent);

      const snapshot = await loadDatabaseSnapshot(reopenedDb);
      expect(snapshot.serviceEvents).toHaveLength(9);
    } finally {
      reopenedDb.close();
    }
  });

  it('resets user edits back to the demo fleet and supports starting a blank facility', async () => {
    await seedIfEmpty(testDb);

    await testDb.appliances.delete('co2-01');
    await testDb.serviceEvents.put({
      id: 'evt-temp-user-edit',
      applianceId: 'wlk-01',
      date: '2026-12-06',
      type: 'LEAK_ADDITION',
      pounds: 10,
    });

    const restored = await resetToDemoFleet(testDb);
    expect(restored.facilities).toHaveLength(1);
    expect(restored.facilities[0]?.name).toBe('Cascadia Campus & Market Commons');
    expect(restored.appliances).toHaveLength(5);
    expect(restored.serviceEvents).toHaveLength(8);
    expect(restored.verificationTests).toHaveLength(1);
    expect(
      restored.serviceEvents.some((evt) => evt.id === 'evt-temp-user-edit'),
    ).toBe(false);

    const blank = await startBlankFacility('Northside Cold Storage', testDb);
    expect(blank.facilities).toHaveLength(1);
    expect(blank.facilities[0]?.name).toBe('Northside Cold Storage');
    expect(blank.facilities[0]?.leakMethod).toBe('ANNUALIZING');
    expect(blank.facilities[0]?.methodSwitchLog).toEqual([]);
    expect(blank.appliances).toHaveLength(0);
    expect(blank.serviceEvents).toHaveLength(0);
    expect(blank.verificationTests).toHaveLength(0);
  });

  it('evaluates the seeded demo fleet accurately against 40 CFR 84.106 as of 2026-12-07', async () => {
    await seedIfEmpty(testDb);
    const snapshot = await loadDatabaseSnapshot(testDb);
    const facility = snapshot.facilities[0];
    if (!facility) {
      throw new Error('Expected seeded facility');
    }

    const evalFor = (applianceId: string) =>
      evaluateComplianceStatus(
        requireAppliance(snapshot.appliances, applianceId),
        snapshot.serviceEvents,
        snapshot.verificationTests,
        facility.leakMethod,
        DEMO_AS_OF_DATE,
      );

    const wlk01 = evalFor('wlk-01');
    expect(wlk01.state).toBe('BREACH_OPEN');
    expect(wlk01.leakRatePct).toBeCloseTo(50.69, 2);
    expect(wlk01.repairDeadlineDate).toBe('2026-12-28');

    const case04 = evalFor('case-04');
    expect(case04.state).toBe('BREACH_OPEN');
    expect(case04.isChronicLeaker).toBe(true);
    expect(case04.calendarYearLossPct).toBeCloseTo(133.33, 2);
    expect(case04.chronicReportDueDate).toBe('2027-03-01');
    expect(case04.repairDeadlineDate).toBe('2026-12-20');

    const rtu07 = evalFor('rtu-07');
    expect(rtu07.state).toBe('INITIAL_VERIFIED');
    expect(rtu07.followUpVerificationDueDate).toBe('2026-12-11');

    const ice02 = evalFor('ice-02');
    expect(ice02.state).toBe('COMPLIANT');
    expect(ice02.leakRatePct).toBeCloseTo(11.11, 2);

    const co201 = evalFor('co2-01');
    expect(co201.applicability).toBe('EXEMPT_LOW_GWP');
    expect(co201.isCoveredByPart84).toBe(false);
  });
});
