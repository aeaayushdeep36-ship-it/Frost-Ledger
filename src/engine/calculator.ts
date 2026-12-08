import { getRefrigerant } from './refrigerants';
import type {
  Appliance,
  ApplianceCategory,
  LeakMethod,
  Part84Applicability,
  ServiceEvent,
  VerificationTest,
} from './types';

const MS_PER_DAY = 86_400_000;
const EPSILON = 1e-9;
const PART84_EFFECTIVE_DATE = '2026-01-01';

export interface NormalizedLeakEvent {
  date: string;
  pounds: number;
  groupKey: string;
}

export interface LeakRateResult {
  leakRatePct: number | null;
  lastLeakEventDate: string | null;
}

export interface CalendarYearLossResult {
  lossLbs: number;
  lossPct: number;
  isChronicLeaker: boolean;
  chronicReportDueDate: string | null;
}

function parseUtcDateMs(iso: string): number {
  const [year, month, day] = iso.slice(0, 10).split('-').map(Number);
  return Date.UTC(year, month - 1, day);
}

export function diffCalendarDays(fromIso: string, toIso: string): number {
  return Math.round((parseUtcDateMs(toIso) - parseUtcDateMs(fromIso)) / MS_PER_DAY);
}

export function addCalendarDays(iso: string, days: number): string {
  const dt = new Date(parseUtcDateMs(iso) + days * MS_PER_DAY);
  const year = dt.getUTCFullYear();
  const month = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const day = String(dt.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function resolveFullChargeLbs(appliance: Appliance): number {
  if (appliance.fullChargeMethod === 'RANGE_MIDPOINT' && appliance.fullChargeRangeLbs) {
    return (appliance.fullChargeRangeLbs[0] + appliance.fullChargeRangeLbs[1]) / 2;
  }
  return appliance.fullChargeLbs;
}

export function getLeakThresholdPct(category: ApplianceCategory): number {
  switch (category) {
    case 'IPR':
      return 30;
    case 'COMMERCIAL_REFRIGERATION':
      return 20;
    case 'COMFORT_COOLING':
    case 'REFRIGERATED_TRANSPORT':
    case 'OTHER':
      return 10;
  }
}

export function getPart84Applicability(appliance: Appliance): Part84Applicability {
  if (appliance.isResidentialOrLightCommAC) {
    return 'EXEMPT_RESIDENTIAL_LIGHT_COMM';
  }
  const spec = getRefrigerant(appliance.refrigerantId);
  if (spec.substanceClass === 'ODS') {
    return 'EXEMPT_SECTION_608_ODS';
  }
  if (!spec.coveredByPart84) {
    return 'EXEMPT_LOW_GWP';
  }
  if (resolveFullChargeLbs(appliance) < 15) {
    return 'EXEMPT_BELOW_15LB';
  }
  return 'COVERED';
}

export function normalizeLeakAdditions(
  events: ServiceEvent[],
  asOfDate: string,
): NormalizedLeakEvent[] {
  const sorted = events
    .filter((event) => event.date <= asOfDate)
    .map((event, index) => ({ event, index }))
    .sort((a, b) => {
      const dateCmp = a.event.date.localeCompare(b.event.date);
      if (dateCmp !== 0) return dateCmp;
      if (a.event.type === 'SEASONAL_REMOVAL' && b.event.type !== 'SEASONAL_REMOVAL') return -1;
      if (b.event.type === 'SEASONAL_REMOVAL' && a.event.type !== 'SEASONAL_REMOVAL') return 1;
      return a.index - b.index;
    });

  const seasonalCredits: Array<{ date: string; remainingLbs: number }> = [];
  const rawAdditions: NormalizedLeakEvent[] = [];

  for (const { event } of sorted) {
    switch (event.type) {
      case 'INITIAL_CHARGE':
      case 'RETROFIT_CHARGE':
      case 'MOTHBALL_START':
      case 'MOTHBALL_END':
      case 'DISPOSAL':
        break;

      case 'PURGE_DESTROYED': {
        if ((event.purgeDestructionEfficiencyPct ?? 0) < 98 && event.pounds > 0) {
          rawAdditions.push({
            date: event.date,
            pounds: event.pounds,
            groupKey: event.leakEventGroupId ?? event.date,
          });
        }
        break;
      }

      case 'SEASONAL_REMOVAL': {
        if (event.pounds > 0) {
          seasonalCredits.push({ date: event.date, remainingLbs: event.pounds });
        }
        break;
      }

      case 'SEASONAL_ADDITION': {
        let excessLbs = event.pounds;
        for (const credit of seasonalCredits) {
          if (excessLbs <= EPSILON) break;
          if (credit.remainingLbs <= EPSILON) continue;
          const ageDays = diffCalendarDays(credit.date, event.date);
          if (ageDays >= 0 && ageDays <= 365) {
            const applied = Math.min(credit.remainingLbs, excessLbs);
            credit.remainingLbs -= applied;
            excessLbs -= applied;
          }
        }
        if (excessLbs > EPSILON) {
          rawAdditions.push({
            date: event.date,
            pounds: excessLbs,
            groupKey: event.leakEventGroupId ?? event.date,
          });
        }
        break;
      }

      case 'LEAK_ADDITION': {
        if (event.pounds > 0) {
          rawAdditions.push({
            date: event.date,
            pounds: event.pounds,
            groupKey: event.leakEventGroupId ?? event.date,
          });
        }
        break;
      }
    }
  }

  const grouped = new Map<string, NormalizedLeakEvent>();
  for (const addition of rawAdditions) {
    const existing = grouped.get(addition.groupKey);
    if (existing) {
      existing.pounds += addition.pounds;
      if (addition.date > existing.date) {
        existing.date = addition.date;
      }
    } else {
      grouped.set(addition.groupKey, { ...addition });
    }
  }

  return Array.from(grouped.values()).sort((a, b) => a.date.localeCompare(b.date));
}

export function calculateLeakRate(
  appliance: Appliance,
  events: ServiceEvent[],
  verifications: VerificationTest[],
  method: LeakMethod,
  asOfDate: string,
): LeakRateResult {
  const fullChargeLbs = resolveFullChargeLbs(appliance);
  if (fullChargeLbs <= 0) {
    return { leakRatePct: null, lastLeakEventDate: null };
  }

  const applianceEvents = events.filter((e) => e.applianceId === appliance.id);
  const normalized = normalizeLeakAdditions(applianceEvents, asOfDate);
  if (normalized.length === 0) {
    return { leakRatePct: null, lastLeakEventDate: null };
  }

  const latestEvent = normalized[normalized.length - 1];

  if (method === 'ANNUALIZING') {
    const priorEvent = normalized.length >= 2 ? normalized[normalized.length - 2] : null;
    const deltaDays =
      priorEvent === null
        ? 365
        : Math.min(Math.max(diffCalendarDays(priorEvent.date, latestEvent.date), 1), 365);

    const leakRatePct = (latestEvent.pounds / fullChargeLbs) * (365 / deltaDays) * 100;
    return { leakRatePct, lastLeakEventDate: latestEvent.date };
  }

  const lastSuccessfulFollowUpDate =
    verifications
      .filter(
        (v) =>
          v.applianceId === appliance.id &&
          v.initialPassed &&
          v.followUpPassed === true &&
          v.followUpTestDate !== undefined &&
          v.followUpTestDate <= asOfDate,
      )
      .map((v) => v.followUpTestDate as string)
      .sort()
      .at(-1) ?? null;

  const rawWindowStart = addCalendarDays(asOfDate, -365);
  const rollingWindowStart =
    asOfDate >= PART84_EFFECTIVE_DATE && rawWindowStart < PART84_EFFECTIVE_DATE
      ? PART84_EFFECTIVE_DATE
      : rawWindowStart;

  const windowSumLbs = normalized
    .filter((e) => {
      if (e.date < rollingWindowStart || e.date > asOfDate) return false;
      if (lastSuccessfulFollowUpDate && e.date <= lastSuccessfulFollowUpDate) return false;
      return true;
    })
    .reduce((sum, e) => sum + e.pounds, 0);

  return {
    leakRatePct: (windowSumLbs / fullChargeLbs) * 100,
    lastLeakEventDate: latestEvent.date,
  };
}

export function calculateCalendarYearLoss(
  appliance: Appliance,
  events: ServiceEvent[],
  calendarYear: number,
  asOfDate?: string,
): CalendarYearLossResult {
  const yearStart = `${calendarYear}-01-01`;
  const yearEnd = `${calendarYear}-12-31`;
  const cutoff = asOfDate && asOfDate < yearEnd ? asOfDate : yearEnd;
  const applianceEvents = events.filter((e) => e.applianceId === appliance.id);
  const normalized = normalizeLeakAdditions(applianceEvents, cutoff);

  const lossLbs = normalized
    .filter((e) => e.date >= yearStart && e.date <= cutoff)
    .reduce((sum, e) => sum + e.pounds, 0);

  const fullChargeLbs = resolveFullChargeLbs(appliance);
  const lossPct = fullChargeLbs > 0 ? (lossLbs / fullChargeLbs) * 100 : 0;
  const isChronicLeaker = lossPct >= 125;
  const chronicReportDueDate = isChronicLeaker ? `${calendarYear + 1}-03-01` : null;

  return {
    lossLbs,
    lossPct,
    isChronicLeaker,
    chronicReportDueDate,
  };
}
