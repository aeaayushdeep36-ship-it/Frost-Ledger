import type { RefrigerantSpec, RetrofitOption, TransitionType } from './types';

const LB_TO_MT = 0.00045359237;

export const REFRIGERANTS: Readonly<Record<string, RefrigerantSpec>> = {
  'R-507A': {
    id: 'R-507A',
    name: 'R-507A (HFC-125/143a)',
    gwpAr4: 3985,
    safetyClass: 'A1',
    substanceClass: 'HFC',
    coveredByPart84: true,
    wholesaleUsdPerLb: 18.9,
    wholesaleRangeUsd: [15.8, 22.0],
    notes: 'High-GWP azeotropic HFC blend common in low- and medium-temperature commercial refrigeration.',
  },
  'R-404A': {
    id: 'R-404A',
    name: 'R-404A (HFC-125/143a/134a)',
    gwpAr4: 3922,
    safetyClass: 'A1',
    substanceClass: 'HFC',
    coveredByPart84: true,
    wholesaleUsdPerLb: 13.75,
    wholesaleRangeUsd: [11.0, 16.5],
    notes: 'High-GWP HFC blend widely used in supermarket racks and walk-in refrigeration.',
  },
  'R-410A': {
    id: 'R-410A',
    name: 'R-410A (HFC-32/125)',
    gwpAr4: 2088,
    safetyClass: 'A1',
    substanceClass: 'HFC',
    coveredByPart84: true,
    wholesaleUsdPerLb: 10.5,
    wholesaleRangeUsd: [8.5, 12.5],
    notes: 'Legacy comfort cooling HFC blend; A2L replacements require new equipment under EPA SNAP.',
  },
  'R-22': {
    id: 'R-22',
    name: 'R-22 (HCFC-22)',
    gwpAr4: 1810,
    safetyClass: 'A1',
    substanceClass: 'ODS',
    coveredByPart84: false,
    wholesaleUsdPerLb: 36.5,
    wholesaleRangeUsd: [28.0, 45.0],
    notes: 'Ozone-depleting substance regulated under CAA Section 608 (50-lb threshold), not 40 CFR Part 84.',
  },
  'R-407C': {
    id: 'R-407C',
    name: 'R-407C (HFC-32/125/134a)',
    gwpAr4: 1774,
    safetyClass: 'A1',
    substanceClass: 'HFC',
    coveredByPart84: true,
    wholesaleUsdPerLb: 12.25,
    wholesaleRangeUsd: [10.5, 14.0],
    notes: 'Common A1 HFC field-retrofit substitute for R-22 air conditioning systems.',
  },
  'R-134a': {
    id: 'R-134a',
    name: 'R-134a (HFC-134a)',
    gwpAr4: 1430,
    safetyClass: 'A1',
    substanceClass: 'HFC',
    coveredByPart84: true,
    wholesaleUsdPerLb: 12.0,
    wholesaleRangeUsd: [10.0, 14.0],
    notes: 'Medium-temperature refrigeration, chiller, and transport HFC.',
  },
  'R-449A': {
    id: 'R-449A',
    name: 'R-449A (Opteon XP40)',
    gwpAr4: 1396,
    safetyClass: 'A1',
    substanceClass: 'HFC_HFO_BLEND',
    coveredByPart84: true,
    wholesaleUsdPerLb: 16.75,
    wholesaleRangeUsd: [14.5, 19.0],
    notes: 'A1 HFC/HFO retrofit blend for R-404A and R-507A refrigeration systems.',
  },
  'R-448A': {
    id: 'R-448A',
    name: 'R-448A (Solstice N40)',
    gwpAr4: 1386,
    safetyClass: 'A1',
    substanceClass: 'HFC_HFO_BLEND',
    coveredByPart84: true,
    wholesaleUsdPerLb: 14.0,
    wholesaleRangeUsd: [12.0, 16.0],
    notes: 'A1 HFC/HFO retrofit blend for R-404A and R-507A refrigeration systems.',
  },
  'R-32': {
    id: 'R-32',
    name: 'R-32 (HFC-32)',
    gwpAr4: 675,
    safetyClass: 'A2L',
    substanceClass: 'HFC',
    coveredByPart84: true,
    wholesaleUsdPerLb: 13.75,
    wholesaleRangeUsd: [11.5, 16.0],
    notes: 'Lower-GWP A2L HFC for new comfort cooling equipment; prohibited for A1 field retrofits.',
  },
  'R-513A': {
    id: 'R-513A',
    name: 'R-513A (Opteon XP10)',
    gwpAr4: 630,
    safetyClass: 'A1',
    substanceClass: 'HFC_HFO_BLEND',
    coveredByPart84: true,
    wholesaleUsdPerLb: 25.0,
    wholesaleRangeUsd: [22.0, 28.0],
    notes: 'Azeotropic A1 HFC/HFO field-retrofit substitute for R-134a chillers and medium-temp systems.',
  },
  'R-450A': {
    id: 'R-450A',
    name: 'R-450A (Solstice N13)',
    gwpAr4: 601,
    safetyClass: 'A1',
    substanceClass: 'HFC_HFO_BLEND',
    coveredByPart84: true,
    wholesaleUsdPerLb: 22.0,
    wholesaleRangeUsd: [19.0, 25.0],
    notes: 'Near-azeotropic A1 HFC/HFO field-retrofit substitute for R-134a systems.',
  },
  'R-454B': {
    id: 'R-454B',
    name: 'R-454B (Opteon XL41)',
    gwpAr4: 465,
    safetyClass: 'A2L',
    substanceClass: 'HFC_HFO_BLEND',
    coveredByPart84: true,
    wholesaleUsdPerLb: 26.25,
    wholesaleRangeUsd: [22.5, 30.0],
    notes: 'Lower-GWP A2L HFC/HFO blend for new comfort cooling equipment; prohibited for A1 field retrofits.',
  },
  'R-454C': {
    id: 'R-454C',
    name: 'R-454C (Opteon XL20)',
    gwpAr4: 146,
    safetyClass: 'A2L',
    substanceClass: 'HFC_HFO_BLEND',
    coveredByPart84: true,
    wholesaleUsdPerLb: 22.5,
    wholesaleRangeUsd: [20.0, 25.0],
    notes: 'Ultra-low-GWP A2L HFC/HFO blend for new commercial refrigeration equipment.',
  },
  'R-290': {
    id: 'R-290',
    name: 'R-290 (Propane)',
    gwpAr4: 3.3,
    safetyClass: 'A3',
    substanceClass: 'NATURAL',
    coveredByPart84: false,
    wholesaleUsdPerLb: 19.0,
    wholesaleRangeUsd: [15.0, 23.0],
    notes: 'Natural A3 hydrocarbon refrigerant (GWP <= 53); excluded from 40 CFR Part 84.',
  },
  'R-744': {
    id: 'R-744',
    name: 'R-744 (Carbon Dioxide)',
    gwpAr4: 1,
    safetyClass: 'A1',
    substanceClass: 'NATURAL',
    coveredByPart84: false,
    wholesaleUsdPerLb: 3.5,
    wholesaleRangeUsd: [2.0, 5.0],
    notes: 'Natural A1 refrigerant (GWP = 1); excluded from 40 CFR Part 84 and requires CO2-rated equipment.',
  },
};

const R404A_R507A_OPTIONS: readonly RetrofitOption[] = [
  {
    targetId: 'R-448A',
    transitionType: 'FIELD_RETROFIT',
    chargeRatio: 0.95,
    notes: 'EPA SNAP-approved A1 field retrofit with POE oil and expansion valve adjustment.',
  },
  {
    targetId: 'R-449A',
    transitionType: 'FIELD_RETROFIT',
    chargeRatio: 0.95,
    notes: 'EPA SNAP-approved A1 field retrofit with POE oil and expansion valve adjustment.',
  },
  {
    targetId: 'R-454C',
    transitionType: 'EQUIPMENT_REPLACEMENT',
    chargeRatio: 0.95,
    notes: 'A2L refrigerant cannot be field-retrofitted into existing A1 equipment under EPA SNAP.',
  },
  {
    targetId: 'R-744',
    transitionType: 'EQUIPMENT_REPLACEMENT',
    chargeRatio: 0.75,
    notes: 'Transcritical or cascade CO2 requires dedicated high-pressure equipment replacement.',
  },
];

const RETROFIT_OPTIONS: Readonly<Record<string, readonly RetrofitOption[]>> = {
  'R-404A': R404A_R507A_OPTIONS,
  'R-507A': R404A_R507A_OPTIONS,
  'R-410A': [
    {
      targetId: 'R-454B',
      transitionType: 'EQUIPMENT_REPLACEMENT',
      chargeRatio: 0.92,
      notes: 'EPA SNAP prohibits field retrofitting A2L R-454B into existing A1 R-410A systems.',
    },
    {
      targetId: 'R-32',
      transitionType: 'EQUIPMENT_REPLACEMENT',
      chargeRatio: 0.85,
      notes: 'EPA SNAP prohibits field retrofitting A2L R-32 into existing A1 R-410A systems.',
    },
  ],
  'R-134a': [
    {
      targetId: 'R-513A',
      transitionType: 'FIELD_RETROFIT',
      chargeRatio: 1.0,
      notes: 'EPA SNAP-approved A1 azeotropic field retrofit for R-134a.',
    },
    {
      targetId: 'R-450A',
      transitionType: 'FIELD_RETROFIT',
      chargeRatio: 1.0,
      notes: 'EPA SNAP-approved A1 field retrofit for R-134a.',
    },
    {
      targetId: 'R-290',
      transitionType: 'EQUIPMENT_REPLACEMENT',
      chargeRatio: 0.4,
      notes: 'A3 flammable hydrocarbon requires dedicated new equipment with strict charge limits.',
    },
    {
      targetId: 'R-744',
      transitionType: 'EQUIPMENT_REPLACEMENT',
      chargeRatio: 0.75,
      notes: 'CO2 requires dedicated high-pressure equipment replacement.',
    },
  ],
  'R-22': [
    {
      targetId: 'R-407C',
      transitionType: 'FIELD_RETROFIT',
      chargeRatio: 0.95,
      notes: 'EPA SNAP-approved A1 field retrofit for R-22 requiring POE lubricant conversion.',
    },
    {
      targetId: 'R-454B',
      transitionType: 'EQUIPMENT_REPLACEMENT',
      chargeRatio: 0.9,
      notes: 'A2L refrigerant requires new equipment replacement under EPA SNAP.',
    },
  ],
};

export function getRefrigerant(id: string): RefrigerantSpec {
  const spec = Object.prototype.hasOwnProperty.call(REFRIGERANTS, id)
    ? REFRIGERANTS[id]
    : undefined;
  if (!spec) {
    throw new Error(`Unknown refrigerant ID: "${id}"`);
  }
  return spec;
}

export function getRetrofitOptions(fromId: string): readonly RetrofitOption[] {
  getRefrigerant(fromId);
  return Object.prototype.hasOwnProperty.call(RETROFIT_OPTIONS, fromId)
    ? RETROFIT_OPTIONS[fromId]
    : [];
}

export function getTransitionType(fromId: string, toId: string): TransitionType {
  getRefrigerant(fromId);
  getRefrigerant(toId);
  if (fromId === toId) {
    return 'SAME_REFRIGERANT';
  }
  const match = getRetrofitOptions(fromId).find((opt) => opt.targetId === toId);
  return match ? match.transitionType : 'EQUIPMENT_REPLACEMENT';
}

export function lbsToMetricTonsCo2e(lbs: number, gwpAr4: number): number {
  return lbs * LB_TO_MT * gwpAr4;
}
