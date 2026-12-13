// Budgets: monthly limits per expense category, and how each month went.
import { defineView } from '../app/router.ts';
import { budgetRows, monthNav, scopePicker } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import { ui } from '../state/ui.ts';
import '../editors/budget.ts';

defineView('budgets', {
  noFab: true,
  html() {
    const m = ui.budgetMonth;
    return `<div class="page-head"><h1>Budgets</h1>${phoneSync()}${scopePicker()}<button class="btn primary" data-action="new-budget">+ Budget</button></div>
    <div class="toolbar">${monthNav(m, 'budget-month')}</div>
    <div class="card"><p class="muted small" style="margin-top:0">Monthly limits per expense category, in its account’s currency. A group’s budget counts its sub-categories. Tap one to edit.</p>${budgetRows(m)}</div>`;
  },
});
