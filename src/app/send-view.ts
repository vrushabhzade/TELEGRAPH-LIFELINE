import { AudioBlockedError } from '../audio/context.ts';
import { HEADCOUNT_MAX, buildAlert, estimateSeconds, headcountLabel, validateCompose, type ComposeState } from '../core/compose.ts';
import { ALERT_TYPE_LIST, DEFAULT_PLACE_LIST_ID, PLACE_LISTS, SPEEDS, SPEED_IDS, type AlertType, type SpeedId } from '../core/generated/protocol.ts';
import { h, show } from './dom.ts';
import { alertIcon } from './labels.ts';
import type { Radio } from './radio.ts';
import type { Settings } from './settings.ts';

export function createSendView(radio: Radio, settings: Settings): HTMLElement {
  const state: ComposeState = {
    alertType: null,
    headcount: 0,
    location: { mode: 'none' },
    speed: settings.speed,
  };
  let lat = '';
  let lon = '';
  let placeIndex = 1;
  let sending = false;

  // ---- alert type ----
  const typeButtons = ALERT_TYPE_LIST.map((t) =>
    h(
      'button',
      {
        type: 'button',
        class: 'preset',
        'aria-pressed': 'false',
        'data-type': t.code,
        onclick: () => {
          state.alertType = t.code as AlertType;
          update();
        },
      },
      h('span', { class: 'preset-icon', 'aria-hidden': 'true' }, alertIcon(t.code)),
      h('span', { class: 'preset-label' }, t.label),
    ),
  );
  const typeError = h('p', { class: 'field-error', id: 'type-error', 'aria-live': 'polite' });

  // ---- location ----
  const places = PLACE_LISTS[DEFAULT_PLACE_LIST_ID] ?? [];
  const locModes: { mode: 'none' | 'place' | 'coords'; label: string }[] = [
    { mode: 'none', label: 'None' },
    { mode: 'place', label: 'Place' },
    { mode: 'coords', label: 'Coordinates' },
  ];
  const locRadios = locModes.map((m) => {
    const input = h('input', { type: 'radio', name: 'loc-mode', value: m.mode, checked: m.mode === 'none' });
    input.addEventListener('change', () => {
      if (input.checked) setLocationMode(m.mode);
    });
    return h('label', { class: 'seg' }, input, h('span', {}, m.label));
  });
  const placeSelect = h(
    'select',
    { id: 'place', 'aria-label': 'Place' },
    ...places.map((name, i) => h('option', { value: i + 1 }, name)),
  );
  placeSelect.addEventListener('change', () => {
    placeIndex = Number(placeSelect.value);
    setLocationMode('place');
  });
  const placeRow = h('div', { class: 'field', hidden: true }, h('label', { for: 'place' }, 'Built-in place'), placeSelect);

  const latInput = h('input', { id: 'lat', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '12.35', 'aria-describedby': 'lat-error coord-preview' });
  const lonInput = h('input', { id: 'lon', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '-45.68', 'aria-describedby': 'lon-error coord-preview' });
  const latError = h('p', { class: 'field-error', id: 'lat-error' });
  const lonError = h('p', { class: 'field-error', id: 'lon-error' });
  const coordPreview = h('p', { class: 'hint', id: 'coord-preview', 'aria-live': 'polite' });
  latInput.addEventListener('input', () => {
    lat = latInput.value;
    setLocationMode('coords');
  });
  lonInput.addEventListener('input', () => {
    lon = lonInput.value;
    setLocationMode('coords');
  });
  const coordRow = h(
    'div',
    { class: 'coords', hidden: true },
    h('div', { class: 'field' }, h('label', { for: 'lat' }, 'Latitude'), latInput, latError),
    h('div', { class: 'field' }, h('label', { for: 'lon' }, 'Longitude'), lonInput, lonError),
    coordPreview,
  );

  function setLocationMode(mode: 'none' | 'place' | 'coords') {
    if (mode === 'none') state.location = { mode: 'none' };
    else if (mode === 'place') state.location = { mode: 'place', listId: DEFAULT_PLACE_LIST_ID, index: placeIndex };
    else state.location = { mode: 'coords', lat, lon };
    update();
  }

  // ---- headcount ----
  const countInput = h('input', {
    id: 'headcount',
    type: 'number',
    min: 0,
    max: HEADCOUNT_MAX,
    step: 1,
    value: 0,
    inputmode: 'numeric',
    'aria-describedby': 'headcount-label',
  });
  const countLabel = h('span', { class: 'hint', id: 'headcount-label' });
  const setCount = (n: number) => {
    state.headcount = Math.max(0, Math.min(HEADCOUNT_MAX, Math.round(Number.isFinite(n) ? n : 0)));
    countInput.value = String(state.headcount);
    update();
  };
  countInput.addEventListener('change', () => setCount(Number(countInput.value)));
  const minus = h('button', { type: 'button', class: 'step', 'aria-label': 'Fewer people', onclick: () => setCount(state.headcount - 1) }, '−');
  const plus = h('button', { type: 'button', class: 'step', 'aria-label': 'More people', onclick: () => setCount(state.headcount + 1) }, '+');

  // ---- speed ----
  const speedRadios = SPEED_IDS.map((id) => {
    const input = h('input', { type: 'radio', name: 'speed', value: id, checked: id === state.speed });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      state.speed = id;
      settings.speed = id;
      update();
    });
    const seconds = Math.round(estimateSeconds(id));
    const bps = 1000 / SPEEDS[id].symbolMs;
    return h('label', { class: 'seg' }, input, h('span', {}, `${SPEEDS[id].label} · ${bps} bit/s · ~${seconds} s`));
  });

  // ---- send ----
  const sendButton = h('button', { type: 'button', class: 'primary', id: 'send', disabled: true }, 'Send alert');
  const estimate = h('p', { class: 'hint', id: 'estimate' });
  const txStatus = h('p', { class: 'tx-status', 'aria-live': 'polite' });
  const txProgress = h('progress', { max: 1, value: 0, 'aria-label': 'Transmission progress' });
  const cancelButton = h('button', { type: 'button', class: 'secondary', onclick: () => radio.cancelSend() }, 'Cancel');
  const txPanel = h('div', { class: 'tx-panel', hidden: true }, txStatus, txProgress, cancelButton);
  const sendMessage = h('p', { class: 'message', 'aria-live': 'polite' });

  sendButton.addEventListener('click', () => {
    const check = validateCompose(state);
    if (!check.ok || sending) return;
    const speed: SpeedId = state.speed;
    const alert = buildAlert(state, radio.ids.next());
    sending = true;
    sendMessage.textContent = '';
    txStatus.textContent = 'Starting…';
    txProgress.value = 0;
    show(txPanel, true);
    update();
    radio
      .send(alert, speed, (p) => {
        txStatus.textContent = `Sending copy ${p.copy} of ${p.copies}`;
        txProgress.value = p.totalSec > 0 ? p.elapsedSec / p.totalSec : 0;
      })
      .then((outcome) => {
        sendMessage.textContent =
          outcome === 'ended' ? 'Sent 3 copies. Ask the other person to check their Listen screen.' : 'Cancelled.';
      })
      .catch((err: unknown) => {
        sendMessage.textContent = err instanceof AudioBlockedError ? err.message : 'Could not play the alert.';
      })
      .finally(() => {
        sending = false;
        show(txPanel, false);
        update();
      });
  });

  function update() {
    const check = validateCompose(state);
    for (const b of typeButtons) b.setAttribute('aria-pressed', String(Number(b.dataset.type) === state.alertType));
    typeError.textContent = '';
    const mode = state.location.mode;
    show(placeRow, mode === 'place');
    show(coordRow, mode === 'coords');
    for (const l of locRadios) {
      const input = l.querySelector('input') as HTMLInputElement;
      input.checked = input.value === mode;
    }
    latError.textContent = mode === 'coords' && lat !== '' ? (check.errors.lat ?? '') : '';
    lonError.textContent = mode === 'coords' && lon !== '' ? (check.errors.lon ?? '') : '';
    latInput.setAttribute('aria-invalid', String(Boolean(latError.textContent)));
    lonInput.setAttribute('aria-invalid', String(Boolean(lonError.textContent)));
    coordPreview.textContent = check.rounded
      ? `Will send ${check.rounded.lat.toFixed(2)}, ${check.rounded.lon.toFixed(2)} (rounded to about 1 km)`
      : 'Coordinates are rounded to 0.01° (about 1 km) before sending.';
    countLabel.textContent = headcountLabel(state.headcount);
    estimate.textContent = `Takes about ${Math.round(estimateSeconds(state.speed))} s (3 copies). Hold the phones close, in a quiet place.`;
    sendButton.disabled = !check.ok || sending;
    sendButton.textContent = sending ? 'Sending…' : state.alertType === null ? 'Choose an alert type' : 'Send alert';
  }

  const view = h(
    'section',
    { class: 'view', id: 'view-send', 'aria-labelledby': 'tab-send' },
    h('fieldset', {}, h('legend', {}, 'What do you need?'), h('div', { class: 'presets' }, ...typeButtons), typeError),
    h('fieldset', {}, h('legend', {}, 'Where?'), h('div', { class: 'segmented' }, ...locRadios), placeRow, coordRow),
    h(
      'fieldset',
      {},
      h('legend', {}, 'How many people?'),
      h('div', { class: 'stepper' }, minus, h('label', { for: 'headcount', class: 'visually-hidden' }, 'Number of people'), countInput, plus),
      countLabel,
    ),
    h('fieldset', {}, h('legend', {}, 'Speed'), h('div', { class: 'segmented' }, ...speedRadios)),
    h('div', { class: 'send-row' }, sendButton, estimate, txPanel, sendMessage),
  );
  update();
  return view;
}
