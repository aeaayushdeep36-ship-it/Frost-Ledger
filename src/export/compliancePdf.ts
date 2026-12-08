import { jsPDF } from 'jspdf';
import autoTable from 'jspdf-autotable';
import { resolveFullChargeLbs } from '../engine/calculator';
import { getRefrigerant, lbsToMetricTonsCo2e } from '../engine/refrigerants';
import type {
  Appliance,
  ComplianceStatus,
  Facility,
  ServiceEvent,
  VerificationTest,
} from '../engine/types';
import type { FleetRollup } from '../store/useAuditStore';

export interface ComplianceBinderInput {
  facility: Facility | null;
  appliances: readonly Appliance[];
  serviceEvents: readonly ServiceEvent[];
  verificationTests: readonly VerificationTest[];
  statusesById: Record<string, ComplianceStatus>;
  fleetRollup: FleetRollup;
  asOfDate: string;
}

const SLATE_DARK: [number, number, number] = [14, 23, 25];
const STREAM_BLUE: [number, number, number] = [56, 114, 131];
const RUST_ALERT: [number, number, number] = [188, 83, 62];
const LICHEN_MUTED: [number, number, number] = [94, 114, 118];
const ROW_TINT: [number, number, number] = [242, 246, 247];

function getLastTableY(doc: jsPDF, fallbackY: number): number {
  const withTable = doc as jsPDF & { lastAutoTable?: { finalY?: number } };
  return withTable.lastAutoTable?.finalY ?? fallbackY;
}

/**
 * Generates an inspection-ready 40 CFR 84.106(l) Compliance Binder PDF.
 */
export function buildComplianceBinderPdf(input: ComplianceBinderInput): jsPDF {
  const {
    facility,
    appliances,
    serviceEvents,
    verificationTests,
    statusesById,
    fleetRollup,
    asOfDate,
  } = input;

  const doc = new jsPDF({
    orientation: 'landscape',
    unit: 'pt',
    format: 'letter',
  });

  const pageWidth = doc.internal.pageSize.getWidth();
  const margin = 36;

  // Header Banner (Wet-Slate)
  doc.setFillColor(...SLATE_DARK);
  doc.rect(0, 0, pageWidth, 74, 'F');

  doc.setTextColor(232, 240, 242);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(17);
  doc.text('FrostLedger  |  40 CFR 84.106(l) Compliance Binder', margin, 32);

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(9.5);
  doc.setTextColor(175, 198, 204);
  doc.text(
    `Facility: ${facility?.name ?? 'Unnamed Facility'}   |   Method: ${
      facility?.leakMethod ?? 'ANNUALIZING'
    }   |   Evaluation Date: ${asOfDate}   |   Retention: 3 Years`,
    margin,
    52,
  );

  // Executive KPI Strip
  const kpis = [
    ['Fleet Charge', `${fleetRollup.totalFleetChargeLbs.toFixed(0)} lb`],
    ['Annualized CO2e', `${fleetRollup.totalAnnualizedCo2eMt.toFixed(2)} tCO2e/yr`],
    ['Avoidable CO2e', `${fleetRollup.preventableCo2eMt.toFixed(2)} tCO2e/yr`],
    ['Open Breaches', String(fleetRollup.openBreachCount)],
    ['Chronic (>=125%)', String(fleetRollup.chronicLeakerCount)],
    ['FVT Due (10d)', String(fleetRollup.followUpDueCount)],
  ];

  const cardGap = 8;
  const cardWidth = (pageWidth - margin * 2 - cardGap * (kpis.length - 1)) / kpis.length;
  const kpiTop = 88;

  kpis.forEach(([label, value], index) => {
    const x = margin + index * (cardWidth + cardGap);
    doc.setFillColor(...ROW_TINT);
    doc.setDrawColor(210, 220, 224);
    doc.roundedRect(x, kpiTop, cardWidth, 42, 3, 3, 'FD');

    doc.setFont('helvetica', 'normal');
    doc.setFontSize(7.5);
    doc.setTextColor(...LICHEN_MUTED);
    doc.text(label.toUpperCase(), x + 8, kpiTop + 14);

    doc.setFont('helvetica', 'bold');
    doc.setFontSize(11);
    const isAlert =
      (label === 'Open Breaches' && fleetRollup.openBreachCount > 0) ||
      (label === 'Chronic (>=125%)' && fleetRollup.chronicLeakerCount > 0);
    doc.setTextColor(...(isAlert ? RUST_ALERT : SLATE_DARK));
    doc.text(value, x + 8, kpiTop + 32);
  });

  // Section 1: Fleet Compliance Matrix
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...SLATE_DARK);
  doc.text('1. Fleet Compliance Matrix (40 CFR Part 84 Subpart C / §84.106)', margin, 152);

  const fleetBody = appliances.map((app) => {
    const st = statusesById[app.id];
    const ref = getRefrigerant(app.refrigerantId);
    const charge = resolveFullChargeLbs(app);
    const rate = st?.leakRatePct ?? null;
    const annualCo2e =
      rate !== null && rate > 0
        ? lbsToMetricTonsCo2e(charge * (rate / 100), ref.gwpAr4)
        : 0;
    const nextClock =
      st?.followUpVerificationDueDate ??
      st?.repairDeadlineDate ??
      st?.chronicReportDueDate ??
      '—';

    return [
      `${app.id.toUpperCase()}\n${app.name}`,
      `${app.refrigerantId}\nGWP ${ref.gwpAr4}`,
      `${charge} lb\n(${app.fullChargeMethod})`,
      rate !== null ? `${rate.toFixed(1)}% / ${st?.thresholdPct ?? 0}%` : '0.0%',
      st?.state.replace(/_/g, ' ') ?? '—',
      st?.isChronicLeaker ? `YES (${st.calendarYearLossPct.toFixed(0)}%)` : 'No',
      nextClock,
      st?.inspectionCadence ?? 'NONE',
      `${annualCo2e.toFixed(2)} t`,
    ];
  });

  autoTable(doc, {
    startY: 160,
    margin: { left: margin, right: margin },
    head: [
      [
        'Appliance',
        'Gas / AR4 GWP',
        'Full Charge',
        'Rate / Limit',
        'Lifecycle State',
        'Chronic >=125%',
        'Next Deadline',
        'Inspection',
        'CO2e / yr',
      ],
    ],
    body: fleetBody,
    styles: { fontSize: 8, cellPadding: 4.5, textColor: SLATE_DARK },
    headStyles: { fillColor: SLATE_DARK, textColor: [232, 240, 242], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: ROW_TINT },
    didParseCell: (hookData) => {
      if (hookData.section === 'body' && hookData.column.index === 4) {
        const text = String(hookData.cell.raw);
        if (text.includes('BREACH') || text.includes('RETROFIT')) {
          hookData.cell.styles.textColor = RUST_ALERT;
          hookData.cell.styles.fontStyle = 'bold';
        }
      }
    },
  });

  // Page 2: Service Events, Verification Tests, & Method Switch Log
  doc.addPage();
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...SLATE_DARK);
  doc.text('2. Service Event Ledger (3-Year Retention Record)', margin, 42);

  const nameById = new Map(appliances.map((a) => [a.id, `${a.id.toUpperCase()} — ${a.name}`]));
  const sortedEvents = [...serviceEvents].sort((a, b) => b.date.localeCompare(a.date));

  autoTable(doc, {
    startY: 50,
    margin: { left: margin, right: margin },
    head: [['Date', 'Appliance', 'Event Type', 'Pounds', 'Purge Eff. %', 'Notes']],
    body: sortedEvents.map((evt) => [
      evt.date,
      nameById.get(evt.applianceId) ?? evt.applianceId,
      evt.type,
      evt.pounds.toFixed(2),
      evt.purgeDestructionEfficiencyPct != null ? `${evt.purgeDestructionEfficiencyPct}%` : '—',
      evt.notes ?? '—',
    ]),
    styles: { fontSize: 8, cellPadding: 4, textColor: SLATE_DARK },
    headStyles: { fillColor: STREAM_BLUE, textColor: [255, 255, 255], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: ROW_TINT },
  });

  const verStartY = getLastTableY(doc, 220) + 22;
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(11);
  doc.setTextColor(...SLATE_DARK);
  doc.text('3. Repair Verification Tests (Initial & 10-Day Follow-Up)', margin, verStartY);

  autoTable(doc, {
    startY: verStartY + 8,
    margin: { left: margin, right: margin },
    head: [
      [
        'Appliance',
        'Repair Date',
        'Initial Test Date',
        'Initial Result',
        'Follow-Up Date',
        'Follow-Up Result',
        'Notes',
      ],
    ],
    body:
      verificationTests.length === 0
        ? [['No verification tests recorded.', '', '', '', '', '', '']]
        : verificationTests.map((t) => [
            nameById.get(t.applianceId) ?? t.applianceId,
            t.repairDate,
            t.initialTestDate,
            t.initialPassed ? 'PASS' : 'FAIL',
            t.followUpTestDate ?? 'Pending',
            t.followUpPassed == null ? 'Pending' : t.followUpPassed ? 'PASS' : 'FAIL',
            t.notes ?? '—',
          ]),
    styles: { fontSize: 8, cellPadding: 4, textColor: SLATE_DARK },
    headStyles: { fillColor: SLATE_DARK, textColor: [232, 240, 242], fontStyle: 'bold' },
    alternateRowStyles: { fillColor: ROW_TINT },
  });

  // Method Switch Log & Honest Disclaimers
  const footerY = Math.min(getLastTableY(doc, 420) + 22, doc.internal.pageSize.getHeight() - 88);
  doc.setFont('helvetica', 'bold');
  doc.setFontSize(9);
  doc.setTextColor(...SLATE_DARK);
  const switchCount = facility?.methodSwitchLog.length ?? 0;
  doc.text(
    `4. Leak Method Audit Trail (40 CFR 84.106(b)(3)) — ${switchCount} recorded switch(es)`,
    margin,
    footerY,
  );

  doc.setFont('helvetica', 'normal');
  doc.setFontSize(7.8);
  doc.setTextColor(...LICHEN_MUTED);
  doc.text(
    'Regulatory Basis: EPA AIM Act 40 CFR Part 84 Subpart C (§84.106), effective Jan 1, 2026 (15 lb / GWP > 53 threshold). GWP values per IPCC AR4 100-year table.',
    margin,
    footerY + 15,
  );
  doc.text(
    'Honest Limitations: Informational compliance & emissions binder only; not legal counsel or an official EPA HAWK submission portal. Road/intermodal TRUs carry a pending May 2026 EPA proposed exemption (91 FR 30532).',
    margin,
    footerY + 27,
  );

  return doc;
}

/**
 * Generates and downloads the Compliance Binder PDF in the browser.
 */
export function downloadComplianceBinderPdf(input: ComplianceBinderInput): void {
  const doc = buildComplianceBinderPdf(input);
  const slug = (input.facility?.name ?? 'frostledger')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
  doc.save(`frostledger-compliance-binder-${slug}-${input.asOfDate}.pdf`);
}
