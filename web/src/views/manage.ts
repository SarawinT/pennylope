// Categories & Accounts.
import { onClick } from '../app/actions.ts';
import { defineView, render } from '../app/router.ts';
import { icon } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import { data, inAcc } from '../data/derived.ts';
import { esc } from '../lib/dom.ts';
import { money } from '../lib/money.ts';
import { ui } from '../state/ui.ts';
import type { CategoryType } from '../types.ts';
import '../editors/account.ts';
import '../editors/card.ts';
import { cardBlock } from '../components/cards.ts';
import '../editors/category.ts';
import { scene } from '../penny/penny.ts';

defineView('manage', {
  html() {
    const { accounts, balance, usage, acc, tree, kids, cards } = data();
    if (!acc.has(ui.catAccount)) ui.catAccount = accounts.find(a => !a.archived)?.id || accounts[0]?.id || '';
    return `<div class="page-head">${scene('manage', 56)}<h1>Categories &amp; Accounts</h1>${phoneSync()}</div>
    <div class="grid cols-2">
      <div class="manage-col"><div class="card"><h2><span class="h-em">🏦</span>Accounts<span class="spacer"></span><button class="btn" data-action="edit-account">+ Account</button></h2><div class="rows">
        ${accounts.map(a => `<div class="row" data-action="edit-account" data-id="${esc(a.id)}" style="cursor:pointer"><span class="grow name">${esc(a.name)} <span class="badge">${esc(a.currency)}</span>${a.type === 'stock' ? '<span class="badge">📈 Stock</span>' : ''}${a.archived ? '<span class="badge">archived</span>' : ''}</span><span class="num">${money(balance.get(a.id) || 0, a.currency)}</span></div>`).join('')}
      </div></div>
      <div class="card"><h2><span class="h-em">💳</span>Credit cards<span class="spacer"></span><button class="btn" data-action="edit-card">+ Card</button></h2>
        ${cards.length ? `<div class="cc-list">${cards.map(k => cardBlock(k, true)).join('')}</div>` : '<p class="muted small" style="margin:0">Add a card, then mark transactions <b>Paid with</b> it when you add them, to see what you put on it each statement, when it\'s due and how much of the limit is used.</p>'}
      </div></div>
      <div class="card"><h2><span class="h-em">🏷️</span>Categories<span class="spacer"></span><button class="btn" data-action="edit-category">+ Category</button></h2>
        <div class="seg acc-seg" style="margin-bottom:8px" role="group" aria-label="Account">${accounts.map(a => `<button data-action="cat-account" data-id="${esc(a.id)}" class="t-acc ${ui.catAccount === a.id ? 'on' : ''}">${esc(a.name)}</button>`).join('')}</div>
        <div class="seg seg-full" style="margin-bottom:8px">${(['expense', 'income'] as const).map(k => `<button data-action="cat-type" data-type="${k}" class="t-${k.slice(0, 3)} ${ui.catType === k ? 'on' : ''}">${k === 'expense' ? 'Expense' : 'Income'}</button>`).join('')}</div>
        <div class="rows">${tree.filter(({ c }) => c.type === ui.catType && inAcc(c, ui.catAccount)).map(({ c, depth }) => `<div class="row ${depth ? 'child-row' : ''}" data-action="edit-category" data-id="${esc(c.id)}" style="cursor:pointer">
          ${depth ? '<span class="tree-line" aria-hidden="true">↳</span>' : ''}<span class="tx" style="padding:0;border:0;grid-template-columns:40px;width:auto">${icon(c)}</span><span class="grow name">${esc(c.name)}${!depth && kids.has(c.id) ? `<span class="badge">${kids.get(c.id)!.length} sub</span>` : ''}</span><span class="muted small">${usage.get(c.id) || 0} tx</span></div>`).join('')}</div>
      </div>
    </div>`;
  },
});

onClick('cat-type', el => { ui.catType = el.dataset.type as CategoryType; render(); });
onClick('cat-account', el => { ui.catAccount = el.dataset.id!; render(); });
