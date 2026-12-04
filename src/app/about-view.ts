import { PROTOCOL_VERSION, SPEEDS, SPEED_IDS, FRAME_SYMBOLS } from '../core/generated/protocol.ts';
import { estimateSeconds } from '../core/compose.ts';
import { h, replaceChildren } from './dom.ts';
import { CircleCheck, Timer, icon } from './icons.ts';
import { speedDisplayName } from './labels.ts';

export interface AboutView {
  el: HTMLElement;
  setOffline(ready: boolean): void;
}

export function createAboutView(): AboutView {
  const offline = h(
    'p',
    { class: 'offline-status', id: 'offline-status', 'aria-live': 'polite' },
    icon(Timer, { size: 20 }),
    'Preparing offline use…',
  );
  const rows = SPEED_IDS.map((id) => {
    const s = SPEEDS[id];
    const perCopy = (FRAME_SYMBOLS * s.symbolMs) / 1000;
    return h('tr', {}, h('td', {}, speedDisplayName(id)), h('td', {}, `${1000 / s.symbolMs} bit/s`), h('td', {}, `${perCopy.toFixed(1)} s`), h('td', {}, `${estimateSeconds(id).toFixed(1)} s`));
  });

  const el = h(
    'section',
    { class: 'view', id: 'view-about', 'aria-labelledby': 'tab-about', hidden: true },
    offline,
    h('h2', {}, 'What this does'),
    h('p', {}, 'Sends a short alert (type, place, number of people) to a nearby phone as two-tone sound, like a telegraph. No network, Bluetooth, or server is used.'),
    h('h2', {}, 'Real limits'),
    h(
      'ul',
      {},
      h('li', {}, 'Range is a few meters: phones on the same table or held close.'),
      h('li', {}, 'Use a quiet place. It is not expected to work in loud environments.'),
      h('li', {}, 'It is slow on purpose: reliability matters more than speed. Each alert is sent 3 times.'),
      h('li', {}, 'Alerts are not encrypted or signed. Anyone nearby can hear or imitate them.'),
      h('li', {}, 'This does not replace emergency services. Call them if you can.'),
    ),
    h(
      'table',
      {},
      h('caption', {}, 'Transmission times'),
      h('thead', {}, h('tr', {}, h('th', {}, 'Speed'), h('th', {}, 'Rate'), h('th', {}, 'One copy'), h('th', {}, '3 copies'))),
      h('tbody', {}, ...rows),
    ),
    h('h2', {}, 'Tips'),
    h(
      'ul',
      {},
      h('li', {}, 'Turn the sender’s media volume up. On iPhone, also check the silent switch.'),
      h('li', {}, 'Keep the receiving phone’s screen on and the app in front.'),
      h('li', {}, `If the signal reads Poor, move closer or switch to ${speedDisplayName('slower')}.`),
    ),
    h('p', { class: 'hint' }, `Protocol version ${PROTOCOL_VERSION} · app ${__APP_VERSION__}`),
  );

  return {
    el,
    setOffline(ready: boolean) {
      // Rebuild children (not textContent) so the decorative icon survives.
      replaceChildren(
        offline,
        icon(ready ? CircleCheck : Timer, { size: 20 }),
        ready ? 'Ready offline. You can use this app in airplane mode.' : 'Preparing offline use… keep this page open while online.',
      );
      offline.classList.toggle('ready', ready);
    },
  };
}
