import './styles.css';
import { createStore } from '../core/storage.ts';
import { createAboutView } from './about-view.ts';
import { h, show } from './dom.ts';
import { CircleCheck, Ear, Info, Send, WifiOff, icon } from './icons.ts';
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
  { id: 'send', label: 'Send', icon: Send, view: sendView },
  { id: 'listen', label: 'Listen', icon: Ear, view: listenView },
  { id: 'about', label: 'About', icon: Info, view: about.el },
] as const;

// The visible label is the tab's accessible name; the icon is decorative (aria-hidden).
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
    icon(t.icon, { size: 20 }),
    t.label,
  ),
);

const docStyle = document.documentElement.style;

// --sendbar-h is the Send_Bar height only while the Send view is visible (Req 2.8).
// The Send view's ResizeObserver also writes 0px on hide and the measured height on
// show. If a hide and a show land in the same frame, that observer sees no size
// change and stays silent, so the value from before the hide is put back here.
let sendShown = true;
let sendbarBeforeHide = '';

function select(i: number) {
  tabs.forEach((t, j) => {
    const on = i === j;
    show(t.view, on);
    tabButtons[j]!.setAttribute('aria-selected', String(on));
    tabButtons[j]!.tabIndex = on ? 0 : -1;
  });
  const sendOn = tabs[i]!.view === sendView;
  if (!sendOn && sendShown) {
    sendbarBeforeHide = docStyle.getPropertyValue('--sendbar-h');
    docStyle.setProperty('--sendbar-h', '0px');
  } else if (sendOn && !sendShown && sendbarBeforeHide) {
    docStyle.setProperty('--sendbar-h', sendbarBeforeHide);
  }
  sendShown = sendOn;
  tabButtons[i]!.focus();
}

const tablist = h('nav', { class: 'tabs', role: 'tablist', 'aria-label': 'Screens' }, ...tabButtons);
tablist.addEventListener('keydown', (e) => {
  const current = tabButtons.findIndex((b) => b.getAttribute('aria-selected') === 'true');
  if (e.key === 'ArrowRight') select((current + 1) % tabs.length);
  else if (e.key === 'ArrowLeft') select((current + tabs.length - 1) % tabs.length);
});

const offlineBadge = h(
  'span',
  { class: 'offline-badge', hidden: true, title: 'All files are cached on this phone' },
  icon(WifiOff, { size: 16 }),
  'Ready offline',
);
const updateBanner = h('div', { class: 'update-banner', hidden: true, role: 'status' });

const root = document.getElementById('app')!;
root.append(
  h('header', { class: 'app-header' }, h('h1', {}, 'Telegraph Lifeline'), offlineBadge),
  updateBanner,
  tablist,
  h('main', {}, sendView, listenView, about.el),
);

// ---- Tab_Bar height → --tabbar-h (Req 2.8) ----
// The root rule is scroll-padding-top: var(--tabbar-h), so a focused control
// scrolls into view below the sticky Tab_Bar.
let lastTabbarH = '';
function writeTabbarH(borderBoxHeight: number) {
  const value = `${Math.max(0, Math.ceil(borderBoxHeight))}px`;
  if (value === lastTabbarH) return;
  lastTabbarH = value;
  docStyle.setProperty('--tabbar-h', value);
}
if (typeof ResizeObserver === 'function') {
  new ResizeObserver((entries) => {
    for (const entry of entries) {
      const box = entry.borderBoxSize?.[0]; // missing before Safari 15.4
      writeTabbarH(box ? box.blockSize : entry.target.getBoundingClientRect().height);
    }
  }).observe(tablist);
} else {
  const measureTabbar = () => writeTabbarH(tablist.getBoundingClientRect().height);
  measureTabbar();
  window.addEventListener('resize', measureTabbar);
}

// New alerts switch to the Listen tab so they are seen.
radio.onNewAlert(() => select(1));

about.setOffline(false);
let pendingUpdate: (() => void) | null = null;
function renderUpdate() {
  const visible = pendingUpdate !== null && !radio.busy;
  show(updateBanner, visible);
  if (!visible) return;
  updateBanner.replaceChildren(
    icon(CircleCheck, { size: 20 }),
    h('span', {}, 'A new version is ready.'),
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
