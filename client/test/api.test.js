import { describe, expect, it } from 'vitest';
import { formatQuantity } from '../src/api.js';

describe('formatQuantity', () => {
  it('formats fractional stock with a unit', () => {
    expect(formatQuantity(12.345, 'кг')).toBe('12,345 кг');
  });
});

