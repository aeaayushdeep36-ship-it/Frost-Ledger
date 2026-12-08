import { useMemo } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Droplets,
  Plus,
  ShieldAlert,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import { resolveFullChargeLbs } from '../../engine/calculator';
import { getRefrigerant, lbsToMetricTonsCo2e } from '../../engine/refrigerants';
import { useAuditStore } from '../../store/useAuditStore';
import { RaindropTimeline } from './RaindropTimeline';
import type { DrawerMode } from './ServiceEventDrawer';

export function ComplianceInspector({
  onOpenDrawer,
  onJumpToSimulator,
}: {
  onOpenDrawer: (mode: DrawerMode) => void;
  onJumpToSimulator?: () => void;
}) {
  const appliances = useAuditStore((s) => s.appliances);
  const serviceEvents = useAuditStore((s) => s.serviceEvents);
  const verificationTests = useAuditStore((s) => s.verificationTests);
  const statusesById = useAuditStore((s) => s.statusesById);
  const selectedApplianceId = useAuditStore((s) => s.selectedApplianceId);
  const selectAppliance = useAuditStore((s) => s.selectAppliance);
  const setActiveView = useAuditStore((s) => s.setActiveView);

  const selected = useMemo(
    () => appliances.find((a) => a.id === selectedApplianceId) ?? appliances[0] ?? null,
    [appliances, selectedApplianceId],
  );
  const status = selected ? statusesById[selected.id] : undefined;

  const unitEvents = useMemo(
    () =>
      selected
        ? serviceEvents
            .filter((e) => e.applianceId === selected.id)
            .sort((a, b) => b.date.localeCompare(a.date))
        : [],
    [selected, serviceEvents],
  );

  const unitVerifications = useMemo(
    () =>
      selected
        ? verificationTests
            .filter((v) => v.applianceId === selected.id)
            .sort((a, b) => b.repairDate.localeCompare(a.repairDate))
        : [],
    [selected, verificationTests],
  );

  if (!selected || !status) {
    return (
      <div className="ledger-section py-12 text-center">
        <p className="font-display text-2xl italic text-ivory">No Appliances Registered</p>
        <p className="mt-1.5 text-sm text-sage">
          Register your first refrigeration circuit to start 40 CFR 84.106 tracking.
        </p>
        <button
          type="button"
          onClick={() => onOpenDrawer('appliance')}
          className="mt-5 inline-flex items-center gap-1.5 rounded-sm bg-moss px-4 py-2 text-xs font-semibold text-canopy transition-colors hover:bg-moss/85"
        >
          <Plus className="h-3.5 w-3.5" />
          Register Appliance
        </button>
      </div>
    );
  }

  const refSpec = getRefrigerant(selected.refrigerantId);
  const fullCharge = resolveFullChargeLbs(selected);
  const annualCo2e =
    status.leakRatePct != null
      ? lbsToMetricTonsCo2e(fullCharge * (status.leakRatePct / 100), refSpec.gwpAr4)
      : 0;

  const isBreach = status.state === 'BREACH_OPEN' || status.state === 'RETROFIT_RETIRE_PLAN';
  const statusDot = isBreach
    ? 'bg-rust'
    : status.state === 'INITIAL_VERIFIED'
      ? 'bg-sunlight'
      : status.isCoveredByPart84
        ? 'bg-moss'
        : 'bg-stream';

  return (
    <div>
      {/* Unit Switcher Strip */}
      <div className="ledger-section flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          {appliances.map((app) => {
            const st = statusesById[app.id];
            const isSelected = app.id === selected.id;
            const dotColor =
              st?.state === 'BREACH_OPEN' || st?.state === 'RETROFIT_RETIRE_PLAN'
                ? 'bg-rust'
                : st?.state === 'INITIAL_VERIFIED'
                  ? 'bg-sunlight'
                  : st?.isCoveredByPart84
                    ? 'bg-moss'
                    : 'bg-stream';
            return (
              <button
                key={app.id}
                type="button"
                onClick={() => selectAppliance(app.id)}
                className={`tabular-num inline-flex items-center gap-1.5 border-b-2 px-2.5 py-1.5 text-xs transition-colors ${
                  isSelected
                    ? 'border-moss font-medium text-ivory'
                    : 'border-transparent text-sage hover:text-ivory'
                }`}
              >
                <span className={`h-1.5 w-1.5 rounded-full ${dotColor}`} />
                {app.id.toUpperCase()}
              </button>
            );
          })}
        </div>

        <button
          type="button"
          onClick={() => onOpenDrawer('appliance')}
          className="inline-flex items-center gap-1 text-xs font-medium text-moss transition-colors hover:text-ivory"
        >
          <Plus className="h-3.5 w-3.5" />
          Add Unit
        </button>
      </div>

      {/* Unit Header & Statutory Notices */}
      <div className="ledger-section">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h2 className="font-display text-2xl italic text-ivory md:text-3xl">{selected.name}</h2>
            <p className="tabular-num mt-1 text-xs text-sage">
              {selected.refrigerantId} (AR4 GWP {refSpec.gwpAr4.toLocaleString()}) · {fullCharge} lb ·{' '}
              <strong className="text-ivory">{annualCo2e.toFixed(1)} tCO₂e/yr</strong>
            </p>
          </div>
          <span className="inline-flex shrink-0 items-center gap-2 font-mono text-[11px] uppercase tracking-[0.12em] text-ivory">
            <span className={`h-2 w-2 rounded-full ${statusDot}`} />
            {status.state.replace(/_/g, ' ')}
          </span>
        </div>

        {(status.isChronicLeaker ||
          status.pendingTruRuleNotice ||
          status.applicability === 'EXEMPT_SECTION_608_ODS') && (
          <div className="mt-4 space-y-2 text-xs">
            {status.isChronicLeaker && (
              <div className="flex items-center gap-2 border-l-2 border-rust pl-3 text-rust">
                <ShieldAlert className="h-4 w-4 shrink-0" />
                <span>
                  Chronic Leaker ({status.calendarYearLossPct.toFixed(1)}% CY) · EPA HAWK Report Due{' '}
                  <strong className="tabular-num">{status.chronicReportDueDate}</strong>
                </span>
              </div>
            )}
            {status.pendingTruRuleNotice && (
              <div className="flex items-center gap-2 border-l-2 border-sunlight pl-3 text-sunlight">
                <AlertTriangle className="h-4 w-4 shrink-0" />
                <span>Pending May 2026 EPA Proposed TRU Exemption (91 FR 30532)</span>
              </div>
            )}
            {status.applicability === 'EXEMPT_SECTION_608_ODS' && (
              <div className="border-l-2 border-stream pl-3 text-stream">
                Regulated under CAA Section 608 ODS (50-lb threshold), not 40 CFR Part 84.
              </div>
            )}
          </div>
        )}

        {/* Crisp Editorial Action Strip */}
        <div className="mt-5 flex flex-wrap items-center gap-2.5">
          <button
            type="button"
            onClick={() => onOpenDrawer('topoff')}
            className="inline-flex items-center gap-1.5 rounded-sm bg-moss px-4 py-2 text-xs font-semibold text-canopy transition-colors hover:bg-moss/85"
          >
            <Droplets className="h-3.5 w-3.5" strokeWidth={1.5} />
            Log Top-Off
          </button>
          <button
            type="button"
            onClick={() => onOpenDrawer('verification')}
            className="inline-flex items-center gap-1.5 rounded-sm border border-ivory/18 bg-understory-lift/70 px-4 py-2 text-xs font-medium text-ivory transition-colors hover:border-ivory/45"
          >
            <Wrench className="h-3.5 w-3.5 text-moss" strokeWidth={1.5} />
            Log Repair / Test
          </button>
          <button
            type="button"
            onClick={() => {
              setActiveView('simulator');
              onJumpToSimulator?.();
            }}
            className="inline-flex items-center gap-1.5 rounded-sm border border-ivory/18 bg-understory-lift/70 px-4 py-2 text-xs font-medium text-ivory transition-colors hover:border-ivory/45"
          >
            <SlidersHorizontal className="h-3.5 w-3.5 text-stream" strokeWidth={1.5} />
            Simulate Swap
          </button>
        </div>
      </div>

      {/* Scrubbable 30-Day Raindrop Timeline */}
      <RaindropTimeline appliance={selected} />

      {/* Chronological Service & Verification Log */}
      <div className="ledger-section">
        <div className="flex items-baseline justify-between">
          <h3 className="font-mono text-[10px] font-medium uppercase tracking-[0.14em] text-sage">
            Service &amp; Verification Chronology
          </h3>
          <span className="tabular-num text-[11px] text-sage">
            {unitEvents.length} events · {unitVerifications.length} tests
          </span>
        </div>

        {unitEvents.length === 0 && unitVerifications.length === 0 ? (
          <p className="mt-3 text-xs text-sage">No service events recorded for this circuit.</p>
        ) : (
          <div className="mt-3 divide-y divide-ivory/10">
            {unitVerifications.map((vt) => (
              <div
                key={vt.id}
                className="flex items-start justify-between gap-3 border-l-2 border-moss py-3 pl-3.5 text-xs transition-colors hover:bg-ivory/[0.04]"
              >
                <div>
                  <div className="flex items-center gap-1.5 font-medium text-ivory">
                    <CheckCircle2 className="h-3.5 w-3.5 text-moss" />
                    <span>
                      Verification · IVT {vt.initialPassed ? 'PASS' : 'FAIL'}
                      {vt.followUpPassed !== undefined
                        ? ` · FVT ${vt.followUpPassed ? 'PASS' : 'FAIL'}`
                        : ' · FVT Pending'}
                    </span>
                  </div>
                  {vt.notes && <p className="mt-0.5 text-[11px] text-sage">{vt.notes}</p>}
                </div>
                <span className="tabular-num shrink-0 text-[11px] text-sage">
                  {vt.repairDate}
                </span>
              </div>
            ))}

            {unitEvents.map((evt) => (
              <div
                key={evt.id}
                className="flex items-start justify-between gap-3 border-l-2 border-stream/60 py-3 pl-3.5 text-xs transition-colors hover:bg-ivory/[0.04]"
              >
                <div>
                  <div className="font-medium text-ivory">
                    {evt.type.replace(/_/g, ' ')}{' '}
                    <span className="tabular-num text-stream">+{evt.pounds} lb</span>
                  </div>
                  {evt.notes && <p className="mt-0.5 text-[11px] text-sage">{evt.notes}</p>}
                </div>
                <span className="tabular-num shrink-0 text-[11px] text-sage">{evt.date}</span>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
