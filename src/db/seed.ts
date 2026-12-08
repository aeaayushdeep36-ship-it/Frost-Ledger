import type {
  Appliance,
  Facility,
  ServiceEvent,
  VerificationTest,
} from '../engine/types';

export const DEMO_AS_OF_DATE = '2026-12-07';
export const DEMO_FACILITY_ID = 'fac-cascadia-commons';

export interface DemoSeedData {
  facility: Facility;
  appliances: Appliance[];
  serviceEvents: ServiceEvent[];
  verificationTests: VerificationTest[];
}

export function createDemoSeedData(): DemoSeedData {
  const facility: Facility = {
    id: DEMO_FACILITY_ID,
    name: 'Cascadia Campus & Market Commons',
    leakMethod: 'ANNUALIZING',
    methodSwitchLog: [],
  };

  const appliances: Appliance[] = [
    {
      id: 'wlk-01',
      facilityId: DEMO_FACILITY_ID,
      name: 'WLK-01 — Dining Hall Walk-In Freezer',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-404A',
      fullChargeLbs: 100,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: false,
    },
    {
      id: 'case-04',
      facilityId: DEMO_FACILITY_ID,
      name: 'CASE-04 — Produce Display Rack',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-404A',
      fullChargeLbs: 45,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: false,
    },
    {
      id: 'rtu-07',
      facilityId: DEMO_FACILITY_ID,
      name: 'RTU-07 — Library Rooftop Chiller',
      category: 'COMFORT_COOLING',
      refrigerantId: 'R-410A',
      fullChargeLbs: 60,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: false,
    },
    {
      id: 'ice-02',
      facilityId: DEMO_FACILITY_ID,
      name: 'ICE-02 — Kitchen Ice Machine',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-134a',
      fullChargeLbs: 18,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: false,
    },
    {
      id: 'co2-01',
      facilityId: DEMO_FACILITY_ID,
      name: 'CO2-01 — Subcritical CO2 Rack',
      category: 'COMMERCIAL_REFRIGERATION',
      refrigerantId: 'R-744',
      fullChargeLbs: 85,
      fullChargeMethod: 'MANUFACTURER',
      hasAld: true,
    },
  ];

  const serviceEvents: ServiceEvent[] = [
    {
      id: 'evt-wlk-01-01',
      applianceId: 'wlk-01',
      date: '2026-06-01',
      type: 'LEAK_ADDITION',
      pounds: 5,
      notes: 'Mid-year top-off; minor suction-line flange weep noted.',
    },
    {
      id: 'evt-wlk-01-02',
      applianceId: 'wlk-01',
      date: '2026-11-28',
      type: 'LEAK_ADDITION',
      pounds: 25,
      notes: 'Recharge after low-pressure cutout; 50.69% annualized leak rate.',
    },
    {
      id: 'evt-case-04-01',
      applianceId: 'case-04',
      date: '2026-02-10',
      type: 'LEAK_ADDITION',
      pounds: 15,
      notes: 'Q1 recharge on 45-lb rack newly covered under 2026 15-lb threshold.',
    },
    {
      id: 'evt-case-04-02',
      applianceId: 'case-04',
      date: '2026-05-15',
      type: 'LEAK_ADDITION',
      pounds: 15,
      notes: 'Q2 recharge; recurring evaporator header seepage.',
    },
    {
      id: 'evt-case-04-03',
      applianceId: 'case-04',
      date: '2026-08-20',
      type: 'LEAK_ADDITION',
      pounds: 15,
      notes: 'Q3 recharge; scheduled retrofit assessment.',
    },
    {
      id: 'evt-case-04-04',
      applianceId: 'case-04',
      date: '2026-11-20',
      type: 'LEAK_ADDITION',
      pounds: 15,
      notes: 'Q4 recharge; cumulative CY 2026 additions reached 133.33% (chronic leaker).',
    },
    {
      id: 'evt-rtu-07-01',
      applianceId: 'rtu-07',
      date: '2026-11-10',
      type: 'LEAK_ADDITION',
      pounds: 8,
      notes: 'Recharge following condenser coil leak detection (13.33% > 10% threshold).',
    },
    {
      id: 'evt-ice-02-01',
      applianceId: 'ice-02',
      date: '2026-09-15',
      type: 'LEAK_ADDITION',
      pounds: 2,
      notes: 'Routine service top-off (11.11% < 20% commercial refrigeration threshold).',
    },
  ];

  const verificationTests: VerificationTest[] = [
    {
      id: 'vt-rtu-07-01',
      applianceId: 'rtu-07',
      repairDate: '2026-12-01',
      initialTestDate: '2026-12-01',
      initialPassed: true,
      notes:
        'Initial verification test passed after condenser coil braze repair; follow-up due 2026-12-11.',
    },
  ];

  return {
    facility,
    appliances,
    serviceEvents,
    verificationTests,
  };
}
