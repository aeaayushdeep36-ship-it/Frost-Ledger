import { resolveFullChargeLbs } from '../engine/calculator';
import { getRefrigerant, lbsToMetricTonsCo2e, REFRIGERANTS } from '../engine/refrigerants';
import type {
  Appliance,
  ComplianceStatus,
  Facility,
  ServiceEvent,
  VerificationTest,
} from '../engine/types';

export interface WorkspaceBackupPayload {
  schemaVersion: 1;
  app: 'FrostLedger';
  exportedAt: string;
  facility: Facility;
  appliances: Appliance[];
  serviceEvents: ServiceEvent[];
  verificationTests: VerificationTest[];
}

export type ParseWorkspaceResult =
  | { ok: true; data: WorkspaceBackupPayload }
  | { ok: false; error: string };

const VALID_LEAK_METHODS = new Set(['ANNUALIZING', 'ROLLING_AVERAGE']);

/**
 * Escapes a single CSV cell per RFC-4180 and neutralizes spreadsheet formula injection.
 */
export function escapeCsvCell(value: unknown): string {
  if (value === null || value === undefined) {
    return '';
  }
  let text = String(value);

  // Guard against CSV formula injection (=, +, @, or non-numeric leading -)
  if (
    /^[=+@]/.test(text) ||
    (text.startsWith('-') && !/^-\d+(\.\d+)?$/.test(text))
  ) {
    text = `'${text}`;
  }

  if (/[",\r\n]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function toCsvRow(cells: readonly unknown[]): string {
  return cells.map(escapeCsvCell).join(',');
}

/**
 * Generates an RFC-4180 CSV summary of the facility fleet and 40 CFR 84.106 compliance statuses.
 */
export function buildFleetCsv(
  facility: Facility | null,
  appliances: readonly Appliance[],
  statusesById: Record<string, ComplianceStatus>,
  asOfDate: string,
): string {
  const headers = [
    'Facility',
    'AsOfDate',
    'LeakMethod',
    'ApplianceId',
    'ApplianceName',
    'Category',
    'Refrigerant',
    'GWP_AR4',
    'FullChargeLbs',
    'FullChargeMethod',
    'Part84Applicability',
    'LeakRatePct',
    'ThresholdPct',
    'ComplianceState',
    'CalendarYearLossPct',
    'IsChronicLeaker',
    'RepairDeadlineDate',
    'FollowUpVerificationDueDate',
    'ChronicReportDueDate',
    'InspectionCadence',
    'AnnualizedCO2eMt',
    'HasALD',
  ];

  const rows: string[] = [toCsvRow(headers)];

  for (const app of appliances) {
    const status = statusesById[app.id];
    const ref = getRefrigerant(app.refrigerantId);
    const fullCharge = resolveFullChargeLbs(app);
    const rate = status?.leakRatePct ?? null;
    const annualCo2eMt =
      rate !== null && rate > 0
        ? lbsToMetricTonsCo2e(fullCharge * (rate / 100), ref.gwpAr4)
        : 0;

    rows.push(
      toCsvRow([
        facility?.name ?? 'Unnamed Facility',
        asOfDate,
        status?.leakMethodUsed ?? facility?.leakMethod ?? 'ANNUALIZING',
        app.id,
        app.name,
        app.category,
        app.refrigerantId,
        ref.gwpAr4,
        fullCharge,
        app.fullChargeMethod,
        status?.applicability ?? 'COVERED',
        rate !== null ? rate.toFixed(2) : '',
        status?.thresholdPct ?? '',
        status?.state ?? '',
        status ? status.calendarYearLossPct.toFixed(2) : '',
        status?.isChronicLeaker ? 'YES' : 'NO',
        status?.repairDeadlineDate ?? '',
        status?.followUpVerificationDueDate ?? '',
        status?.chronicReportDueDate ?? '',
        status?.inspectionCadence ?? '',
        annualCo2eMt.toFixed(2),
        app.hasAld ? 'YES' : 'NO',
      ]),
    );
  }

  return `${rows.join('\r\n')}\r\n`;
}

/**
 * Generates an RFC-4180 CSV export of all recorded refrigerant service events.
 */
export function buildServiceLogCsv(
  appliances: readonly Appliance[],
  serviceEvents: readonly ServiceEvent[],
): string {
  const nameById = new Map(appliances.map((a) => [a.id, a.name]));
  const headers = [
    'EventId',
    'ApplianceId',
    'ApplianceName',
    'Date',
    'Type',
    'Pounds',
    'PurgeDestructionEfficiencyPct',
    'SeasonalVarianceId',
    'LeakEventGroupId',
    'Notes',
  ];

  const sorted = [...serviceEvents].sort((a, b) => b.date.localeCompare(a.date));
  const rows: string[] = [toCsvRow(headers)];

  for (const evt of sorted) {
    rows.push(
      toCsvRow([
        evt.id,
        evt.applianceId,
        nameById.get(evt.applianceId) ?? evt.applianceId,
        evt.date,
        evt.type,
        evt.pounds.toFixed(2),
        evt.purgeDestructionEfficiencyPct ?? '',
        evt.seasonalVarianceId ?? '',
        evt.leakEventGroupId ?? '',
        evt.notes ?? '',
      ]),
    );
  }

  return `${rows.join('\r\n')}\r\n`;
}

/**
 * Serializes the full FrostLedger workspace into a versioned JSON backup string.
 */
export function serializeWorkspaceJson(
  facility: Facility,
  appliances: readonly Appliance[],
  serviceEvents: readonly ServiceEvent[],
  verificationTests: readonly VerificationTest[],
  exportedAt: string = new Date().toISOString(),
): string {
  const payload: WorkspaceBackupPayload = {
    schemaVersion: 1,
    app: 'FrostLedger',
    exportedAt,
    facility,
    appliances: [...appliances],
    serviceEvents: [...serviceEvents],
    verificationTests: [...verificationTests],
  };
  return JSON.stringify(payload, null, 2);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Validates and parses a FrostLedger JSON workspace backup before restoring into IndexedDB.
 */
export function parseWorkspaceJson(rawJson: string): ParseWorkspaceResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    return { ok: false, error: 'Invalid JSON syntax in backup file.' };
  }

  if (!isRecord(parsed)) {
    return { ok: false, error: 'Backup payload must be a JSON object.' };
  }
  if (parsed.app !== 'FrostLedger' || parsed.schemaVersion !== 1) {
    return {
      ok: false,
      error: 'Unsupported backup format (expected FrostLedger schemaVersion 1).',
    };
  }

  const fac = parsed.facility;
  if (
    !isRecord(fac) ||
    typeof fac.id !== 'string' ||
    fac.id.trim().length === 0 ||
    typeof fac.name !== 'string' ||
    fac.name.trim().length === 0 ||
    typeof fac.leakMethod !== 'string' ||
    !VALID_LEAK_METHODS.has(fac.leakMethod) ||
    !Array.isArray(fac.methodSwitchLog)
  ) {
    return { ok: false, error: 'Backup contains an invalid or incomplete facility record.' };
  }

  if (
    !Array.isArray(parsed.appliances) ||
    !Array.isArray(parsed.serviceEvents) ||
    !Array.isArray(parsed.verificationTests)
  ) {
    return {
      ok: false,
      error: 'Backup must include appliances, serviceEvents, and verificationTests arrays.',
    };
  }

  const applianceIds = new Set<string>();
  for (const item of parsed.appliances) {
    if (
      !isRecord(item) ||
      typeof item.id !== 'string' ||
      item.id.trim().length === 0 ||
      typeof item.name !== 'string' ||
      typeof item.refrigerantId !== 'string' ||
      !(item.refrigerantId in REFRIGERANTS) ||
      typeof item.fullChargeLbs !== 'number' ||
      !Number.isFinite(item.fullChargeLbs) ||
      item.fullChargeLbs <= 0
    ) {
      return {
        ok: false,
        error: 'Backup contains an invalid appliance record or unrecognized refrigerant.',
      };
    }
    applianceIds.add(item.id);
  }

  for (const evt of parsed.serviceEvents) {
    if (
      !isRecord(evt) ||
      typeof evt.id !== 'string' ||
      typeof evt.applianceId !== 'string' ||
      !applianceIds.has(evt.applianceId) ||
      typeof evt.date !== 'string' ||
      typeof evt.type !== 'string' ||
      typeof evt.pounds !== 'number' ||
      !Number.isFinite(evt.pounds) ||
      evt.pounds < 0
    ) {
      return {
        ok: false,
        error: 'Backup contains an invalid or orphaned service event record.',
      };
    }
  }

  for (const test of parsed.verificationTests) {
    if (
      !isRecord(test) ||
      typeof test.id !== 'string' ||
      typeof test.applianceId !== 'string' ||
      !applianceIds.has(test.applianceId) ||
      typeof test.repairDate !== 'string' ||
      typeof test.initialTestDate !== 'string' ||
      typeof test.initialPassed !== 'boolean'
    ) {
      return {
        ok: false,
        error: 'Backup contains an invalid or orphaned verification test record.',
      };
    }
  }

  return {
    ok: true,
    data: {
      schemaVersion: 1,
      app: 'FrostLedger',
      exportedAt:
        typeof parsed.exportedAt === 'string' ? parsed.exportedAt : new Date().toISOString(),
      facility: fac as unknown as Facility,
      appliances: parsed.appliances as unknown as Appliance[],
      serviceEvents: parsed.serviceEvents as unknown as ServiceEvent[],
      verificationTests: parsed.verificationTests as unknown as VerificationTest[],
    },
  };
}

/**
 * Triggers a client-side file download in the browser.
 */
export function triggerBrowserDownload(blob: Blob, filename: string): void {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement('a');
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
