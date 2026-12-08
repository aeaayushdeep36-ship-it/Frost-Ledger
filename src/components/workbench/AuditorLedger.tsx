import { useMemo, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FileText,
  Info,
  Plus,
  Scale,
  Upload,
} from 'lucide-react';
import { resolveFullChargeLbs } from '../../engine/calculator';
import type { LeakMethod } from '../../engine/types';
import {
  buildFleetCsv,
  buildServiceLogCsv,
  parseWorkspaceJson,
  serializeWorkspaceJson,
  triggerBrowserDownload,
} from '../../export/csvJson';
import { useAuditStore } from '../../store/useAuditStore';
import type { DrawerMode } from './ServiceEventDrawer';

type FilterMode = 'all' | 'breached' | 'chronic' | 'fvt' | 'compliant';

const FILTERS: ReadonlyArray<{ id: FilterMode; label: string }> = [
  { id: 'all', label: 'All' },
  { id: 'breached', label: 'Breached' },
  { id: 'chronic', label: 'Chronic ≥125%' },
  { id: 'fvt', label: 'FVT Due' },
  { id: 'compliant', label: 'Compliant' },
];

export function AuditorLedger({
  onOpenDrawer,
  onSelectUnit,
}: {
  onOpenDrawer: (mode: DrawerMode) => void;
  onSelectUnit?: () => void;
}) {
  const facility = useAuditStore((s) => s.facility);
  const appliances = useAuditStore((s) => s.appliances);
  const serviceEvents = useAuditStore((s) => s.serviceEvents);
  const verificationTests = useAuditStore((s) => s.verificationTests);
  const statusesById = useAuditStore((s) => s.statusesById);
  const fleetRollup = useAuditStore((s) => s.fleetRollup);
  const asOfDate = useAuditStore((s) => s.asOfDate);
  const selectAppliance = useAuditStore((s) => s.selectAppliance);
  const setActiveView = useAuditStore((s) => s.setActiveView);
  const setFacilityLeakMethod = useAuditStore((s) => s.setFacilityLeakMethod);
  const restoreWorkspace = useAuditStore((s) => s.restoreWorkspace);

  const [filter, setFilter] = useState<FilterMode>('all');
  const [switchReason, setSwitchReason] = useState('');
  const [switchFeedback, setSwitchFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [exportFeedback, setExportFeedback] = useState<{ ok: boolean; msg: string } | null>(null);
  const [busyPdf, setBusyPdf] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const filteredAppliances = useMemo(() => {
    return appliances.filter((app) => {
      const st = statusesById[app.id];
      if (!st) return filter === 'all';
      if (filter === 'breached') {
        return st.state === 'BREACH_OPEN' || st.state === 'RETROFIT_RETIRE_PLAN';
      }
      if (filter === 'chronic') return st.isChronicLeaker;
      if (filter === 'fvt') return st.state === 'INITIAL_VERIFIED';
      if (filter === 'compliant') {
        return (
          !st.isCoveredByPart84 ||
          st.state === 'COMPLIANT' ||
          st.state === 'POST_REPAIR_INSPECTION'
        );
      }
      return true;
    });
  }, [appliances, statusesById, filter]);

  const currentMethod: LeakMethod = facility?.leakMethod ?? 'ANNUALIZING';
  const nextMethod: LeakMethod =
    currentMethod === 'ANNUALIZING' ? 'ROLLING_AVERAGE' : 'ANNUALIZING';

  const handleMethodSwitch = async (e: FormEvent) => {
    e.preventDefault();
    const res = await setFacilityLeakMethod(nextMethod, switchReason);
    if (res.ok) {
      setSwitchFeedback({
        ok: true,
        msg: `Facility switched to ${nextMethod} and recorded in 3-year audit log.`,
      });
      setSwitchReason('');
    } else {
      setSwitchFeedback({
        ok: false,
        msg: res.error ?? 'Method switch blocked under 40 CFR 84.106(b)(3).',
      });
    }
  };

  const handleExportPdf = async () => {
    setBusyPdf(true);
    setExportFeedback(null);
    try {
      const { downloadComplianceBinderPdf } = await import('../../export/compliancePdf');
      downloadComplianceBinderPdf({
        facility,
        appliances,
        serviceEvents,
        verificationTests,
        statusesById,
        fleetRollup,
        asOfDate,
      });
      setExportFeedback({
        ok: true,
        msg: `Downloaded 40 CFR 84.106(l) PDF Compliance Binder (${asOfDate}).`,
      });
    } catch (err) {
      setExportFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'PDF generation failed.',
      });
    } finally {
      setBusyPdf(false);
    }
  };

  const handleExportCsv = () => {
    const fleetCsv = buildFleetCsv(facility, appliances, statusesById, asOfDate);
    triggerBrowserDownload(
      new Blob([fleetCsv], { type: 'text/csv;charset=utf-8' }),
      `frostledger-fleet-${asOfDate}.csv`,
    );
    setExportFeedback({
      ok: true,
      msg: `Downloaded Fleet CSV (${appliances.length} appliances).`,
    });
  };

  const handleExportServiceLogCsv = () => {
    const logCsv = buildServiceLogCsv(appliances, serviceEvents);
    triggerBrowserDownload(
      new Blob([logCsv], { type: 'text/csv;charset=utf-8' }),
      `frostledger-service-log-${asOfDate}.csv`,
    );
    setExportFeedback({
      ok: true,
      msg: `Downloaded Service Log CSV (${serviceEvents.length} events).`,
    });
  };

  const handleBackupJson = () => {
    if (!facility) {
      setExportFeedback({ ok: false, msg: 'No active facility to back up.' });
      return;
    }
    const json = serializeWorkspaceJson(facility, appliances, serviceEvents, verificationTests);
    triggerBrowserDownload(
      new Blob([json], { type: 'application/json;charset=utf-8' }),
      `frostledger-backup-${asOfDate}.json`,
    );
    setExportFeedback({
      ok: true,
      msg: 'Downloaded local JSON workspace backup (schema v1).',
    });
  };

  const handleRestoreFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    try {
      const text = await file.text();
      const parsed = parseWorkspaceJson(text);
      if (!parsed.ok) {
        setExportFeedback({ ok: false, msg: parsed.error });
        return;
      }
      await restoreWorkspace(parsed.data);
      setExportFeedback({
        ok: true,
        msg: `Restored "${parsed.data.facility.name}" (${parsed.data.appliances.length} units, ${parsed.data.serviceEvents.length} events).`,
      });
    } catch (err) {
      setExportFeedback({
        ok: false,
        msg: err instanceof Error ? err.message : 'Failed to restore JSON backup.',
      });
    }
  };

  return (
    <div>
      {/* Header & Filter Bar */}
      <div className="ledger-section">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-moss">
              40 CFR 84.106(l) · 3-Year Recordkeeping
            </p>
            <h2 className="mt-1 font-display text-2xl italic text-ivory md:text-3xl">
              Facility Auditor Ledger
            </h2>
          </div>

          <button
            type="button"
            onClick={() => onOpenDrawer('appliance')}
            className="inline-flex items-center gap-1.5 rounded-sm border border-ivory/18 bg-understory-lift/70 px-3.5 py-1.5 text-xs font-medium text-ivory transition-colors hover:border-ivory/45"
          >
            <Plus className="h-3.5 w-3.5 text-moss" />
            Add Unit
          </button>
        </div>

        <div className="mt-4 flex flex-wrap gap-5 border-b border-ivory/10 pb-2.5">
          {FILTERS.map((f) => (
            <button
              key={f.id}
              type="button"
              onClick={() => setFilter(f.id)}
              className={`text-xs transition-colors ${
                filter === f.id
                  ? 'font-semibold text-ivory underline decoration-moss decoration-2 underline-offset-[12px]'
                  : 'text-sage hover:text-ivory'
              }`}
            >
              {f.label}
            </button>
          ))}
        </div>

        {/* Hairline Fleet Table */}
        <div className="mt-3 overflow-x-auto">
          <table className="w-full border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-ivory/14 font-mono text-[10px] uppercase tracking-wider text-sage">
                <th className="py-2.5 pr-3 font-normal">Unit</th>
                <th className="px-3 py-2.5 font-normal">Gas / Charge</th>
                <th className="px-3 py-2.5 text-right font-normal">Rate</th>
                <th className="py-2.5 pl-3 font-normal">State / Clock</th>
              </tr>
            </thead>
            <tbody className="tabular-num divide-y divide-ivory/10">
              {filteredAppliances.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center font-sans text-sm text-sage">
                    No appliances match this filter.
                  </td>
                </tr>
              ) : (
                filteredAppliances.map((app) => {
                  const st = statusesById[app.id];
                  const isBreach =
                    st?.state === 'BREACH_OPEN' || st?.state === 'RETROFIT_RETIRE_PLAN';
                  const accent = isBreach
                    ? 'border-l-2 border-rust'
                    : st?.state === 'INITIAL_VERIFIED'
                      ? 'border-l-2 border-sunlight'
                      : 'border-l-2 border-transparent';
                  const deadline =
                    st?.followUpVerificationDueDate ??
                    st?.repairDeadlineDate ??
                    st?.chronicReportDueDate ??
                    '—';
                  return (
                    <tr
                      key={app.id}
                      tabIndex={0}
                      onClick={() => {
                        selectAppliance(app.id);
                        setActiveView('inspector');
                        onSelectUnit?.();
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          selectAppliance(app.id);
                          setActiveView('inspector');
                          onSelectUnit?.();
                        }
                      }}
                      className={`cursor-pointer transition-colors hover:bg-ivory/[0.06] focus:bg-ivory/[0.06] focus:outline-none ${accent}`}
                    >
                      <td className="py-3 pl-3 pr-3">
                        <div className="font-medium text-ivory">{app.id.toUpperCase()}</div>
                        <div className="font-sans text-[11px] text-sage">{app.name}</div>
                      </td>
                      <td className="px-3 py-3 text-sage">
                        {app.refrigerantId} · {resolveFullChargeLbs(app)} lb
                      </td>
                      <td
                        className={`px-3 py-3 text-right font-medium ${
                          st?.exceedsThreshold ? 'text-rust' : 'text-ivory'
                        }`}
                      >
                        {st?.leakRatePct != null ? `${st.leakRatePct.toFixed(1)}%` : '0.0%'}
                      </td>
                      <td className="py-3 pl-3">
                        <div className="font-medium text-ivory">
                          {st?.state.replace(/_/g, ' ') ?? '—'}
                        </div>
                        <div className="text-[11px] text-sage">{deadline}</div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Compliance Exports & Local-First Backup */}
      <div className="ledger-section grid gap-6 md:grid-cols-2">
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ivory">
              <FileText className="h-3.5 w-3.5 text-moss" strokeWidth={1.75} />
              <span>Compliance Binder &amp; Local Backup</span>
            </div>
            <span className="font-mono text-[10px] text-sage">100% Client-Side</span>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={busyPdf}
              onClick={() => void handleExportPdf()}
              className="inline-flex items-center justify-center gap-1.5 rounded-sm bg-moss px-3 py-2.5 text-xs font-semibold text-canopy transition-colors hover:bg-moss/85 disabled:opacity-50"
            >
              <FileText className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>{busyPdf ? 'Building PDF…' : 'EPA PDF Binder'}</span>
            </button>

            <button
              type="button"
              onClick={handleExportCsv}
              className="inline-flex items-center justify-center gap-1.5 rounded-sm border border-ivory/18 bg-understory-lift/70 px-3 py-2.5 text-xs font-medium text-ivory transition-colors hover:border-ivory/45"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-moss" strokeWidth={1.5} />
              <span>Fleet CSV</span>
            </button>

            <button
              type="button"
              onClick={handleExportServiceLogCsv}
              className="inline-flex items-center justify-center gap-1.5 rounded-sm border border-ivory/14 bg-understory-lift/70 px-3 py-2 text-xs text-sage transition-colors hover:border-ivory/45 hover:text-ivory"
            >
              <Download className="h-3.5 w-3.5" strokeWidth={1.5} />
              <span>Service Log CSV</span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={handleBackupJson}
                className="inline-flex items-center justify-center gap-1 rounded-sm border border-ivory/14 bg-understory-lift/70 px-2 py-2 text-xs text-sage transition-colors hover:border-ivory/45 hover:text-ivory"
              >
                <Download className="h-3 w-3" strokeWidth={1.5} />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="inline-flex items-center justify-center gap-1 rounded-sm border border-ivory/14 bg-understory-lift/70 px-2 py-2 text-xs text-sage transition-colors hover:border-moss hover:text-ivory"
              >
                <Upload className="h-3 w-3" strokeWidth={1.5} />
                <span>Restore</span>
              </button>
              <input
                ref={fileInputRef}
                type="file"
                accept="application/json,.json"
                onChange={(e) => void handleRestoreFileChange(e)}
                className="hidden"
                aria-label="Restore FrostLedger JSON Backup"
              />
            </div>
          </div>

          {exportFeedback && (
            <div
              className={`flex items-start gap-2 border-l-2 py-1 pl-3 text-xs ${
                exportFeedback.ok ? 'border-moss text-moss' : 'border-rust text-rust'
              }`}
            >
              {exportFeedback.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{exportFeedback.msg}</span>
            </div>
          )}
        </div>

        {/* Facility Leak-Method Lock (40 CFR 84.106(b)(3)) */}
        <form onSubmit={(e) => void handleMethodSwitch(e)} className="space-y-3">
          <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-ivory">
            <Scale className="h-3.5 w-3.5 text-stream" strokeWidth={1.75} />
            <span>Facility Method Lock · {currentMethod}</span>
          </div>
          <p className="text-xs leading-relaxed text-sage">
            Under 40 CFR 84.106(b)(3), switching to <strong className="text-ivory">{nextMethod}</strong>{' '}
            is prohibited while any covered unit exceeds its leak threshold under either method.
          </p>
          <div className="flex gap-2">
            <input
              type="text"
              placeholder="Documented reason (e.g. facility acquisition)..."
              value={switchReason}
              onChange={(e) => setSwitchReason(e.target.value)}
              className="flex-1 rounded-sm border border-ivory/18 bg-understory-lift/70 px-3 py-2 text-xs text-ivory placeholder:text-sage/60 focus:border-stream focus:outline-none"
            />
            <button
              type="submit"
              className="shrink-0 rounded-sm border border-ivory/22 bg-understory-lift/70 px-4 py-2 text-xs font-medium text-ivory transition-colors hover:bg-moss/85 hover:text-ivory"
            >
              Switch
            </button>
          </div>

          {switchFeedback && (
            <div
              className={`flex items-start gap-2 border-l-2 py-1 pl-3 text-xs ${
                switchFeedback.ok ? 'border-moss text-moss' : 'border-rust text-rust'
              }`}
            >
              {switchFeedback.ok ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              ) : (
                <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              )}
              <span>{switchFeedback.msg}</span>
            </div>
          )}
        </form>
      </div>

      {/* Honest Limitations & Regulatory Scope */}
      <footer className="ledger-section text-xs leading-relaxed text-sage">
        <div className="flex items-center gap-1.5 font-medium text-ivory">
          <Info className="h-3.5 w-3.5 text-stream" strokeWidth={1.5} />
          <span>Honest Limitations &amp; Regulatory Scope</span>
        </div>
        <ul className="mt-2 grid gap-1.5 md:grid-cols-3 md:gap-6">
          <li>
            Informational compliance &amp; emissions auditor; not legal counsel or an official EPA
            HAWK submission portal.
          </li>
          <li>
            Tracks logged service events only; physical leak detection requires certified EPA
            Section 608 technicians or ALD hardware.
          </li>
          <li>
            Demo fleet (&ldquo;Cascadia Campus &amp; Market Commons&rdquo;) is representative
            synthetic data; road/intermodal TRUs carry a pending May 2026 EPA proposed exemption (91
            FR 30532).
          </li>
        </ul>
      </footer>
    </div>
  );
}
