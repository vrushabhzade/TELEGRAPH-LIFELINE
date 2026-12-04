import './styles.css';
import { createStore } from '../core/storage.ts';
import { createAboutView } from './about-view.ts';
import { h, show } from './dom.ts';
import { createListenView } from './listen-view.ts';
import { setupPwa } from './pwa.ts';
import { Radio } from './radio.ts';
import { createSendView } from './send-view.ts';
import { Settings } from './settings.ts';

function storageOrUndefined(): Storage | undefined {
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

const store = createStore(storageOrUndefined());
const radio = new Radio(store);
const settings = new Settings(store);

const sendView = createSendView(radio, settings);
const listenView = createListenView(radio);
const about = createAboutView();

const tabs = [
  { id: 'send', label: 'Send', view: sendView },
  { id: 'listen', label: 'Listen', view: listenView },
  { id: 'about', label: 'About', view: about.el },
] as const;

const tabButtons = tabs.map((t, i) =>
  h(
    'button',
    {
      type: 'button',
      role: 'tab',
      id: `tab-${t.id}`,
      'aria-controls': `view-${t.id}`,
      'aria-selected': String(i === 0),
      tabindex: i === 0 ? 0 : -1,
      onclick: () => select(i),
    },
    t.label,
  ),
);

function select(i: number) {
  tabs.forEach((t, j) => {
    const on = i === j;
    show(t.view, on);
    tabButtons[j]!.setAttribute('aria-selected', String(on));
    tabButtons[j]!.tabIndex = on ? 0 : -1;
  });
  tabButtons[i]!.focus();
}

const tablist = h('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Screens' }, ...tabButtons);
tablist.addEventListener('keydown', (e) => {
  const current = tabButtons.findIndex((b) => b.getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowRight') select((current + 1) % tabs.length);
  else if (e.key === 'ArrowLeft') select((current + tabs.length - 1) % tabs.length);
});

const offlineBadge = h('span', { class: 'offline-badge', hidden: true, title: 'All files are cached on this phone' }, 'Ready offline');
const updateBanner = h('div', { class: 'update-banner', hidden: true, role: 'status' });

const root = document.getElementById('app')!;
root.append(
  h('header', { class: 'app-header' }, h('h1', {}, 'Telegraph Lifeline'), offlineBadge),
  updateBanner,
  tablist,
  h('main', {}, sendView, listenView, about.el),
);

// New alerts switch to the Listen tab so they are seen.
radio.onNewAlert(() => select(1));

about.setOffline(false);
let pendingUpdate: (() => void) | null = null;
function renderUpdate() {
  const visible = pendingUpdate !== null && !radio.busy;
  show(updateBanner, visible);
  if (!visible) return;
  updateBanner.replaceChildren(
    'A new version is ready. ',
    h('button', { type: 'button', class: 'link', onclick: () => pendingUpdate?.() }, 'Reload'),
  );
}
radio.onStatus(renderUpdate);

setupPwa({
  onOfflineReady() {
    show(offlineBadge, true);
    about.setOffline(true);
  },
  onUpdateAvailable(apply) {
    pendingUpdate = apply;
    renderUpdate();
  },
});
