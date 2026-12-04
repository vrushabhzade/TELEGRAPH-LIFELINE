import { AudioBlockedError } from '../audio/context.ts';
import { HEADCOUNT_MAX, buildAlert, estimateSeconds, validateCompose } from '../core/compose.ts';
import { DEFAULT_PLACE_LIST_ID, PLACE_LISTS, SPEED_IDS, type SpeedId } from '../core/generated/protocol.ts';
import { h, replaceChildren, show } from './dom.ts';
import { formatCoord, geoErrorMessage, geolocationAvailable, getCurrentPosition, type GeoFailure } from './geo.ts';
import {
  HEADCOUNT_CHIPS,
  chipSelected,
  chipValue,
  clampHeadcount,
  headcountDisplay,
  minusDisabled,
  parseCount,
  plusDisabled,
} from './headcount.ts';
import { Check, LocateFixed, Minus, Plus, RotateCcw, Users, icon } from './icons.ts';
import { ALERT_TYPES_BY_SEVERITY, alertIconNode, severityOf, speedDisplayName, speedSecondary } from './labels.ts';
import { createPlaceCombobox } from './place-combobox.ts';
import { buildPreview, composeStateFrom, type SendFields } from './preview.ts';
import type { Radio } from './radio.ts';
import type { Settings } from './settings.ts';
import {
  INITIAL_TX,
  controlsLocked,
  remainingSeconds,
  sendButtonLabel,
  sendClickEvent,
  txReduce,
  type TxEvent,
  type TxModel,
  type TxState,
} from './txstate.ts';

const SENT_TEXT = 'Sent 3 copies. Ask the other person to check their Listen screen.';
const CANCELLED_TEXT = 'Cancelled.';
const ERROR_TEXT = 'Could not play the alert.';
/** Polite `.message` text per Transmit_State. Audio_Blocked uses the role="alert" element instead. */
const STATE_MESSAGE: Readonly<Record<TxState, string>> = {
  compose: '',
  sending: '',
  sent: SENT_TEXT,
  cancelled: CANCELLED_TEXT,
  audioBlocked: '',
  error: ERROR_TEXT,
};
/** The remaining-seconds text refreshes from a JS timer, so it keeps updating under reduced motion (Req 11.3, 12.10). */
const COUNTDOWN_INTERVAL_MS = 250;

/** Write text only when it changes, so live regions do not re-announce identical text. */
function setText(el: HTMLElement, text: string): void {
  if (el.textContent !== text) el.textContent = text;
}

const GEO_FAILURE_KINDS: readonly string[] = ['denied', 'unavailable', 'timeout', 'unsupported'] satisfies GeoFailure['kind'][];

function isGeoFailure(value: unknown): value is GeoFailure {
  if (typeof value !== 'object' || value === null || !('kind' in value)) return false;
  const { kind } = value;
  return typeof kind === 'string' && GEO_FAILURE_KINDS.includes(kind);
}

export function createSendView(radio: Radio, settings: Settings): HTMLElement {
  // The view's local fields. The ComposeState is always derived through
  // composeStateFrom, which carries only the committed place index (Req 7.11).
  const fields: SendFields = {
    alertType: null,
    headcount: 0,
    locationMode: 'none',
    placeIndex: null,
    lat: '',
    lon: '',
    speed: settings.speed,
  };
  // Transmit model: the Transmit_State and the Pending_Alert, changed only through
  // txReduce (Req 11). Pending_Alert reuse keeps one Message_ID per alert (Req 11.15–11.23).
  let model: TxModel = INITIAL_TX;
  const dispatch = (e: TxEvent) => {
    model = txReduce(model, e);
  };
  // Every compose edit (type, headcount, location, place, lat, lon) discards the
  // Pending_Alert, so the next Send allocates a new Message_ID (Req 11.20).
  const edit = () => dispatch({ t: 'edit' });

  // Decorative check icon in every option. styles.css shows it only on the selected
  // option ([aria-pressed="true"] or :checked), so it follows the selection state (Req 4.2, 4.3).
  const checkIcon = () => icon(Check, { class: 'check', size: 20 });

  // ---- alert type ----
  // Critical first, then Caution, then Safe (Req 3.6). Each button: severity class,
  // Lucide icon, protocol label, aria-pressed, and a check when selected (Req 3.4, 4.4).
  const typeOptions = ALERT_TYPES_BY_SEVERITY.map((t) => {
    const button = h(
      'button',
      {
        type: 'button',
        class: `preset sev-${severityOf(t.code)}`,
        'aria-pressed': 'false',
        'data-type': t.code,
        onclick: () => {
          if (fields.alertType !== t.code) edit();
          fields.alertType = t.code;
          render();
        },
      },
      h('span', { class: 'preset-icon' }, icon(alertIconNode(t.code))),
      h('span', { class: 'preset-label' }, t.label),
      checkIcon(),
    );
    return { code: t.code, button };
  });
  const typeButtons = typeOptions.map((o) => o.button);
  const typeError = h('p', { class: 'field-error', id: 'type-error', 'aria-live': 'polite' });

  // ---- location ----
  // "Where?": native radios for the Location_Mode (Req 4.4, 12.6), the place
  // combobox in Place mode (Req 7.1), and the Coordinates_Panel (Req 8.1).
  type LocationMode = SendFields['locationMode'];
  const locModes: { mode: LocationMode; label: string }[] = [
    { mode: 'none', label: 'None' },
    { mode: 'place', label: 'Place' },
    { mode: 'coords', label: 'Coordinates' },
  ];
  const locOptions = locModes.map((m) => {
    const input = h('input', { type: 'radio', name: 'loc-mode', value: m.mode, checked: m.mode === fields.locationMode });
    input.addEventListener('change', () => {
      if (input.checked) setLocationMode(m.mode);
    });
    const label = h('label', { class: 'seg' }, input, h('span', {}, m.label, checkIcon()));
    return { input, label };
  });

  // Place_Search: the controller keeps the typed query to itself and reports only
  // the committed protocol index, so the query never reaches the Alert or storage (Req 7.11).
  const placeSearch = createPlaceCombobox(PLACE_LISTS[DEFAULT_PLACE_LIST_ID] ?? []);
  placeSearch.onCommit((index) => {
    edit();
    fields.placeIndex = index;
    render();
  });
  // Typing in Place_Search is a location edit too, even before anything is committed (Req 11.20).
  placeSearch.el.querySelector('input')?.addEventListener('input', () => {
    edit();
    render();
  });
  placeSearch.onUseCoordinates(() => {
    setLocationMode('coords');
    // Plain focus() (no preventScroll) so the root scroll-padding keeps #lat clear
    // of the Tab_Bar and Send_Bar (Req 2.8, 7.10).
    latInput.focus();
  });
  const placeRow = placeSearch.el;
  placeRow.hidden = true;

  const latInput = h('input', { id: 'lat', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '12.35' });
  const lonInput = h('input', { id: 'lon', type: 'text', inputmode: 'decimal', autocomplete: 'off', placeholder: '-45.68' });
  const latError = h('p', { class: 'field-error', id: 'lat-error' });
  const lonError = h('p', { class: 'field-error', id: 'lon-error' });
  const coordPreview = h('p', { class: 'hint', id: 'coord-preview', 'aria-live': 'polite' });
  latInput.addEventListener('input', () => {
    edit();
    fields.lat = latInput.value;
    render();
  });
  lonInput.addEventListener('input', () => {
    edit();
    fields.lon = lonInput.value;
    render();
  });

  // "Use my GPS": rendered only where geolocation exists in a secure context
  // (Req 8.2, 8.3). The position is requested only from this click (Req 8.4).
  const gpsError = h('p', { class: 'field-error', id: 'gps-error', role: 'alert' });
  const gpsButton = geolocationAvailable()
    ? h('button', { type: 'button', class: 'secondary', id: 'use-gps', onclick: () => void locate() })
    : null;
  const setGpsBusy = (busy: boolean) => {
    if (!gpsButton) return;
    gpsButton.disabled = busy;
    replaceChildren(gpsButton, icon(LocateFixed, { size: 20 }), h('span', {}, busy ? 'Locating…' : 'Use my GPS'));
  };
  setGpsBusy(false);
  async function locate(): Promise<void> {
    if (!gpsButton || gpsButton.disabled) return;
    setGpsBusy(true); // Req 8.5
    gpsError.textContent = '';
    try {
      const pos = await getCurrentPosition();
      // A send started while locating locks the Compose_State, so the preview keeps
      // matching the transmitted Alert; drop the late fix (Req 11.4).
      if (controlsLocked(model.state)) return;
      // Fill the fields and the rounding preview only. Sending still needs a
      // separate Send activation (Req 8.6, 8.7). The fill is a coordinates edit,
      // so it discards any Pending_Alert (Req 11.20).
      edit();
      fields.lat = formatCoord(pos.lat);
      fields.lon = formatCoord(pos.lon);
      latInput.value = fields.lat;
      lonInput.value = fields.lon;
      render();
    } catch (err: unknown) {
      // Keep whatever the fields held and announce the failure (Req 8.8–8.11).
      gpsError.textContent = geoErrorMessage(isGeoFailure(err) ? err : { kind: 'unavailable' });
    } finally {
      setGpsBusy(false);
    }
  }

  const coordRow = h(
    'div',
    { class: 'coords-panel', hidden: true },
    h(
      'div',
      { class: 'coords' },
      h('div', { class: 'field' }, h('label', { for: 'lat' }, 'Latitude'), latInput, latError),
      h('div', { class: 'field' }, h('label', { for: 'lon' }, 'Longitude'), lonInput, lonError),
    ),
    gpsButton,
    gpsError,
    coordPreview,
  );

  function setLocationMode(mode: LocationMode) {
    if (fields.locationMode !== mode) edit();
    fields.locationMode = mode;
    render();
  }

  // Validation message wiring (Req 8.12, 12.7): aria-invalid and the error id in
  // aria-describedby only while the message shows; the rounding preview always.
  const setFieldError = (input: HTMLInputElement, error: HTMLElement, message: string) => {
    error.textContent = message;
    if (message) {
      input.setAttribute('aria-invalid', 'true');
      input.setAttribute('aria-describedby', `${error.id} ${coordPreview.id}`);
    } else {
      input.removeAttribute('aria-invalid');
      input.setAttribute('aria-describedby', coordPreview.id);
    }
  };

  // ---- headcount ----
  // Text field with the spinbutton role so it can show "-" for 0 and expose
  // aria-valuetext (Req 6.1, 6.14). Range 0..HEADCOUNT_MAX from the protocol.
  const countInput = h('input', {
    id: 'headcount',
    type: 'text',
    inputmode: 'numeric',
    autocomplete: 'off',
    role: 'spinbutton',
    'aria-label': 'Number of people',
    'aria-valuemin': 0,
    'aria-valuemax': HEADCOUNT_MAX,
    value: headcountDisplay(fields.headcount),
  });
  // Set the headcount and rewrite the field (buttons, chips, arrows, leaving the field).
  // Only a changed headcount is an edit: blur and change also land here and must
  // not discard the Pending_Alert when the value stays the same (Req 11.20).
  const setHeadcount = (n: number) => {
    if (n !== fields.headcount) edit();
    fields.headcount = n;
  };
  const setCount = (n: number) => {
    setHeadcount(clampHeadcount(n));
    countInput.value = headcountDisplay(fields.headcount);
    render();
  };
  // Typing: integer text updates the headcount but leaves the field as typed;
  // other text (including empty) waits until the user leaves the field (Req 6.12, 6.13).
  countInput.addEventListener('input', () => {
    if (!/^[+-]?\d+$/.test(countInput.value.trim())) return;
    setHeadcount(parseCount(countInput.value));
    render();
  });
  const commitCount = () => setCount(parseCount(countInput.value));
  countInput.addEventListener('change', commitCount);
  countInput.addEventListener('blur', commitCount);
  // Select the text so a typed digit replaces "-" instead of producing "-3".
  countInput.addEventListener('focus', () => countInput.select());
  countInput.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    setCount(fields.headcount + (e.key === 'ArrowUp' ? 1 : -1));
  });
  const minus = h(
    'button',
    { type: 'button', class: 'step', 'aria-label': 'Fewer people', onclick: () => setCount(fields.headcount - 1) },
    icon(Minus),
  );
  const plus = h(
    'button',
    { type: 'button', class: 'step', 'aria-label': 'More people', onclick: () => setCount(fields.headcount + 1) },
    icon(Plus),
  );
  // Quick chips "1", "2", "3", "5", "10+", "Unknown" as aria-pressed buttons (Req 6.7–6.11, 4.4).
  const chipOptions = HEADCOUNT_CHIPS.map((chip) => {
    const button = h(
      'button',
      {
        type: 'button',
        class: 'chip',
        'aria-pressed': 'false',
        'data-chip': chip,
        onclick: () => setCount(chipValue(chip)),
      },
      h('span', { class: 'chip-label' }, chip),
      checkIcon(),
    );
    return { chip, button };
  });

  // ---- speed ----
  // Native radios for the two profiles; plain-language name plus bit rate and
  // estimate from the protocol (Req 9.1, 9.2, 9.3). Persisted through Settings only (Req 14.5).
  const speedOptions = SPEED_IDS.map((id) => {
    const input = h('input', { type: 'radio', name: 'speed', value: id, checked: id === fields.speed });
    input.addEventListener('change', () => {
      if (!input.checked) return;
      // A speed change keeps the Pending_Alert and its Message_ID (Req 11.19).
      dispatch({ t: 'speedChange', speed: id });
      fields.speed = id;
      settings.speed = id;
      render();
    });
    const label = h(
      'label',
      { class: 'seg speed-option' },
      input,
      h(
        'span',
        {},
        h('strong', { class: 'speed-name' }, speedDisplayName(id)),
        ' ', // keeps a space between the two texts in the radio's accessible name
        h('small', { class: 'speed-secondary' }, speedSecondary(id)),
        checkIcon(),
      ),
    );
    return { input, label };
  });
  const speedRadios = speedOptions.map((o) => o.label);

  // ---- preview ----
  // Message_Preview card directly above the Send_Bar (Req 5.1). The section's
  // aria-label gives it the region role and the accessible name "Message preview".
  const previewText = h('p', { class: 'preview-text' });
  const previewCard = h(
    'section',
    { class: 'preview-card', id: 'message-preview', 'aria-label': 'Message preview', 'aria-live': 'polite' },
    previewText,
  );

  // ---- send ----
  const sendButton = h('button', { type: 'button', class: 'primary', id: 'send', disabled: true }, 'Choose an alert type');
  const estimate = h('p', { class: 'hint', id: 'estimate' });
  // Sending panel. `.tx-status` is the polite live region for "Sending copy N of 3";
  // the progress bar and "About S s left" sit outside every live region, so the
  // 250 ms countdown never triggers announcements (Req 11.2, 11.14).
  const txStatus = h('p', { class: 'tx-status', 'aria-live': 'polite' });
  const txProgress = h('progress', { max: 1, value: 0, 'aria-label': 'Transmission progress' });
  const txRemaining = h('p', { class: 'tx-remaining hint' });
  const cancelButton = h('button', { type: 'button', class: 'secondary', onclick: () => radio.cancelSend() }, 'Cancel');
  const txPanel = h('div', { class: 'tx-panel', hidden: true }, txStatus, txProgress, txRemaining, cancelButton);
  // Sent panel: Resend (same Alert, Message_ID, and speed) and Done (Req 11.8–11.10).
  const resendButton = h(
    'button',
    { type: 'button', class: 'secondary', id: 'resend', onclick: () => transmit() },
    icon(RotateCcw, { size: 20 }),
    h('span', {}, 'Resend'),
  );
  const doneButton = h(
    'button',
    { type: 'button', class: 'secondary', id: 'done', onclick: () => finishSent() },
    icon(Check, { size: 20 }),
    h('span', {}, 'Done'),
  );
  const sentPanel = h('div', { class: 'sent-panel', hidden: true }, resendButton, doneButton);
  // Polite status for Cancelled, Sent, and Error (Req 11.6, 11.8, 11.13, 11.14).
  const sendMessage = h('p', { class: 'message', 'aria-live': 'polite' });
  // Audio_Blocked message (Req 11.11). Always in the DOM so new text is announced.
  const txError = h('p', { class: 'field-error tx-error', role: 'alert' });
  let blockedMessage = '';

  // ---- transmit ----
  // Latest progress from radio.send; the countdown timer reads it every 250 ms.
  let progressTotal = 0;
  let progressElapsed = 0;
  let countdown: ReturnType<typeof setInterval> | null = null;
  const updateRemaining = () => {
    setText(txRemaining, `About ${remainingSeconds(progressTotal, progressElapsed)} s left`);
  };
  const stopCountdown = () => {
    if (countdown !== null) clearInterval(countdown);
    countdown = null;
  };
  // Guards outcome handlers against a stale transmission.
  let runId = 0;

  sendButton.addEventListener('click', () => {
    const state = composeStateFrom(fields);
    const noPlace = fields.locationMode === 'place' && fields.placeIndex === null;
    if (!validateCompose(state).ok || noPlace || controlsLocked(model.state)) return;
    transmit();
  });

  // The single path for Send, "Send again", "Try again", and Resend. Audio starts
  // only from those clicks (Req 14.4); radio.send is called synchronously inside
  // the click so its AudioContext resume stays within the user gesture.
  function transmit(): void {
    const state = composeStateFrom(fields);
    // Allocates a Message_ID only when there is no Pending_Alert (Req 11.22, 11.23).
    const event = sendClickEvent(model, state.speed, () => radio.ids.next(), (id) => buildAlert(state, id));
    if (event === null) return;
    dispatch(event);
    const pending = model.pending;
    if (model.state !== 'sending' || pending === null) return;

    const run = ++runId;
    render(); // lock the compose controls and show the Sending panel (Req 11.4)
    // Reset before playback so a stale "Sending copy N of 3" never shows (or satisfies a test wait).
    txStatus.textContent = 'Starting…';
    txProgress.value = 0;
    progressTotal = estimateSeconds(pending.speed);
    progressElapsed = 0;
    updateRemaining();
    stopCountdown();
    countdown = setInterval(updateRemaining, COUNTDOWN_INTERVAL_MS);

    const speed: SpeedId = pending.speed;
    const playing = radio.send(pending.alert, speed, (p) => {
      if (run !== runId) return;
      setText(txStatus, `Sending copy ${p.copy} of ${p.copies}`);
      txProgress.value = p.totalSec > 0 ? p.elapsedSec / p.totalSec : 0;
      progressTotal = p.totalSec;
      progressElapsed = p.elapsedSec;
    });
    cancelButton.focus();

    playing.then(
      (outcome) => settle(run, outcome === 'ended' ? { t: 'ended' } : { t: 'cancelled' }),
      (err: unknown) => {
        if (err instanceof AudioBlockedError) {
          blockedMessage = err.message;
          settle(run, { t: 'audioBlocked' });
        } else {
          settle(run, { t: 'error' });
        }
      },
    );
  }

  // Leave Sending: stop the countdown, apply the outcome, and move focus (Req 11.5–11.13).
  function settle(run: number, event: TxEvent): void {
    if (run !== runId) return;
    stopCountdown();
    dispatch(event);
    render();
    if (model.state === 'sent') resendButton.focus();
    else sendButton.focus();
  }

  // Done: discard the Pending_Alert and start a fresh alert, keeping the speed (Req 11.10, 11.21).
  function finishSent(): void {
    dispatch({ t: 'done' });
    if (model.state !== 'compose') return;
    fields.alertType = null;
    fields.headcount = 0;
    countInput.value = headcountDisplay(0);
    fields.locationMode = 'none';
    render();
    typeButtons[0]?.focus();
  }

  // Set with the Send_Bar below. Without ResizeObserver, render() measures the bar itself.
  let measureSendBar = () => {};
  let measureAfterRender = false;

  // The single synchronous render. Every control's handler calls it, so the preview,
  // button label, estimate, and selection states update in the same frame (Req 2.6, 5.2).
  function render() {
    const state = composeStateFrom(fields);
    const check = validateCompose(state);
    previewText.textContent = buildPreview(state, check);
    for (const o of typeOptions) o.button.setAttribute('aria-pressed', String(o.code === state.alertType));
    typeError.textContent = '';
    const mode = fields.locationMode;
    show(placeRow, mode === 'place');
    show(coordRow, mode === 'coords'); // Place mode hides the Coordinates_Panel (Req 7.1)
    for (const o of locOptions) o.input.checked = o.input.value === mode;
    setFieldError(latInput, latError, mode === 'coords' && fields.lat !== '' ? (check.errors.lat ?? '') : '');
    setFieldError(lonInput, lonError, mode === 'coords' && fields.lon !== '' ? (check.errors.lon ?? '') : '');
    coordPreview.textContent = check.rounded
      ? `Will send ${check.rounded.lat.toFixed(2)}, ${check.rounded.lon.toFixed(2)} (rounded to about 1 km)`
      : 'Coordinates are rounded to 0.01° (about 1 km) before sending.';
    // The field text itself is written only by setCount, so typing is never overwritten.
    countInput.setAttribute('aria-valuenow', String(state.headcount));
    if (state.headcount === 0) countInput.setAttribute('aria-valuetext', 'Not specified');
    else countInput.removeAttribute('aria-valuetext');
    minus.disabled = minusDisabled(state.headcount);
    plus.disabled = plusDisabled(state.headcount);
    for (const o of chipOptions) o.button.setAttribute('aria-pressed', String(chipSelected(o.chip, state.headcount)));
    estimate.textContent = `Takes about ${Math.round(estimateSeconds(state.speed))} s (3 copies). Hold the phones close, in a quiet place.`;
    const hasType = state.alertType !== null;
    // Disabled with no type, an invalid Compose_State, Place mode without a committed
    // place, or while locked in Sending/Sent (Req 2.4, 2.5, 7.7, 11.24).
    const noPlace = mode === 'place' && fields.placeIndex === null;
    const locked = controlsLocked(model.state);
    sendButton.disabled = !hasType || !check.ok || noPlace || locked;
    sendButton.textContent = sendButtonLabel(model, state.speed, hasType);
    // Sending and Sent lock the Compose_State, so the preview matches the Alert on air (Req 11.4).
    for (const f of composeFieldsets) f.disabled = locked;
    placeSearch.setDisabled(locked); // also closes an open place list
    // Transmit_State panels and messages (Req 11.2, 11.6, 11.8, 11.11, 11.13).
    show(txPanel, model.state === 'sending');
    show(sentPanel, model.state === 'sent');
    setText(sendMessage, STATE_MESSAGE[model.state]);
    setText(txError, model.state === 'audioBlocked' ? blockedMessage : '');
    if (measureAfterRender) measureSendBar();
  }

  const composeFieldsets = [
    h('fieldset', {}, h('legend', {}, 'What do you need?'), h('div', { class: 'presets' }, ...typeButtons), typeError),
    h('fieldset', {}, h('legend', {}, 'Where?'), h('div', { class: 'segmented' }, ...locOptions.map((o) => o.label)), placeRow, coordRow),
    h(
      'fieldset',
      {},
      h('legend', {}, icon(Users, { class: 'legend-icon', size: 20 }), 'How many people?'),
      h('div', { class: 'stepper' }, minus, countInput, plus),
      h('div', { class: 'chips' }, ...chipOptions.map((o) => o.button)),
    ),
    h('fieldset', {}, h('legend', {}, 'Speed'), h('div', { class: 'segmented' }, ...speedRadios)),
  ];

  // Reads env(safe-area-inset-bottom) as px. Zero-size, absolutely positioned, and
  // hidden, so it never changes the Send_Bar's size or the accessibility tree.
  const insetProbe = h('span', { 'aria-hidden': 'true' });
  insetProbe.style.cssText =
    'position:absolute;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding-bottom:env(safe-area-inset-bottom)';
  // Last child of #view-send: with position: sticky it rests in normal flow at full
  // scroll and covers no control, so no spacer element is needed (Req 2.1, 2.7).
  const sendBar = h('div', { class: 'send-bar' }, sendButton, estimate, txPanel, sentPanel, sendMessage, txError, insetProbe);

  const view = h(
    'section',
    { class: 'view', id: 'view-send', 'aria-labelledby': 'tab-send' },
    ...composeFieldsets,
    previewCard,
    sendBar,
  );

  // ---- Send_Bar height → --sendbar-h (Req 2.8) ----
  // The root rule is scroll-padding-bottom: calc(var(--sendbar-h) + env(safe-area-inset-bottom)).
  // The bar's own padding-bottom already contains that inset, so its border box is
  // raw height + inset. Subtracting the inset here keeps the CSS rule the only place
  // it is added, and scroll-padding-bottom equals the bar's border box exactly.
  let lastSendbarH = '';
  const writeSendbarH = (borderBoxHeight: number) => {
    let px = 0;
    if (!view.hidden && borderBoxHeight > 0) {
      const inset = parseFloat(getComputedStyle(insetProbe).paddingBottom) || 0;
      px = Math.max(0, Math.ceil(borderBoxHeight - inset));
    }
    const value = `${px}px`;
    if (value === lastSendbarH) return;
    lastSendbarH = value;
    document.documentElement.style.setProperty('--sendbar-h', value);
  };
  measureSendBar = () => writeSendbarH(sendBar.getBoundingClientRect().height);
  if (typeof ResizeObserver === 'function') {
    // Fires for every panel change and label wrap, with 0 when #view-send is hidden
    // (display: none) and with the real size when it is shown again.
    new ResizeObserver((entries) => {
      for (const entry of entries) {
        const box = entry.borderBoxSize?.[0]; // missing before Safari 15.4
        writeSendbarH(box ? box.blockSize : entry.target.getBoundingClientRect().height);
      }
    }).observe(sendBar);
  } else {
    // No ResizeObserver: every render() measures the bar, and showing or hiding the view re-measures.
    measureAfterRender = true;
    if (typeof MutationObserver === 'function') {
      new MutationObserver(measureSendBar).observe(view, { attributes: true, attributeFilter: ['hidden'] });
    }
  }

  render();
  return view;
}
