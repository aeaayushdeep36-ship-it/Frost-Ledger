import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FrostLedgerDB } from '../../db/schema';
import type { Appliance, ServiceEvent, VerificationTest } from '../../engine/types';
import { computeFleetState, createAuditStore } from '../useAuditStore';

let advCounter = 0;

function createIsolatedDb(): FrostLedgerDB {
  advCounter += 1;
  return new FrostLedgerDB(`frostledger-adv-${Date.now()}-${advCounter}`);
}

describe('Phase 2 Adversarial Verification — FrostLedgerDB & useAuditStore', () => {
  let testDb: FrostLedgerDB;

  beforeEach(() => {
    testDb = createIsolatedDb();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await testDb.delete();
  });

  it('1. survives React 18 StrictMode concurrent double-hydrate() without duplicate rows', async () => {
    const store = createAuditStore(testDb);

    await Promise.all([store.getState().hydrate(), store.getState().hydrate()]);

    const state = store.getState();
    expect(state.hydrated).toBe(true);
    expect(state.loading).toBe(false);
    expect(state.appliances).toHaveLength(5);

    const dbAppliances = await testDb.appliances.toArray();
    expect(dbAppliances).toHaveLength(5);
  });

  it('2. resets loading=false if IndexedDB fails during hydrate() and allows clean retry', async () => {
    const store = createAuditStore(testDb);
    const txSpy = vi
      .spyOn(testDb, 'transaction')
      .mockRejectedValueOnce(new Error('Simulated IndexedDB SecurityError'));

    await expect(store.getState().hydrate()).rejects.toThrow('Simulated IndexedDB SecurityError');

    expect(store.getState().loading).toBe(false);
    expect(store.getState().hydrated).toBe(false);
    expect(store.getState().error).toContain('SecurityError');

    txSpy.mockRestore();

    await store.getState().hydrate();
    expect(store.getState().hydrated).toBe(true);
    expect(store.getState().loading).toBe(false);
    expect(store.getState().error).toBeNull();
  });

  it('3. rejects addAppliance with unknown refrigerantId BEFORE writing to Dexie', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();
    const initialCount = await testDb.appliances.count();

    const badAppliance: Appliance = {
      id: 'bad-unit-99',
      facilityId: 'fac-cascadia-commons',
      name: 'Corrupt Condenser',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-9999-UNKNOWN',
      fullChargeLbs: 120,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: false,
    };

    await expect(store.getState().addAppliance(badAppliance)).rejects.toThrow(/Unknown refrigerant/);

    expect(await testDb.appliances.get('bad-unit-99')).toBeUndefined();
    expect(await testDb.appliances.count()).toBe(initialCount);
    expect(store.getState().appliances).toHaveLength(initialCount);
  });

  it('4. rejects logServiceEvent with unknown applianceId BEFORE writing an orphan row', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();
    const initialEvents = await testDb.serviceEvents.count();

    const orphanEvent: ServiceEvent = {
      id: 'evt-orphan-01',
      applianceId: 'does-not-exist-404',
      date: '2026-12-07',
      type: 'LEAK_ADDITION',
      pounds: 15,
    };

    await expect(store.getState().logServiceEvent(orphanEvent)).rejects.toThrow(/unknown appliance/);

    expect(await testDb.serviceEvents.get('evt-orphan-01')).toBeUndefined();
    expect(await testDb.serviceEvents.count()).toBe(initialEvents);
  });

  it('5. closes rtu-07 FVT clock on 2026-12-08, increments compliantCount, and drops preventableCo2eMt', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    const before = store.getState().fleetRollup;
    expect(before.followUpDueCount).toBe(1);

    const fvtPass: VerificationTest = {
      id: 'vt-rtu-07-01',
      applianceId: 'rtu-07',
      repairDate: '2026-12-01',
      initialTestDate: '2026-12-01',
      initialPassed: true,
      followUpTestDate: '2026-12-08',
      followUpPassed: true,
      notes: 'Follow-up verification passed cleanly.',
    };

    await store.getState().logVerificationTest(fvtPass);
    store.getState().setAsOfDate('2026-12-08');

    const after = store.getState().fleetRollup;
    expect(after.followUpDueCount).toBe(0);
    expect(after.compliantCount).toBe(before.compliantCount + 1);
    expect(after.preventableCo2eMt).toBeLessThan(before.preventableCo2eMt);
  });

  it('6. guards setTimelineDayOffset against NaN and Infinity without poisoning state', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    store.getState().setTimelineDayOffset(5);
    expect(store.getState().timelineDayOffset).toBe(5);

    store.getState().setTimelineDayOffset(Number.NaN);
    expect(store.getState().timelineDayOffset).toBe(5);

    store.getState().setTimelineDayOffset(Number.POSITIVE_INFINITY);
    expect(store.getState().timelineDayOffset).toBe(5);
  });

  it('7. upserts an existing ServiceEvent by id without duplicating rows in Dexie or store', async () => {
    const store = createAuditStore(testDb);
    await store.getState().hydrate();

    const existing = store.getState().serviceEvents[0];
    expect(existing).toBeDefined();
    if (!existing) return;

    const countBefore = store.getState().serviceEvents.length;
    const dbCountBefore = await testDb.serviceEvents.count();

    await store.getState().logServiceEvent({
      ...existing,
      pounds: existing.pounds + 2.5,
      notes: 'Corrected scale reading after cylinder tare check',
    });

    expect(store.getState().serviceEvents).toHaveLength(countBefore);
    expect(await testDb.serviceEvents.count()).toBe(dbCountBefore);
    expect((await testDb.serviceEvents.get(existing.id))?.pounds).toBe(existing.pounds + 2.5);
  });

  it('8. maintains zero-rollup stability for blank / R-744 fleets and rejects blank method-switch reason', async () => {
    const emptyFleet = computeFleetState(null, [], [], [], '2026-12-07');
    expect(emptyFleet.fleetRollup.preventableCo2eMt).toBe(0);
    expect(emptyFleet.fleetRollup.plumeSeverity).toBe(0);

    const r744Only: Appliance = {
      id: 'co2-rack-01',
      facilityId: 'fac-01',
      name: 'Transcritical CO2 Rack',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-744',
      fullChargeLbs: 600,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: true,
    };
    const exemptFleet = computeFleetState(null, [r744Only], [], [], '2026-12-07');
    expect(exemptFleet.fleetRollup.preventableCo2eMt).toBe(0);
    expect(exemptFleet.fleetRollup.plumeSeverity).toBe(0);

    const store = createAuditStore(testDb);
    await store.getState().startBlank('Clean Facility');
    const res = await store.getState().setFacilityLeakMethod('ROLLING_AVERAGE', '   ');
    expect(res.ok).toBe(false);
    expect(res.error).toContain('documented reason');
  });
});
