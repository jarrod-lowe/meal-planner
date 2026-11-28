/** The holiday's sections (DESIGN §7.2), in navigation order. */
export const holidaySections = ['overview', 'plan', 'trips', 'stock', 'people'] as const;

export type HolidaySection = (typeof holidaySections)[number];

/**
 * The section a holiday route belongs to, for the nav's `current`: the meal
 * editor is part of Plan, an ingredient's history part of Stock, and a trip's
 * page part of Trips.
 */
export function sectionForRoute(routeId: string | null): HolidaySection {
  const route = routeId ?? '';
  if (route.endsWith('/people')) return 'people';
  if (route.endsWith('/stock') || route.includes('/stock/')) return 'stock';
  if (route.endsWith('/trips') || route.includes('/trips/')) return 'trips';
  if (route.endsWith('/plan') || route.includes('/meals/')) return 'plan';
  return 'overview';
}
