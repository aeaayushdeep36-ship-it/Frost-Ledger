import { describe, expect, it } from 'vitest';
import { createDemoSeedData, DEMO_AS_OF_DATE } from '../../db/seed';
import { computeFleetState } from '../../store/useAuditStore';
import { buildComplianceBinderPdf } from '../compliancePdf';
import {
  buildFleetCsv,
  buildServiceLogCsv,
  escapeCsvCell,
  parseWorkspaceJson,
  serializeWorkspaceJson,
} from '../csvJson';

describe('FrostLedger Export Suite (CSV, JSON Backup/Restore, EPA PDF Binder)', () => {
  it('escapes RFC-4180 CSV cells and neutralizes spreadsheet formula injection', () => {
    expect(escapeCsvCell('Walk-in Cooler, #1')).toBe('"Walk-in Cooler, #1"');
    expect(escapeCsvCell('Said "ok"')).toBe('"Said ""ok"""');
    expect(escapeCsvCell('=SUM(A1:A5)')).toBe("'=SUM(A1:A5)");
    expect(escapeCsvCell('+cmd|calc')).toBe("'+cmd|calc");
    expect(escapeCsvCell('@IMPORT')).toBe("'@IMPORT");
    expect(escapeCsvCell('-12.5')).toBe('-12.5');
    expect(escapeCsvCell('-1+1')).toBe("'-1+1");
  });

  it('builds a valid Fleet CSV and Service Log CSV from real computed fleet state', () => {
    const seed = createDemoSeedData();
    const { statusesById } = computeFleetState(
      seed.facility,
      seed.appliances,
      seed.serviceEvents,
      seed.verificationTests,
      DEMO_AS_OF_DATE,
    );

    const fleetCsv = buildFleetCsv(seed.facility, seed.appliances, statusesById, DEMO_AS_OF_DATE);
    const lines = fleetCsv.trim().split('\r\n');
    expect(lines.length).toBe(1 + seed.appliances.length);
    expect(lines[0]).toContain('ApplianceId,ApplianceName,Category,Refrigerant,GWP_AR4');
    expect(fleetCsv).toContain('wlk-01');
    expect(fleetCsv).toContain('3922'); // R-404A IPCC AR4 GWP
    expect(fleetCsv).toContain('case-04');
    expect(fleetCsv).toContain('YES'); // chronic leaker flag

    const logCsv = buildServiceLogCsv(seed.appliances, seed.serviceEvents);
    const logLines = logCsv.trim().split('\r\n');
    expect(logLines.length).toBe(1 + seed.serviceEvents.length);
    expect(logLines[0]).toContain('PurgeDestructionEfficiencyPct');
  });

  it('round-trips workspace JSON backup and rejects malformed or orphaned payloads', () => {
    const seed = createDemoSeedData();
    const json = serializeWorkspaceJson(
      seed.facility,
      seed.appliances,
      seed.serviceEvents,
      seed.verificationTests,
      '2026-12-07T18:00:00.000Z',
    );

    const parsed = parseWorkspaceJson(json);
    expect(parsed.ok).toBe(true);
    if (parsed.ok) {
      expect(parsed.data.app).toBe('FrostLedger');
      expect(parsed.data.schemaVersion).toBe(1);
      expect(parsed.data.facility.id).toBe(seed.facility.id);
      expect(parsed.data.appliances.length).toBe(seed.appliances.length);
      expect(parsed.data.serviceEvents.length).toBe(seed.serviceEvents.length);
      expect(parsed.data.verificationTests.length).toBe(seed.verificationTests.length);
    }

    // Reject bad JSON
    expect(parseWorkspaceJson('{not-json').ok).toBe(false);

    // Reject wrong schemaVersion
    const wrongVersion = JSON.stringify({ ...JSON.parse(json), schemaVersion: 99 });
    expect(parseWorkspaceJson(wrongVersion).ok).toBe(false);

    // Reject orphaned service event
    const broken = JSON.parse(json);
    broken.serviceEvents.push({
      id: 'evt-orphan',
      applianceId: 'does-not-exist',
      date: '2026-12-01',
      type: 'LEAK_ADDITION',
      pounds: 5,
    });
    expect(parseWorkspaceJson(JSON.stringify(broken)).ok).toBe(false);
  });

  it('generates a multi-page 40 CFR 84.106(l) PDF Compliance Binder with non-empty output', () => {
    const seed = createDemoSeedData();
    const { statusesById, fleetRollup } = computeFleetState(
      seed.facility,
      seed.appliances,
      seed.serviceEvents,
      seed.verificationTests,
      DEMO_AS_OF_DATE,
    );

    const doc = buildComplianceBinderPdf({
      facility: seed.facility,
      appliances: seed.appliances,
      serviceEvents: seed.serviceEvents,
      verificationTests: seed.verificationTests,
      statusesById,
      fleetRollup,
      asOfDate: DEMO_AS_OF_DATE,
    });

    expect(doc.getNumberOfPages()).toBeGreaterThanOrEqual(2);
    const buffer = doc.output('arraybuffer');
    expect(buffer.byteLength).toBeGreaterThan(2000);
  });
});
