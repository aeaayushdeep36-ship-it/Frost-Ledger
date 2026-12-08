import { useMemo, useState, type CSSProperties, type MouseEvent } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { Calculator, ChevronDown, Droplets, RefreshCw, SlidersHorizontal } from 'lucide-react';
import { useAuditStore } from '../../store/useAuditStore';
import { getRefrigerant, getRetrofitOptions } from '../../engine/refrigerants';
import { resolveFullChargeLbs } from '../../engine/calculator';
import { simulateRetrofitScenario } from '../../engine/simulator';
import { AnimatedNumber } from '../AnimatedNumber';

const LBS_TO_MT = 0.00045359237;

function buildCarbonRiverGeometry(beforeMt: number, afterMt: number, savedMt: number) {
  const viewMidY = 104;
  const safeBefore = Math.max(beforeMt, 0);
  const clampedAfter = Math.max(Math.min(afterMt, safeBefore), 0);
  const clampedSaved = Math.max(savedMt, 0);

  const trunkH =
    safeBefore <= 0 ? 22 : Math.max(26, Math.min(112, 34 + Math.sqrt(safeBefore) * 8.5));
  const trunkTop = viewMidY - trunkH / 2;
  const trunkBottom = viewMidY + trunkH / 2;

  const remainRatio = safeBefore > 0 ? clampedAfter / safeBefore : 1;
  const savedRatio = safeBefore > 0 ? Math.min(1, clampedSaved / safeBefore) : 0;

  const splitY = trunkTop + trunkH * remainRatio;
  const remainH = remainRatio > 0 ? Math.max(4, trunkH * remainRatio) : 0;
  const savedH = savedRatio > 0 ? Math.max(4, trunkH * savedRatio) : 0;

  const x0 = 104;
  const x1 = 446;
  const c1 = 240;
  const c2 = 310;

  const remainTopR = 22;
  const remainBotR = remainTopR + remainH;
  const avoidedBotR = 188;
  const avoidedTopR = avoidedBotR - savedH;

  const remainMidLeft = trunkTop + (splitY - trunkTop) / 2;
  const remainMidRight = remainTopR + remainH / 2;
  const avoidedMidLeft = splitY + (trunkBottom - splitY) / 2;
  const avoidedMidRight = avoidedTopR + savedH / 2;

  const remainPath =
    remainH > 0
      ? `M ${x0} ${trunkTop} C ${c1} ${trunkTop}, ${c2} ${remainTopR}, ${x1} ${remainTopR} L ${x1} ${remainBotR} C ${c2} ${remainBotR}, ${c1} ${splitY}, ${x0} ${splitY} Z`
      : '';
  const remainCenterPath =
    remainH > 0
      ? `M ${x0} ${remainMidLeft} C ${c1} ${remainMidLeft}, ${c2} ${remainMidRight}, ${x1} ${remainMidRight}`
      : '';

  const avoidedPath =
    savedH > 0
      ? `M ${x0} ${splitY} C ${c1} ${splitY}, ${c2} ${avoidedTopR}, ${x1} ${avoidedTopR} L ${x1} ${avoidedBotR} C ${c2} ${avoidedBotR}, ${c1} ${trunkBottom}, ${x0} ${trunkBottom} Z`
      : '';
  const avoidedCenterPath =
    savedH > 0
      ? `M ${x0} ${avoidedMidLeft} C ${c1} ${avoidedMidLeft}, ${c2} ${avoidedMidRight}, ${x1} ${avoidedMidRight}`
      : '';

  return {
    trunkTop,
    trunkH,
    remainPath,
    remainCenterPath,
    avoidedPath,
    avoidedCenterPath,
    remainMidY: remainMidRight,
    avoidedMidY: avoidedMidRight,
    savedPct: Math.round(savedRatio * 100),
  };
}

export function CarbonRiverSim() {
  const appliances = useAuditStore((s) => s.appliances);
  const selectedApplianceId = useAuditStore((s) => s.selectedApplianceId);
  const selectAppliance = useAuditStore((s) => s.selectAppliance);
  const statusesById = useAuditStore((s) => s.statusesById);
  const simulatorParams = useAuditStore((s) => s.simulatorParams);
  const setSimulatorParams = useAuditStore((s) => s.setSimulatorParams);

  const [avoidedInspectionCostUsd, setAvoidedInspectionCostUsd] = useState(1200);
  const [formulaOpen, setFormulaOpen] = useState(false);
  const [hoverYear, setHoverYear] = useState<number | null>(null);

  const appliance = useMemo(
    () => appliances.find((a) => a.id === selectedApplianceId) ?? appliances[0] ?? null,
    [appliances, selectedApplianceId],
  );

  const status = appliance ? statusesById[appliance.id] : undefined;
  const currentRef = appliance ? getRefrigerant(appliance.refrigerantId) : null;
  const retrofitOptions = useMemo(
    () => (appliance ? getRetrofitOptions(appliance.refrigerantId) : []),
    [appliance],
  );

  const selectedTargetId = useMemo(() => {
    if (!appliance) return '';
    const candidate = simulatorParams.targetRefrigerantId;
    if (
      candidate &&
      (candidate === appliance.refrigerantId ||
        retrofitOptions.some((o) => o.targetId === candidate))
    ) {
      return candidate;
    }
    return retrofitOptions[0]?.targetId ?? appliance.refrigerantId;
  }, [appliance, retrofitOptions, simulatorParams.targetRefrigerantId]);

  const targetRef = selectedTargetId ? getRefrigerant(selectedTargetId) : null;
  const fullChargeLbs = appliance ? resolveFullChargeLbs(appliance) : 0;
  const baselineLeakRatePct = status?.leakRatePct ?? 0;

  const simulation = useMemo(() => {
    if (!appliance || !selectedTargetId) return null;
    return simulateRetrofitScenario({
      appliance,
      toRefrigerantId: selectedTargetId,
      baselineLeakRatePct,
      targetLeakRatePct: simulatorParams.targetLeakRatePct,
      estimatedTransitionCostUsd: simulatorParams.capexUsd,
      annualAvoidedInspectionCostUsd: avoidedInspectionCostUsd,
    });
  }, [
    appliance,
    selectedTargetId,
    baselineLeakRatePct,
    simulatorParams.targetLeakRatePct,
    simulatorParams.capexUsd,
    avoidedInspectionCostUsd,
  ]);

  const river = useMemo(
    () =>
      simulation
        ? buildCarbonRiverGeometry(
            simulation.annualCo2eBeforeMt,
            simulation.annualCo2eAfterMt,
            simulation.annualCo2eSavedMt,
          )
        : null,
    [simulation],
  );

  const fiveYearChart = useMemo(() => {
    if (!simulation) return null;
    const width = 480;
    const height = 176;
    const padL = 48;
    const padR = 16;
    const padT = 16;
    const padB = 26;
    const plotW = width - padL - padR;
    const plotH = height - padT - padB;
    const maxY = Math.max(1, simulation.annualCo2eBeforeMt * 5, simulation.annualCo2eAfterMt * 5);

    const toX = (yr: number) => padL + (yr / 5) * plotW;
    const toY = (v: number) => padT + plotH - (v / maxY) * plotH;

    const years = [0, 1, 2, 3, 4, 5];
    const basePts = years.map((yr) => ({
      yr,
      val: simulation.annualCo2eBeforeMt * yr,
      x: toX(yr),
      y: toY(simulation.annualCo2eBeforeMt * yr),
    }));
    const nextPts = years.map((yr) => ({
      yr,
      val: simulation.annualCo2eAfterMt * yr,
      x: toX(yr),
      y: toY(simulation.annualCo2eAfterMt * yr),
    }));

    const line = (pts: Array<{ x: number; y: number }>) =>
      pts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(' ');

    const area = [
      ...basePts.map((p, i) => `${i === 0 ? 'M' : 'L'} ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
      ...[...nextPts].reverse().map((p) => `L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`),
      'Z',
    ].join(' ');

    const yTicks = [0, 0.5, 1].map((r) => ({ val: maxY * r, y: toY(maxY * r) }));

    return {
      width,
      height,
      padL,
      padR,
      padT,
      plotW,
      plotH,
      basePts,
      nextPts,
      basePath: line(basePts),
      nextPath: line(nextPts),
      areaPath: area,
      yTicks,
      toX,
      fiveYearSavedMt: Math.max(0, simulation.annualCo2eSavedMt * 5),
    };
  }, [simulation]);

  if (!appliance || !currentRef || !targetRef || !simulation || !river || !fiveYearChart) {
    return (
      <div className="ledger-section py-12 text-center">
        <p className="font-display text-2xl italic text-ivory">No appliance selected</p>
        <p className="mt-1.5 text-sm text-sage">
          Register a refrigeration unit to simulate Repair vs. Low-GWP Retrofit economics.
        </p>
      </div>
    );
  }

  const handleChartPointerMove = (e: MouseEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const svgX = ((e.clientX - rect.left) / rect.width) * fiveYearChart.width;
    const norm = (svgX - fiveYearChart.padL) / fiveYearChart.plotW;
    const yr = Math.max(0, Math.min(5, Math.round(norm * 5)));
    setHoverYear(yr);
  };

  const activeYr = hoverYear ?? 5;
  const activeBase = fiveYearChart.basePts[activeYr];
  const activeNext = fiveYearChart.nextPts[activeYr];
  const activeDelta = Math.max(0, activeBase.val - activeNext.val);

  const leakFill = `${(simulatorParams.targetLeakRatePct / 20) * 100}%`;
  const capexFill = `${((simulatorParams.capexUsd - 1000) / 34000) * 100}%`;
  const inspFill = `${(avoidedInspectionCostUsd / 4000) * 100}%`;

  return (
    <div>
      {/* Header */}
      <div className="ledger-section flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="font-mono text-[10px] uppercase tracking-[0.18em] text-moss">
            Carbon River · SNAP Retrofit Simulator
          </p>
          <h2 className="mt-1 font-display text-2xl italic text-ivory md:text-3xl">
            {appliance.name}
          </h2>
        </div>

        <div className="flex items-center gap-3">
          <select
            aria-label="Select appliance for simulation"
            value={appliance.id}
            onChange={(e) => selectAppliance(e.target.value)}
            className="wet-select"
          >
            {appliances.map((item) => (
              <option key={item.id} value={item.id}>
                {item.id.toUpperCase()} ({item.refrigerantId})
              </option>
            ))}
          </select>
          <button
            type="button"
            onClick={() => {
              setSimulatorParams({
                targetRefrigerantId: retrofitOptions[0]?.targetId ?? appliance.refrigerantId,
                targetLeakRatePct: 10,
                capexUsd: 8500,
              });
              setAvoidedInspectionCostUsd(1200);
            }}
            className="inline-flex items-center gap-1 text-xs text-sage transition-colors hover:text-ivory"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reset
          </button>
        </div>
      </div>

      {/* Side-by-side Visualizations on Desktop */}
      <div className="ledger-section grid gap-6 lg:grid-cols-2">
        {/* Organic Flowing SVG Carbon River */}
        <div>
          <div className="flex items-baseline justify-between gap-2">
            <div className="flex items-center gap-1.5 text-xs font-medium text-ivory">
              <Droplets className="h-3.5 w-3.5 text-stream" strokeWidth={1.5} />
              <span>Annual Emissions Diversion</span>
            </div>
            <AnimatedNumber
              value={simulation.annualCo2eSavedMt}
              decimals={1}
              prefix="−"
              suffix=" tCO₂e/yr"
              className="text-base font-semibold text-moss"
            />
          </div>

          <div className="forest-well mt-3 p-3">
            <svg
              viewBox="0 0 560 212"
              className="h-auto w-full"
              role="img"
              aria-label="Carbon River flow splitting baseline emissions into remaining and avoided CO2e"
            >
              <defs>
                <linearGradient id="cr-rust" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#E06B56" stopOpacity="0.24" />
                  <stop offset="100%" stopColor="#E06B56" stopOpacity="0.45" />
                </linearGradient>
                <linearGradient id="cr-moss" x1="0" y1="0" x2="1" y2="0">
                  <stop offset="0%" stopColor="#63B983" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#6CB4C4" stopOpacity="0.48" />
                </linearGradient>
              </defs>

              <rect
                x="90"
                y={river.trunkTop}
                width="14"
                height={river.trunkH}
                rx="2"
                fill="#EEF3EC"
                fillOpacity="0.22"
              />
              {river.remainPath && <path d={river.remainPath} fill="url(#cr-rust)" />}
              {river.remainCenterPath && (
                <path
                  d={river.remainCenterPath}
                  fill="none"
                  stroke="#E06B56"
                  strokeWidth="1.6"
                  strokeOpacity="0.85"
                  className="river-current"
                />
              )}
              {river.avoidedPath && <path d={river.avoidedPath} fill="url(#cr-moss)" />}
              {river.avoidedCenterPath && (
                <path
                  d={river.avoidedCenterPath}
                  fill="none"
                  stroke="#63B983"
                  strokeWidth="1.8"
                  strokeOpacity="0.92"
                  className="river-current"
                />
              )}

              <text x="82" y="98" textAnchor="end" fill="#95ACA0" fontSize="10" fontFamily="Instrument Sans">
                Baseline
              </text>
              <text x="82" y="114" textAnchor="end" fill="#EEF3EC" fontSize="11" fontFamily="Martian Mono">
                {simulation.annualCo2eBeforeMt.toFixed(1)}t
              </text>

              <text x="454" y={river.remainMidY - 3} fill="#E06B56" fontSize="10" fontFamily="Instrument Sans">
                Remaining
              </text>
              <text x="454" y={river.remainMidY + 11} fill="#EEF3EC" fontSize="11" fontFamily="Martian Mono">
                {simulation.annualCo2eAfterMt.toFixed(1)}t
              </text>

              <text x="454" y={river.avoidedMidY - 3} fill="#63B983" fontSize="10" fontFamily="Instrument Sans">
                Avoided ({river.savedPct}%)
              </text>
              <text x="454" y={river.avoidedMidY + 11} fill="#EEF3EC" fontSize="11" fontFamily="Martian Mono">
                {simulation.annualCo2eSavedMt.toFixed(1)}t
              </text>
            </svg>
          </div>
        </div>

        {/* Interactive 5-Year Cumulative Dual-Curve Chart */}
        <div>
          <div className="grid grid-cols-3 divide-x divide-ivory/10 pb-3">
            <div className="pr-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-sage">
                5-Yr Avoided
              </div>
              <div className="tabular-num mt-0.5 text-lg font-semibold text-moss">
                {fiveYearChart.fiveYearSavedMt.toFixed(1)}t
              </div>
            </div>
            <div className="px-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-sage">
                Annual Savings
              </div>
              <div className="tabular-num mt-0.5 text-lg font-semibold text-ivory">
                ${Math.round(simulation.annualTotalSavingsUsd).toLocaleString()}
              </div>
            </div>
            <div className="pl-3">
              <div className="font-mono text-[10px] uppercase tracking-[0.1em] text-sage">
                Simple Payback
              </div>
              <div className="tabular-num mt-0.5 text-lg font-semibold text-stream">
                {simulation.simplePaybackYears != null
                  ? `${simulation.simplePaybackYears.toFixed(1)} yrs`
                  : 'N/A'}
              </div>
            </div>
          </div>

          <div className="forest-well p-3">
            <div className="tabular-num mb-1.5 flex flex-wrap items-center justify-between gap-2 text-[10px]">
              <span className="text-sage">
                Yr {activeYr} · Unrepaired <strong className="text-rust">{activeBase.val.toFixed(1)}t</strong> ·
                Target <strong className="text-moss">{activeNext.val.toFixed(1)}t</strong>
              </span>
              <span className="font-medium text-moss">−{activeDelta.toFixed(1)} tCO₂e avoided</span>
            </div>

            <svg
              viewBox={`0 0 ${fiveYearChart.width} ${fiveYearChart.height}`}
              className="h-auto w-full cursor-crosshair"
              onMouseMove={handleChartPointerMove}
              onMouseLeave={() => setHoverYear(null)}
              role="img"
              aria-label="Interactive 5-year cumulative CO2e emissions comparison"
            >
              <defs>
                <linearGradient id="avoided-band" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#63B983" stopOpacity="0.22" />
                  <stop offset="100%" stopColor="#63B983" stopOpacity="0.02" />
                </linearGradient>
              </defs>

              {fiveYearChart.yTicks.map((tick) => (
                <g key={tick.val}>
                  <line
                    x1={fiveYearChart.padL}
                    y1={tick.y}
                    x2={fiveYearChart.width - fiveYearChart.padR}
                    y2={tick.y}
                    stroke="#EEF3EC"
                    strokeOpacity="0.1"
                    strokeDasharray="3 4"
                  />
                  <text
                    x={fiveYearChart.padL - 6}
                    y={tick.y + 3}
                    textAnchor="end"
                    fill="#95ACA0"
                    fontSize="9.5"
                    fontFamily="Martian Mono"
                  >
                    {Math.round(tick.val)}t
                  </text>
                </g>
              ))}

              <path d={fiveYearChart.areaPath} fill="url(#avoided-band)" />
              <path
                d={fiveYearChart.basePath}
                fill="none"
                stroke="#E06B56"
                strokeWidth="1.8"
                strokeDasharray="4 4"
              />
              <path d={fiveYearChart.nextPath} fill="none" stroke="#63B983" strokeWidth="2.2" />

              <line
                x1={activeBase.x}
                y1={fiveYearChart.padT}
                x2={activeBase.x}
                y2={fiveYearChart.padT + fiveYearChart.plotH}
                stroke="#EEF3EC"
                strokeOpacity="0.25"
                strokeWidth="1"
              />
              <circle cx={activeBase.x} cy={activeBase.y} r="3.8" fill="#E06B56" stroke="#07120D" strokeWidth="1.5" />
              <circle cx={activeNext.x} cy={activeNext.y} r="3.8" fill="#63B983" stroke="#07120D" strokeWidth="1.5" />

              {[0, 1, 2, 3, 4, 5].map((yr) => (
                <text
                  key={yr}
                  x={fiveYearChart.toX(yr)}
                  y={fiveYearChart.height - 6}
                  textAnchor="middle"
                  fill={yr === activeYr ? '#0E1C16' : '#4A6156'}
                  fontWeight={yr === activeYr ? 600 : 400}
                  fontSize="9.5"
                  fontFamily="Martian Mono"
                >
                  Yr {yr}
                </text>
              ))}
            </svg>
          </div>
        </div>
      </div>

      {/* Pathways & Intervention Controls */}
      <div className="ledger-section grid gap-8 lg:grid-cols-2">
        <div className="space-y-1.5">
          <div className="mb-2.5 font-mono text-[10px] uppercase tracking-[0.14em] text-sage">
            EPA SNAP Pathway · {currentRef.id} (AR4 GWP {currentRef.gwpAr4})
          </div>

          <button
            type="button"
            onClick={() => setSimulatorParams({ targetRefrigerantId: appliance.refrigerantId })}
            className={`flex w-full items-center justify-between border-l-2 px-3.5 py-2.5 text-left text-xs transition-colors ${
              selectedTargetId === appliance.refrigerantId
                ? 'border-stream bg-ivory/[0.06] font-medium text-ivory'
                : 'border-transparent text-sage hover:bg-ivory/[0.035] hover:text-ivory'
            }`}
          >
            <span>Repair Only ({currentRef.id})</span>
            <span className="tabular-num text-[10px] text-stream">SAME REFRIGERANT</span>
          </button>

          {retrofitOptions.map((opt) => {
            const spec = getRefrigerant(opt.targetId);
            const isSelected = selectedTargetId === opt.targetId;
            const isFieldRetrofit = opt.transitionType === 'FIELD_RETROFIT';
            return (
              <button
                key={opt.targetId}
                type="button"
                onClick={() => setSimulatorParams({ targetRefrigerantId: opt.targetId })}
                className={`flex w-full items-center justify-between gap-2 border-l-2 px-3.5 py-2.5 text-left text-xs transition-colors ${
                  isSelected
                    ? isFieldRetrofit
                      ? 'border-moss bg-ivory/[0.06] font-medium text-ivory'
                      : 'border-sunlight bg-ivory/[0.06] font-medium text-ivory'
                    : 'border-transparent text-sage hover:bg-ivory/[0.035] hover:text-ivory'
                }`}
              >
                <div>
                  <span className="font-medium text-ivory">{opt.targetId}</span>{' '}
                  <span className="tabular-num text-[11px] text-sage">
                    GWP {spec.gwpAr4} · {Math.round(opt.chargeRatio * 100)}% charge
                  </span>
                </div>
                <span
                  className={`font-mono text-[10px] tracking-wider ${
                    isFieldRetrofit ? 'text-moss' : 'text-sunlight'
                  }`}
                >
                  {isFieldRetrofit ? 'FIELD RETROFIT · A1' : `REPLACEMENT · ${spec.safetyClass}`}
                </span>
              </button>
            );
          })}
        </div>

        <div className="space-y-5">
          <div className="flex items-center gap-1.5 font-mono text-[10px] uppercase tracking-[0.14em] text-sage">
            <SlidersHorizontal className="h-3.5 w-3.5 text-stream" strokeWidth={1.5} />
            <span>Intervention Controls</span>
          </div>

          <div>
            <div className="flex justify-between text-xs">
              <label htmlFor="sim-leak" className="text-sage">
                Target Post-Repair Leak Rate
              </label>
              <span className="tabular-num font-medium text-ivory">
                {simulatorParams.targetLeakRatePct}%
              </span>
            </div>
            <input
              id="sim-leak"
              type="range"
              min={0}
              max={20}
              step={1}
              value={simulatorParams.targetLeakRatePct}
              onChange={(e) => setSimulatorParams({ targetLeakRatePct: Number(e.target.value) })}
              style={{ '--fill': leakFill } as CSSProperties}
              className="rain-slider mt-2.5"
            />
          </div>

          <div className="grid grid-cols-2 gap-5">
            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="sim-capex" className="text-sage">
                  CapEx
                </label>
                <span className="tabular-num font-medium text-ivory">
                  ${simulatorParams.capexUsd.toLocaleString()}
                </span>
              </div>
              <input
                id="sim-capex"
                type="range"
                min={1000}
                max={35000}
                step={500}
                value={simulatorParams.capexUsd}
                onChange={(e) => setSimulatorParams({ capexUsd: Number(e.target.value) })}
                style={{ '--fill': capexFill } as CSSProperties}
                className="rain-slider mt-2.5"
              />
            </div>

            <div>
              <div className="flex justify-between text-xs">
                <label htmlFor="sim-insp" className="text-sage">
                  Inspection Saved/yr
                </label>
                <span className="tabular-num font-medium text-ivory">
                  ${avoidedInspectionCostUsd.toLocaleString()}
                </span>
              </div>
              <input
                id="sim-insp"
                type="range"
                min={0}
                max={4000}
                step={200}
                value={avoidedInspectionCostUsd}
                onChange={(e) => setAvoidedInspectionCostUsd(Number(e.target.value))}
                style={{ '--fill': inspFill } as CSSProperties}
                className="rain-slider mt-2.5"
              />
            </div>
          </div>
        </div>
      </div>

      {/* Expandable Transparent Formula Audit */}
      <div className="ledger-section">
        <button
          type="button"
          onClick={() => setFormulaOpen((v) => !v)}
          className="flex w-full items-center justify-between text-left text-xs font-medium text-sage transition-colors hover:text-ivory"
        >
          <span className="inline-flex items-center gap-1.5">
            <Calculator className="h-3.5 w-3.5 text-stream" strokeWidth={1.5} />
            <span>Inspect Transparent EPA AR4 Formula &amp; Inputs</span>
          </span>
          <ChevronDown
            className={`h-3.5 w-3.5 transition-transform ${formulaOpen ? 'rotate-180' : ''}`}
          />
        </button>
        <AnimatePresence initial={false}>
          {formulaOpen && (
            <motion.div
              initial={{ height: 0, opacity: 0 }}
              animate={{ height: 'auto', opacity: 1 }}
              exit={{ height: 0, opacity: 0 }}
              className="overflow-hidden pt-3 tabular-num text-xs leading-relaxed text-sage"
            >
              <div>
                Baseline: {fullChargeLbs.toFixed(1)} lb × {baselineLeakRatePct.toFixed(2)}% ×{' '}
                {LBS_TO_MT} × {currentRef.gwpAr4} ={' '}
                <strong className="text-ivory">
                  {simulation.annualCo2eBeforeMt.toFixed(2)} MTCO₂e/yr
                </strong>
              </div>
              <div className="mt-1">
                Target ({targetRef.id}): {simulation.projectedChargeLbs.toFixed(1)} lb ×{' '}
                {simulatorParams.targetLeakRatePct}% × {LBS_TO_MT} × {targetRef.gwpAr4} ={' '}
                <strong className="text-moss">
                  {simulation.annualCo2eAfterMt.toFixed(2)} MTCO₂e/yr
                </strong>
              </div>
              <div className="mt-1 font-sans text-ivory/80">{simulation.notes}</div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>
    </div>
  );
}
