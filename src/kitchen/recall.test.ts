import { describe, expect, it } from 'vitest';
import type { CateringOrder, WithId } from '@shared/data';
import { recentlyCompleted } from './recall';

const o = (id: string, status: CateringOrder['status'], completedAt: number | null) => ({ id, status, completedAt }) as WithId<CateringOrder>;

describe('recentlyCompleted', () => {
  it('lists completed orders, the last one completed first', () => {
    expect(recentlyCompleted([o('a', 'completed', 10), o('b', 'open', null), o('c', 'completed', 30), o('d', 'completed', 20)]).map((x) => x.id)).toEqual(['c', 'd', 'a']);
  });
  it('leaves out orders with no completed time, and stops at the limit', () => {
    expect(recentlyCompleted([o('a', 'completed', null), o('b', 'completed', 1), o('c', 'completed', 2)], 1).map((x) => x.id)).toEqual(['c']);
  });
});
