// Credit card statements: which days a statement covers, when it's due, what was spent on it, and what's still
// owed. Pure, so it can be tested without the app's data. A card's spending is the transactions marked with it:
// expenses add to the statement, refunds (income marked with the card) take off.
import { addDays, addMonths, daysBetween, pad } from './dates.ts';

export interface CardLike { id: string; close_day: number; due_day: number; credit_limit: number; paid_until: string }
export interface CardTx { date: string; amount: number; card_id?: string; transfer_id?: string }

export interface Statement {
  from: string;
  to: string;
  due: string;
  /** Spent on the card in it (minor units, refunds taken off). */
  total: number;
  n: number;
  /** Marked paid (it ends on or before the card's paid_until). */
  paid: boolean;
}

const daysIn = (month: string) => new Date(+month.slice(0, 4), +month.slice(5, 7), 0).getDate();
/** The day `day` of a month, or its last day when the month is shorter. */
export const dayOf = (month: string, day: number) => `${month}-${pad(Math.min(Math.max(1, day), daysIn(month)))}`;

/** The statement a date falls in: from the day after the previous closing day to the next closing day. */
export function statementOf(date: string, closeDay: number) {
  const m = date.slice(0, 7), close = dayOf(m, closeDay);
  const to = date <= close ? close : dayOf(addMonths(m, 1), closeDay);
  return { from: addDays(dayOf(addMonths(to.slice(0, 7), -1), closeDay), 1), to };
}

/** When a statement ending on `to` is due: the next due day after it closes. */
export function dueOf(to: string, dueDay: number) {
  const m = to.slice(0, 7), same = dayOf(m, dueDay);
  return same > to ? same : dayOf(addMonths(m, 1), dueDay);
}

/** Spent on a card between two dates (inclusive), refunds taken off, and how many transactions. */
export function spentOn(txs: readonly CardTx[], cardId: string, from: string, to: string) {
  let total = 0, n = 0;
  for (const t of txs) if (t.card_id === cardId && !t.transfer_id && t.date >= from && t.date <= to) { total -= t.amount; n++; }
  return { total, n };
}

function statement(card: CardLike, txs: readonly CardTx[], span: { from: string; to: string }): Statement {
  return { ...span, due: dueOf(span.to, card.due_day), ...spentOn(txs, card.id, span.from, span.to), paid: !!card.paid_until && span.to <= card.paid_until };
}

/** The statement before one. */
export const previous = (s: { from: string }, closeDay: number) => statementOf(addDays(s.from, -1), closeDay);

/** Where a card stands today: the statement running now, the last one that closed, older ones, and what's owed. */
export function cardStatus(card: CardLike, txs: readonly CardTx[], today: string, history = 6) {
  const cur = statementOf(today, card.close_day), current = statement(card, txs, cur);
  const closed: Statement[] = [];
  for (let s = previous(cur, card.close_day); closed.length < history; s = previous(s, card.close_day)) closed.push(statement(card, txs, s));
  const last = closed[0];
  // owed: everything spent after the newest paid statement, the running one included
  const owed = spentOn(txs, card.id, card.paid_until ? addDays(card.paid_until, 1) : '0000-00-00', '9999-12-31').total;
  const toDue = daysBetween(today, last.due);
  return {
    current, last, closed, owed,
    /** Part of the limit in use (0–1+), or null without a limit. */
    used: card.credit_limit > 0 ? Math.max(0, owed) / card.credit_limit : null,
    /** Days until the last statement is due (negative once it's late). */
    toDue,
    /** The last statement still needs paying: something spent, not marked paid. */
    unpaid: !last.paid && last.total > 0,
  };
}

/** A new card's paid_until: older statements are paid, and the last one too once its due date has passed. */
export function startPaidUntil(closeDay: number, dueDay: number, today: string) {
  const last = previous(statementOf(today, closeDay), closeDay);
  return today > dueOf(last.to, dueDay) ? last.to : addDays(last.from, -1);
}
