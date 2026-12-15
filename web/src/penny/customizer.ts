// Settings → Your secretary: build your own Penny. Collapsed until you choose Customize; changes stay in a
// draft (ui.pennyDraft) until Save, which writes them to synced settings so every device matches.
import { onClick, onInput } from '../app/actions.ts';
import { render } from '../app/router.ts';
import { toast } from '../components/toast.ts';
import { $maybe, esc } from '../lib/dom.ts';
import { ui } from '../state/ui.ts';
import { DEFAULT, normalize, OPTIONS, pennySVG, random, type Mood, type Part, type PennyConfig } from './avatar.ts';
import { ava, penny, setPenny } from './penny.ts';

const MOODS: [Mood, string][] = [['hello', 'Hello'], ['noted', 'Noted'], ['shocked', 'Heads-up'], ['happy', 'Well done']];

const isDirty = () => !!ui.pennyDraft && JSON.stringify(normalize(ui.pennyDraft)) !== JSON.stringify(penny());
const stateText = (dirty: boolean) => (dirty ? 'Unsaved changes' : 'No changes yet');

export function pennyCard() {
  if (!ui.pennyDraft) {
    const S = penny();
    return `<div class="card span-2"><h2><span class="h-em">🪪</span>Your secretary</h2>
      <div class="penny-summary">${ava('hello', 56)}
        <div class="grow"><div class="name">${esc(S.name)}</div><div class="muted small">Calls you “${esc(S.callMe)}” · syncs to all your devices</div></div>
        <button class="btn" data-action="penny-open" aria-expanded="false">Customize</button></div></div>`;
  }
  const P = normalize(ui.pennyDraft), mood = ui.pennyMood, dirty = isDirty();
  const swatches = (key: Part, list: readonly (readonly [string, string, string, ...string[]])[]) =>
    `<div class="swatches" role="group" aria-label="${esc(key)}">${list.map(([v, label, hex]) =>
      `<button type="button" class="swatch ${P[key] === v ? 'on' : ''}" style="--sw:${hex}" data-action="penny-set" data-key="${key}" data-val="${v}" aria-label="${esc(label)}" aria-pressed="${P[key] === v}" title="${esc(label)}"></button>`).join('')}</div>`;
  const seg = (key: Part, list: readonly (readonly [string, string])[]) =>
    `<div class="seg" role="group" aria-label="${esc(key)}">${list.map(([v, label]) =>
      `<button type="button" class="t-acc ${P[key] === v ? 'on' : ''}" data-action="penny-set" data-key="${key}" data-val="${v}" aria-pressed="${P[key] === v}">${esc(label)}</button>`).join('')}</div>`;
  return `<div class="card span-2" id="penny-card"><h2><span class="h-em">🪪</span>Customize your secretary<span class="spacer"></span><span class="muted small" style="font-weight:500">Syncs to all your devices</span></h2>
    <div class="penny-edit">
      <div class="penny-preview">
        ${pennySVG(P, { mood, size: 168, bg: 'var(--accent-soft)', label: `${P.name}, your secretary` })}
        <div class="seg" role="group" aria-label="Preview mood">${MOODS.map(([v, l]) => `<button type="button" class="t-acc ${mood === v ? 'on' : ''}" data-action="penny-mood" data-mood="${v}">${l}</button>`).join('')}</div>
        <div class="toolbar" style="margin:0;justify-content:center"><button class="btn" data-action="penny-random">🎲 Surprise me</button><button class="btn" data-action="penny-reset">Reset</button></div>
      </div>
      <div class="penny-fields">
        <div class="two"><label class="field">Her name<input class="input" data-action="penny-text" data-key="name" value="${esc(P.name)}" maxlength="24"></label>
          <label class="field">She calls you<input class="input" data-action="penny-text" data-key="callMe" value="${esc(P.callMe)}" maxlength="24"></label></div>
        <div class="field">Face${seg('shape', OPTIONS.shape)}${swatches('face', OPTIONS.face)}</div>
        <div class="field">Hair${seg('style', OPTIONS.style)}${swatches('hair', OPTIONS.hair)}</div>
        <div class="field">Glasses${seg('glasses', OPTIONS.glasses)}</div>
        <div class="field">Blazer${swatches('outfit', OPTIONS.outfit)}</div>
        <div class="field">Accessory${seg('accessory', OPTIONS.accessory)}</div>
      </div>
    </div>
    <div class="actions penny-actions"><span class="muted small left" id="penny-state">${stateText(dirty)}</span>
      <button class="btn" data-action="penny-discard">Discard</button><button class="btn primary" data-action="penny-save" ${dirty ? '' : 'disabled'}>Save</button></div></div>`;
}

/** Change the draft and redraw the card. */
function edit(change: (draft: PennyConfig) => PennyConfig | void) {
  if (!ui.pennyDraft) return;
  ui.pennyDraft = change(ui.pennyDraft) || ui.pennyDraft;
  render();
}

onClick('penny-open', () => { ui.pennyDraft = { ...penny() }; ui.pennyMood = 'hello'; render(); });
onClick('penny-set', el => edit(d => { d[el.dataset.key as Part] = el.dataset.val!; }));
onClick('penny-mood', el => { ui.pennyMood = el.dataset.mood as Mood; render(); });
onClick('penny-random', () => edit(d => ({ ...d, ...random() })));
onClick('penny-reset', () => edit(() => ({ ...DEFAULT })));
onClick('penny-discard', () => { ui.pennyDraft = null; render(); });
onClick('penny-save', async () => {
  if (!ui.pennyDraft) return;
  const next = normalize(ui.pennyDraft);
  ui.pennyDraft = null;
  await setPenny(next);
  toast(`${next.name} is ready to work, ${next.callMe}.`, null, 'happy');
});
// typing a name updates the draft without redrawing (which would lose the cursor)
onInput('penny-text', el => {
  if (!ui.pennyDraft) return;
  ui.pennyDraft[el.dataset.key as 'name' | 'callMe'] = el.value;
  const dirty = isDirty(), st = $maybe('#penny-state'), save = $maybe<HTMLButtonElement>('[data-action="penny-save"]');
  if (st) st.textContent = stateText(dirty);
  if (save) save.disabled = !dirty;
});
