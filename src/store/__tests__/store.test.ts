import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FrostLedgerDB } from '../../db/schema';
import { DEMO_AS_OF_DATE } from '../../db/seed';
import type { ServiceEvent } from '../../engine/types';
import { createAuditStore } from '../useAuditStore';

let dbCounter = 0;

function createIsolatedDb(): FrostLedgerDB {
  dbCounter += 1;
  return new FrostLedgerDB(`frostledger-store-test-${Date.now()}-${dbCounter}`);
}

describe('useAuditStore / createAuditStore', () => {
  let testDb: FrostLedgerDB;

  beforeEach(() => {
    testDb = createIsolatedDb();
  });

  afterEach(async () => {
    await testDb.delete();
  });

  it('hydrate() populates the 5-unit demo fleet with exact rollups', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    const state = store.getState();
    expect(state.hydrated).toBe(true);
    expect(state.loading).toBe(false);
    expect(state.asOfDate).toBe(DEMO_AS_OF_DATE);
    expect(state.appliances).toHaveLength(5);

    expect(state.fleetRollup.totalFleetChargeLbs).toBe(308);
    expect(state.fleetRollup.openBreachCount).toBe(2);
    expect(state.fleetRollup.chronicLeakerCount).toBe(1);
    expect(state.fleetRollup.followUpDueCount).toBe(1);
    expect(state.fleetRollup.preventableCo2eMt).toBeGreaterThan(54.61);
    expect(state.fleetRollup.plumeSeverity).toBeGreaterThan(0);
    expect(state.fleetRollup.plumeSeverity).toBeLessThanOrEqual(1);
    expect(state.selectedApplianceId).not.toBeNull();
  });

  it('logServiceEvent on ice-02 triggers breach, persists to Dexie, and survives re-hydration', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    const initialPreventable = store.getState().fleetRollup.preventableCo2eMt;

    const newEvent: ServiceEvent = {
      id: 'evt-ice-02-dec-breach',
      applianceId: 'ice-02',
      date: '2026-12-07',
      type: 'LEAK_ADDITION',
      pounds: 5,
      notes: 'Emergency top-off pushing ICE-02 over 20% threshold.',
    };

    await store.getState().logServiceEvent(newEvent);

    const updated = store.getState();
    expect(updated.fleetRollup.openBreachCount).toBe(3);
    expect(updated.fleetRollup.preventableCo2eMt).toBeGreaterThan(initialPreventable);

    const persisted = await testDb.serviceEvents.get('evt-ice-02-dec-breach');
    expect(persisted).toBeDefined();
    expect(persisted?.pounds).toBe(5);

    const freshStore = createAuditStore(testDb);
    await freshStore.getState().hydrate();

    const rehydrated = freshStore.getState();
    expect(rehydrated.fleetRollup.openBreachCount).toBe(3);
    expect(rehydrated.fleetRollup.preventableCo2eMt).toBeCloseTo(
      updated.fleetRollup.preventableCo2eMt,
      6,
    );
    expect(rehydrated.serviceEvents.some((e) => e.id === 'evt-ice-02-dec-breach')).toBe(true);
  });

  it('setFacilityLeakMethod enforces 40 CFR 84.106(b)(3) during breach and succeeds when compliant', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    const rejected = await store
      .getState()
      .setFacilityLeakMethod('ROLLING_AVERAGE', 'Attempted switch while breaching');

    expect(rejected.ok).toBe(false);
    expect(rejected.error).toBeDefined();
    expect(store.getState().facility?.leakMethod).toBe('ANNUALIZING');

    await store.getState().startBlank('Compliant Cold Storage');

    const accepted = await store
      .getState()
      .setFacilityLeakMethod('ROLLING_AVERAGE', 'Annual methodology review');

    expect(accepted.ok).toBe(true);
    expect(store.getState().facility?.leakMethod).toBe('ROLLING_AVERAGE');
    expect(store.getState().facility?.methodSwitchLog).toHaveLength(1);
    expect(store.getState().facility?.methodSwitchLog[0]).toMatchObject({
      date: DEMO_AS_OF_DATE,
      from: 'ANNUALIZING',
      to: 'ROLLING_AVERAGE',
      reason: 'Annual methodology review',
    });

    const facilitiesInDb = await testDb.facilities.toArray();
    expect(facilitiesInDb[0]?.leakMethod).toBe('ROLLING_AVERAGE');
    expect(facilitiesInDb[0]?.methodSwitchLog).toHaveLength(1);
  });

  it('setAsOfDate("2026-06-05") time-travels rollups and excludes later Nov/Dec breaches', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    const decOpenBreaches = store.getState().fleetRollup.openBreachCount;
    const decPreventable = store.getState().fleetRollup.preventableCo2eMt;

    store.getState().setAsOfDate('2026-06-05');

    const juneState = store.getState();
    expect(juneState.asOfDate).toBe('2026-06-05');
    expect(juneState.fleetRollup.openBreachCount).toBeLessThan(decOpenBreaches);
    expect(juneState.fleetRollup.preventableCo2eMt).toBeLessThan(decPreventable);
  });

  it('resetDemoFleet() and startBlank() reset and rebuild state cleanly', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    await store.getState().startBlank('Test Cold Storage');
    expect(store.getState().facility?.name).toBe('Test Cold Storage');
    expect(store.getState().appliances).toHaveLength(0);
    expect(store.getState().fleetRollup.totalFleetChargeLbs).toBe(0);
    expect(store.getState().fleetRollup.openBreachCount).toBe(0);
    expect(store.getState().selectedApplianceId).toBeNull();

    await store.getState().resetDemoFleet();
    expect(store.getState().appliances).toHaveLength(5);
    expect(store.getState().fleetRollup.totalFleetChargeLbs).toBe(308);
    expect(store.getState().fleetRollup.openBreachCount).toBe(2);
    expect(store.getState().asOfDate).toBe(DEMO_AS_OF_DATE);
  });

  it('sync UI and 3D actions update store state directly for R3F useFrame access', () => {
    const store = createAuditStore(testDb);

    store.getState().setActiveView('simulator');
    store.getState().selectAppliance('wlk-01');
    store.getState().setTimelineDayOffset(45);
    expect(store.getState().timelineDayOffset).toBe(30);

    store.getState().setTimelineDayOffset(-10);
    expect(store.getState().timelineDayOffset).toBe(0);

    store.getState().setSimulatorParams({ targetRefrigerantId: 'R-448A', capexUsd: 42_000 });
    expect(store.getState().activeView).toBe('simulator');
    expect(store.getState().selectedApplianceId).toBe('wlk-01');
    expect(store.getState().simulatorParams).toEqual({
      targetRefrigerantId: 'R-448A',
      targetLeakRatePct: 10,
      capexUsd: 42_000,
    });
  });
});
