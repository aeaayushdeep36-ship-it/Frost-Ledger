export type ApplianceCategory =
  | 'COMMERCIAL_REFRIGERATION'
  | 'IPR'
  | 'COMFORT_COOLING'
  | 'REFRIGERATED_TRANSPORT'
  | 'OTHER';

export type LeakMethod = 'ANNUALIZING' | 'ROLLING_AVERAGE';

export type FullChargeMethod =
  | 'MANUFACTURER'
  | 'CALCULATED'
  | 'MEASURED'
  | 'RANGE_MIDPOINT';

export type AshraeSafetyClass = 'A1' | 'A2L' | 'A3';

export type TransitionType =
  | 'FIELD_RETROFIT'
  | 'EQUIPMENT_REPLACEMENT'
  | 'SAME_REFRIGERANT';

export type ServiceEventType =
  | 'LEAK_ADDITION'
  | 'INITIAL_CHARGE'
  | 'RETROFIT_CHARGE'
  | 'SEASONAL_REMOVAL'
  | 'SEASONAL_ADDITION'
  | 'PURGE_DESTROYED'
  | 'MOTHBALL_START'
  | 'MOTHBALL_END'
  | 'DISPOSAL';

export type Part84Applicability =
  | 'COVERED'
  | 'EXEMPT_BELOW_15LB'
  | 'EXEMPT_LOW_GWP'
  | 'EXEMPT_SECTION_608_ODS'
  | 'EXEMPT_RESIDENTIAL_LIGHT_COMM';

export type ComplianceLifecycleState =
  | 'COMPLIANT'
  | 'BREACH_OPEN'
  | 'MOTHBALLED'
  | 'INITIAL_VERIFIED'
  | 'POST_REPAIR_INSPECTION'
  | 'RETROFIT_RETIRE_PLAN';

export interface RefrigerantSpec {
  id: string;
  name: string;
  gwpAr4: number;
  safetyClass: AshraeSafetyClass;
  substanceClass: 'HFC' | 'HFC_HFO_BLEND' | 'ODS' | 'NATURAL';
  coveredByPart84: boolean;
  wholesaleUsdPerLb: number;
  wholesaleRangeUsd: [number, number];
  notes: string;
}

export interface RetrofitOption {
  targetId: string;
  transitionType: TransitionType;
  chargeRatio: number;
  notes: string;
}

export interface Facility {
  id: string;
  name: string;
  leakMethod: LeakMethod;
  methodSwitchLog: Array<{
    date: string;
    from: LeakMethod;
    to: LeakMethod;
    reason: string;
  }>;
}

export interface Appliance {
  id: string;
  facilityId: string;
  name: string;
  category: ApplianceCategory;
  refrigerantId: string;
  fullChargeLbs: number;
  fullChargeMethod: FullChargeMethod;
  fullChargeRangeLbs?: [number, number];
  independentCircuitId?: string;
  isResidentialOrLightCommAC?: boolean;
  hasAld: boolean;
  aldAuditedDate?: string;
  isMothballed?: boolean;
  industrialShutdownRequired?: boolean;
}

export interface ServiceEvent {
  id: string;
  applianceId: string;
  date: string;
  type: ServiceEventType;
  pounds: number;
  /** Destruction efficiency percentage (0-100); >= 98 qualifies for purge exclusion under 40 CFR 84.106(k). */
  purgeDestructionEfficiencyPct?: number;
  seasonalVarianceId?: string;
  leakEventGroupId?: string;
  notes?: string;
}

export interface VerificationTest {
  id: string;
  applianceId: string;
  repairDate: string;
  initialTestDate: string;
  initialPassed: boolean;
  /** Must be completed within 10 days of a successful initial verification test or return to normal ops. */
  followUpTestDate?: string;
  followUpPassed?: boolean;
  returnedToNormalOpsDate?: string;
  notes?: string;
}

export interface ComplianceStatus {
  applianceId: string;
  asOfDate: string;
  applicability: Part84Applicability;
  isCoveredByPart84: boolean;
  leakMethodUsed: LeakMethod;
  leakRatePct: number | null;
  thresholdPct: number;
  exceedsThreshold: boolean;
  state: ComplianceLifecycleState;
  calendarYearLossPct: number;
  /** True when >= 125% of full charge is leaked in a calendar year (40 CFR 84.106(j)). */
  isChronicLeaker: boolean;
  chronicReportDueDate: string | null;
  repairWindowDays: 30 | 120 | null;
  repairDeadlineDate: string | null;
  followUpVerificationDueDate: string | null;
  inspectionCadence: 'QUARTERLY' | 'ANNUAL' | 'ALD_BYPASS' | 'NONE';
  pendingTruRuleNotice: boolean;
  notes: string[];
}

export interface RetrofitScenario {
  applianceId: string;
  fromRefrigerantId: string;
  toRefrigerantId: string;
  transitionType: TransitionType;
  currentChargeLbs: number;
  projectedChargeLbs: number;
  currentGwpAr4: number;
  targetGwpAr4: number;
  baselineLeakRatePct: number;
  targetLeakRatePct: number;
  annualLeakLbsBefore: number;
  annualLeakLbsAfter: number;
  annualCo2eBeforeMt: number;
  annualCo2eAfterMt: number;
  annualCo2eSavedMt: number;
  annualRefrigerantCostBeforeUsd: number;
  annualRefrigerantCostAfterUsd: number;
  annualTotalSavingsUsd: number;
  estimatedTransitionCostUsd: number;
  simplePaybackYears: number | null;
  notes: string;
}
