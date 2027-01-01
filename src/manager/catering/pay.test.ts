import { describe, expect, it } from 'vitest';
import { balance, depositError, depositTotal, fullAmountError, isPaid, NO_PAY, paidSoFar, payFrom, payLabel, readyOrders, staffNames, unpaidDone, type Pay } from './pay';

const dep = (amount: number) => ({ amount, method: 'cash' as const, takenBy: 'Siri', at: 1 });
const pay = (p: Partial<Pay>): Pay => ({ ...NO_PAY, ...p });

describe('payFrom', () => {
  it('reads older docs (amount and paid only) and missing docs', () => {
    expect(payFrom(undefined)).toEqual(NO_PAY);
    expect(payFrom({ amount: 200, paid: true, updatedAt: 1 })).toEqual({ ...NO_PAY, amount: 200, paid: true });
  });
  it('drops bad deposits and unknown methods', () => {
    const p = payFrom({ amount: 300, deposits: [dep(100), { amount: 0 } as never, null as never], method: 'bitcoin' as never, takenBy: '  ', updatedAt: 1 });
    expect(p.deposits).toEqual([dep(100)]);
    expect(p.method).toBeNull();
    expect(p.takenBy).toBeNull();
  });
});

describe('balance', () => {
  it('is the amount minus deposits, 0 once paid, null without an amount', () => {
    expect(balance(pay({ amount: 300, deposits: [dep(100), dep(50.5)] }))).toBe(149.5);
    expect(depositTotal(pay({ deposits: [dep(0.1), dep(0.2)] }))).toBe(0.3);
    expect(balance(pay({ amount: 300, paid: true }))).toBe(0);
    expect(balance(pay({ amount: null, deposits: [dep(100)] }))).toBeNull();
    expect(balance(pay({ amount: 100, deposits: [dep(150)] }))).toBe(0);
  });
});

describe('payLabel', () => {
  it('labels the card', () => {
    expect(payLabel({ amount: 200, paid: true })).toBe('$200 · Paid');
    expect(payLabel({ amount: 200, paid: false })).toBe('$200 · Unpaid');
    expect(payLabel({ amount: null, paid: true })).toBe('Paid');
    expect(payLabel({ amount: null, paid: false })).toBe('');
    expect(payLabel(undefined)).toBe('');
    expect(payLabel(pay({ amount: 300, deposits: [dep(100)] }))).toBe('$300 · $200 owed');
    expect(payLabel(pay({ amount: null, deposits: [dep(100)] }))).toBe('$100 paid so far');
  });
});

describe('depositError', () => {
  const p = pay({ amount: 300, deposits: [dep(100)] });
  it('needs an amount below what is still owed', () => {
    expect(depositError('', p)).toMatch(/how much/);
    expect(depositError('0', p)).toMatch(/how much/);
    expect(depositError('abc', p)).toMatch(/like 100 or 100.50/);
    expect(depositError('250', p)).toMatch(/more than the \$200/);
    expect(depositError('200', p)).toMatch(/whole balance/);
    expect(depositError('$150.50', p)).toBe('');
    expect(depositError('5000', pay({}))).toBe(''); // no amount set: any deposit
  });
});

describe('staffNames', () => {
  it('lists active people from the Staff tab', () => {
    const config = { people: [{ id: 'a', name: 'Siri', active: true }, { id: 'b', name: 'Old', active: false }, { id: 'c', name: ' Tarun ' }], settings: {}, special: {} };
    expect(staffNames(config)).toEqual(['Siri', 'Tarun']);
  });
  it("uses the planner's starting staff before anything is saved", () => {
    expect(staffNames(null)).toContain('Siri');
    expect(staffNames(null).length).toBeGreaterThan(3);
  });
});

describe('unpaidDone', () => {
  const orders = [
    { id: '1', status: 'completed', dueAt: 30 },
    { id: '2', status: 'completed', dueAt: 10 },
    { id: '3', status: 'open', dueAt: 5 },
    { id: '4', status: 'completed', dueAt: 20 },
  ];
  it('lists finished orders not paid in full, soonest first', () => {
    const pays: Record<string, Pay> = { '4': pay({ paid: true }), '2': pay({ amount: 100, deposits: [dep(50)] }) };
    expect(unpaidDone(orders, (id) => pays[id] ?? NO_PAY)?.map((o) => o.id)).toEqual(['2', '1']);
  });
  it('waits while payments load', () => {
    expect(unpaidDone(orders, () => undefined)).toBeNull();
  });
  it('leaves out cancelled and deleted orders', () => {
    const more = [...orders, { id: '5', status: 'cancelled', dueAt: 1 }, { id: '6', status: 'completed', dueAt: 2, deletedAt: 9 }];
    expect(unpaidDone(more, () => NO_PAY)?.map((o) => o.id)).toEqual(['2', '4', '1']);
  });
});

describe('deposits that add up to the full amount', () => {
  const full = pay({ amount: 300, deposits: [dep(100), dep(200)] });
  it('count as paid', () => {
    expect(isPaid(full)).toBe(true);
    expect(isPaid(pay({ amount: 300, deposits: [dep(100)] }))).toBe(false);
    expect(isPaid(pay({ amount: null, deposits: [dep(100)] }))).toBe(false);
    expect(isPaid(pay({ amount: 0 }))).toBe(false);
    expect(payLabel(full)).toBe('$300 · Paid');
  });
  it('are not in the Unpaid list', () => {
    const orders = [{ id: 'a', status: 'completed', dueAt: 1 }];
    expect(unpaidDone(orders, () => full)).toEqual([]);
  });
});

describe('depositError wording', () => {
  it('asks for an amount like 100 without "leave it empty"', () => {
    expect(depositError('abc', pay({ amount: 300 }))).toBe('Please enter an amount like 100 or 100.50.');
  });
});

describe('paidSoFar', () => {
  it('is the whole amount once paid in full, else the deposits', () => {
    expect(paidSoFar(pay({ amount: 500, paid: true }))).toBe(500);
    expect(paidSoFar(pay({ amount: 500, paid: true, deposits: [dep(100)] }))).toBe(500);
    expect(paidSoFar(pay({ amount: 500, deposits: [dep(100)] }))).toBe(100);
    expect(paidSoFar(pay({ amount: null, paid: true, deposits: [dep(50)] }))).toBe(50);
    expect(paidSoFar(pay({ amount: 500 }))).toBe(0);
  });
});

describe('fullAmountError (Paid in full on an order with no amount)', () => {
  it('asks for the amount, checks the format and that it covers what was already paid', () => {
    expect(fullAmountError('', 0)).toBe('Please enter the order amount.');
    expect(fullAmountError('0', 0)).toBe('Please enter the order amount.');
    expect(fullAmountError('abc', 0)).toMatch(/like 200/);
    expect(fullAmountError('50', 100)).toMatch(/less than the \$100 already paid/);
    expect(fullAmountError('$850', 200)).toBe('');
  });
});

describe('readyOrders', () => {
  // Arizona is UTC-7, so its midnight is 07:00 UTC.
  const az = (day: number, h: number) => Date.UTC(2026, 11, day, h + 7);
  const o = (id: string, dueAt: number, completedAt: number | null, status = 'completed') => ({ id, status, dueAt, completedAt });
  const ids = (orders: ReturnType<typeof o>[], now: number, pays: Record<string, Pay> = {}) => readyOrders(orders, now, (id) => pays[id] ?? NO_PAY).map((x) => x.id);

  it('keeps an unpaid finished order until midnight in Arizona', () => {
    const list = [o('a', az(10, 17), az(10, 16))];
    expect(ids(list, az(10, 23))).toEqual(['a']);
    expect(ids(list, az(11, 0) - 1)).toEqual(['a']);
    expect(ids(list, az(11, 0))).toEqual([]);
  });
  it('keeps one finished the evening before until the end of its pickup day, and a late one until tonight', () => {
    const list = [o('early', az(11, 12), az(10, 20)), o('late', az(9, 12), az(11, 9))];
    expect(ids(list, az(11, 10))).toEqual(['late', 'early']);
    expect(ids(list, az(12, 0))).toEqual([]);
  });
  it('lets it go once paid after it was finished, in full or by deposits', () => {
    const list = [o('full', az(10, 17), az(10, 16)), o('dep', az(10, 18), az(10, 16)), o('part', az(10, 19), az(10, 16))];
    const at = az(10, 17);
    const pays = { full: pay({ paid: true, paidAt: at }), dep: pay({ amount: 100, deposits: [{ ...dep(40), at: az(9, 9) }, { ...dep(60), at }] }), part: pay({ amount: 100, deposits: [{ ...dep(40), at }] }) };
    expect(ids(list, az(10, 20), pays)).toEqual(['part']);
  });
  it('keeps one paid before it was finished until the end of the day', () => {
    const list = [o('pre', az(10, 17), az(10, 16))];
    const pays = { pre: pay({ paid: true, paidAt: az(8, 12) }) };
    expect(ids(list, az(10, 20), pays)).toEqual(['pre']);
    expect(ids(list, az(11, 0), pays)).toEqual([]);
  });
  it('leaves out open and cancelled orders, and shows the day\'s orders while payments load', () => {
    const list = [o('open', az(10, 17), null, 'open'), o('off', az(10, 17), null, 'cancelled'), o('a', az(10, 17), az(10, 16))];
    expect(readyOrders(list, az(10, 18), () => undefined).map((x) => x.id)).toEqual(['a']);
  });
});
