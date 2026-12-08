// Mirrors docChecks()/docScore() in server/calc.mjs: each document only counts the checks that apply to it.
export type DocCheck = 'printed' | 'in_go_bag' | 'digital_backup' | 'in_safe';
export const DOC_CHECKS: DocCheck[] = ['printed', 'in_go_bag', 'digital_backup', 'in_safe'];
export const DOC_CHECK_LABEL: Record<DocCheck, string> = { printed: 'Printed', in_go_bag: 'Go-bag', digital_backup: 'Digital', in_safe: 'Safe' };
/** Checks a document skips. Not set = the safe is left out (it is opt-in). */
export const docSkipped = (d: any): DocCheck[] => (Array.isArray(d?.not_needed) ? d.not_needed : ['in_safe']);
export const docApplies = (d: any, k: DocCheck) => !docSkipped(d).includes(k);
