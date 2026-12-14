// Budgets & Goals: monthly limits per expense category and how each month went, then savings goals.
import { defineView, route, type View } from '../app/router.ts';
import { budgetRows, monthNav, scopePicker } from '../components/fragments.ts';
import { phoneSync } from '../components/sync-indicator.ts';
import { ui } from '../state/ui.ts';
import { goalsSection } from './goals.ts';
import '../editors/budget.ts';
import { scene } from '../penny/penny.ts';

const page: View = {
  noFab: true,
  html() {
    const m = ui.budgetMonth;
    return `<div class="page-head">${scene('budgets', 56)}<h1>Budgets &amp; Goals</h1>${phoneSync()}${scopePicker()}<button class="btn primary" data-action="new-budget">+ Budget</button></div>
    <div class="toolbar">${monthNav(m, 'budget-month')}</div>
    <div class="card"><p class="muted small" style="margin-top:0">Monthly limits per expense category, in its account’s currency. A group’s budget counts its sub-categories. Tap one to edit.</p>${budgetRows(m)}</div>
    ${goalsSection()}`;
  },
  // #/goals is the same page, opened at its goals (once on arrival; re-renders keep the scroll position)
  mount(root) {
    if (!jumpToGoals) return;
    jumpToGoals = false;
    setTimeout(() => root.querySelector('#goals')?.scrollIntoView({ block: 'start' })); // after the router's own scroll
  },
};
let jumpToGoals = route() === 'goals';
addEventListener('hashchange', () => { jumpToGoals = route() === 'goals'; }); // registered before the router's, so it runs first
defineView('budgets', page);
defineView('goals', page);
