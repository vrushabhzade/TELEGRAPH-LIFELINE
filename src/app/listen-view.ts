import type { AlertEntry } from '../core/dedup.ts';
import { describeLocation } from '../core/location.ts';
import { headcountLabel } from '../core/compose.ts';
import { QUALITY_TEXT } from '../core/quality.ts';
import { SPEEDS } from '../core/generated/protocol.ts';
import { h, replaceChildren, show } from './dom.ts';
import { alertIcon, alertLabel, formatTime, hopText } from './labels.ts';
import type { Radio, RadioMetrics, RadioStatus } from './radio.ts';

const PROCESSING_NAMES: Record<string, string> = {
  echoCancellation: 'echo cancellation',
  noiseSuppression: 'noise suppression',
  autoGainControl: 'automatic gain',
};

export function createListenView(radio: Radio): HTMLElement {
  const toggle = h('button', { type: 'button', class: 'primary', id: 'listen-toggle' }, 'Start listening');
  const resume = h('button', { type: 'button', class: 'secondary', hidden: true }, 'Resume listening');
  const status = h('p', { class: 'message', 'aria-live': 'polite' });
  const warning = h('p', { class: 'warning', hidden: true, role: 'status' });
  const error = h('p', { class: 'error', hidden: true, role: 'alert' });

  // ---- meter ----
  const levelBar = h('meter', { min: -60, max: 0, low: -45, high: -6, optimum: -20, value: -60, 'aria-label': 'Microphone level' });
  const levelText = h('span', { class: 'meter-value' }, '–');
  const snrText = h('span', { class: 'meter-value', id: 'snr' }, '–');
  const quality = h('span', { class: 'quality quality-none', id: 'quality' }, QUALITY_TEXT.none);
  const receiving = h('span', { class: 'receiving', hidden: true }, '● Receiving');
  const clipping = h('p', { class: 'warning', hidden: true, role: 'status' }, 'Too loud: move the phones apart or lower the sender’s volume.');
  const counters = h('p', { class: 'hint', id: 'counters' });
  const meter = h(
    'div',
    { class: 'meter', hidden: true },
    h('div', { class: 'meter-row' }, h('span', {}, 'Level'), levelBar, levelText),
    h('div', { class: 'meter-row' }, h('span', {}, 'Signal'), quality, snrText, receiving),
    clipping,
    counters,
  );

  // ---- log ----
  const list = h('ol', { class: 'alerts', 'aria-label': 'Received alerts' });
  const empty = h('p', { class: 'hint' }, 'No alerts yet. Alerts appear here only after the CRC check passes.');
  const storageNote = h('p', { class: 'hint', hidden: true }, 'Storage is unavailable: alerts will be lost on reload.');
  const clear = h('button', { type: 'button', class: 'link', onclick: () => radio.log.clear() }, 'Clear log');
  const announcer = h('p', { class: 'visually-hidden', 'aria-live': 'assertive' });

  toggle.addEventListener('click', () => {
    const s = radio.status();
    if (s.listeningWanted) radio.stopListening();
    else void radio.startListening();
  });
  resume.addEventListener('click', () => void radio.startListening());

  radio.onStatus((s: RadioStatus) => {
    toggle.textContent = s.listeningWanted ? 'Stop listening' : 'Start listening';
    toggle.setAttribute('aria-pressed', String(s.listeningWanted));
    show(meter, s.mode === 'listening');
    show(resume, s.needsResume);
    status.textContent =
      s.mode === 'transmitting'
        ? 'Paused while this phone is sending.'
        : s.mode === 'listening'
          ? 'Listening. Keep this screen open and the phones close.'
          : '';
    error.textContent = s.error ?? '';
    show(error, s.error !== null);
    const left = s.processingLeftOn.map((k) => PROCESSING_NAMES[k] ?? k);
    warning.textContent = left.length
      ? `This browser kept ${left.join(', ')} on, so decoding may fail. Try the Slower speed.`
      : '';
    show(warning, left.length > 0 && s.mode === 'listening');
  });

  radio.onMetrics((m: RadioMetrics) => {
    const lvl = Number.isFinite(m.levelDbfs) ? Math.max(-60, m.levelDbfs) : -60;
    levelBar.value = lvl;
    levelText.textContent = Number.isFinite(m.levelDbfs) ? `${m.levelDbfs.toFixed(0)} dBFS` : 'silent';
    quality.textContent = QUALITY_TEXT[m.quality];
    quality.className = `quality quality-${m.quality}`;
    snrText.textContent = m.toneSnrDb === null ? '' : `${m.toneSnrDb.toFixed(0)} dB`;
    show(receiving, m.receiving);
    show(clipping, m.clipping);
    const rej = m.rejected.crc + m.rejected.version + m.rejected.field;
    counters.textContent = `Valid frames: ${m.valid} · Rejected: ${rej}` + (rej ? ` (CRC ${m.rejected.crc}, version ${m.rejected.version}, field ${m.rejected.field})` : '');
  });

  function renderEntry(e: AlertEntry): HTMLElement {
    return h(
      'li',
      { class: `alert alert-type-${e.alert.alertType}` },
      h('div', { class: 'alert-head' }, h('span', { class: 'alert-icon', 'aria-hidden': 'true' }, alertIcon(e.alert.alertType)), h('strong', {}, alertLabel(e.alert.alertType)), h('span', { class: 'badge' }, 'CRC OK')),
      h(
        'dl',
        {},
        h('dt', {}, 'People'),
        h('dd', {}, headcountLabel(e.alert.headcount)),
        h('dt', {}, 'Location'),
        h('dd', {}, describeLocation(e.alert.location)),
        h('dt', {}, 'Heard'),
        h('dd', {}, `${formatTime(e.firstHeard)} · ${e.copiesHeard} ${e.copiesHeard === 1 ? 'copy' : 'copies'}`),
        h('dt', {}, 'Path'),
        h('dd', {}, `${hopText(e.minHop)} · ${SPEEDS[e.speed].label}${e.own ? ' · sent by this phone' : ''}`),
      ),
    );
  }

  function renderLog() {
    const entries = radio.log.entries();
    replaceChildren(list, ...entries.map(renderEntry));
    show(empty, entries.length === 0);
    show(clear, entries.length > 0);
    show(storageNote, !radio.log.persistent);
  }
  radio.log.onChange(renderLog);
  radio.onNewAlert((e) => {
    announcer.textContent = `New alert: ${alertLabel(e.alert.alertType)}, ${headcountLabel(e.alert.headcount)}, ${describeLocation(e.alert.location)}`;
    if ('vibrate' in navigator) navigator.vibrate?.([200, 100, 200]);
  });
  renderLog();

  return h(
    'section',
    { class: 'view', id: 'view-listen', 'aria-labelledby': 'tab-listen', hidden: true },
    h('div', { class: 'listen-controls' }, toggle, resume, status, error, warning),
    meter,
    h('h2', {}, 'Received alerts'),
    empty,
    list,
    storageNote,
    clear,
    announcer,
  );
}
