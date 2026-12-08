import { getState, useMeta } from './store';

/** One editable dropdown, as /api/meta gives it. icons / counts are maps when the group supports them, else false. */
export type ChoiceGroup = {
  label: string; desc: string; fields: [string, string][]; builtin: string[]; values: string[]; customized: boolean;
  icons: false | Record<string, string>; counts: false | Record<string, string>;
};

/** Emoji for a dropdown value (supply and document categories). */
export function choiceIcon(meta: any, group: string, value: string): string {
  meta ||= getState().meta;
  const g = meta?.choices?.[group];
  return (g && typeof g.icons === 'object' && g.icons[value]) || '';
}
export const useChoiceIcon = (group: string) => {
  const meta = useMeta();
  return (value: string) => choiceIcon(meta, group, value);
};

/** What a supply category counts toward in the readiness math: water, food, fuel or batteries. */
export function countsAs(category: string, meta = getState().meta): string | undefined {
  const c = meta?.choices?.inventory_category?.counts;
  return c && typeof c === 'object' ? c[category] : undefined;
}
