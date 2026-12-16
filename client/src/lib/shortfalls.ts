/** Where a shortfall row (from /api/dashboard or /api/shortfalls) is fixed: the record's edit form, or the page with that need. */
export function shortfallHref(x: { source?: { collection: string; id: number }; kind?: string }): string {
  if (x.source?.collection === 'inventory') return `/supplies?edit=${x.source.id}`;
  if (x.source?.collection === 'medications') return `/household?med=${x.source.id}`;
  switch (x.kind) {
    case 'water': return '/supplies?kind=water';
    case 'food': return '/supplies?kind=food';
    case 'batteries': case 'fuel': return '/power';
    case 'cash': return '/cash';
    default: return '/supplies?below=1';
  }
}
