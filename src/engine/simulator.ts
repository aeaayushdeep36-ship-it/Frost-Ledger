import { resolveFullChargeLbs } from './calculator';
import {
  getRefrigerant,
  getRetrofitOptions,
  getTransitionType,
  lbsToMetricTonsCo2e,
} from './refrigerants';
import type { Appliance, RetrofitScenario } from './types';

export interface SimulateRetrofitParams {
  appliance: Appliance;
  toRefrigerantId: string;
  baselineLeakRatePct: number;
  targetLeakRatePct: number;
  estimatedTransitionCostUsd: number;
  annualAvoidedInspectionCostUsd?: number;
  currentUsdPerLb?: number;
  targetUsdPerLb?: number;
}

export function simulateRetrofitScenario(params: SimulateRetrofitParams): RetrofitScenario {
  const {
    appliance,
    toRefrigerantId,
    baselineLeakRatePct,
    targetLeakRatePct,
    estimatedTransitionCostUsd,
    annualAvoidedInspectionCostUsd = 0,
    currentUsdPerLb,
    targetUsdPerLb,
  } = params;

  const fromSpec = getRefrigerant(appliance.refrigerantId);
  const toSpec = getRefrigerant(toRefrigerantId);

  const matchedOption = getRetrofitOptions(appliance.refrigerantId).find(
    (option) => option.targetId === toRefrigerantId,
  );
  const chargeRatio = matchedOption?.chargeRatio ?? 1;

  const currentChargeLbs = resolveFullChargeLbs(appliance);
  const projectedChargeLbs = currentChargeLbs * chargeRatio;
  const transitionType = getTransitionType(appliance.refrigerantId, toRefrigerantId);

  const annualLeakLbsBefore = currentChargeLbs * (baselineLeakRatePct / 100);
  const annualLeakLbsAfter = projectedChargeLbs * (targetLeakRatePct / 100);

  const annualCo2eBeforeMt = lbsToMetricTonsCo2e(annualLeakLbsBefore, fromSpec.gwpAr4);
  const annualCo2eAfterMt = lbsToMetricTonsCo2e(annualLeakLbsAfter, toSpec.gwpAr4);
  const annualCo2eSavedMt = annualCo2eBeforeMt - annualCo2eAfterMt;

  const fromPrice = currentUsdPerLb ?? fromSpec.wholesaleUsdPerLb;
  const toPrice = targetUsdPerLb ?? toSpec.wholesaleUsdPerLb;

  const annualRefrigerantCostBeforeUsd = annualLeakLbsBefore * fromPrice;
  const annualRefrigerantCostAfterUsd = annualLeakLbsAfter * toPrice;
  const annualTotalSavingsUsd =
    annualRefrigerantCostBeforeUsd - annualRefrigerantCostAfterUsd + annualAvoidedInspectionCostUsd;

  const simplePaybackYears =
    annualTotalSavingsUsd > 0 && estimatedTransitionCostUsd > 0
      ? estimatedTransitionCostUsd / annualTotalSavingsUsd
      : null;

  const notes =
    matchedOption?.notes ??
    (transitionType === 'SAME_REFRIGERANT'
      ? 'Leak repair retaining existing refrigerant.'
      : 'Requires full equipment replacement per EPA SNAP safety compatibility.');

  return {
    applianceId: appliance.id,
    fromRefrigerantId: fromSpec.id,
    toRefrigerantId: toSpec.id,
    transitionType,
    currentChargeLbs,
    projectedChargeLbs,
    currentGwpAr4: fromSpec.gwpAr4,
    targetGwpAr4: toSpec.gwpAr4,
    baselineLeakRatePct,
    targetLeakRatePct,
    annualLeakLbsBefore,
    annualLeakLbsAfter,
    annualCo2eBeforeMt,
    annualCo2eAfterMt,
    annualCo2eSavedMt,
    annualRefrigerantCostBeforeUsd,
    annualRefrigerantCostAfterUsd,
    annualTotalSavingsUsd,
    estimatedTransitionCostUsd,
    simplePaybackYears,
    notes,
  };
}
