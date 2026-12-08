import { useEffect, useMemo, useRef, useState } from 'react';
import Lenis from 'lenis';
import gsap from 'gsap';
import { ScrollTrigger } from 'gsap/ScrollTrigger';
import {
  ArrowDown,
  FilePlus2,
  Microscope,
  Plus,
  RotateCcw,
  ScrollText,
  SlidersHorizontal,
  Trees,
} from 'lucide-react';
import { AnimatedNumber } from './components/AnimatedNumber';
import { MaskedPreloader } from './components/MaskedPreloader';
import { AuditorLedger } from './components/workbench/AuditorLedger';
import { CarbonRiverSim } from './components/workbench/CarbonRiverSim';
import { ComplianceInspector } from './components/workbench/ComplianceInspector';
import {
  ServiceEventDrawer,
  type DrawerMode,
} from './components/workbench/ServiceEventDrawer';
import { resolveFullChargeLbs } from './engine/calculator';
import { getRefrigerant } from './engine/refrigerants';
import type { ComplianceStatus } from './engine/types';
import { RainforestHeroCanvas } from './scene/RainforestHeroCanvas';
import { useAuditStore, type ActiveView } from './store/useAuditStore';

if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
  gsap.registerPlugin(ScrollTrigger);
}

const STUDIO_TABS: ReadonlyArray<{
  id: ActiveView;
  label: string;
  icon: typeof Trees;
}> = [
  { id: 'canopy', label: 'Canopy', icon: Trees },
  { id: 'inspector', label: 'Inspector', icon: Microscope },
  { id: 'simulator', label: 'Simulator', icon: SlidersHorizontal },
  { id: 'ledger', label: 'Ledger', icon: ScrollText },
];

function stripUnitPrefix(id: string, name: string): string {
  const prefix = `${id.toUpperCase()} — `;
  if (name.toUpperCase().startsWith(prefix)) {
    return name.slice(prefix.length);
  }
  return name;
}

function getTone(status: ComplianceStatus | undefined) {
  if (!status || !status.isCoveredByPart84) {
    return {
      dot: 'bg-stream',
      accent: 'border-stream',
      label: status ? status.applicability.replace('EXEMPT_', 'Exempt · ') : 'Exempt',
    };
  }
  if (status.isChronicLeaker) {
    return { dot: 'bg-rust', accent: 'border-rust', label: 'Chronic ≥125%' };
  }
  if (status.state === 'BREACH_OPEN' || status.state === 'RETROFIT_RETIRE_PLAN') {
    return {
      dot: 'bg-rust',
      accent: 'border-rust',
      label: status.state === 'RETROFIT_RETIRE_PLAN' ? 'Retrofit Plan' : '30-Day Breach',
    };
  }
  if (status.state === 'INITIAL_VERIFIED') {
    return { dot: 'bg-sunlight', accent: 'border-sunlight', label: 'FVT Pending' };
  }
  return { dot: 'bg-moss', accent: 'border-moss', label: 'Compliant' };
}

export default function App() {
  const hydrate = useAuditStore((s) => s.hydrate);
  const hydrated = useAuditStore((s) => s.hydrated);
  const loading = useAuditStore((s) => s.loading);
  const error = useAuditStore((s) => s.error);
  const facility = useAuditStore((s) => s.facility);
  const appliances = useAuditStore((s) => s.appliances);
  const statusesById = useAuditStore((s) => s.statusesById);
  const fleetRollup = useAuditStore((s) => s.fleetRollup);
  const asOfDate = useAuditStore((s) => s.asOfDate);
  const selectedApplianceId = useAuditStore((s) => s.selectedApplianceId);
  const activeView = useAuditStore((s) => s.activeView);
  const selectAppliance = useAuditStore((s) => s.selectAppliance);
  const setActiveView = useAuditStore((s) => s.setActiveView);
  const resetDemoFleet = useAuditStore((s) => s.resetDemoFleet);
  const startBlank = useAuditStore((s) => s.startBlank);

  const [drawerMode, setDrawerMode] = useState<DrawerMode>(null);

  const heroRef = useRef<HTMLElement>(null);
  const studioRef = useRef<HTMLElement>(null);
  const scrollProgressRef = useRef<number>(0);
  const lenisRef = useRef<Lenis | null>(null);

  useEffect(() => {
    void hydrate();
  }, [hydrate]);

  // Lenis Inertia Smooth Scroll synced cleanly to GSAP ScrollTrigger & Hero Z-axis parting
  useEffect(() => {
    if (typeof window === 'undefined') return;
    const reduced = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (reduced) return;

    const lenis = new Lenis({
      lerp: 0.085,
      smoothWheel: true,
    });
    lenisRef.current = lenis;

    lenis.on('scroll', () => {
      ScrollTrigger.update();
      const heroHeight = heroRef.current?.offsetHeight ?? window.innerHeight;
      scrollProgressRef.current = Math.max(0, Math.min(1, window.scrollY / Math.max(heroHeight, 1)));
    });

    const raf = (time: number) => {
      lenis.raf(time * 1000);
    };
    gsap.ticker.add(raf);
    gsap.ticker.lagSmoothing(0);

    return () => {
      gsap.ticker.remove(raf);
      lenis.destroy();
      lenisRef.current = null;
    };
  }, []);

  const scrollToTop = () => {
    if (lenisRef.current) {
      lenisRef.current.scrollTo(0, { duration: 1.1 });
    } else {
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
  };

  const scrollToStudio = (view?: ActiveView) => {
    if (view) setActiveView(view);
    if (lenisRef.current && studioRef.current) {
      lenisRef.current.scrollTo(studioRef.current, { offset: -16, duration: 1.1 });
    } else {
      studioRef.current?.scrollIntoView({ behavior: 'smooth' });
    }
  };

  const selectedAppliance = useMemo(
    () => appliances.find((a) => a.id === selectedApplianceId) ?? appliances[0] ?? null,
    [appliances, selectedApplianceId],
  );

  const facilityName = facility?.name ?? 'Unnamed Facility';
  const activeMethod = facility?.leakMethod ?? 'ANNUALIZING';

  return (
    <div className="min-h-screen bg-canopy font-sans text-ivory antialiased">
      <MaskedPreloader ready={hydrated} error={error} onRetry={() => void hydrate()} />

      {/* =====================================================================
          ACT 1 — NATURAL SUNLIT RAINFOREST CANOPY HERO (Interactive WebGL)
         ===================================================================== */}
      <section
        ref={heroRef}
        aria-label="FrostLedger Rainforest Canopy Hero"
        className="relative flex min-h-screen w-full flex-col justify-between overflow-hidden bg-canopy"
      >
        <RainforestHeroCanvas scrollProgressRef={scrollProgressRef} />

        {/* Top Bar */}
        <header className="relative z-20 flex flex-wrap items-start justify-between gap-6 px-6 pt-7 md:px-14 md:pt-9">
          <div className="select-none">
            <h1 className="m-0 flex items-center gap-3 md:gap-4">
              <img
                src="/assets/brand/frostledger-logo.png"
                alt=""
                aria-hidden="true"
                className="h-11 w-auto shrink-0 drop-shadow-[0_4px_18px_rgba(4,12,8,0.6)] md:h-14"
              />
              <img
                src="/assets/brand/frostledger-wordmark.png"
                alt="FrostLedger"
                className="h-9 w-auto object-contain drop-shadow-[0_2px_22px_rgba(4,12,8,0.55)] md:h-12"
              />
            </h1>
            <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.22em] text-ivory/85">
              EPA AIM Act · 40 CFR 84.106
            </p>
          </div>

          <nav
            aria-label="Primary Navigation"
            className="flex flex-wrap items-center gap-6 pt-2 text-xs font-medium text-ivory/90"
          >
            <button
              type="button"
              onClick={() => scrollToStudio('canopy')}
              className="transition-colors hover:text-ivory"
            >
              Fleet
            </button>
            <button
              type="button"
              onClick={() => scrollToStudio('inspector')}
              className="transition-colors hover:text-ivory"
            >
              Inspector
            </button>
            <button
              type="button"
              onClick={() => scrollToStudio('simulator')}
              className="transition-colors hover:text-ivory"
            >
              Simulator
            </button>
            <button
              type="button"
              onClick={() => scrollToStudio('ledger')}
              className="rounded-full border border-ivory/30 bg-canopy/40 px-4 py-1.5 text-xs text-ivory backdrop-blur-md transition-colors hover:border-moss hover:bg-moss/25"
            >
              Compliance Binder
            </button>
          </nav>
        </header>

        {/* Lower-Center Smoked Botanical Clearing Vessel */}
        <div className="relative z-20 mx-auto mb-10 mt-auto w-full max-w-2xl px-6 md:mb-14">
          <div className="canopy-clearing-vessel px-6 py-6 text-ivory md:px-9 md:py-8">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ivory/15 pb-3.5">
              <span className="font-mono text-[10px] uppercase tracking-[0.18em] text-moss">
                Active Facility · {facilityName}
              </span>
              <span className="tabular-num text-[11px] text-sage">
                As of {asOfDate} · {activeMethod}
              </span>
            </div>

            <div className="mt-5 grid items-end gap-6 md:grid-cols-[1.35fr_0.65fr]">
              <div>
                <h2 className="font-display text-2xl leading-snug text-ivory md:text-[28px]">
                  Every unfixed refrigerant leak leaves an invisible plume over the canopy.
                </h2>
                <p className="mt-2.5 text-xs leading-relaxed text-sage">
                  Move your cursor through the morning light to shift the canopy depth. Scroll down
                  to audit 15-lb EPA compliance clocks, simulate low-GWP swaps, and export binders.
                </p>
              </div>

              <div className="border-t border-ivory/15 pt-4 md:border-l md:border-t-0 md:pl-6 md:pt-0">
                <div className="font-mono text-[9px] uppercase tracking-[0.16em] text-sage">
                  PREVENTABLE
                </div>
                <AnimatedNumber
                  value={fleetRollup.preventableCo2eMt}
                  decimals={1}
                  suffix=" tCO₂e/yr"
                  className={`mt-1 block text-2xl font-semibold ${
                    fleetRollup.preventableCo2eMt > 0 ? 'text-rust' : 'text-moss'
                  }`}
                />
                <div className="tabular-num mt-1.5 flex items-center gap-2.5 text-[11px] text-sage">
                  <span className={fleetRollup.openBreachCount > 0 ? 'text-rust font-medium' : ''}>
                    {fleetRollup.openBreachCount} breach
                  </span>
                  <span>·</span>
                  <span className={fleetRollup.chronicLeakerCount > 0 ? 'text-sunlight' : ''}>
                    {fleetRollup.chronicLeakerCount} chronic
                  </span>
                  <span>·</span>
                  <span>{fleetRollup.followUpDueCount} FVT</span>
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-between gap-4 border-t border-ivory/15 pt-4">
              <button
                type="button"
                onClick={() => scrollToStudio('canopy')}
                className="inline-flex items-center gap-2 rounded-full bg-moss px-5 py-2 text-xs font-semibold text-canopy transition-colors hover:bg-ivory"
              >
                <span>Descend into Field Station</span>
                <ArrowDown className="h-3.5 w-3.5" />
              </button>

              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-sage/90">
                100% Local-First · Zero Backend
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* =====================================================================
          ACT 2 — LUSH SUNLIT-MIST UNDERSTORY FIELD STATION (No Left Index Rail!)
         ===================================================================== */}
      <section
        ref={studioRef}
        id="understory"
        aria-label="Understory Field Station"
        className="understory-atmosphere relative overflow-hidden pb-24 pt-14"
      >
        {/* Softly blurred real rainforest photography breathing behind the frosted sage-glass workbench */}
        <div className="pointer-events-none absolute inset-0 overflow-hidden" aria-hidden="true">
          <img
            src="/assets/rainforest/canopy-bg.webp"
            alt=""
            className="h-full w-full scale-105 object-cover object-center opacity-[0.16] blur-md"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(16, 38, 28, 0.72) 0%, rgba(21, 49, 36, 0.62) 45%, rgba(14, 34, 25, 0.88) 100%)',
            }}
          />
        </div>

        {/* Balanced 2026 Regulatory Telemetry Strip */}
        <div className="relative z-10 mx-auto max-w-6xl px-6 pb-10 md:px-12">
          <div className="grid grid-cols-2 gap-6 rounded-[12px] border border-ivory/12 bg-canopy/45 px-6 py-5 backdrop-blur-md md:grid-cols-4 md:divide-x md:divide-ivory/10 md:px-8">
            <div className="md:pr-6">
              <div className="tabular-num text-2xl font-semibold text-ivory">3,922×</div>
              <p className="mt-1 text-xs text-sage">R-404A IPCC AR4 GWP vs. CO₂</p>
            </div>
            <div className="md:px-6">
              <div className="tabular-num text-2xl font-semibold text-moss">15 lb</div>
              <p className="mt-1 text-xs text-sage">Jan 1, 2026 EPA AIM Act cutoff</p>
            </div>
            <div className="md:px-6">
              <div className="tabular-num text-2xl font-semibold text-sunlight">30 Days</div>
              <p className="mt-1 text-xs text-sage">Statutory repair &amp; IVT clock</p>
            </div>
            <div className="md:pl-6">
              <div className="tabular-num text-2xl font-semibold text-rust">≥125%</div>
              <p className="mt-1 text-xs text-sage">Chronic leaker EPA HAWK trigger</p>
            </div>
          </div>
        </div>

        {/* Sticky Frosted Emerald Workbench Navigation */}
        <div className="sticky top-0 z-30 border-y border-ivory/14 bg-canopy/75 backdrop-blur-xl">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center justify-between gap-4 px-6 py-3.5 md:px-12">
            <nav aria-label="Workbench Views" className="flex items-center gap-1.5 sm:gap-2">
              {STUDIO_TABS.map(({ id, label, icon: Icon }) => {
                const isActive = activeView === id;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setActiveView(id)}
                    aria-current={isActive ? 'page' : undefined}
                    className={`inline-flex items-center gap-2 rounded-full px-4 py-1.5 text-xs font-medium transition-colors ${
                      isActive
                        ? 'bg-moss text-canopy font-semibold shadow-sm'
                        : 'text-sage hover:bg-ivory/10 hover:text-ivory'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" strokeWidth={1.6} />
                    <span>{label}</span>
                  </button>
                );
              })}
            </nav>

            <div className="flex items-center gap-5">
              <button
                type="button"
                disabled={loading}
                onClick={() => void resetDemoFleet()}
                className="inline-flex items-center gap-1.5 text-xs text-sage transition-colors hover:text-ivory disabled:opacity-45"
              >
                <RotateCcw className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Reset Demo</span>
              </button>
              <button
                type="button"
                disabled={loading}
                onClick={() => void startBlank('New Facility')}
                className="inline-flex items-center gap-1.5 text-xs text-sage transition-colors hover:text-ivory disabled:opacity-45"
              >
                <FilePlus2 className="h-3.5 w-3.5" strokeWidth={1.5} />
                <span>Start Blank</span>
              </button>
            </div>
          </div>
        </div>

        {/* Main Frosted Sage-Glass Field Station Container */}
        <div className="relative z-10 mx-auto mt-10 max-w-6xl px-6 md:px-12">
          <div className="understory-panel p-6 md:p-10">
            {activeView === 'canopy' && (
              <div>
                <div className="ledger-section flex flex-wrap items-end justify-between gap-4">
                  <div>
                    <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-moss">
                      Understory Triage · {facilityName}
                    </p>
                    <h2 className="mt-1.5 font-display text-3xl italic text-ivory md:text-4xl">
                      Fleet Compliance Queue
                    </h2>
                  </div>
                  <button
                    type="button"
                    onClick={() => setDrawerMode('appliance')}
                    className="inline-flex items-center gap-1.5 rounded-full bg-moss px-5 py-2 text-xs font-semibold text-canopy transition-colors hover:bg-ivory"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    Add Unit
                  </button>
                </div>

                {appliances.length === 0 ? (
                  <div className="ledger-section py-14 text-center">
                    <p className="font-display text-2xl italic text-ivory">Empty Facility Queue</p>
                    <p className="mt-2 text-sm text-sage">
                      Register your first cooling circuit or reload the Cascadia demo fleet.
                    </p>
                    <div className="mt-6 flex items-center justify-center gap-4">
                      <button
                        type="button"
                        onClick={() => setDrawerMode('appliance')}
                        className="inline-flex items-center gap-1.5 rounded-full bg-moss px-5 py-2 text-xs font-semibold text-canopy transition-colors hover:bg-ivory"
                      >
                        <Plus className="h-3.5 w-3.5" />
                        Register First Unit
                      </button>
                      <button
                        type="button"
                        onClick={() => void resetDemoFleet()}
                        className="rounded-full border border-ivory/25 px-5 py-2 text-xs font-medium text-ivory transition-colors hover:border-ivory/60"
                      >
                        Load Demo Fleet
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-2 space-y-2.5">
                    {appliances.map((app) => {
                      const status = statusesById[app.id];
                      const tone = getTone(status);
                      const isSelected = app.id === selectedAppliance?.id;
                      const displayName = stripUnitPrefix(app.id, app.name);
                      return (
                        <button
                          key={app.id}
                          type="button"
                          onClick={() => {
                            selectAppliance(app.id);
                            setActiveView('inspector');
                          }}
                          className={`group flex w-full flex-col justify-between gap-4 rounded-lg border-l-[3px] px-5 py-5 text-left transition-colors sm:flex-row sm:items-center ${
                            tone.accent
                          } ${
                            isSelected
                              ? 'bg-ivory/[0.09] ring-1 ring-ivory/15'
                              : 'bg-canopy/35 hover:bg-ivory/[0.07]'
                          }`}
                        >
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-baseline gap-3">
                              <span className="rounded bg-ivory/10 px-2 py-0.5 font-mono text-[11px] font-medium text-ivory/90">
                                {app.id.toUpperCase()}
                              </span>
                              <span className="font-display text-xl text-ivory transition-colors group-hover:text-moss">
                                {displayName}
                              </span>
                            </div>
                            <p className="tabular-num mt-2 text-xs text-sage">
                              {app.refrigerantId} · {resolveFullChargeLbs(app)} lb · AR4 GWP{' '}
                              {getRefrigerant(app.refrigerantId).gwpAr4.toLocaleString('en-US')}
                            </p>
                          </div>

                          <div className="flex flex-wrap items-center gap-8 sm:justify-end">
                            <div className="tabular-num text-left sm:text-right">
                              <div className="text-sm font-semibold text-ivory">
                                {status?.leakRatePct != null
                                  ? `${status.leakRatePct.toFixed(2)}%`
                                  : '0.00%'}{' '}
                                <span className="text-xs font-normal text-sage">
                                  / {status?.thresholdPct ?? 0}%
                                </span>
                              </div>
                              <div className="mt-0.5 text-[11px] text-sage">
                                {status?.repairDeadlineDate
                                  ? `Repair due ${status.repairDeadlineDate}`
                                  : status?.followUpVerificationDueDate
                                    ? `FVT due ${status.followUpVerificationDueDate}`
                                    : 'No active clock'}
                              </div>
                            </div>

                            <span className="inline-flex min-w-[132px] items-center justify-end gap-2 font-mono text-[10px] uppercase tracking-[0.14em] text-ivory">
                              <span className={`h-2 w-2 rounded-full ${tone.dot}`} />
                              {tone.label}
                            </span>
                          </div>
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            )}

            {activeView === 'inspector' && (
              <ComplianceInspector
                onOpenDrawer={setDrawerMode}
                onJumpToSimulator={() => setActiveView('simulator')}
              />
            )}

            {activeView === 'simulator' && <CarbonRiverSim />}

            {activeView === 'ledger' && (
              <AuditorLedger
                onOpenDrawer={setDrawerMode}
                onSelectUnit={() => setActiveView('inspector')}
              />
            )}
          </div>
        </div>
      </section>

      {/* =====================================================================
          ACT 3 — FOREST FLOOR EPILOGUE
         ===================================================================== */}
      <footer className="relative overflow-hidden border-t border-ivory/12 bg-forest-floor px-6 py-16 text-sage md:px-12">
        <div className="komorebi-floor pointer-events-none absolute inset-0" aria-hidden="true" />
        <div className="relative z-10 mx-auto max-w-6xl">
          <div className="flex flex-wrap items-baseline justify-between gap-6 border-b border-ivory/12 pb-8">
            <div>
              <div className="flex items-center gap-2.5">
                <img
                  src="/assets/brand/frostledger-logo.png"
                  alt=""
                  aria-hidden="true"
                  className="h-7 w-auto shrink-0"
                />
                <img
                  src="/assets/brand/frostledger-wordmark.png"
                  alt="FrostLedger"
                  className="h-6 w-auto object-contain"
                />
              </div>
              <p className="mt-1.5 text-xs text-sage">
                Browser-native HFC Refrigerant Leak Auditor &amp; EPA AIM Act (40 CFR 84.106)
                Compliance Studio.
              </p>
            </div>
            <button
              type="button"
              onClick={scrollToTop}
              className="font-mono text-[10px] uppercase tracking-[0.18em] text-moss transition-colors hover:text-ivory"
            >
              Return to Canopy ↑
            </button>
          </div>

          <div className="mt-8 grid gap-6 text-xs leading-relaxed md:grid-cols-3">
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ivory/90">
                Regulatory Grounding
              </span>
              <p className="mt-2">
                40 CFR Part 84 Subpart C (§84.106), IPCC AR4 100-year GWP reference table, and EPA
                SNAP Rule (86 FR 24444).
              </p>
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ivory/90">
                Local-First Privacy
              </span>
              <p className="mt-2">
                All facility records persist strictly in local IndexedDB (FrostLedgerDB) with
                client-side PDF, CSV, and JSON exports.
              </p>
            </div>
            <div>
              <span className="font-mono text-[10px] uppercase tracking-[0.16em] text-ivory/90">
                Honest Scope
              </span>
              <p className="mt-2">
                Informational compliance auditor for Green Shift Hacks 2026; not legal counsel or
                an official EPA HAWK submission portal.
              </p>
            </div>
          </div>
        </div>
      </footer>

      <ServiceEventDrawer
        mode={drawerMode}
        appliance={selectedAppliance}
        onClose={() => setDrawerMode(null)}
      />
    </div>
  );
}
