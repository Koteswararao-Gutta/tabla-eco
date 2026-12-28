import type { CateringOrder, WithId } from '@shared/data';

/** How many completed orders Recall offers. Older ones are in the Calendar. */
export const RECALL_MAX = 10;

/** The orders completed last, newest first. */
export function recentlyCompleted(orders: WithId<CateringOrder>[], max = RECALL_MAX): WithId<CateringOrder>[] {
  return orders
    .filter((o) => o.status === 'completed' && !!o.completedAt)
    .sort((a, b) => b.completedAt! - a.completedAt!)
    .slice(0, max);
}
