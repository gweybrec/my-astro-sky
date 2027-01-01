// The live plan in the desktop's plan section (board "Bureau, plan en direct 2, compact"): the start button of tonight's
// plan and its alerts, behind one button; once started, one band over the plan (what is imaged now, the time left and
// its progress, what comes next, Passer / +10 min / Arrêter), the night, setup and location locked, and the row of the
// target being imaged lit. Everything here is refreshed in place: rebuilding the plans view would fold every plan.

import { t } from './i18n';
import { formatClock24 } from '@myastrosky/core/targets/format';
import { liveCard, type LiveOptions } from '@myastrosky/core/targets/live-plan';
import type { Plan } from '@myastrosky/core/domain/plans';
import { useLivePlanStore } from '@myastrosky/app-state/stores/live-plan';
import { pinia } from './pinia-instance';
import { showToast } from './toast';
import { markPiece } from './piece';
import chevronSvg from './icons/chevron-down.svg?raw';

/** The classes that light the row of the target being imaged. */
const CURRENT_ROW = [
  'bg-[var(--accent-fill-sm)]',
  'outline',
  'outline-1',
  'outline-[var(--border-accent)]',
];
/** The classes of a control locked while the plan is live. */
const LOCKED = ['opacity-50', 'cursor-not-allowed'];
const MERIDIAN_MINUTES = [5, 10, 15, 20, 25, 30];

const clock = (ms: number) => formatClock24(new Date(ms));

export interface LivePlanPanel {
  el: HTMLElement;
  refresh(): void;
}

function button(
  labelKey: string,
  onClick: () => void,
  className = 'btn-cancel',
): HTMLButtonElement {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = className;
  markPiece(b, { kind: 'button', key: labelKey });
  b.textContent = t(labelKey);
  b.addEventListener('click', onClick);
  return b;
}

/** The reminder, the meridian alert and its minutes: the lines of the panel "Alertes". */
function buildAlerts(): HTMLElement {
  const live = useLivePlanStore(pinia);
  const options = (): LiveOptions => live.state?.options ?? live.lastOptions;
  const set = <K extends keyof LiveOptions>(key: K, value: LiveOptions[K]) =>
    live.setOptions({ ...options(), [key]: value });

  const row = document.createElement('div');
  row.className = 'flex flex-col gap-6';

  const check = (labelKey: string, checked: boolean, onChange: (v: boolean) => void) => {
    const l = document.createElement('label');
    l.className = 'flex items-center gap-1.5 text-base text-dim cursor-pointer w-fit';
    markPiece(l, { kind: 'check-row', key: labelKey });
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    cb.className = 'gear-manage-checkbox';
    cb.checked = checked;
    cb.addEventListener('change', () => onChange(cb.checked));
    const span = document.createElement('span');
    span.textContent = t(labelKey);
    l.append(cb, span);
    return l;
  };
  const minutes = document.createElement('label');
  minutes.className = 'flex items-center gap-2 text-base text-dim';
  markPiece(minutes, { kind: 'form-row', key: 'live.meridianMinutes' });
  const minutesText = document.createElement('span');
  minutesText.textContent = t('live.meridianMinutes');
  const select = document.createElement('select');
  select.className = 'targets-select !min-w-0 !flex-none w-auto';
  markPiece(select, { kind: 'select', key: 'live.meridianMinutes' });
  for (const m of MERIDIAN_MINUTES) {
    const opt = document.createElement('option');
    opt.value = opt.textContent = String(m);
    select.appendChild(opt);
  }
  select.value = String(options().meridianMinutes);
  select.addEventListener('change', () => set('meridianMinutes', Number(select.value)));
  minutes.append(minutesText, select);

  row.append(
    check('live.remind', options().remindBeforeEnd, (v) => set('remindBeforeEnd', v)),
    check('live.meridian', options().meridianFlip, (v) => set('meridianFlip', v)),
    minutes,
  );
  return row;
}

/** The alerts are behind one button: "Alertes" and how many are on. */
function buildAlertsMenu(): HTMLElement {
  const live = useLivePlanStore(pinia);
  const menu = document.createElement('details');
  menu.className = 'relative shrink-0';
  const head = document.createElement('summary');
  head.className = 'targets-coord-input plan-alerts-btn';
  markPiece(head, { kind: 'button', key: 'live.alerts' });
  const name = document.createElement('span');
  name.className = 'text-dim';
  name.textContent = t('live.alerts');
  const count = document.createElement('span');
  const caret = document.createElement('span');
  caret.className = 'plan-alerts-caret';
  caret.setAttribute('aria-hidden', 'true');
  caret.innerHTML = chevronSvg;
  head.append(name, count, caret);
  const showCount = () => {
    const o = live.state?.options ?? live.lastOptions;
    count.textContent = String(Number(o.remindBeforeEnd) + Number(o.meridianFlip));
  };
  showCount();
  const panel = document.createElement('div');
  panel.className = 'sheet-pop border-solid left-0 top-full mt-2 w-max !p-7';
  markPiece(panel, { kind: 'popover', key: 'live.alerts' });
  panel.appendChild(buildAlerts());
  panel.addEventListener('change', showCount);
  // A press elsewhere or Escape closes it; the listeners go with the menu.
  const close = (e: Event) => {
    if (!menu.isConnected) listen(false);
    else if (e instanceof KeyboardEvent ? e.key === 'Escape' : !menu.contains(e.target as Node))
      menu.open = false;
  };
  const listen = (on: boolean) => {
    for (const type of ['mousedown', 'keydown'])
      if (on) document.addEventListener(type, close);
      else document.removeEventListener(type, close);
  };
  menu.addEventListener('toggle', () => listen(menu.open));
  menu.append(head, panel);
  return menu;
}

/**
 * The live panel of a plan section. `locked` are the controls frozen while the plan runs (night, setup, location): a
 * click or a key on them says why instead. `rows` finds the plan's rows by their item id (`data-item-id`).
 */
export function buildLivePlanPanel(
  plan: Plan,
  locked: HTMLElement,
  rows: () => HTMLElement[],
): LivePlanPanel {
  const live = useLivePlanStore(pinia);
  const el = document.createElement('div');

  const sayLocked = (e: Event) => {
    if (live.state?.planId !== plan.id) return;
    e.preventDefault();
    e.stopPropagation();
    if (e.type === 'click') showToast({ message: t('live.locked'), type: 'info' });
  };
  for (const type of ['click', 'keydown', 'pointerdown', 'mousedown'])
    locked.addEventListener(type, sayLocked, true);

  let shown: 'start' | 'live' | 'none' | null = null;
  let card: {
    box: HTMLElement;
    title: HTMLElement;
    line: HTMLElement;
    next: HTMLElement;
    names: HTMLElement;
    middle: HTMLElement;
    left: HTMLElement;
    until: HTMLElement;
    time: HTMLElement;
    bar: HTMLElement;
    track: HTMLElement;
    actions: HTMLElement;
  } | null = null;

  const start = () => {
    const other = live.plan;
    if (live.isLive && other && other.id !== plan.id) {
      showToast({ message: t('live.otherLive', { name: other.name }), type: 'info' });
      return;
    }
    live.start(plan.id);
  };

  const div = (className: string, ...children: HTMLElement[]) => {
    const d = document.createElement('div');
    d.className = className;
    d.append(...children);
    return d;
  };

  const buildCard = () => {
    const title = div('plan-live-title');
    const line = div('plan-live-line');
    const next = div('plan-live-line');
    const names = div('min-w-0', title);
    const left = document.createElement('span');
    left.className = 'plan-live-left';
    const until = document.createElement('span');
    const bar = div('h-full bg-[var(--accent-color)] origin-left');
    const track = div('plan-live-track', bar);
    track.setAttribute('role', 'progressbar');
    markPiece(track, { kind: 'progress' });
    track.setAttribute('aria-valuemin', '0');
    track.setAttribute('aria-valuemax', '100');
    const time = div('plan-live-time');
    time.append(left, until);
    const middle = div('min-w-0');
    const actions = div('plan-live-actions');
    const box = div('', names, middle, actions);
    box.setAttribute('role', 'group');
    box.setAttribute('aria-label', t('live.section'));
    markPiece(box, { kind: 'form-row', key: 'live.section' });
    card = { box, title, line, next, names, middle, left, until, time, bar, track, actions };
    return box;
  };

  const fillCard = () => {
    if (!card) return;
    const c = liveCard(live.status, live.slots, live.now, t, clock);
    const imaging = c.progress !== null;
    const wanted = imaging ? 'skip,extend,stop' : 'stop';
    if (card.actions.dataset.shown !== wanted) {
      card.actions.dataset.shown = wanted;
      card.box.className = imaging ? 'plan-live' : 'plan-live plan-live--still';
      // While a target is imaged the time left takes the middle; otherwise the lines do.
      if (imaging) {
        card.names.replaceChildren(card.title, card.next);
        card.middle.replaceChildren(card.time, card.track);
      } else {
        card.names.replaceChildren(card.title);
        card.middle.replaceChildren(card.line, card.next);
      }
      card.actions.replaceChildren(
        ...(imaging
          ? [button('live.skip', () => live.skip()), button('live.extend', () => live.extend())]
          : []),
        button('live.stop', () => live.stop(), 'btn-danger plan-live-stop'),
      );
    }
    card.title.textContent = c.title;
    card.line.textContent = c.line;
    card.line.hidden = !c.line;
    card.next.textContent = c.next;
    card.next.hidden = !c.next;
    card.left.replaceChildren(
      ...c.remaining.map((p) => {
        if (!p.figure) return document.createTextNode(p.text);
        const b = document.createElement('b');
        b.textContent = p.text;
        return b;
      }),
    );
    card.until.textContent = c.until;
    if (c.progress !== null) {
      card.bar.style.transform = `scaleX(${c.progress})`;
      card.track.setAttribute('aria-valuenow', String(Math.round(c.progress * 100)));
    }
  };

  const refresh = () => {
    const isLive = live.state?.planId === plan.id;
    const want = isLive ? 'live' : live.canStart(plan) ? 'start' : 'none';
    if (want !== shown) {
      shown = want;
      card = null;
      if (want === 'live') el.replaceChildren(buildCard(), buildAlertsMenu());
      else if (want === 'start')
        el.replaceChildren(buildAlertsMenu(), button('live.start', start, 'btn-confirm ml-auto'));
      else el.replaceChildren();
      // Its parts are the bar's own: the band on a line over the plan's night and gear, the alerts after them.
      el.className =
        want === 'live'
          ? 'contents'
          : want === 'start'
            ? 'flex-1 flex items-center gap-x-8'
            : 'hidden';
    }
    fillCard();
    locked.classList.toggle(LOCKED[0], isLive);
    locked.classList.toggle(LOCKED[1], isLive);
    locked.setAttribute('aria-disabled', isLive ? 'true' : 'false');
    locked.title = isLive ? t('live.locked') : '';
    const current = isLive && live.status.kind === 'active' ? live.status.current.itemId : null;
    for (const row of rows()) {
      const lit = !!current && row.dataset.itemId === current;
      for (const c of CURRENT_ROW) row.classList.toggle(c, lit);
    }
  };

  refresh();
  return { el, refresh };
}
