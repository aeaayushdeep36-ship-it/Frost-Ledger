import {
  addCalendarDays,
  calculateCalendarYearLoss,
  calculateLeakRate,
  getLeakThresholdPct,
  getPart84Applicability,
  resolveFullChargeLbs,
} from './calculator';
import type {
  Appliance,
  ComplianceLifecycleState,
  ComplianceStatus,
  LeakMethod,
  ServiceEvent,
  VerificationTest,
} from './types';

function isApplianceMothballed(
  appliance: Appliance,
  events: ServiceEvent[],
  asOfDate: string,
): boolean {
  const mothballEvents = events
    .filter(
      (e) =>
        e.applianceId === appliance.id &&
        e.date <= asOfDate &&
        (e.type === 'MOTHBALL_START' || e.type === 'MOTHBALL_END'),
    )
    .sort((a, b) => a.date.localeCompare(b.date));

  if (mothballEvents.length > 0) {
    return mothballEvents[mothballEvents.length - 1].type === 'MOTHBALL_START';
  }
  return Boolean(appliance.isMothballed);
}

function isApplianceDisposed(
  appliance: Appliance,
  events: ServiceEvent[],
  asOfDate: string,
): boolean {
  return events.some(
    (e) => e.applianceId === appliance.id && e.date <= asOfDate && e.type === 'DISPOSAL',
  );
}

function getInspectionCadence(
  appliance: Appliance,
  fullChargeLbs: number,
): ComplianceStatus['inspectionCadence'] {
  if (appliance.hasAld) {
    return 'ALD_BYPASS';
  }
  if (
    (appliance.category === 'COMMERCIAL_REFRIGERATION' || appliance.category === 'IPR') &&
    fullChargeLbs >= 500
  ) {
    return 'QUARTERLY';
  }
  return 'ANNUAL';
}

export function evaluateComplianceStatus(
  appliance: Appliance,
  events: ServiceEvent[],
  verifications: VerificationTest[],
  method: LeakMethod,
  asOfDate: string,
): ComplianceStatus {
  const applicability = getPart84Applicability(appliance);
  const isCoveredByPart84 = applicability === 'COVERED';
  const thresholdPct = getLeakThresholdPct(appliance.category);
  const fullChargeLbs = resolveFullChargeLbs(appliance);
  const pendingTruRuleNotice = appliance.category === 'REFRIGERATED_TRANSPORT';
  const calendarYear = Number(asOfDate.slice(0, 4));
  const notes: string[] = [];

  const { leakRatePct, lastLeakEventDate } = calculateLeakRate(
    appliance,
    events,
    verifications,
    method,
    asOfDate,
  );
  const {
    lossPct: calendarYearLossPct,
    isChronicLeaker,
    chronicReportDueDate,
  } = calculateCalendarYearLoss(appliance, events, calendarYear, asOfDate);

  if (pendingTruRuleNotice) {
    notes.push(
      'Refrigerated transport unit subject to pending May 2026 EPA proposed TRU exemption (91 FR 30532).',
    );
  }
  if (isChronicLeaker && chronicReportDueDate) {
    notes.push(
      `Chronic leaker threshold (>=125% calendar-year loss) met; EPA HAWK report due ${chronicReportDueDate}.`,
    );
  }

  const exceedsThreshold = leakRatePct !== null && leakRatePct > thresholdPct;

  if (!isCoveredByPart84) {
    notes.push(`Exempt from 40 CFR Part 84 leak repair requirements (${applicability}).`);
    return {
      applianceId: appliance.id,
      asOfDate,
      applicability,
      isCoveredByPart84,
      leakMethodUsed: method,
      leakRatePct,
      thresholdPct,
      exceedsThreshold: false,
      state: 'COMPLIANT',
      calendarYearLossPct,
      isChronicLeaker: false,
      chronicReportDueDate: null,
      repairWindowDays: null,
      repairDeadlineDate: null,
      followUpVerificationDueDate: null,
      inspectionCadence: 'NONE',
      pendingTruRuleNotice,
      notes,
    };
  }

  if (isApplianceDisposed(appliance, events, asOfDate)) {
    notes.push('Appliance permanently disposed; active leak repair obligations closed.');
    return {
      applianceId: appliance.id,
      asOfDate,
      applicability,
      isCoveredByPart84,
      leakMethodUsed: method,
      leakRatePct,
      thresholdPct,
      exceedsThreshold: false,
      state: 'COMPLIANT',
      calendarYearLossPct,
      isChronicLeaker,
      chronicReportDueDate,
      repairWindowDays: null,
      repairDeadlineDate: null,
      followUpVerificationDueDate: null,
      inspectionCadence: 'NONE',
      pendingTruRuleNotice,
      notes,
    };
  }

  if (isApplianceMothballed(appliance, events, asOfDate)) {
    notes.push('Appliance is mothballed; repair and inspection clocks are suspended.');
    return {
      applianceId: appliance.id,
      asOfDate,
      applicability,
      isCoveredByPart84,
      leakMethodUsed: method,
      leakRatePct,
      thresholdPct,
      exceedsThreshold,
      state: 'MOTHBALLED',
      calendarYearLossPct,
      isChronicLeaker,
      chronicReportDueDate,
      repairWindowDays: null,
      repairDeadlineDate: null,
      followUpVerificationDueDate: null,
      inspectionCadence: 'NONE',
      pendingTruRuleNotice,
      notes,
    };
  }

  const applicableVerifications = verifications
    .filter(
      (v) =>
        v.applianceId === appliance.id &&
        v.repairDate <= asOfDate &&
        v.initialTestDate <= asOfDate,
    )
    .sort(
      (a, b) =>
        a.repairDate.localeCompare(b.repairDate) ||
        a.initialTestDate.localeCompare(b.initialTestDate),
    );

  const latestVerification = applicableVerifications.at(-1) ?? null;
  const hasPostLeakVerification =
    latestVerification !== null &&
    lastLeakEventDate !== null &&
    latestVerification.repairDate >= lastLeakEventDate;

  // Check whether the leak event at lastLeakEventDate actually breached (before any FVT reset)
  const breachTriggered =
    exceedsThreshold ||
    (hasPostLeakVerification &&
      lastLeakEventDate !== null &&
      (() => {
        const preFvt = calculateLeakRate(appliance, events, [], method, lastLeakEventDate);
        return preFvt.leakRatePct !== null && preFvt.leakRatePct > thresholdPct;
      })());

  const defaultRepairWindowDays: 30 | 120 =
    appliance.category === 'IPR' && appliance.industrialShutdownRequired ? 120 : 30;
  const computedDeadline =
    lastLeakEventDate !== null ? addCalendarDays(lastLeakEventDate, defaultRepairWindowDays) : null;

  let state: ComplianceLifecycleState = 'COMPLIANT';
  let repairWindowDays: 30 | 120 | null = null;
  let repairDeadlineDate: string | null = null;
  let followUpVerificationDueDate: string | null = null;
  let inspectionCadence: ComplianceStatus['inspectionCadence'] = 'NONE';

  if (breachTriggered && hasPostLeakVerification && latestVerification) {
    const followUpRecordedByAsOf =
      latestVerification.followUpTestDate !== undefined &&
      latestVerification.followUpTestDate <= asOfDate;
    const effectiveFollowUpPassed = followUpRecordedByAsOf
      ? latestVerification.followUpPassed
      : undefined;

    const failedVerification =
      !latestVerification.initialPassed || effectiveFollowUpPassed === false;

    if (latestVerification.initialPassed && effectiveFollowUpPassed === true) {
      state = 'POST_REPAIR_INSPECTION';
      inspectionCadence = getInspectionCadence(appliance, fullChargeLbs);
      notes.push(
        appliance.hasAld
          ? 'Post-repair verification complete; periodic inspections bypassed via active ALD.'
          : `Post-repair verification complete; ${inspectionCadence.toLowerCase()} leak inspections required.`,
      );
    } else if (latestVerification.initialPassed && effectiveFollowUpPassed === undefined) {
      const fvtBaseDate =
        latestVerification.returnedToNormalOpsDate ?? latestVerification.initialTestDate;
      followUpVerificationDueDate = addCalendarDays(fvtBaseDate, 10);
      repairWindowDays = defaultRepairWindowDays;
      repairDeadlineDate = computedDeadline;
      inspectionCadence = getInspectionCadence(appliance, fullChargeLbs);

      if (asOfDate > followUpVerificationDueDate) {
        state = 'RETROFIT_RETIRE_PLAN';
        notes.push(
          `Follow-up verification overdue (due ${followUpVerificationDueDate}); 30-day retrofit or retirement plan required.`,
        );
      } else {
        state = 'INITIAL_VERIFIED';
        notes.push(
          `Initial verification passed; follow-up verification due by ${followUpVerificationDueDate}.`,
        );
      }
    } else if (failedVerification) {
      repairWindowDays = defaultRepairWindowDays;
      repairDeadlineDate = computedDeadline;
      inspectionCadence = getInspectionCadence(appliance, fullChargeLbs);

      const failedAfterDeadline =
        computedDeadline !== null &&
        (asOfDate > computedDeadline ||
          latestVerification.initialTestDate > computedDeadline ||
          (followUpRecordedByAsOf &&
            latestVerification.followUpTestDate !== undefined &&
            latestVerification.followUpTestDate > computedDeadline));

      if (failedAfterDeadline) {
        state = 'RETROFIT_RETIRE_PLAN';
        notes.push(
          'Verification test failed after repair deadline; 30-day retrofit or retirement plan required.',
        );
      } else {
        state = 'BREACH_OPEN';
        notes.push(
          `Verification test failed; re-repair and re-verify before ${computedDeadline ?? 'deadline'}.`,
        );
      }
    }
  } else if (exceedsThreshold) {
    repairWindowDays = defaultRepairWindowDays;
    repairDeadlineDate = computedDeadline;
    inspectionCadence = getInspectionCadence(appliance, fullChargeLbs);

    if (computedDeadline !== null && asOfDate > computedDeadline) {
      state = 'RETROFIT_RETIRE_PLAN';
      notes.push(
        `Repair deadline (${computedDeadline}) missed without verified repair; 30-day retrofit or retirement plan required.`,
      );
    } else {
      state = 'BREACH_OPEN';
      notes.push(
        `Leak rate exceeds ${thresholdPct}% threshold; ${defaultRepairWindowDays}-day repair deadline is ${computedDeadline}.`,
      );
    }
  }

  return {
    applianceId: appliance.id,
    asOfDate,
    applicability,
    isCoveredByPart84,
    leakMethodUsed: method,
    leakRatePct,
    thresholdPct,
    exceedsThreshold,
    state,
    calendarYearLossPct,
    isChronicLeaker,
    chronicReportDueDate,
    repairWindowDays,
    repairDeadlineDate,
    followUpVerificationDueDate,
    inspectionCadence,
    pendingTruRuleNotice,
    notes,
  };
}
