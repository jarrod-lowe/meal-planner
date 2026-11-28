import { describe, expect, it } from 'vitest';
import { sectionForRoute } from './holiday-sections.js';

describe('sectionForRoute', () => {
  it('names each section’s routes', () => {
    expect(sectionForRoute('/holidays/[holidayId]')).toBe('overview');
    expect(sectionForRoute('/holidays/[holidayId]/plan')).toBe('plan');
    expect(sectionForRoute('/holidays/[holidayId]/meals/[mealId]')).toBe('plan');
    expect(sectionForRoute('/holidays/[holidayId]/stock')).toBe('stock');
    expect(sectionForRoute('/holidays/[holidayId]/stock/[ingredientId]')).toBe('stock');
    expect(sectionForRoute('/holidays/[holidayId]/people')).toBe('people');
  });

  it('marks Trips current on both trip routes', () => {
    expect(sectionForRoute('/holidays/[holidayId]/trips')).toBe('trips');
    expect(sectionForRoute('/holidays/[holidayId]/trips/[tripId]')).toBe('trips');
  });

  it('falls back to Overview', () => {
    expect(sectionForRoute(null)).toBe('overview');
  });
});
