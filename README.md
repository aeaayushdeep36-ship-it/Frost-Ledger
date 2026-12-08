# FrostLedger

**HFC Refrigerant Leak Auditor & EPA AIM Act (`40 CFR Part 84 Subpart C / §84.106`) Compliance Engine**  
Built for **Green Shift Hacks (2026)** — 100% local-first, zero-backend, browser-native climate compliance & emissions-reduction workbench.

**Live Demo:** https://frostledger-5ay.pages.dev/

---

## Why FrostLedger?

Starting **January 1, 2026**, the U.S. EPA's AIM Act Emissions Reduction & Reclamation (ER&R) rule (`40 CFR 84.106`) lowered the mandatory leak-repair threshold from **50 lb down to 15 lb** for appliances using HFCs or substitutes with **GWP > 53** (IPCC AR4 100-year). A single leaking 100 lb R-404A (`GWP 3,922`) walk-in cooler emits over **90 metric tons of CO₂e per year**—roughly equivalent to 20 passenger cars—yet small grocers, campus dining halls, and cold-storage operators still track refrigerant additions on paper invoices.

FrostLedger turns raw service logs into:
1. **Deterministic `40 CFR 84.106` Compliance Auditing:** Exact Annualizing and Rolling-Average leak-rate formulas, facility-wide method-switch lock (`§84.106(b)(3)`), 30-day / 120-day repair clocks, 10-day Follow-Up Verification Test (FVT) tracking, ≥125% Chronic Leaker EPA HAWK report deadlines (`§84.106(j)`), and purge/seasonal exclusions (`§84.106(k)`).
2. **Low-GWP Retrofit & Carbon River Simulator:** Quantifies 5-year avoidable tCO₂e and wholesale refrigerant cost savings while enforcing **EPA SNAP (`86 FR 24444`)** safety rules (prohibiting A2L/A3 field drop-ins into A1 equipment).
3. **Interactive Rainforest Canopy Hero:** Multi-plane photographic Pacific Northwest rainforest (`Three.js` + custom GLSL shaders) featuring 3D mouse depth parallax, volumetric morning sunbeams, sunlit mist motes, and Lenis smooth scroll synced to GSAP ScrollTrigger, with automatic `prefers-reduced-motion` and WebGL-loss CSS photo fallback.
4. **Inspection-Ready Exports:** Client-side **40 CFR 84.106(l) PDF Compliance Binder**, RFC-4180 **Fleet & Service Log CSVs** (with spreadsheet formula-injection neutralization), and validated **JSON Backup/Restore** over local IndexedDB (`FrostLedgerDB`).

---

## Quick Start (Windows PowerShell)

Requires **Node.js 18+** and **npm 9+**.

```powershell
# 1. Install dependencies
npm install

# 2. Run the interactive dev server (http://localhost:5173)
npm run dev

# 3. Run the full automated verification suite (TypeScript + Vitest)
npm run typecheck
npm test

# 4. Build the production bundle into dist/
npm run build
```

---

## Deploy to Cloudflare Pages

1. Connect your repository (or upload `dist/`) in Cloudflare Pages.
2. **Build command:** `npm run build`
3. **Build output directory:** `dist`
4. No environment variables, API keys, or backend servers required—all compliance state persists locally in browser IndexedDB (`FrostLedgerDB`).

---

## Architecture

- `src/engine/` — Pure TypeScript `40 CFR 84.106` engine (`types.ts`, `refrigerants.ts`, `calculator.ts`, `stateMachine.ts`, `simulator.ts`)
- `src/db/` — Local-first Dexie IndexedDB (`FrostLedgerDB`) schema & representative 2026 demo fleet (`Cascadia Campus & Market Commons`)
- `src/store/` — Reactive Zustand store (`useAuditStore.ts`) with StrictMode-safe hydration and pre-write validation
- `src/scene/` — `RainforestHeroCanvas.tsx` with custom GLSL shaders, offscreen `IntersectionObserver` pause, GPU disposal, `ErrorBoundary`, and pure CSS photo fallback
- `src/components/` — `MaskedPreloader`, `ErrorBoundary`, `AnimatedNumber`, and workbench modules (`ComplianceInspector`, `RaindropTimeline`, `CarbonRiverSim`, `AuditorLedger`, `ServiceEventDrawer`)
- `src/export/` — Client-side `jsPDF` + `jspdf-autotable` EPA Compliance Binder, RFC-4180 CSV builders, and validated JSON backup/restore

---

## Regulatory & Data Sources

- **eCFR `40 CFR Part 84 Subpart C` / `§84.106`:** https://www.ecfr.gov/current/title-40/chapter-I/subchapter-C/part-84/subpart-C/section-84.106
- **EPA AIM Act Leak Repair Fact Sheet (Jan 2026):** https://www.epa.gov/system/files/documents/2026-01/er-r-fact-sheet-leak-repair-2026-01-13_1.pdf
- **EPA Technology Transitions IPCC AR4 100-yr GWP Table:** https://www.epa.gov/hfcs/technology-transitions-gwp-reference-table
- **EPA SNAP Rule (`86 FR 24444`):** https://www.federalregister.gov/documents/2021/05/06/2021-08968/protection-of-stratospheric-ozone-listing-of-substitutes-under-the-significant-new-alternatives
- **Pending May 26, 2026 Proposed TRU Exemption (`91 FR 30532`):** https://www.federalregister.gov/documents/2026/05/26/2026-10388/phasedown-of-hydrofluorocarbons-excluding-road-and-intermodal-container-transport-refrigeration

---

## Honest Limitations

- **Informational Auditor Only:** FrostLedger is an open-source compliance calculator and emissions estimator, not legal counsel or an official EPA HAWK submission portal.
- **Logged Events Only:** Physical leak detection, recovery, and repair verification require EPA Section 608-certified technicians or calibrated Automatic Leak Detection (ALD) hardware.
- **Synthetic Demo Fleet:** Pre-loaded data (*Cascadia Campus & Market Commons*) is representative synthetic data; click **Blank Facility** in the header to audit real equipment.
- **Pending TRU Rulemaking:** Refrigerated transport units carry an explicit notice regarding EPA's May 26, 2026 proposed exemption (`91 FR 30532`), which is not yet finalized.
