import Dexie, { type EntityTable } from 'dexie';
import type {
  Appliance,
  Facility,
  ServiceEvent,
  VerificationTest,
} from '../engine/types';
import { createDemoSeedData } from './seed';

export interface DatabaseSnapshot {
  facilities: Facility[];
  appliances: Appliance[];
  serviceEvents: ServiceEvent[];
  verificationTests: VerificationTest[];
}

export class FrostLedgerDB extends Dexie {
  facilities!: EntityTable<Facility, 'id'>;
  appliances!: EntityTable<Appliance, 'id'>;
  serviceEvents!: EntityTable<ServiceEvent, 'id'>;
  verificationTests!: EntityTable<VerificationTest, 'id'>;

  constructor(name = 'FrostLedgerDB') {
    super(name);
    this.version(1).stores({
      facilities: 'id',
      appliances: 'id, facilityId, category, refrigerantId',
      serviceEvents: 'id, applianceId, date, type',
      verificationTests: 'id, applianceId, repairDate, initialTestDate',
    });
  }
}

export const db = new FrostLedgerDB();

export async function loadDatabaseSnapshot(
  database: FrostLedgerDB = db,
): Promise<DatabaseSnapshot> {
  return database.transaction(
    'r',
    database.facilities,
    database.appliances,
    database.serviceEvents,
    database.verificationTests,
    async () => {
      const [facilities, appliances, serviceEvents, verificationTests] =
        await Promise.all([
          database.facilities.toArray(),
          database.appliances.toArray(),
          database.serviceEvents.toArray(),
          database.verificationTests.toArray(),
        ]);

      return {
        facilities,
        appliances,
        serviceEvents,
        verificationTests,
      };
    },
  );
}

export async function seedIfEmpty(
  database: FrostLedgerDB = db,
): Promise<boolean> {
  return database.transaction(
    'rw',
    database.facilities,
    database.appliances,
    database.serviceEvents,
    database.verificationTests,
    async () => {
      const [facilityCount, applianceCount] = await Promise.all([
        database.facilities.count(),
        database.appliances.count(),
      ]);

      if (facilityCount > 0 || applianceCount > 0) {
        return false;
      }

      const seed = createDemoSeedData();
      await Promise.all([
        database.facilities.put(seed.facility),
        database.appliances.bulkPut(seed.appliances),
        database.serviceEvents.bulkPut(seed.serviceEvents),
        database.verificationTests.bulkPut(seed.verificationTests),
      ]);

      return true;
    },
  );
}

export async function resetToDemoFleet(
  database: FrostLedgerDB = db,
): Promise<DatabaseSnapshot> {
  return database.transaction(
    'rw',
    database.facilities,
    database.appliances,
    database.serviceEvents,
    database.verificationTests,
    async () => {
      await Promise.all([
        database.facilities.clear(),
        database.appliances.clear(),
        database.serviceEvents.clear(),
        database.verificationTests.clear(),
      ]);

      const seed = createDemoSeedData();
      await Promise.all([
        database.facilities.put(seed.facility),
        database.appliances.bulkPut(seed.appliances),
        database.serviceEvents.bulkPut(seed.serviceEvents),
        database.verificationTests.bulkPut(seed.verificationTests),
      ]);

      return {
        facilities: [seed.facility],
        appliances: seed.appliances,
        serviceEvents: seed.serviceEvents,
        verificationTests: seed.verificationTests,
      };
    },
  );
}

export async function startBlankFacility(
  name = 'New Facility',
  database: FrostLedgerDB = db,
): Promise<DatabaseSnapshot> {
  const facilityName = name.trim() || 'New Facility';
  const facilityId =
    typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function'
      ? `fac-${crypto.randomUUID()}`
      : 'fac-primary';

  const facility: Facility = {
    id: facilityId,
    name: facilityName,
    leakMethod: 'ANNUALIZING',
    methodSwitchLog: [],
  };

  return database.transaction(
    'rw',
    database.facilities,
    database.appliances,
    database.serviceEvents,
    database.verificationTests,
    async () => {
      await Promise.all([
        database.facilities.clear(),
        database.appliances.clear(),
        database.serviceEvents.clear(),
        database.verificationTests.clear(),
      ]);

      await database.facilities.put(facility);

      return {
        facilities: [facility],
        appliances: [],
        serviceEvents: [],
        verificationTests: [],
      };
    },
  );
}

export async function restoreDatabaseSnapshot(
  snapshot: DatabaseSnapshot,
  database: FrostLedgerDB = db,
): Promise<DatabaseSnapshot> {
  return database.transaction(
    'rw',
    database.facilities,
    database.appliances,
    database.serviceEvents,
    database.verificationTests,
    async () => {
      await Promise.all([
        database.facilities.clear(),
        database.appliances.clear(),
        database.serviceEvents.clear(),
        database.verificationTests.clear(),
      ]);

      await Promise.all([
        database.facilities.bulkPut(snapshot.facilities),
        database.appliances.bulkPut(snapshot.appliances),
        database.serviceEvents.bulkPut(snapshot.serviceEvents),
        database.verificationTests.bulkPut(snapshot.verificationTests),
      ]);

      return snapshot;
    },
  );
}
