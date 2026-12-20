// Credit cards with the app's data: where each stands today, and marking a statement paid.
import { toast } from '../components/toast.ts';
import { addDays } from '../lib/dates.ts';
import { cardStatus } from '../lib/cards.ts';
import { today } from '../lib/dates.ts';
import { strip, type Card } from '../types.ts';
import * as db from './db.ts';
import { data } from './derived.ts';

/** The open cards an account's transactions can be paid with. */
export const cardsOf = (accountId: string) => data().cards.filter(c => !c.archived && c.account_id === accountId);

export const statusOf = (c: Card) => cardStatus(c, data().txs, today());
export type CardStatus = ReturnType<typeof statusOf>;

/** Mark statements paid up to and including the one ending `to`, or unmark ('' or an earlier end). Undo is offered. */
export async function setPaidUntil(c: Card, to: string, msg: string) {
  const before = c.paid_until;
  await db.put('cards', c.id, { ...strip(c), paid_until: to });
  toast(msg, { label: 'Undo', run: () => db.put('cards', c.id, { ...strip(c), paid_until: before }) });
}

/** The paid_until that unmarks a statement: the end of the one before it. */
export const beforeStatement = (from: string) => addDays(from, -1);
