// "Recall" on the open orders list: puts an order that was marked completed by mistake back on the list.
import { Sheet } from '@shared/ui';
import type { CateringOrder, WithId } from '@shared/data';
import { dayLabel, timeLabel } from '../manager/catering/orders';
import { recentlyCompleted } from './recall';

type Order = WithId<CateringOrder>;

export function RecallSheet({ orders, now, onRecall, onClose }: { orders: Order[]; now: number; onRecall: (o: Order) => void; onClose: () => void }) {
  const recent = recentlyCompleted(orders);
  return (
    <Sheet open title="Recall an order" onClose={onClose}>
      {recent.length === 0 ? (
        <p className="k-hint">No completed orders yet.</p>
      ) : (
        <div className="k-recall">
          {recent.map((o) => (
            <div key={o.id} className="k-recall-row" data-testid="kitchen-recall-row">
              <div>
                <div className="k-row-name">{o.customerName}</div>
                <div className="k-recall-when">
                  Due: {dayLabel(o.dueAt, now)}, {timeLabel(o.dueAt)}
                </div>
                <div className="k-recall-when">
                  Completed: {dayLabel(o.completedAt!, now)}, {timeLabel(o.completedAt!)}
                </div>
              </div>
              <button type="button" className="t-btn" onClick={() => onRecall(o)} aria-label={`Recall ${o.customerName}`}>
                ↺ Recall
              </button>
            </div>
          ))}
        </div>
      )}
      <button type="button" className="t-btn ghost block k-opt" onClick={onClose}>
        Close
      </button>
    </Sheet>
  );
}
