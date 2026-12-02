// Deterministic energy-requirement calculator.
// Adults (18+): Mifflin-St Jeor BMR x activity factor.
// Children (2-17): Schofield (WHO/FAO/UNU 1985, weight-only) BMR x child PAL.

const ADULT_ACTIVITY = { sedentary: 1.2, light: 1.375, moderate: 1.55, active: 1.725, very_active: 1.9 };
const CHILD_PAL = { sedentary: 1.4, light: 1.5, moderate: 1.6, active: 1.75, very_active: 1.9 };
const GOAL_FACTOR = { maintain: 1, lose: 0.85, gain: 1.1 };

// Approximate median reference body weights (kg) by age, WHO growth references.
const CHILD_REF_WEIGHT = {
  male: { 2: 12.2, 3: 14.3, 4: 16.3, 5: 18.3, 6: 20.5, 7: 22.9, 8: 25.4, 9: 28.1, 10: 31.2, 11: 34.7, 12: 39.0, 13: 44.0, 14: 49.5, 15: 54.5, 16: 58.5, 17: 61.5 },
  female: { 2: 11.5, 3: 13.9, 4: 16.1, 5: 18.2, 6: 20.2, 7: 22.4, 8: 25.0, 9: 28.2, 10: 31.9, 11: 36.0, 12: 40.5, 13: 44.5, 14: 47.5, 15: 49.5, 16: 51.0, 17: 52.0 },
};
const ADULT_REF = { male: { weight_kg: 75, height_cm: 176 }, female: { weight_kg: 62, height_cm: 163 } };

function schofield(sex, age, w) {
  if (sex === 'male') {
    if (age < 3) return 59.512 * w - 30.4;
    if (age < 10) return 22.706 * w + 504.3;
    return 17.686 * w + 658.2;
  }
  if (age < 3) return 58.317 * w - 31.1;
  if (age < 10) return 20.315 * w + 485.9;
  return 13.384 * w + 692.6;
}

const round = (x, step = 1) => Math.round(x / step) * step;

export function calculateEnergyNeeds({ sex, age, weight_kg, height_cm, activity = 'moderate', goal = 'maintain', protein_g_per_kg }) {
  if (!['male', 'female'].includes(sex)) throw new Error('sex must be "male" or "female"');
  if (!(age >= 2 && age <= 110)) throw new Error('age must be between 2 and 110');
  const assumptions = [];
  let bmr;
  let factor;
  let method;
  let weight = weight_kg;

  if (age < 18) {
    if (!weight) {
      weight = CHILD_REF_WEIGHT[sex][Math.floor(age)];
      assumptions.push(`weight not given; used reference median ${weight} kg for a ${Math.floor(age)}-year-old ${sex}`);
    }
    bmr = schofield(sex, age, weight);
    factor = CHILD_PAL[activity] ?? CHILD_PAL.moderate;
    method = 'Schofield (WHO/FAO/UNU 1985) BMR x child physical activity level';
    if (goal !== 'maintain') assumptions.push('weight-change goals are not applied to children; using maintain');
  } else {
    let height = height_cm;
    if (!weight) {
      weight = ADULT_REF[sex].weight_kg;
      assumptions.push(`weight not given; used reference adult ${sex} ${weight} kg`);
    }
    if (!height) {
      height = ADULT_REF[sex].height_cm;
      assumptions.push(`height not given; used reference adult ${sex} ${height} cm`);
    }
    bmr = 10 * weight + 6.25 * height - 5 * age + (sex === 'male' ? 5 : -161);
    factor = ADULT_ACTIVITY[activity] ?? ADULT_ACTIVITY.moderate;
    method = 'Mifflin-St Jeor BMR x activity factor';
  }

  const goalFactor = age < 18 ? 1 : GOAL_FACTOR[goal] ?? 1;
  const kcal = round(bmr * factor * goalFactor, 10);

  // Protein: explicit g/kg wins; otherwise 15% of energy (min 0.83 g/kg adults / 0.9 g/kg children).
  const minProtein = (age < 18 ? 0.9 : 0.83) * weight;
  const protein = protein_g_per_kg ? protein_g_per_kg * weight : Math.max((kcal * 0.15) / 4, minProtein);
  const fat = (kcal * 0.3) / 9;
  const carbs = Math.max((kcal - protein * 4 - fat * 9) / 4, 0);

  return {
    method,
    inputs: { sex, age, weight_kg: weight, height_cm: height_cm ?? (age >= 18 ? ADULT_REF[sex].height_cm : null), activity, goal },
    bmr_kcal: round(bmr),
    activity_factor: factor,
    goal_factor: goalFactor,
    target_kcal: kcal,
    tolerance_kcal: { min: round(kcal * 0.9), max: round(kcal * 1.1) },
    macros_g: { protein: round(protein), fat: round(fat), carbs: round(carbs), fiber_min: age < 18 ? round(age + 5) : 25 },
    assumptions,
  };
}
