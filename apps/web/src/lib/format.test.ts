import { describe, expect, it } from 'vitest';
import {
  formatCoordinate,
  formatDateTime,
  formatKm,
  formatNumber,
  formatPercent,
  formatRange,
  toDateInputValue,
} from './format';

describe('format helpers', () => {
  it('formats numbers and coordinates for the operations surface', () => {
    expect(formatNumber(1234567)).toBe('1,234,567');
    expect(formatCoordinate(106.8272, -6.1754)).toBe('6.175° S, 106.827° E');
    expect(formatCoordinate(-0.5, 0)).toBe('0.000° N, 0.500° W');
    expect(formatKm(4.25)).toBe('4.3 km');
    expect(formatKm(42.6)).toBe('43 km');
  });

  it('formats percentages safely', () => {
    expect(formatPercent(1, 4)).toBe('25%');
    expect(formatPercent(1, 0)).toBe('0%');
  });

  it('renders date ranges', () => {
    expect(formatRange(null, null)).toBe('All stored records');
    expect(formatRange('2026-11-01T00:00:00.000Z', null)).toContain('Since');
    expect(formatRange(null, '2026-11-30T00:00:00.000Z')).toContain('Until');
    expect(formatRange('2026-11-01T00:00:00.000Z', '2026-11-30T00:00:00.000Z')).toContain('to');
  });

  it('formats Jakarta time and date input values', () => {
    expect(formatDateTime('2026-11-30T10:00:00.000Z')).toContain('30 Nov 2026');
    expect(formatDateTime('2026-11-30T10:00:00.000Z')).toContain('17:00');
    expect(toDateInputValue('2026-11-30T10:00:00.000Z')).toBe('2026-11-30');
    expect(toDateInputValue(null)).toBe('');
  });
});
