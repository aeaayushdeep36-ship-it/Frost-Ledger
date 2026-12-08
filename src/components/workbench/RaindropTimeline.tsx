import { useMemo, type ChangeEvent } from 'react';
import { AlertTriangle, Clock, Droplets, RotateCcw } from 'lucide-react';
import type { Appliance } from '../../engine/types';
import { getRefrigerant, lbsToMetricTonsCo2e } from '../../engine/refrigerants';
import { addCalendarDays, diffCalendarDays, resolveFullChargeLbs } from '../../engine/calculator';
import { useAuditStore } from '../../store/useAuditStore';

const MAX_TIMELINE_DAYS = 30;

const MILESTONES = [
  { day: 0, label: 'Day 0', sublabel: 'Today' },
  { day: 15, label: 'Day 15', sublabel: 'Midpoint' },
  { day: 30, label: 'Day 30', sublabel: 'Repair Limit' },
] as const;

export function RaindropTimeline({ appliance }: { appliance: Appliance }) {
  const statusesById = useAuditStore((state) => state.statusesById);
  const asOfDate = useAuditStore((state) => state.asOfDate);
  const timelineDayOffset = useAuditStore((state) => state.timelineDayOffset);
  const setTimelineDayOffset = useAuditStore((state) => state.setTimelineDayOffset);

  const status = statusesById[appliance.id];
  const refrigerant = useMemo(
    () => getRefrigerant(appliance.refrigerantId),
    [appliance.refrigerantId],
  );
  const fullChargeLbs = useMemo(() => resolveFullChargeLbs(appliance), [appliance]);

  const leakRatePct = status?.leakRatePct ?? 0;
  const gwpAr4 = refrigerant.gwpAr4;
  const projectedDate = useMemo(
    () => addCalendarDays(asOfDate, timelineDayOffset),
    [asOfDate, timelineDayOffset],
  );

  const dailyLeakLbs = (fullChargeLbs * (leakRatePct / 100)) / 365;
  const escapedLbs = dailyLeakLbs * timelineDayOffset;
  const escapedCo2eMt = lbsToMetricTonsCo2e(escapedLbs, gwpAr4);

  const repairDeadlineDate = status?.repairDeadlineDate ?? null;
  const followUpVerificationDueDate = status?.followUpVerificationDueDate ?? null;

  const crossesRepairDeadline =
    repairDeadlineDate !== null && projectedDate >= repairDeadlineDate;
  const crossesFollowUpDeadline =
    followUpVerificationDueDate !== null && projectedDate >= followUpVerificationDueDate;

  const repairDeadlineOffset = useMemo(() => {
    if (!repairDeadlineDate) return null;
    const diff = diffCalendarDays(asOfDate, repairDeadlineDate);
    return diff >= 0 && diff <= MAX_TIMELINE_DAYS ? diff : null;
  }, [asOfDate, repairDeadlineDate]);

  const followUpDeadlineOffset = useMemo(() => {
    if (!followUpVerificationDueDate) return null;
    const diff = diffCalendarDays(asOfDate, followUpVerificationDueDate);
    return diff >= 0 && diff <= MAX_TIMELINE_DAYS ? diff : null;
  }, [asOfDate, followUpVerificationDueDate]);

  const progressPct = (timelineDayOffset / MAX_TIMELINE_DAYS) * 100;

  const handleScrub = (event: ChangeEvent<HTMLInputElement>) => {
    setTimelineDayOffset(Number(event.target.value));
  };

  const trackFillClass = crossesRepairDeadline
    ? 'bg-rust'
    : crossesFollowUpDeadline
      ? 'bg-sunlight'
      : 'bg-moss';

  return (
    <section aria-label="30-Day EPA Repair Clock" className="ledger-section font-sans">
      <div className="flex flex-wrap items-baseline justify-between gap-3">
        <div>
          <h3 className="font-display text-lg italic text-ivory">
            Raindrop Clock · 30-Day Projection
          </h3>
          <p className="mt-0.5 text-xs text-sage">
            Scrub forward from <span className="tabular-num text-ivory">{asOfDate}</span> to
            preview unrepaired refrigerant escape.
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="text-right leading-tight">
            <span className="tabular-num text-[10px] uppercase tracking-wider text-sage">
              Day +{timelineDayOffset}
            </span>
            <div className="tabular-num text-xs font-medium text-ivory">{projectedDate}</div>
          </div>

          {timelineDayOffset > 0 && (
            <button
              type="button"
              onClick={() => setTimelineDayOffset(0)}
              className="inline-flex items-center gap-1 text-xs text-sage transition-colors hover:text-ivory"
            >
              <RotateCcw className="h-3 w-3" strokeWidth={1.5} aria-hidden="true" />
              Reset
            </button>
          )}
        </div>
      </div>

      {(crossesRepairDeadline || crossesFollowUpDeadline) && (
        <div className="mt-3 flex flex-wrap gap-4 text-xs">
          {crossesRepairDeadline && repairDeadlineDate && (
            <span className="inline-flex items-center gap-1.5 border-l-2 border-rust pl-2.5 font-medium text-rust">
              <AlertTriangle className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              Repair &amp; IVT Deadline Crossed ({repairDeadlineDate})
            </span>
          )}
          {crossesFollowUpDeadline && followUpVerificationDueDate && (
            <span className="inline-flex items-center gap-1.5 border-l-2 border-sunlight pl-2.5 font-medium text-sunlight">
              <Clock className="h-3.5 w-3.5 shrink-0" strokeWidth={1.5} aria-hidden="true" />
              Follow-Up Verification Due ({followUpVerificationDueDate})
            </span>
          )}
        </div>
      )}

      <div className="mt-5 px-0.5">
        <div className="relative flex h-8 items-center rounded-sm focus-within:ring-1 focus-within:ring-stream/70">
          <div className="relative h-1.5 w-full rounded-sm bg-ivory/15">
            <div
              className={`h-full rounded-sm transition-colors duration-150 ${trackFillClass}`}
              style={{ width: `${progressPct}%` }}
            />

            {repairDeadlineOffset !== null && (
              <div
                title={`Repair Deadline: ${repairDeadlineDate}`}
                className="pointer-events-none absolute -top-2 bottom-[-8px] w-0.5 -translate-x-1/2 bg-rust"
                style={{ left: `${(repairDeadlineOffset / MAX_TIMELINE_DAYS) * 100}%` }}
              />
            )}
            {followUpDeadlineOffset !== null && (
              <div
                title={`Follow-Up Verification Due: ${followUpVerificationDueDate}`}
                className="pointer-events-none absolute -top-2 bottom-[-8px] w-0.5 -translate-x-1/2 bg-sunlight"
                style={{ left: `${(followUpDeadlineOffset / MAX_TIMELINE_DAYS) * 100}%` }}
              />
            )}
          </div>

          <div
            aria-hidden="true"
            className={`pointer-events-none absolute top-1/2 flex h-6 w-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-sm border bg-understory shadow-sm transition-colors ${
              crossesRepairDeadline
                ? 'border-rust text-rust'
                : crossesFollowUpDeadline
                  ? 'border-sunlight text-sunlight'
                  : 'border-moss text-ivory'
            }`}
            style={{ left: `${progressPct}%` }}
          >
            <Droplets className="h-3 w-3" strokeWidth={1.75} />
          </div>

          <input
            type="range"
            min={0}
            max={MAX_TIMELINE_DAYS}
            step={1}
            value={timelineDayOffset}
            onChange={handleScrub}
            aria-label="Days forward from audit date"
            className="absolute inset-0 h-full w-full cursor-pointer opacity-0"
          />
        </div>

        <div className="mt-2 grid grid-cols-3 text-xs">
          {MILESTONES.map((milestone, index) => {
            const isActive = timelineDayOffset === milestone.day;
            const alignClass =
              index === 0
                ? 'items-start text-left'
                : index === 1
                  ? 'items-center text-center'
                  : 'items-end text-right';
            return (
              <button
                key={milestone.day}
                type="button"
                onClick={() => setTimelineDayOffset(milestone.day)}
                className={`group flex flex-col ${alignClass}`}
              >
                <span
                  className={`tabular-num text-[11px] font-medium transition-colors ${
                    isActive ? 'text-moss' : 'text-ivory/80 group-hover:text-ivory'
                  }`}
                >
                  {milestone.label}
                </span>
                <span className="text-[10px] text-sage">{milestone.sublabel}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Unified Borderless 3-Column KPI Strip */}
      <div className="mt-5 grid grid-cols-3 divide-x divide-ivory/10 border-t border-ivory/10 pt-4">
        <div className="pr-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-sage">
            Daily Escape
          </div>
          <div className="tabular-num mt-1 text-xl font-medium text-ivory">
            {dailyLeakLbs.toFixed(2)}
            <span className="ml-1 text-[11px] font-normal text-sage">lb/d</span>
          </div>
        </div>

        <div className="px-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-sage">
            Escaped Mass
          </div>
          <div
            className={`tabular-num mt-1 text-xl font-medium ${
              crossesRepairDeadline ? 'text-rust' : escapedLbs > 0 ? 'text-stream' : 'text-ivory'
            }`}
          >
            {escapedLbs.toFixed(1)}
            <span className="ml-1 text-[11px] font-normal text-sage">lbs</span>
          </div>
        </div>

        <div className="pl-4">
          <div className="font-mono text-[10px] uppercase tracking-[0.12em] text-sage">
            Unrepaired CO₂e
          </div>
          <div
            className={`tabular-num mt-1 text-xl font-medium ${
              crossesRepairDeadline
                ? 'text-rust'
                : escapedCo2eMt > 0
                  ? 'text-sunlight'
                  : 'text-ivory'
            }`}
          >
            {escapedCo2eMt.toFixed(2)}
            <span className="ml-1 text-[11px] font-normal text-sage">t</span>
          </div>
        </div>
      </div>
    </section>
  );
}
