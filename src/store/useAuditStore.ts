import { create } from 'zustand';
import {
  db,
  FrostLedgerDB,
  loadDatabaseSnapshot,
  resetToDemoFleet,
  restoreDatabaseSnapshot,
  seedIfEmpty,
  startBlankFacility,
} from '../db/schema';
import { DEMO_AS_OF_DATE } from '../db/seed';
import { resolveFullChargeLbs } from '../engine/calculator';
import { getRefrigerant, lbsToMetricTonsCo2e } from '../engine/refrigerants';
import { evaluateComplianceStatus } from '../engine/stateMachine';
import type {
  Appliance,
  ComplianceStatus,
  Facility,
  LeakMethod,
  ServiceEvent,
  VerificationTest,
} from '../engine/types';

export type ActiveView = 'canopy' | 'inspector' | 'simulator' | 'ledger';

export interface FleetRollup {
  totalFleetChargeLbs: number;
  totalAnnualizedCo2eMt: number;
  preventableCo2eMt: number;
  openBreachCount: number;
  chronicLeakerCount: number;
  followUpDueCount: number;
  compliantCount: number;
  plumeSeverity: number; // clamped 0..1
}

export interface SimulatorParams {
  targetRefrigerantId: string | null;
  targetLeakRatePct: number;
  capexUsd: number;
}

export interface MethodSwitchResult {
  ok: boolean;
  error?: string;
}

export interface AuditStoreState {
  facility: Facility | null;
  appliances: Appliance[];
  serviceEvents: ServiceEvent[];
  verificationTests: VerificationTest[];
  statusesById: Record<string, ComplianceStatus>;
  fleetRollup: FleetRollup;
  asOfDate: string;
  selectedApplianceId: string | null;
  activeView: ActiveView;
  timelineDayOffset: number;
  simulatorParams: SimulatorParams;
  hydrated: boolean;
  loading: boolean;
  error: string | null;

  hydrate: () => Promise<void>;
  addAppliance: (appliance: Appliance) => Promise<void>;
  logServiceEvent: (event: ServiceEvent) => Promise<void>;
  logVerificationTest: (test: VerificationTest) => Promise<void>;
  setFacilityLeakMethod: (method: LeakMethod, reason: string) => Promise<MethodSwitchResult>;
  resetDemoFleet: () => Promise<void>;
  startBlank: (facilityName?: string) => Promise<void>;
  restoreWorkspace: (payload: {
    facility: Facility;
    appliances: Appliance[];
    serviceEvents: ServiceEvent[];
    verificationTests: VerificationTest[];
  }) => Promise<void>;

  selectAppliance: (id: string | null) => void;
  setActiveView: (view: ActiveView) => void;
  setAsOfDate: (isoDate: string) => void;
  setTimelineDayOffset: (days: number) => void;
  setSimulatorParams: (patch: Partial<SimulatorParams>) => void;
}

const EMPTY_ROLLUP: FleetRollup = {
  totalFleetChargeLbs: 0,
  totalAnnualizedCo2eMt: 0,
  preventableCo2eMt: 0,
  openBreachCount: 0,
  chronicLeakerCount: 0,
  followUpDueCount: 0,
  compliantCount: 0,
  plumeSeverity: 0,
};

const DEFAULT_SIMULATOR_PARAMS: SimulatorParams = {
  targetRefrigerantId: null,
  targetLeakRatePct: 10,
  capexUsd: 8_500,
};

const ALL_LEAK_METHODS: readonly LeakMethod[] = ['ANNUALIZING', 'ROLLING_AVERAGE'];

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function upsertById<T extends { id: string }>(items: readonly T[], item: T): T[] {
  const index = items.findIndex((existing) => existing.id === item.id);
  if (index === -1) {
    return [...items, item];
  }
  const next = [...items];
  next[index] = item;
  return next;
}

function resolveSelectedApplianceId(
  currentId: string | null,
  appliances: readonly Appliance[],
  statusesById: Record<string, ComplianceStatus>,
): string | null {
  if (currentId !== null && appliances.some((app) => app.id === currentId)) {
    return currentId;
  }
  const firstBreaching = appliances.find((app) => {
    const state = statusesById[app.id]?.state;
    return state === 'BREACH_OPEN' || state === 'RETROFIT_RETIRE_PLAN';
  });
  return firstBreaching?.id ?? appliances[0]?.id ?? null;
}

export function computeFleetState(
  facility: Facility | null,
  appliances: Appliance[],
  serviceEvents: ServiceEvent[],
  verificationTests: VerificationTest[],
  asOfDate: string,
): {
  statusesById: Record<string, ComplianceStatus>;
  fleetRollup: FleetRollup;
} {
  const method: LeakMethod = facility?.leakMethod ?? 'ANNUALIZING';
  const statusesById: Record<string, ComplianceStatus> = {};

  let totalFleetChargeLbs = 0;
  let totalAnnualizedCo2eMt = 0;
  let preventableCo2eMt = 0;
  let openBreachCount = 0;
  let chronicLeakerCount = 0;
  let followUpDueCount = 0;
  let compliantCount = 0;

  for (const app of appliances) {
    const fullCharge = resolveFullChargeLbs(app);
    totalFleetChargeLbs += fullCharge;

    const status = evaluateComplianceStatus(
      app,
      serviceEvents,
      verificationTests,
      method,
      asOfDate,
    );
    statusesById[app.id] = status;

    const gwp = getRefrigerant(app.refrigerantId).gwpAr4;

    if (status.leakRatePct !== null && status.leakRatePct > 0) {
      const annualLbs = fullCharge * (status.leakRatePct / 100);
      totalAnnualizedCo2eMt += lbsToMetricTonsCo2e(annualLbs, gwp);

      if (
        status.isCoveredByPart84 &&
        status.exceedsThreshold &&
        status.state !== 'POST_REPAIR_INSPECTION' &&
        status.state !== 'MOTHBALLED'
      ) {
        const excessLbs = fullCharge * ((status.leakRatePct - status.thresholdPct) / 100);
        if (excessLbs > 0) {
          preventableCo2eMt += lbsToMetricTonsCo2e(excessLbs, gwp);
        }
      }
    }

    if (status.state === 'BREACH_OPEN' || status.state === 'RETROFIT_RETIRE_PLAN') {
      openBreachCount += 1;
    }
    if (status.isChronicLeaker) {
      chronicLeakerCount += 1;
    }
    if (status.state === 'INITIAL_VERIFIED') {
      followUpDueCount += 1;
    }
    if (status.state === 'COMPLIANT' || status.state === 'POST_REPAIR_INSPECTION') {
      compliantCount += 1;
    }
  }

  const plumeSeverity = clamp(preventableCo2eMt / 150, 0, 1);

  return {
    statusesById,
    fleetRollup: {
      totalFleetChargeLbs,
      totalAnnualizedCo2eMt,
      preventableCo2eMt,
      openBreachCount,
      chronicLeakerCount,
      followUpDueCount,
      compliantCount,
      plumeSeverity,
    },
  };
}

export function createAuditStore(database: FrostLedgerDB = db) {
  let inflightHydrate: Promise<void> | null = null;

  return create<AuditStoreState>((set, get) => ({
    facility: null,
    appliances: [],
    serviceEvents: [],
    verificationTests: [],
    statusesById: {},
    fleetRollup: EMPTY_ROLLUP,
    asOfDate: DEMO_AS_OF_DATE,
    selectedApplianceId: null,
    activeView: 'canopy',
    timelineDayOffset: 0,
    simulatorParams: { ...DEFAULT_SIMULATOR_PARAMS },
    hydrated: false,
    loading: false,
    error: null,

    hydrate: async () => {
      if (inflightHydrate) {
        return inflightHydrate;
      }

      inflightHydrate = (async () => {
        set({ loading: true, error: null });
        try {
          await seedIfEmpty(database);
          const snapshot = await loadDatabaseSnapshot(database);
          const facility = snapshot.facilities[0] ?? null;
          const { asOfDate, selectedApplianceId: currentSelectedId } = get();
          const { statusesById, fleetRollup } = computeFleetState(
            facility,
            snapshot.appliances,
            snapshot.serviceEvents,
            snapshot.verificationTests,
            asOfDate,
          );

          set({
            facility,
            appliances: snapshot.appliances,
            serviceEvents: snapshot.serviceEvents,
            verificationTests: snapshot.verificationTests,
            statusesById,
            fleetRollup,
            selectedApplianceId: resolveSelectedApplianceId(
              currentSelectedId,
              snapshot.appliances,
              statusesById,
            ),
            hydrated: true,
            loading: false,
            error: null,
          });
        } catch (err) {
          const message = err instanceof Error ? err.message : 'Failed to hydrate FrostLedgerDB';
          set({ loading: false, error: message });
          throw err;
        } finally {
          inflightHydrate = null;
        }
      })();

      return inflightHydrate;
    },

    addAppliance: async (appliance) => {
      // Pre-write validation to prevent corrupting IndexedDB
      getRefrigerant(appliance.refrigerantId);
      const resolvedCharge = resolveFullChargeLbs(appliance);
      if (!Number.isFinite(resolvedCharge) || resolvedCharge <= 0) {
        throw new Error('Appliance full charge must be a finite positive number.');
      }

      await database.appliances.put(appliance);
      const { facility, appliances, serviceEvents, verificationTests, asOfDate, selectedApplianceId } =
        get();
      const nextAppliances = upsertById(appliances, appliance);
      const { statusesById, fleetRollup } = computeFleetState(
        facility,
        nextAppliances,
        serviceEvents,
        verificationTests,
        asOfDate,
      );

      set({
        appliances: nextAppliances,
        statusesById,
        fleetRollup,
        selectedApplianceId: resolveSelectedApplianceId(
          selectedApplianceId,
          nextAppliances,
          statusesById,
        ),
      });
    },

    logServiceEvent: async (event) => {
      const { facility, appliances, serviceEvents, verificationTests, asOfDate } = get();
      if (!appliances.some((a) => a.id === event.applianceId)) {
        throw new Error(`Cannot log service event for unknown appliance "${event.applianceId}".`);
      }
      if (!Number.isFinite(event.pounds) || event.pounds < 0) {
        throw new Error('Service event pounds must be a finite non-negative number.');
      }

      await database.serviceEvents.put(event);
      const nextServiceEvents = upsertById(serviceEvents, event);
      const { statusesById, fleetRollup } = computeFleetState(
        facility,
        appliances,
        nextServiceEvents,
        verificationTests,
        asOfDate,
      );

      set({
        serviceEvents: nextServiceEvents,
        statusesById,
        fleetRollup,
      });
    },

    logVerificationTest: async (test) => {
      const { facility, appliances, serviceEvents, verificationTests, asOfDate } = get();
      if (!appliances.some((a) => a.id === test.applianceId)) {
        throw new Error(`Cannot log verification test for unknown appliance "${test.applianceId}".`);
      }

      await database.verificationTests.put(test);
      const nextVerificationTests = upsertById(verificationTests, test);
      const { statusesById, fleetRollup } = computeFleetState(
        facility,
        appliances,
        serviceEvents,
        nextVerificationTests,
        asOfDate,
      );

      set({
        verificationTests: nextVerificationTests,
        statusesById,
        fleetRollup,
      });
    },

    setFacilityLeakMethod: async (method, reason) => {
      const { facility, appliances, serviceEvents, verificationTests, asOfDate } = get();
      if (!facility) {
        return { ok: false, error: 'No active facility loaded.' };
      }

      if (facility.leakMethod === method) {
        return { ok: true };
      }

      const trimmedReason = reason.trim();
      if (trimmedReason.length === 0) {
        return {
          ok: false,
          error: '40 CFR 84.106(b)(3) requires a documented reason to switch leak calculation methods.',
        };
      }

      for (const app of appliances) {
        for (const candidateMethod of ALL_LEAK_METHODS) {
          const status = evaluateComplianceStatus(
            app,
            serviceEvents,
            verificationTests,
            candidateMethod,
            asOfDate,
          );
          if (status.isCoveredByPart84 && status.exceedsThreshold) {
            return {
              ok: false,
              error: `40 CFR 84.106(b)(3) prohibits switching leak calculation methods while covered appliance "${app.name}" (${app.id}) exceeds its threshold under ${candidateMethod}.`,
            };
          }
        }
      }

      const updatedFacility: Facility = {
        ...facility,
        leakMethod: method,
        methodSwitchLog: [
          ...facility.methodSwitchLog,
          {
            date: asOfDate,
            from: facility.leakMethod,
            to: method,
            reason: trimmedReason,
          },
        ],
      };

      await database.facilities.put(updatedFacility);

      const { statusesById, fleetRollup } = computeFleetState(
        updatedFacility,
        appliances,
        serviceEvents,
        verificationTests,
        asOfDate,
      );

      set({
        facility: updatedFacility,
        statusesById,
        fleetRollup,
      });

      return { ok: true };
    },

    resetDemoFleet: async () => {
      set({ loading: true, error: null });
      try {
        const snapshot = await resetToDemoFleet(database);
        const facility = snapshot.facilities[0] ?? null;
        const { statusesById, fleetRollup } = computeFleetState(
          facility,
          snapshot.appliances,
          snapshot.serviceEvents,
          snapshot.verificationTests,
          DEMO_AS_OF_DATE,
        );

        set({
          facility,
          appliances: snapshot.appliances,
          serviceEvents: snapshot.serviceEvents,
          verificationTests: snapshot.verificationTests,
          statusesById,
          fleetRollup,
          asOfDate: DEMO_AS_OF_DATE,
          timelineDayOffset: 0,
          selectedApplianceId: resolveSelectedApplianceId(null, snapshot.appliances, statusesById),
          hydrated: true,
          loading: false,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to reset demo fleet';
        set({ loading: false, error: message });
        throw err;
      }
    },

    startBlank: async (facilityName) => {
      set({ loading: true, error: null });
      try {
        const snapshot = await startBlankFacility(facilityName, database);
        const facility = snapshot.facilities[0] ?? null;
        const { asOfDate } = get();
        const { statusesById, fleetRollup } = computeFleetState(
          facility,
          snapshot.appliances,
          snapshot.serviceEvents,
          snapshot.verificationTests,
          asOfDate,
        );

        set({
          facility,
          appliances: snapshot.appliances,
          serviceEvents: snapshot.serviceEvents,
          verificationTests: snapshot.verificationTests,
          statusesById,
          fleetRollup,
          selectedApplianceId: null,
          timelineDayOffset: 0,
          hydrated: true,
          loading: false,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to start blank facility';
        set({ loading: false, error: message });
        throw err;
      }
    },

    restoreWorkspace: async (payload) => {
      set({ loading: true, error: null });
      try {
        const snapshot = await restoreDatabaseSnapshot(
          {
            facilities: [payload.facility],
            appliances: payload.appliances,
            serviceEvents: payload.serviceEvents,
            verificationTests: payload.verificationTests,
          },
          database,
        );
        const facility = snapshot.facilities[0] ?? null;
        const { asOfDate } = get();
        const { statusesById, fleetRollup } = computeFleetState(
          facility,
          snapshot.appliances,
          snapshot.serviceEvents,
          snapshot.verificationTests,
          asOfDate,
        );

        set({
          facility,
          appliances: snapshot.appliances,
          serviceEvents: snapshot.serviceEvents,
          verificationTests: snapshot.verificationTests,
          statusesById,
          fleetRollup,
          timelineDayOffset: 0,
          selectedApplianceId: resolveSelectedApplianceId(null, snapshot.appliances, statusesById),
          hydrated: true,
          loading: false,
          error: null,
        });
      } catch (err) {
        const message = err instanceof Error ? err.message : 'Failed to restore workspace backup';
        set({ loading: false, error: message });
        throw err;
      }
    },

    selectAppliance: (id) => {
      set({ selectedApplianceId: id });
    },

    setActiveView: (view) => {
      set({ activeView: view });
    },

    setAsOfDate: (isoDate) => {
      const { facility, appliances, serviceEvents, verificationTests } = get();
      const { statusesById, fleetRollup } = computeFleetState(
        facility,
        appliances,
        serviceEvents,
        verificationTests,
        isoDate,
      );

      set({
        asOfDate: isoDate,
        statusesById,
        fleetRollup,
      });
    },

    setTimelineDayOffset: (days) => {
      if (!Number.isFinite(days)) {
        return;
      }
      set({ timelineDayOffset: clamp(Math.trunc(days), 0, 30) });
    },

    setSimulatorParams: (patch) => {
      set((state) => ({
        simulatorParams: {
          ...state.simulatorParams,
          ...patch,
        },
      }));
    },
  }));
}

export const useAuditStore = createAuditStore(db);
