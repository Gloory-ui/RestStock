import { describe, expect, it } from 'vitest';
import { allocateFefo, batchStatus } from '../src/inventory.js';

describe('allocateFefo', () => {
  it('uses the earliest batch first', () => {
    const result = allocateFefo(
      [
        { id: 2, remainingQuantity: 4, expiresAt: '2027-01-20' },
        { id: 1, remainingQuantity: 2, expiresAt: '2027-01-10' },
      ],
      3,
    );
    expect(result).toEqual([
      { batchId: 1, quantity: 2 },
      { batchId: 2, quantity: 1 },
    ]);
  });

  it('returns null without enough stock', () => {
    expect(
      allocateFefo([{ id: 1, remainingQuantity: 1, expiresAt: '2027-01-10' }], 2),
    ).toBeNull();
  });
});

describe('batchStatus', () => {
  const today = new Date('2027-01-10T12:00:00');

  it('marks expired, expiring and fresh batches', () => {
    expect(batchStatus('2027-01-09', today)).toBe('expired');
    expect(batchStatus('2027-01-13', today)).toBe('expiring');
    expect(batchStatus('2027-01-14', today)).toBe('fresh');
    expect(batchStatus(new Date('2027-01-11T00:00:00'), today)).toBe('expiring');
  });
});

