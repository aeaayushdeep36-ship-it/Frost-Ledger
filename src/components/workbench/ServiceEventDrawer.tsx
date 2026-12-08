import { useEffect, useMemo, useState, type FormEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import {
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Droplets,
  Plus,
  ShieldAlert,
  ShieldCheck,
  Wrench,
  X,
} from 'lucide-react';
import type {
  Appliance,
  ApplianceCategory,
  FullChargeMethod,
  ServiceEvent,
  ServiceEventType,
} from '../../engine/types';
import { REFRIGERANTS, getRefrigerant } from '../../engine/refrigerants';
import { getPart84Applicability } from '../../engine/calculator';
import { evaluateComplianceStatus } from '../../engine/stateMachine';
import { useAuditStore } from '../../store/useAuditStore';

export type DrawerMode = 'topoff' | 'verification' | 'appliance' | null;

export interface ServiceEventDrawerProps {
  mode: DrawerMode;
  appliance: Appliance | null;
  onClose: () => void;
}

const SERVICE_EVENT_TYPES: ReadonlyArray<{ value: ServiceEventType; label: string }> = [
  { value: 'LEAK_ADDITION', label: 'Leak Addition (Top-Off)' },
  { value: 'SEASONAL_REMOVAL', label: 'Seasonal Removal' },
  { value: 'SEASONAL_ADDITION', label: 'Seasonal Addition' },
  { value: 'PURGE_DESTROYED', label: 'Purge Destroyed' },
  { value: 'INITIAL_CHARGE', label: 'Initial Charge (Commissioning)' },
  { value: 'RETROFIT_CHARGE', label: 'Retrofit Charge' },
];

const APPLIANCE_CATEGORIES: ReadonlyArray<{ value: ApplianceCategory; label: string }> = [
  { value: 'COMMERCIAL_REFRIGERATION', label: 'Commercial Refrigeration (20%)' },
  { value: 'IPR', label: 'Industrial Process Refrigeration (30%)' },
  { value: 'COMFORT_COOLING', label: 'Comfort Cooling (10%)' },
  { value: 'REFRIGERATED_TRANSPORT', label: 'Refrigerated Transport (10%)' },
  { value: 'OTHER', label: 'Other Covered Appliance (10%)' },
];

const FULL_CHARGE_METHODS: ReadonlyArray<{ value: FullChargeMethod; label: string }> = [
  { value: 'MANUFACTURER', label: 'Manufacturer Nameplate / Spec' },
  { value: 'CALCULATED', label: 'Engineering Calculation' },
  { value: 'MEASURED', label: 'Empirical Weighed Measurement' },
  { value: 'RANGE_MIDPOINT', label: 'Established Range (Midpoint)' },
];

const REFRIGERANT_LIST = Object.values(REFRIGERANTS);

type FollowUpState = 'pending' | 'passed' | 'failed';

const INPUT_CLASS =
  'w-full rounded-sm border border-ivory/18 bg-understory-lift/70 px-3 py-2 text-xs text-ivory placeholder:text-sage/60 focus:border-stream focus:outline-none';
const LABEL_CLASS = 'mb-1.5 block font-mono text-[10px] font-medium uppercase tracking-wider text-sage';

function makeId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID().slice(0, 8)}`;
  }
  return `${prefix}-${Date.now()}`;
}

export function ServiceEventDrawer({ mode, appliance, onClose }: ServiceEventDrawerProps) {
  const facility = useAuditStore((state) => state.facility);
  const serviceEvents = useAuditStore((state) => state.serviceEvents);
  const verificationTests = useAuditStore((state) => state.verificationTests);
  const statusesById = useAuditStore((state) => state.statusesById);
  const asOfDate = useAuditStore((state) => state.asOfDate);
  const addAppliance = useAuditStore((state) => state.addAppliance);
  const logServiceEvent = useAuditStore((state) => state.logServiceEvent);
  const logVerificationTest = useAuditStore((state) => state.logVerificationTest);
  const selectAppliance = useAuditStore((state) => state.selectAppliance);

  const [submitting, setSubmitting] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);

  const [eventType, setEventType] = useState<ServiceEventType>('LEAK_ADDITION');
  const [eventDate, setEventDate] = useState(asOfDate);
  const [poundsInput, setPoundsInput] = useState('');
  const [purgeEfficiencyInput, setPurgeEfficiencyInput] = useState('99.2');
  const [eventNotes, setEventNotes] = useState('');

  const [repairDate, setRepairDate] = useState(asOfDate);
  const [initialTestDate, setInitialTestDate] = useState(asOfDate);
  const [initialPassed, setInitialPassed] = useState(true);
  const [followUpState, setFollowUpState] = useState<FollowUpState>('pending');
  const [followUpTestDate, setFollowUpTestDate] = useState(asOfDate);
  const [verificationNotes, setVerificationNotes] = useState('');

  const [unitName, setUnitName] = useState('');
  const [category, setCategory] = useState<ApplianceCategory>('COMMERCIAL_REFRIGERATION');
  const [refrigerantId, setRefrigerantId] = useState<string>('R-404A');
  const [fullChargeInput, setFullChargeInput] = useState('45');
  const [fullChargeMethod, setFullChargeMethod] = useState<FullChargeMethod>('MANUFACTURER');
  const [hasAld, setHasAld] = useState(false);
  const [isResidentialOrLightCommAC, setIsResidentialOrLightCommAC] = useState(false);

  useEffect(() => {
    if (!mode) return;
    setSubmitting(false);
    setFormError(null);

    if (mode === 'topoff') {
      setEventType('LEAK_ADDITION');
      setEventDate(asOfDate);
      setPoundsInput('');
      setPurgeEfficiencyInput('99.2');
      setEventNotes('');
    } else if (mode === 'verification') {
      setRepairDate(asOfDate);
      setInitialTestDate(asOfDate);
      setInitialPassed(true);
      setFollowUpState('pending');
      setFollowUpTestDate(asOfDate);
      setVerificationNotes('');
    } else if (mode === 'appliance') {
      setUnitName('');
      setCategory('COMMERCIAL_REFRIGERATION');
      setRefrigerantId('R-404A');
      setFullChargeInput('45');
      setFullChargeMethod('MANUFACTURER');
      setHasAld(false);
      setIsResidentialOrLightCommAC(false);
    }
  }, [mode, appliance?.id, asOfDate]);

  useEffect(() => {
    if (!mode) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mode, onClose]);

  const parsedCharge = Number(fullChargeInput);
  const isChargeValid = Number.isFinite(parsedCharge) && parsedCharge > 0;
  const parsedPounds = Number(poundsInput);
  const isPoundsValid = Number.isFinite(parsedPounds) && parsedPounds > 0;
  const parsedPurgeEfficiency = Number(purgeEfficiencyInput);
  const isPurgeEfficiencyValid =
    eventType !== 'PURGE_DESTROYED' ||
    (Number.isFinite(parsedPurgeEfficiency) &&
      parsedPurgeEfficiency >= 0 &&
      parsedPurgeEfficiency <= 100);

  const topoffPreview = useMemo(() => {
    if (mode !== 'topoff' || !appliance) return null;

    const leakMethod = facility?.leakMethod ?? 'ANNUALIZING';
    const effectiveDate = eventDate && eventDate >= asOfDate ? eventDate : asOfDate;
    const currentStatus =
      statusesById[appliance.id] ??
      evaluateComplianceStatus(appliance, serviceEvents, verificationTests, leakMethod, asOfDate);

    if (!isPoundsValid || !eventDate) {
      return { currentStatus, projectedStatus: null };
    }

    const draftEvent: ServiceEvent = {
      id: '__draft_preview__',
      applianceId: appliance.id,
      type: eventType,
      date: eventDate,
      pounds: parsedPounds,
      ...(eventType === 'PURGE_DESTROYED' && isPurgeEfficiencyValid
        ? { purgeDestructionEfficiencyPct: parsedPurgeEfficiency }
        : {}),
      notes: eventNotes.trim() || undefined,
    };

    const projectedStatus = evaluateComplianceStatus(
      appliance,
      [...serviceEvents, draftEvent],
      verificationTests,
      leakMethod,
      effectiveDate,
    );

    return { currentStatus, projectedStatus };
  }, [
    mode,
    appliance,
    facility?.leakMethod,
    eventDate,
    asOfDate,
    statusesById,
    serviceEvents,
    verificationTests,
    isPoundsValid,
    eventType,
    parsedPounds,
    isPurgeEfficiencyValid,
    parsedPurgeEfficiency,
    eventNotes,
  ]);

  const applianceCoverage = useMemo(() => {
    const charge = Number(fullChargeInput);
    const draftApp: Appliance = {
      id: '__draft_app__',
      facilityId: facility?.id ?? 'fac-primary',
      name: unitName || 'Draft Unit',
      category,
      refrigerantId,
      fullChargeLbs: Number.isFinite(charge) ? charge : 0,
      fullChargeMethod,
      hasAld,
      isResidentialOrLightCommAC,
    };
    const applicability = getPart84Applicability(draftApp);
    const spec = getRefrigerant(refrigerantId);
    return {
      covered: applicability === 'COVERED',
      applicability,
      gwpAr4: spec.gwpAr4,
    };
  }, [
    facility?.id,
    unitName,
    category,
    refrigerantId,
    fullChargeInput,
    fullChargeMethod,
    hasAld,
    isResidentialOrLightCommAC,
  ]);

  const handleTopoffSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!appliance || !isPoundsValid || !isPurgeEfficiencyValid || !eventDate || submitting) {
      return;
    }
    setSubmitting(true);
    setFormError(null);
    try {
      await logServiceEvent({
        id: makeId('evt'),
        applianceId: appliance.id,
        type: eventType,
        date: eventDate,
        pounds: parsedPounds,
        ...(eventType === 'PURGE_DESTROYED'
          ? { purgeDestructionEfficiencyPct: parsedPurgeEfficiency }
          : {}),
        notes: eventNotes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to log service event.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleVerificationSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!appliance || !repairDate || !initialTestDate || submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      await logVerificationTest({
        id: makeId('vt'),
        applianceId: appliance.id,
        repairDate,
        initialTestDate,
        initialPassed,
        ...(followUpState !== 'pending'
          ? {
              followUpTestDate: followUpTestDate || asOfDate,
              followUpPassed: followUpState === 'passed',
            }
          : {}),
        notes: verificationNotes.trim() || undefined,
      });
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to log verification test.');
    } finally {
      setSubmitting(false);
    }
  };

  const handleApplianceSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!unitName.trim() || !isChargeValid || submitting) return;
    setSubmitting(true);
    setFormError(null);
    try {
      const id = makeId('unit');
      await addAppliance({
        id,
        facilityId: facility?.id ?? 'fac-primary',
        name: unitName.trim(),
        category,
        refrigerantId,
        fullChargeLbs: parsedCharge,
        fullChargeMethod,
        hasAld,
        isResidentialOrLightCommAC,
      });
      selectAppliance(id);
      onClose();
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Failed to register appliance.');
    } finally {
      setSubmitting(false);
    }
  };

  const headerMeta = useMemo(() => {
    if (mode === 'topoff') {
      return {
        title: 'Log Refrigerant Service Event',
        subtitle: appliance ? `${appliance.name} · 40 CFR 84.106(b)` : 'Select an appliance',
        icon: Droplets,
      };
    }
    if (mode === 'verification') {
      return {
        title: 'Log Repair & Verification Test',
        subtitle: appliance ? `${appliance.name} · 40 CFR 84.106(e)` : 'Select an appliance',
        icon: Wrench,
      };
    }
    return {
      title: 'Register New Appliance',
      subtitle: `${facility?.name ?? 'Facility'} · 40 CFR 84.106 Inventory`,
      icon: Plus,
    };
  }, [mode, appliance, facility?.name]);

  const HeaderIcon = headerMeta.icon;
  const projectedBreaches = Boolean(topoffPreview?.projectedStatus?.exceedsThreshold);

  return (
    <AnimatePresence>
      {mode !== null && (
        <div className="fixed inset-0 z-50 flex justify-end font-sans">
          <motion.div
            key="drawer-backdrop"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
            onClick={onClose}
            className="fixed inset-0 bg-canopy/50 backdrop-blur-sm"
            aria-hidden="true"
          />

          <motion.div
            key="drawer-panel"
            role="dialog"
            aria-modal="true"
            aria-label={headerMeta.title}
            initial={{ x: '100%' }}
            animate={{ x: 0 }}
            exit={{ x: '100%' }}
            transition={{ type: 'spring', stiffness: 260, damping: 30, mass: 0.9 }}
            className="understory-drawer relative z-10 flex h-full w-full max-w-md flex-col border-l border-ivory/14 text-ivory"
          >
            <div className="flex items-start justify-between gap-3 border-b border-ivory/10 px-6 py-5">
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-sm bg-moss text-ivory">
                  <HeaderIcon className="h-4 w-4" strokeWidth={1.5} />
                </div>
                <div>
                  <h2 className="font-display text-xl italic text-ivory">{headerMeta.title}</h2>
                  <p className="text-xs text-sage">{headerMeta.subtitle}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={onClose}
                aria-label="Close drawer"
                className="rounded-sm p-1.5 text-sage transition-colors hover:bg-ivory/10 hover:text-ivory"
              >
                <X className="h-4 w-4" strokeWidth={1.5} />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5">
              {formError && (
                <div className="mb-4 rounded-sm border border-rust/40 bg-rust/10 px-3 py-2 text-xs text-rust">
                  {formError}
                </div>
              )}

              {(mode === 'topoff' || mode === 'verification') && !appliance && (
                <div className="py-10 text-center text-xs text-sage">
                  <p className="font-display text-lg italic text-ivory">No Appliance Selected</p>
                  <p className="mt-1">
                    Register an appliance first before logging service or verification records.
                  </p>
                </div>
              )}

              {mode === 'topoff' && appliance && (
                <form onSubmit={(e) => void handleTopoffSubmit(e)} className="space-y-4">
                  <div>
                    <label htmlFor="evt-type" className={LABEL_CLASS}>
                      Event Type
                    </label>
                    <select
                      id="evt-type"
                      value={eventType}
                      onChange={(e) => setEventType(e.target.value as ServiceEventType)}
                      className={INPUT_CLASS}
                    >
                      {SERVICE_EVENT_TYPES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="evt-date" className={LABEL_CLASS}>
                        Service Date
                      </label>
                      <input
                        id="evt-date"
                        type="date"
                        required
                        value={eventDate}
                        onChange={(e) => setEventDate(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                    <div>
                      <label htmlFor="evt-lbs" className={LABEL_CLASS}>
                        Refrigerant (lbs)
                      </label>
                      <input
                        id="evt-lbs"
                        type="number"
                        step="0.1"
                        min="0.1"
                        required
                        placeholder="e.g. 12.5"
                        value={poundsInput}
                        onChange={(e) => setPoundsInput(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                  </div>

                  {eventType === 'PURGE_DESTROYED' && (
                    <div>
                      <label htmlFor="evt-purge" className={LABEL_CLASS}>
                        Destruction Efficiency (%) · ≥98% Exempt
                      </label>
                      <input
                        id="evt-purge"
                        type="number"
                        step="0.1"
                        min="0"
                        max="100"
                        value={purgeEfficiencyInput}
                        onChange={(e) => setPurgeEfficiencyInput(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                  )}

                  {topoffPreview && (
                    <div
                      className={`rounded-sm border p-3.5 ${
                        projectedBreaches
                          ? 'border-rust/40 bg-rust/10'
                          : 'border-ivory/14 bg-ivory/[0.06]'
                      }`}
                    >
                      <div className="flex items-center justify-between font-mono text-[10px] uppercase tracking-wider">
                        <span className="text-sage">Live Pre-Save 40 CFR 84.106 Preview</span>
                        {topoffPreview.projectedStatus && (
                          <span className={projectedBreaches ? 'font-semibold text-rust' : 'font-semibold text-moss'}>
                            {projectedBreaches ? 'BREACH TRIGGERED' : 'WITHIN LIMIT'}
                          </span>
                        )}
                      </div>

                      <div className="tabular-num mt-2 flex items-center gap-2 text-sm text-ivory">
                        <span>
                          {topoffPreview.currentStatus.leakRatePct != null
                            ? `${topoffPreview.currentStatus.leakRatePct.toFixed(2)}%`
                            : '0.00%'}
                        </span>
                        <ArrowRight className="h-3.5 w-3.5 text-sage" />
                        <span className={projectedBreaches ? 'font-semibold text-rust' : 'font-semibold text-moss'}>
                          {topoffPreview.projectedStatus?.leakRatePct != null
                            ? `${topoffPreview.projectedStatus.leakRatePct.toFixed(2)}%`
                            : 'Enter lbs'}
                        </span>
                        <span className="text-xs text-sage">
                          (limit {topoffPreview.currentStatus.thresholdPct}%)
                        </span>
                      </div>

                      {projectedBreaches && topoffPreview.projectedStatus?.repairDeadlineDate && (
                        <div className="mt-2 flex items-center gap-1.5 text-[11px] text-rust">
                          <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                          <span>
                            Starts {topoffPreview.projectedStatus.repairWindowDays}-day repair clock · due{' '}
                            <strong className="tabular-num">
                              {topoffPreview.projectedStatus.repairDeadlineDate}
                            </strong>
                          </span>
                        </div>
                      )}
                    </div>
                  )}

                  <div>
                    <label htmlFor="evt-notes" className={LABEL_CLASS}>
                      Technician Notes
                    </label>
                    <textarea
                      id="evt-notes"
                      rows={3}
                      placeholder="EPA 608 cert #, leak location, cylinder tare..."
                      value={eventNotes}
                      onChange={(e) => setEventNotes(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !isPoundsValid || !isPurgeEfficiencyValid}
                    className="w-full rounded-sm bg-moss px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-canopy transition-colors hover:bg-moss/85 disabled:cursor-not-allowed disabled:opacity-45"
                  >
                    {submitting ? 'Saving to FrostLedgerDB...' : 'Record Service Event'}
                  </button>
                </form>
              )}

              {mode === 'verification' && appliance && (
                <form onSubmit={(e) => void handleVerificationSubmit(e)} className="space-y-4">
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="vt-repair" className={LABEL_CLASS}>
                        Repair Date
                      </label>
                      <input
                        id="vt-repair"
                        type="date"
                        required
                        value={repairDate}
                        onChange={(e) => setRepairDate(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                    <div>
                      <label htmlFor="vt-initial" className={LABEL_CLASS}>
                        Initial Test Date
                      </label>
                      <input
                        id="vt-initial"
                        type="date"
                        required
                        value={initialTestDate}
                        onChange={(e) => setInitialTestDate(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                  </div>

                  <div>
                    <span className={LABEL_CLASS}>Initial Verification Result (§84.106(e)(1))</span>
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => setInitialPassed(true)}
                        className={`flex items-center justify-center gap-1.5 rounded-sm border py-2 text-xs font-medium ${
                          initialPassed
                            ? 'border-moss bg-moss/15 text-ivory'
                            : 'border-ivory/14 bg-understory-lift/70 text-sage'
                        }`}
                      >
                        <CheckCircle2 className="h-3.5 w-3.5 text-moss" />
                        Passed
                      </button>
                      <button
                        type="button"
                        onClick={() => setInitialPassed(false)}
                        className={`flex items-center justify-center gap-1.5 rounded-sm border py-2 text-xs font-medium ${
                          !initialPassed
                            ? 'border-rust bg-rust/15 text-ivory'
                            : 'border-ivory/14 bg-understory-lift/70 text-sage'
                        }`}
                      >
                        <AlertTriangle className="h-3.5 w-3.5 text-rust" />
                        Failed
                      </button>
                    </div>
                  </div>

                  <div>
                    <span className={LABEL_CLASS}>Follow-Up Verification (§84.106(e)(2))</span>
                    <div className="grid grid-cols-3 gap-2">
                      {(['pending', 'passed', 'failed'] as const).map((st) => (
                        <button
                          key={st}
                          type="button"
                          onClick={() => setFollowUpState(st)}
                          className={`rounded-sm border py-1.5 text-xs capitalize ${
                            followUpState === st
                              ? 'border-stream bg-stream/15 font-medium text-ivory'
                              : 'border-ivory/14 bg-understory-lift/70 text-sage'
                          }`}
                        >
                          {st}
                        </button>
                      ))}
                    </div>
                  </div>

                  {followUpState !== 'pending' && (
                    <div>
                      <label htmlFor="vt-fvt-date" className={LABEL_CLASS}>
                        Follow-Up Test Date
                      </label>
                      <input
                        id="vt-fvt-date"
                        type="date"
                        required
                        value={followUpTestDate}
                        onChange={(e) => setFollowUpTestDate(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                  )}

                  <div>
                    <label htmlFor="vt-notes" className={LABEL_CLASS}>
                      Verification Method &amp; Notes
                    </label>
                    <textarea
                      id="vt-notes"
                      rows={3}
                      placeholder="Electronic detector + soap bubbles on suction flange..."
                      value={verificationNotes}
                      onChange={(e) => setVerificationNotes(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <button
                    type="submit"
                    disabled={submitting}
                    className="w-full rounded-sm bg-moss px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-canopy transition-colors hover:bg-moss/85 disabled:opacity-45"
                  >
                    {submitting ? 'Saving Verification...' : 'Record Verification Test'}
                  </button>
                </form>
              )}

              {mode === 'appliance' && (
                <form onSubmit={(e) => void handleApplianceSubmit(e)} className="space-y-4">
                  <div>
                    <label htmlFor="app-name" className={LABEL_CLASS}>
                      Appliance Name / Circuit ID
                    </label>
                    <input
                      id="app-name"
                      type="text"
                      required
                      placeholder="e.g. RACK-03 — Frozen Foods Circuit B"
                      value={unitName}
                      onChange={(e) => setUnitName(e.target.value)}
                      className={INPUT_CLASS}
                    />
                  </div>

                  <div>
                    <label htmlFor="app-cat" className={LABEL_CLASS}>
                      Category
                    </label>
                    <select
                      id="app-cat"
                      value={category}
                      onChange={(e) => setCategory(e.target.value as ApplianceCategory)}
                      className={INPUT_CLASS}
                    >
                      {APPLIANCE_CATEGORIES.map((opt) => (
                        <option key={opt.value} value={opt.value}>
                          {opt.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="app-ref" className={LABEL_CLASS}>
                        Refrigerant (AR4 GWP)
                      </label>
                      <select
                        id="app-ref"
                        value={refrigerantId}
                        onChange={(e) => setRefrigerantId(e.target.value)}
                        className={INPUT_CLASS}
                      >
                        {REFRIGERANT_LIST.map((ref) => (
                          <option key={ref.id} value={ref.id}>
                            {ref.id} (GWP {ref.gwpAr4})
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="app-charge" className={LABEL_CLASS}>
                        Full Charge (lbs)
                      </label>
                      <input
                        id="app-charge"
                        type="number"
                        step="0.5"
                        min="0.5"
                        required
                        value={fullChargeInput}
                        onChange={(e) => setFullChargeInput(e.target.value)}
                        className={`${INPUT_CLASS} tabular-num`}
                      />
                    </div>
                  </div>

                  <div>
                    <label htmlFor="app-method" className={LABEL_CLASS}>
                      Full Charge Determination (§84.106(l)(1))
                    </label>
                    <select
                      id="app-method"
                      value={fullChargeMethod}
                      onChange={(e) => setFullChargeMethod(e.target.value as FullChargeMethod)}
                      className={INPUT_CLASS}
                    >
                      {FULL_CHARGE_METHODS.map((m) => (
                        <option key={m.value} value={m.value}>
                          {m.label}
                        </option>
                      ))}
                    </select>
                  </div>

                  <div className="space-y-2 pt-1 text-xs text-sage">
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={hasAld}
                        onChange={(e) => setHasAld(e.target.checked)}
                        className="accent-moss"
                      />
                      <span>Qualified Automatic Leak Detection (ALD) installed</span>
                    </label>
                    <label className="flex items-center gap-2">
                      <input
                        type="checkbox"
                        checked={isResidentialOrLightCommAC}
                        onChange={(e) => setIsResidentialOrLightCommAC(e.target.checked)}
                        className="accent-stream"
                      />
                      <span>Residential / light-commercial comfort AC (federally exempt)</span>
                    </label>
                  </div>

                  <div
                    className={`flex items-center gap-2.5 rounded-sm border px-3 py-2.5 text-xs ${
                      applianceCoverage.covered
                        ? 'border-sunlight/40 bg-sunlight/10 text-sunlight'
                        : 'border-moss/35 bg-moss/10 text-moss'
                    }`}
                  >
                    {applianceCoverage.covered ? (
                      <ShieldAlert className="h-4 w-4 shrink-0" />
                    ) : (
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                    )}
                    <span>
                      <strong>
                        {applianceCoverage.covered ? '40 CFR 84.106 COVERED' : 'EXEMPT'}
                      </strong>{' '}
                      · {applianceCoverage.applicability} (GWP {applianceCoverage.gwpAr4})
                    </span>
                  </div>

                  <button
                    type="submit"
                    disabled={submitting || !unitName.trim() || !isChargeValid}
                    className="w-full rounded-sm bg-moss px-4 py-2.5 text-xs font-semibold uppercase tracking-wider text-canopy transition-colors hover:bg-moss/85 disabled:opacity-45"
                  >
                    {submitting ? 'Registering Unit...' : 'Register Appliance'}
                  </button>
                </form>
              )}
            </div>
          </motion.div>
        </div>
      )}
    </AnimatePresence>
  );
}
