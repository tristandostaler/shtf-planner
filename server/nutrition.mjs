// Daily energy needs (kcal) for household members, from age, weight and species.
// Pure functions: no database access. calc.mjs feeds them member rows.
//
// People
//   Age >= 1 year: Schofield equations (FAO/WHO/UNU 1985) for basal metabolic rate from weight, by sex and
//   age band, times a physical-activity level (PAL). They cover children through seniors from weight alone.
//   Age < 1 year: IOM (2005) estimated energy requirement for infants, (89 x kg - 100) + energy for growth.
//   Sex not given: the average of the male and female result.
// Dogs and cats
//   Resting energy requirement RER = 70 x kg^0.75 (WSAVA / AAHA / NRC), times a life-stage and activity factor.
//   Dogs: puppies under 4 months x3.0, 4 to 12 months x2.0, adults x1.4 / 1.6 / 2.0 (low / moderate / high).
//   Cats: kittens under 4 months x2.5, 4 to 12 months x2.0, adults x1.0 / 1.2 / 1.6.
// Other pets
//   There is no single formula for rabbits, rodents, birds or reptiles. Kleiber's law (70 x kg^0.75) times
//   1.5 / 2.0 / 2.5 is a rough mammal estimate; set calories_per_day by hand for anything else.

export const PEOPLE_KINDS = ['adult', 'senior', 'teen', 'child', 'infant'];
export const PET_KINDS = ['dog', 'cat', 'other_pet'];
export const ACTIVITY_LEVELS = ['low', 'moderate', 'high'];

const PAL = { low: 1.4, moderate: 1.55, high: 1.75 };
const DOG_FACTOR = { low: 1.4, moderate: 1.6, high: 2.0 };
const CAT_FACTOR = { low: 1.0, moderate: 1.2, high: 1.6 };
const OTHER_FACTOR = { low: 1.5, moderate: 2.0, high: 2.5 };

// Schofield BMR in kcal/day = a x kg + b, per age band [upper bound in years, a, b].
const SCHOFIELD = {
  male: [[3, 59.512, -30.4], [10, 22.706, 504.3], [18, 17.686, 658.2], [30, 15.057, 692.2], [60, 11.472, 873.1], [Infinity, 11.711, 587.7]],
  female: [[3, 58.317, -31.1], [10, 20.315, 485.9], [18, 13.384, 692.6], [30, 14.818, 486.6], [60, 8.126, 845.6], [Infinity, 9.082, 658.5]],
};

// A representative age for a kind, used when only the kind is known.
const KIND_AGE_YEARS = { infant: 0.5, child: 7, teen: 15, adult: 35, senior: 70 };

/** Whole months between a YYYY-MM-DD birth date and `at`; null if missing, malformed or in the future. */
export function ageMonthsFrom(birthDate, at) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(birthDate || ''));
  const t = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(at || ''));
  if (!m || !t) return null;
  const months = (t[1] - m[1]) * 12 + (t[2] - m[2]) - (Number(t[3]) < Number(m[3]) ? 1 : 0);
  return months >= 0 ? months : null;
}

/** Age in whole months: from the birth date, else the legacy whole-years `age` field, else null. */
export function memberAgeMonths(m, at) {
  const fromDob = ageMonthsFrom(m.birth_date, at);
  if (fromDob != null) return fromDob;
  return Number.isFinite(m.age) && m.age >= 0 ? Math.round(m.age * 12) : null;
}

/** Life stage of a person from their age; pets keep their kind. Without an age the stored kind stands. */
export function effectiveKind(m, ageMonths) {
  if (PET_KINDS.includes(m.kind) || ageMonths == null) return m.kind;
  const y = ageMonths / 12;
  return y < 2 ? 'infant' : y < 13 ? 'child' : y < 18 ? 'teen' : y >= 65 ? 'senior' : 'adult';
}

function schofieldBmr(sex, ageYears, kg) {
  const row = (t) => t.find(([max]) => ageYears < max);
  const f = (s) => { const [, a, b] = row(SCHOFIELD[s]); return a * kg + b; };
  return sex === 'male' || sex === 'female' ? f(sex) : (f('male') + f('female')) / 2;
}

function personKcal(m, kind, ageMonths, kg) {
  const months = ageMonths ?? Math.round(KIND_AGE_YEARS[kind] * 12);
  if (months < 12) return (89 * kg - 100) + (months < 4 ? 175 : months < 7 ? 56 : 22);
  return schofieldBmr(String(m.sex || '').toLowerCase(), months / 12, kg) * (PAL[m.activity] ?? PAL.moderate);
}

function petKcal(kind, activity, ageMonths, kg) {
  const rer = 70 * kg ** 0.75;
  const a = ACTIVITY_LEVELS.includes(activity) ? activity : 'moderate';
  if (kind === 'dog') return rer * (ageMonths == null || ageMonths >= 12 ? DOG_FACTOR[a] : ageMonths < 4 ? 3.0 : 2.0);
  if (kind === 'cat') return rer * (ageMonths == null || ageMonths >= 12 ? CAT_FACTOR[a] : ageMonths < 4 ? 2.5 : 2.0);
  return rer * OTHER_FACTOR[a];
}

/**
 * Daily kcal for one member, with where the number came from:
 * 'override' (calories_per_day set by hand), 'formula' (weight is known) or 'default' (kind default).
 */
export function memberKcal(m, kindDefaultKcal, at) {
  const ageMonths = memberAgeMonths(m, at);
  const kind = effectiveKind(m, ageMonths);
  if (m.calories_per_day) return { kcal: m.calories_per_day, basis: 'override', kind, ageMonths };
  const kg = Number(m.weight_kg);
  if (kg > 0 && kg < 1000) {
    const raw = PET_KINDS.includes(kind) ? petKcal(kind, m.activity, ageMonths, kg) : personKcal(m, kind, ageMonths, kg);
    if (Number.isFinite(raw) && raw > 0) return { kcal: Math.round(raw / 10) * 10, basis: 'formula', kind, ageMonths };
  }
  return { kcal: kindDefaultKcal, basis: 'default', kind, ageMonths };
}
