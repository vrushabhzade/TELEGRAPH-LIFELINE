# Design Document

## Overview

This refresh rewrites the presentation and interaction layer of the Telegraph Lifeline PWA — the Send, Listen, and About screens — without touching anything that goes over the air. `src/core/`, `src/audio/`, `protocol.md`, and `src/core/generated/protocol.ts` stay byte-identical. Every change lives in `src/app/` (TypeScript, the existing `h()` DOM builder), `src/app/styles.css`, the `docs/` change list, the README, and the `e2e/` test suite.

The work splits into three layers:

1. **Pure view-model helpers** (DOM-free): preview text, severity classification, headcount model, place filtering, speed names, geolocation error mapping, remaining-seconds math, and the transmit state reducer. These are unit- and property-tested in the existing Vitest node environment under `tests/`.
2. **View modules** (`send-view.ts`, `listen-view.ts`, `about-view.ts`): wire the helpers to the DOM, manage focus, lock fieldsets, and drive ARIA state.
3. **Presentation** (`styles.css`, `icons.ts`): design tokens, 48 px targets, sticky Send bar, bundled Lucide icons, reduced-motion handling, and `:focus-visible` rings.

The driving constraints come from the three workspace steering rules. **offline-first**: Lucide icons are named imports bundled by Vite into the precached JS — no runtime fetch, no new asset to add to the precache manifest, system fonts only. **tiny-payload** and **reliability-over-speed**: the payload, frame, modem, three-copy retransmission, and dedup are untouched; `slow` stays the default; typed place-search text never reaches the Alert or storage.

## Architecture

```
                         ┌─────────────────────────────────────────┐
                         │                main.ts                   │
                         │  tabs (tablist) · header · offline badge  │
                         └───────┬───────────────┬───────────────┬──┘
                                 │               │               │
                   ┌─────────────▼───┐  ┌────────▼────────┐  ┌───▼──────────┐
                   │  send-view.ts   │  │ listen-view.ts  │  │ about-view.ts│
                   │  (compose +     │  │ (log + meter)   │  │ (limits +    │
                   │   transmit)     │  │                 │  │  time table) │
                   └──┬───┬───┬───┬──┘  └──────┬──────────┘  └──────┬───────┘
          ┌───────────┘   │   │   └──────┐     │                    │
          ▼               ▼   ▼          ▼     ▼                    ▼
   ┌────────────┐  ┌───────────┐  ┌──────────────┐  ┌──────────────────────────┐
   │ preview.ts │  │headcount. │  │ place-search │  │        labels.ts          │
   │            │  │   ts      │  │   .ts        │  │ alertIcon · severity ·    │
   │ txstate.ts │  │           │  │              │  │ speedDisplayName/short     │
   └─────┬──────┘  └─────┬─────┘  └──────┬───────┘  └────────────┬──────────────┘
         │               │               │                       │
         │               │        ┌──────▼──────┐          ┌──────▼──────┐
         │               │        │   geo.ts    │          │  icons.ts   │
         │               │        │ (navigator. │          │ (Lucide     │
         │               │        │ geolocation)│          │  wrapper)   │
         │               │        └─────────────┘          └─────────────┘
         │               │
         ▼               ▼
   ┌──────────────────────────────────────────────────────────────────┐
   │   PROTECTED (unchanged): src/core/compose.ts · msgid · frame       │
   │   · modem · src/core/generated/protocol.ts · src/audio/            │
   └──────────────────────────────────────────────────────────────────┘
```

Arrows point from callers to the modules they depend on. The protected layer is read-only; the app layer may import from it but never modifies it. `src/app/radio.ts` is outside the Protected_Modules, but this spec does not edit it either: the Send view calls its existing `send`, `cancelSend`, and `ids` members. Severity helpers live in `labels.ts`; there is no separate severity module. All helper modules are DOM-free except where they return `SVGElement`/`HTMLElement`.

### Dependency and offline notes

- `icons.ts` imports named icons from `lucide` (`import { createElement, Droplet, ... } from 'lucide'`). Vite tree-shakes and bundles only the referenced icon nodes into the app JS chunk, which the existing `globPatterns: ['**/*.{js,...}']` already precaches. No new file asset, so the precache check (`scripts/check-precache.ts`) needs no new entry (Req 14.1).
- No module adds a network call, font, or remote image (Req 14.2). `geo.ts` only reads `navigator.geolocation` on a user gesture (Req 8.4).
- Speed persistence stays through the existing `Settings` class; no new storage keys (Req 14.5).

## Components and Interfaces

### New module: `src/app/icons.ts`

A single wrapper so every icon has consistent size, stroke, and accessibility behavior.

```ts
import { createElement, type IconNode } from 'lucide';

export interface IconOptions {
  /** Accessible label. When omitted the icon is decorative (aria-hidden). */
  label?: string;
  /** Pixel size for width and height. Default 24. */
  size?: number;
  class?: string;
}

/** Build an inline SVG icon. Decorative by default (aria-hidden="true"). */
export function icon(node: IconNode, opts: IconOptions = {}): SVGElement {
  const el = createElement(node, {
    width: String(opts.size ?? 24),
    height: String(opts.size ?? 24),
    'stroke-width': '2',
    focusable: 'false',
  });
  if (opts.class) el.setAttribute('class', opts.class);
  if (opts.label) {
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', opts.label);
  } else {
    el.setAttribute('aria-hidden', 'true');
  }
  return el;
}
```

Verified icon names used: `Droplet` (Need water), `HeartPulse` (Need medical), `Siren` (Trapped), `ShieldCheck` (Safe), `Construction` (Road blocked), plus `Check`, `Send`, `Ear`, `Info`, `X`, `RotateCcw`, `MapPin`, `MapPinOff`, `Crosshair`, `LocateFixed`, `Search`, `Users`, `Minus`, `Plus`, `Zap`, `Shield`, `Mic`, `MicOff`, `CircleCheck`, `WifiOff`, `Timer`, `Trash`, `CircleX`, `Ban` for controls and states (Req 10.1, 10.3). This replaces the emoji `ICONS` map in `labels.ts` (Req 10.2: no `Extended_Pictographic`, no U+25CF).

### `src/app/labels.ts` (extended)

Keeps `alertLabel`, `formatTime`, `hopText`. Changes:

```ts
export type Severity = 'critical' | 'caution' | 'safe';

/** Total over the five alert codes. */
export function severityOf(code: AlertType): Severity;

/** Lucide icon node for an alert type (replaces the emoji alertIcon). */
export function alertIconNode(code: AlertType): IconNode;

/** Alert types ordered Critical, then Caution, then Safe, protocol order within a tier. */
export const ALERT_TYPES_BY_SEVERITY: readonly AlertTypeInfo[];

export function speedDisplayName(id: SpeedId): string; // "Standard (recommended)" | "Extra reliable (slower)"
export function speedShortName(id: SpeedId): string;   // "Standard" | "Extra reliable"
export function speedSecondary(id: SpeedId): string;   // "40 bit/s · ~9 s"
export function speedEstimate(id: SpeedId): string;    // "~9 s" (= `~${Math.round(estimateSeconds(id))} s`)
```

Severity map: Trapped + Need medical → `critical`; Need water + Road blocked → `caution`; Safe → `safe` (Req 3.1–3.3). `ALERT_TYPES_BY_SEVERITY` sorts `ALERT_TYPE_LIST` by severity rank `{critical:0, caution:1, safe:2}`, stable within a tier (Req 3.6).

Speed secondary text derives bit/s as `1000 / SPEEDS[id].symbolMs` (one bit per symbol: 25 ms gives 40 bit/s for `slow`, 50 ms gives 20 bit/s for `slower`) and seconds as `Math.round(estimateSeconds(id))` (8.9 s gives 9, 17.8 s gives 18) (Req 9.1–9.3). `SPEEDS[id].label` ("Slow"/"Slower") is never shown to the user but stays unchanged (Req 9.8).

### New module: `src/app/preview.ts`

```ts
/** Preview-only people wording. Independent of headcountLabel. */
export function peopleText(headcount: number): string;

export function buildPreview(state: ComposeState, check: ComposeCheck): string;
```

Pure. `peopleText` owns the preview wording and is deliberately separate from `headcountLabel` in `src/core/compose.ts`, which stays unchanged and keeps serving the Listen log (Req 5.10):

- `0 → "people unknown"`
- `1 → "1 person"`
- `2..30 → "${n} people"`
- `31 → "31+ people"` (31 is `HEADCOUNT_MAX`)

`headcountLabel` differs on the endpoints it shares with `peopleText`: it returns `"Not specified"` for 0 and `"31 or more"` for 31, so the two functions must not be aliased. `peopleText` assumes a clamped headcount in `[0, HEADCOUNT_MAX]`.

`buildPreview` rules (Req 5.3–5.9, 5.11–5.13):

- No alert type → `"Choose an alert type"`.
- Otherwise join non-empty segments with `" · "` in order: **label**, **people**, **location**, **speed**.
- label = `alertLabel(state.alertType)`.
- people = `peopleText(state.headcount)`.
- location: `none` → omitted; `place` → place name from `PLACE_LISTS[listId][index-1]`; `coords` valid → `${check.rounded.lat.toFixed(2)}, ${check.rounded.lon.toFixed(2)}`; `coords` invalid → `"coordinates incomplete"`.
- speed = `${speedShortName(state.speed)} ${speedEstimate(state.speed)}` → e.g. `"Standard ~9 s"`.

Worked examples:

- Trapped, headcount 3, None, slow → `"Trapped · 3 people · Standard ~9 s"` (Req 5.7).
- Need medical help, headcount 31, Place "Shelter A", slower → `"Need medical help · 31+ people · Shelter A · Extra reliable ~18 s"` (Req 5.11).
- Safe, headcount 1, None, slow → `"Safe · 1 person · Standard ~9 s"` (Req 5.12).
- Need water, headcount 0, None, slow → `"Need water · people unknown · Standard ~9 s"` (Req 5.13).

### New module: `src/app/headcount.ts`

```ts
export const HEADCOUNT_CHIPS = ['1', '2', '3', '5', '10+', 'Unknown'] as const;
export type ChipId = typeof HEADCOUNT_CHIPS[number];

export function chipValue(chip: ChipId): number;        // '10+'→10, 'Unknown'→0, else Number(chip)
export function chipSelected(chip: ChipId, headcount: number): boolean; // headcount === chipValue(chip)
export function clampHeadcount(n: number): number;      // max(0, min(HEADCOUNT_MAX, round(n)))
export function parseCount(text: string): number;       // integer text → clamp; else 0
export function headcountDisplay(headcount: number): string; // 0 → "-", else String(headcount)
export function minusDisabled(headcount: number): boolean;   // headcount === 0
export function plusDisabled(headcount: number): boolean;    // headcount === HEADCOUNT_MAX
```

All pure (Req 6.1, 6.3–6.6, 6.9–6.13). `parseCount` treats any non-base-10-integer string as 0 (Req 6.13).

Typing rule: on `input`, integer text updates the headcount without rewriting the field, and non-integer text (including an empty field) leaves the headcount unchanged until the user leaves the field. On `change` and `blur`, the view applies `parseCount` and rewrites the field with `headcountDisplay` (Req 6.12, 6.13). On `focus`, the view selects the field text, so typing a digit replaces the "-" placeholder value instead of producing "-3".

The count field becomes `<input type="text" inputmode="numeric" role="spinbutton">` (the current `type="number"` cannot display "-"). The view sets `aria-label="Number of people"`, `aria-valuemin="0"`, `aria-valuemax` = `HEADCOUNT_MAX`, `aria-valuenow` = headcount, and `aria-valuetext="Not specified"` while the headcount is 0 (Req 6.14). The `spinbutton` role is required because `aria-valuetext` is not allowed on a plain textbox, and axe-core reports it under `aria-allowed-attr` (Req 13.6). ArrowUp and ArrowDown in the field step the headcount through `clampHeadcount` (Req 6.15).

### New module: `src/app/place-search.ts`

```ts
export function filterPlaces(list: readonly string[], query: string): { index: number; name: string }[];
```

Returns `{ index, name }` (1-based protocol index) for every entry whose name contains `query` case-insensitively, in protocol order; empty/whitespace query returns the full list (Req 7.3, 7.4). The returned list is always an order-preserving subsequence of `list`.

The view builds the ARIA 1.2 combobox around it:

```ts
interface PlaceSearchController {
  el: HTMLElement;                       // wrapper: input[role=combobox] + ul[role=listbox]
  getSelectedIndex(): number | null;     // committed place index, null until a listed entry is chosen
  onCommit(fn: (index: number | null) => void): void;
  onUseCoordinates(fn: () => void): void;
  reset(): void;
}
```

Behavior (Req 7.1, 7.2, 7.5–7.11): `role="combobox"` with `aria-expanded`, `aria-controls` pointing at the `role="listbox"`, `role="option"` entries, `aria-activedescendant` for the highlighted option. Keyboard: ArrowDown/ArrowUp move the active option, Enter commits it, Escape closes the list. Editing the text after a commit clears the committed index (`onCommit(null)`) until a new entry is chosen. No match → a `"No matching place"` message in a `role="status"` element placed outside the listbox (a listbox may only contain `option` or `group` children, which axe-core checks), plus a `"Use Coordinates instead"` `role="option"` inside the listbox that fires `onUseCoordinates` (Req 7.9, 7.10). The committed value is only the integer index; the typed string is never put into `ComposeState.location` nor persisted (Req 7.11).

### New module: `src/app/geo.ts`

```ts
export interface GeoResult { lat: number; lon: number; }
export type GeoFailure =
  | { kind: 'denied' }      // PERMISSION_DENIED
  | { kind: 'unavailable' } // POSITION_UNAVAILABLE
  | { kind: 'timeout' }     // TIMEOUT or our 20 s deadline
  | { kind: 'unsupported' };

/** Feature-detect; true only in a secure context with navigator.geolocation. */
export function geolocationAvailable(): boolean;

/** Request position once. Rejects with a GeoFailure. 20 s timeout. */
export function getCurrentPosition(timeoutMs?: number): Promise<GeoResult>;

/** Map a failure to the fixed user-facing message. Total. */
export function geoErrorMessage(f: GeoFailure): string;

/** Format decimal degrees with at most 6 fractional digits. */
export function formatCoord(deg: number): string;
```

Messages (Req 8.8–8.10):

- `denied` → `"Location permission is off. Allow it in browser settings or type the coordinates."`
- `unavailable` → `"Position unavailable. Move near a window or type the coordinates."`
- `timeout` → `"Getting a position took too long. Try again or type the coordinates."`

`getCurrentPosition` wraps `navigator.geolocation.getCurrentPosition` in a Promise with `{ enableHighAccuracy: true, timeout: 20000 }` and a defensive `setTimeout` that rejects with `timeout` if the callback never fires (Req 8.10). It is only ever called from the GPS button click (Req 8.4). `geolocationAvailable()` gates whether the button renders (Req 8.2, 8.3). `formatCoord` keeps ≤6 decimals (Req 8.6).

### New module: `src/app/txstate.ts`

A pure reducer for the Send bar state machine and the Pending_Alert (Req 11). The model carries both the Transmit_State and the pending Alert so that Resend, "Send again", and "Try again" reuse one Message_ID, and `radio.ids.next()` is called only for a genuinely new alert.

```ts
import type { Alert } from '../core/frame.ts';
import type { SpeedId } from '../core/generated/protocol.ts';

export type TxState = 'compose' | 'sending' | 'sent' | 'cancelled' | 'audioBlocked' | 'error';

/** The Alert most recently handed to radio.send, plus the speed it was last sent at. */
export interface PendingAlert {
  alert: Alert;    // the exact object passed to radio.send; alert.messageId is the allocated Message_ID
  speed: SpeedId;  // speed of the most recent transmission; Resend from Sent reuses this
}

export interface TxModel {
  state: TxState;
  pending: PendingAlert | null;
}

export const INITIAL_TX: TxModel = { state: 'compose', pending: null };

export type TxEvent =
  | { t: 'send'; alert: Alert; speed: SpeedId }  // Send with no pending: caller already allocated the id + built the alert
  | { t: 'retry'; speed: SpeedId }               // Send again / Try again: reuse pending at the current speed selection
  | { t: 'resend' }                              // Resend from Sent: reuse pending at its stored (original) speed
  | { t: 'ended' } | { t: 'cancelled' }
  | { t: 'audioBlocked' } | { t: 'error' }
  | { t: 'speedChange'; speed: SpeedId }         // speed selector moved while a pending exists: keep pending and its id
  | { t: 'edit' }                                // type / headcount / location edit: discard pending, return to compose
  | { t: 'done' };                               // discard pending, return to compose

export function txReduce(m: TxModel, e: TxEvent): TxModel;

/** The next Send_Button activation must allocate a new Message_ID exactly when there is no pending Alert. */
export function needsNewId(m: TxModel): boolean; // m.pending === null

/** Button label for the current model and the selected speed, e.g. "Send alert · ~9 s". */
export function sendButtonLabel(m: TxModel, speed: SpeedId, hasType: boolean): string;

/** Compose controls are locked exactly while transmitting or after a completed send. */
export function controlsLocked(s: TxState): boolean; // s === 'sending' || s === 'sent'

export function remainingSeconds(totalSec: number, elapsedSec: number): number; // max(0, ceil(total - elapsed))
```

Transition table (state and pending together):

| From state | Event | To state | pending after |
|---|---|---|---|
| compose | send(alert, speed) | sending | `{ alert, speed }` |
| cancelled | retry(speed) | sending | `{ alert, speed }` (same alert, speed updated to current) |
| audioBlocked | retry(speed) | sending | `{ alert, speed }` (same alert, speed updated to current) |
| error | retry(speed) | sending | `{ alert, speed }` (same alert, speed updated to current) |
| sent | resend | sending | unchanged (reuse `pending`, transmit at `pending.speed`) |
| sending | ended | sent | unchanged |
| sending | cancelled | cancelled | unchanged |
| sending | audioBlocked | audioBlocked | unchanged |
| sending | error | error | unchanged |
| any | speedChange(speed) | unchanged | unchanged (never discards) |
| compose, cancelled, audioBlocked, error | edit | compose | `null` |
| sending, sent | edit | unchanged | unchanged (controls are locked, Req 11.4) |
| sent | done | compose | `null` |
| any | (unknown / undefined transition) | unchanged | unchanged |

Key rules:

- **One ID per alert (Req 11.22, 11.23, 1.3).** The view only allocates when `needsNewId(model)` is true, i.e. `pending === null`. In that case it calls `radio.ids.next()` exactly once, builds the Alert with `buildAlert(state, id)`, and dispatches `send`. For every other Send activation (`retry` from Cancelled/Audio_Blocked/Error, `resend` from Sent) it reuses `pending.alert`, so a receiver dedups the three copies and logs the alert once.
- **Speed selection on retry (Req 11.9, 11.18, 11.19).** `send` and `retry` record the speed actually used in `pending.speed`. "Send again" and "Try again" dispatch `retry(speed = current selection)`, so a speed change before them takes effect (Req 11.19). `resend` from Sent carries no speed and transmits at `pending.speed`, the speed of the original Sent transmission (reconciled earlier decision: Sent → Resend keeps the original speed; Cancelled / Error / Audio_Blocked → the next send uses the current speed selection).
- **Speed change keeps the alert (Req 11.19).** `speedChange` is a no-op on both `state` and `pending`, so changing the selector while a pending exists keeps the same Alert and Message_ID. The view dispatches `speedChange` (not `edit`) from the speed radios.
- **Edits discard the pending (Req 11.20).** The view dispatches `edit` when the user changes the alert type, headcount, Location_Mode, chosen place, Place_Search text, Latitude, or Longitude; the model returns to `compose` with `pending = null`, so the next Send allocates a fresh Message_ID. The reducer ignores `edit` in `sending` and `sent`: the compose controls are locked there, and accepting it would drop the outcome event of the transmission in progress.
- **Done discards the pending (Req 11.10, 11.21).** `done` returns to `compose` with `pending = null`; the view also resets alert type to null, headcount to 0, and Location_Mode to None, keeping the current speed.
- `controlsLocked` is true only in `sending` and `sent`, so the preview matches the Alert being transmitted (Req 11.4). `cancelled`, `audioBlocked`, and `error` keep the Compose_State and re-enable Send (Req 11.6, 11.12, 11.13). `error` is the Error Transmit_State from the glossary.

`sendButtonLabel` (Req 2.3, 2.4, 11.16, 11.17, 11.24): with no alert type → `"Choose an alert type"` (and the view disables the button). Otherwise the label is a prefix plus `" · " + speedEstimate(speed)`:

- `compose`, `sending`, and `sent` → `"Send alert · ~S s"` (the view disables the button in `sending` and `sent`, where Cancel, Resend, and Done are the transmit actions, Req 11.24)
- `cancelled` → `"Send again · ~S s"`
- `audioBlocked`, `error` → `"Try again · ~S s"`

Live regions (Req 11.14): the polite live region receives one message per state change ("Sending copy N of 3" per copy, "Cancelled.", the Sent text, the error text). The "About S s left" text and the progress bar sit outside every live region, so the 250 ms timer never triggers announcements.

### `src/app/send-view.ts` (rewrite)

Keeps the exported `createSendView(radio, settings)` signature and the `#view-send`, `#send`, `#lat`, `#lon`, `#coord-preview`, `#lat-error`, `#lon-error`, `.tx-status`, `#view-send .message` hooks the E2E suite relies on (Req 15.2, 15.3). Structure:

- **What do you need?** `fieldset`/`legend`; alert-type buttons rendered from `ALERT_TYPES_BY_SEVERITY`, each a `button` with `aria-pressed`, a severity class, a Lucide icon, and the protocol label (Req 3, 4.1, 4.4).
- **Where?** `fieldset`; `None`/`Place`/`Coordinates` as native radios (Req 4.4); Place mode shows the `PlaceSearchController`, Coordinates mode shows lat/lon inputs, the GPS button (when available), and `#coord-preview` (Req 7.1, 8.1).
- **How many people?** `fieldset`; minus button, count input (`aria-label="Number of people"`), plus button, then the six Quick_Chips as `aria-pressed` buttons (Req 6).
- **Speed** `fieldset`; two radios showing `speedDisplayName` + `speedSecondary` (Req 9.1, 9.2).
- **Message_Preview** card with accessible name "Message preview", directly above the Send bar (Req 5.1).
- **Send_Bar** `.send-bar`: the full-width Send button (≥56 px), the estimate, the `.tx-status`/progress/Cancel panel, the Sent panel (Resend + Done), and `#view-send .message`. A polite live region announces state changes (Req 2, 11.14).

A single `render()` reads the view model (preview text, `sendButtonLabel`/disabled, chip/type/mode/speed selection, coord preview, error text, `aria-invalid`) and applies it; `controlsLocked(model.state)` disables the compose `fieldset`s and `#send` (Req 11.4, 11.24). Each Send or Resend click resets `.tx-status` to "Starting…" and the progress bar to 0 before calling `radio.send`, as the current view does, so a stale "Sending copy 1 of 3" from an earlier attempt is never shown. The view holds one `TxModel` (`INITIAL_TX`) and dispatches through `txReduce`:

- **Send click.** If `needsNewId(model)`, call `radio.ids.next()` exactly once, `buildAlert(state, id)`, and dispatch `{ t: 'send', alert, speed: state.speed }`. Otherwise, in `sent` (reached through the Resend button, because `#send` is disabled there) dispatch `{ t: 'resend' }` (transmit `model.pending.alert` at `model.pending.speed`); if `cancelled`/`audioBlocked`/`error`, dispatch `{ t: 'retry', speed: state.speed }` (transmit `model.pending.alert` at the current speed). The `Alert` handed to `radio.send` is always `model.pending.alert` after the reduce, so retries reuse the Message_ID (Req 11.9, 11.18, 11.22, 11.23).
- **Compose edits** (alert type, headcount, Location_Mode, place, Place_Search text, lat, lon) dispatch `{ t: 'edit' }` before re-render, discarding any pending (Req 11.20).
- **Speed radios** dispatch `{ t: 'speedChange', speed }`, which keeps the pending and its Message_ID (Req 11.19).
- **Done** dispatches `{ t: 'done' }` and resets the Compose_State (Req 11.10, 11.21).

Sending uses the unchanged `radio.send(alert, speed, onProgress)` / `radio.cancelSend()`. `AudioBlockedError` → `audioBlocked` state with a `role="alert"` message (Req 11.11); other rejections → `"Could not play the alert."` (Req 11.13).

**Scroll-padding wiring (Req 2.8).** `send-view.ts` observes its `.send-bar` element with a `ResizeObserver` and writes the measured border-box height to the root custom property: `document.documentElement.style.setProperty('--sendbar-h', `${Math.ceil(h)}px`)`. The Send_Bar height changes across Compose / Sending / Sent / Error panels and when the button label or messages wrap, so the observer keeps `--sendbar-h` current for every layout (the `env(safe-area-inset-bottom)` term is added in CSS, not here). The view clears `--sendbar-h` to `0px` when it is hidden and re-measures when shown, so Listen and About never reserve Send_Bar space. Programmatic `focus()` calls (e.g. moving focus to the Latitude field after "Use Coordinates instead", or back to `#send` after an error) pass no `preventScroll`, so the browser's scroll-into-view applies the root `scroll-padding`.

### `src/app/listen-view.ts` (edits)

Replace `alertIcon` emoji with `icon(alertIconNode(code))`, add the severity class to each log entry, and show `speedShortName(e.speed)` on the Path line instead of `SPEEDS[e.speed].label` (Req 3.5, 9.4). The processing warning refers to `slower` as "Extra reliable (slower)" (Req 9.6). The `● Receiving` indicator loses its U+25CF bullet in favor of a Lucide icon (Req 10.2). All existing texts the E2E suite asserts ("Stop listening", "CRC OK", "3 people", "Shelter A", "Need medical help") are preserved (Req 15.2). `#listen-toggle` keeps the exact text "Stop listening" with any icon added as a decorative SVG, because `app.spec.ts` asserts it with `toHaveText`. The "Resume listening" button keeps starting audio only from its click (Req 14.4).

### `src/app/about-view.ts` (edits)

The transmission-time table Speed column shows `speedDisplayName(id)`; tips refer to the `slower` profile as "Extra reliable (slower)" (Req 9.5, 9.6). The "✓ Ready offline…" string keeps the text "Ready offline" that the E2E asserts, replacing the ✓ glyph with a Lucide icon (Req 10.2, 15.2). Real-limits text is unchanged (Req 1.7).

### `src/app/main.ts` (edits)

`main.ts` owns the Tab_Bar and view switching, so it keeps the scroll-padding properties correct across views (Req 2.8):

- A `ResizeObserver` on the sticky `role="tablist"` element writes its border-box height to `--tabbar-h` on the document root. The Tab_Bar is present in every view, so `--tabbar-h` is always current.
- `select(i)` is the single place a view becomes visible or hidden. The Send view's own `ResizeObserver` sets `--sendbar-h` while it is shown and clears it to `0px` when hidden; `select` triggers that visibility change (through the existing `show(view, on)` call), so switching to Listen or About drops the Send_Bar padding and switching back restores it.

The existing tablist roles, `aria-selected`, and ArrowLeft/ArrowRight navigation are unchanged (Req 12.5).

### `src/app/styles.css` (rewrite)

Design tokens and layout:

```css
:root {
  /* spacing: multiples of 4 */
  --space-1: 4px;  --space-2: 8px;  --space-3: 12px;
  --space-4: 16px; --space-6: 24px; --space-8: 32px;
  /* radius 12–16 */
  --radius: 14px;  --radius-sm: 12px;
  /* color: measured WCAG ratios as bg / surface / surface-2 */
  --bg: #0f0f10; --surface: #1a1a1d; --surface-2: #242428;
  --text: #f5f5f7;           /* 17.60 / 15.95 / 14.20 */
  --muted: #b9b9c0;          /* 9.82 / 8.90 / 7.93 */
  --sev-critical: #ff7a6e;   /* 7.54 / 6.83 / 6.08 */
  --sev-caution: #ffb020;    /* 10.48 / 9.49 / 8.46 */
  --sev-safe: #4ade80;       /* 10.99 / 9.96 / 8.87 */
  --selected: #f5f5f7;       /* fill for selected non-severity options: 17.60 / 15.95 / 14.20 */
  --ink: #111;               /* text and check icon on fills: critical 7.43, caution 10.33, safe 10.84, selected 17.34 */
  --control-border: #8a8a93; /* 5.60 / 5.07 / 4.52, ≥3:1 for 1.4.11 */
  --focus: #7cc4ff;          /* 10.22 / 9.26 / 8.25 */
  --disabled-bg: #3a3a40; --disabled-text: #d4d4d8; /* text on disabled-bg 7.64 */
  /* kept from the current stylesheet: */
  --accent: #ffb020;         /* Send button fill, ink on it 10.33 */
  --good: #46d17a;           /* 9.73 / 8.82 / 7.85 */
  --fair: #ffd23f;           /* 13.27 / 12.02 / 10.71 */
  --poor: #ff6b5b;           /* error text: 6.85 / 6.21 / 5.53 */
}
```

`--panel` and `--line` are replaced by `--surface` and `--control-border` when task 13.1 rewrites the rules. Decorative fieldset and card outlines may use a lower-contrast color because WCAG 1.4.11 does not apply to them.

- Every `margin`/`padding`/`gap` uses a spacing token or `0` (Req 10.4); buttons, chips, inputs, cards use `--radius`/`--radius-sm` within 12–16 px (Req 10.5); system font stack only (Req 10.6).
- All interactive elements ≥48×48 px; Send button ≥56 px and full content-column width (Req 2.2, 12.3).
- Selected state: `border-width: 3px`, a visible check icon in `--ink`, and a fill. Alert-type buttons fill with their severity color; chips, Location_Mode, Speed_Option, and place options fill with `--selected`. The selected border uses the same color as the fill, so the border's adjacent color is the surrounding surface (ratios above, all ≥6.08:1). Unselected: `--surface` fill, a 1 px `--control-border` border, and no check. Unselected alert-type buttons show the severity color on the icon and a left stripe (≥6.08:1 against the surfaces). Border width and the check icon make the selection distinguishable without color (Req 4.2, 4.3, 12.2).
- `.send-bar { position: sticky; bottom: 0; padding-bottom: calc(var(--space-3) + env(safe-area-inset-bottom)); }` with an opaque `--bg` background. The Send bar is the last child of `#view-send` and no ancestor sets `overflow`, so at full scroll it rests in normal flow below the last control and covers nothing. No spacer element is needed (Req 2.1, 2.7). Tabs stay `position: sticky; top: 0` (Req 12.5).
- **Focus Not Obscured (Req 2.8, 13.9).** The scrolling root is `html`; it is the scroll container the two sticky bars sit over. Two custom properties hold the live bar heights:

  ```css
  :root { --tabbar-h: 0px; --sendbar-h: 0px; }
  html {
    scroll-padding-top: var(--tabbar-h);
    scroll-padding-bottom: calc(var(--sendbar-h) + env(safe-area-inset-bottom));
  }
  ```

  The browser honors `scroll-padding` when it scrolls a newly focused element into view (both keyboard Tab and a programmatic `element.focus()` without `preventScroll`), so a focused control lands below the Tab_Bar and above the Send_Bar. `--tabbar-h` always reflects the Tab_Bar height. `--sendbar-h` is the Send_Bar height **only while the Send view is visible**; Listen and About set `--sendbar-h: 0px` so those views reserve space for the Tab_Bar alone. `env(safe-area-inset-bottom)` is added in CSS, so the JS measurement feeds only the raw Send_Bar box height.
- Scrolling honors reduced motion: `html { scroll-behavior: smooth; }` lives inside a `@media (prefers-reduced-motion: no-preference)` block, so when `prefers-reduced-motion: reduce` matches the default `auto` (instant) scroll is used and no smooth scrolling animates a `focus()` jump (Req 12.9).
- `:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }`. Measured against the fills, `--focus` reaches only 1.36 (critical), 1.03 (caution), 1.08 (safe), and 1.72 (`--selected`), so the ring must never touch a fill. The 2 px offset puts the surrounding background on both sides of the ring, where it measures 8.25 to 10.22. Rules: never set `outline-offset` below 2 px or `outline: none` on a focusable element, and never clip the ring with `overflow: hidden` on a control's container. Visually hidden native radios draw the ring on their label box with `.seg input:focus-visible + span { outline: 3px solid var(--focus); outline-offset: 2px; }`, as the current stylesheet already does (Req 12.2, 12.4).
- `@media (prefers-reduced-motion: reduce) { *, *::before, *::after { transition: none !important; animation: none !important; } }` — the remaining-seconds text still updates via JS `setInterval`, not CSS (Req 12.9, 12.10).

## Data Models

### ComposeState (unchanged shape, from `src/core/compose.ts`)

```ts
interface ComposeState {
  alertType: AlertType | null;
  headcount: number;                 // 0..31, 0 = unspecified
  location: { mode: 'none' }
          | { mode: 'place'; listId: number; index: number }
          | { mode: 'coords'; lat: string; lon: string };
  speed: SpeedId;                    // 'slow' | 'slower'
}
```

The view keeps `lat`, `lon` strings and the committed `placeIndex` locally, exactly as today. The place search's typed text is view-local and never written into `state.location` (which carries only `index`) (Req 7.11).

### View model (derived each render, not persisted)

```ts
interface SendVm {
  preview: string;                   // buildPreview(state, check)
  sendLabel: string; sendDisabled: boolean;
  typeSelected: Record<AlertType, boolean>;
  chipSelected: Record<ChipId, boolean>;
  countDisplay: string; minusDisabled: boolean; plusDisabled: boolean;
  tx: TxState; controlsLocked: boolean;
  remaining: number;                 // remainingSeconds(total, elapsed)
}
```

Persistence is unchanged: only `Settings.speed` is stored, through the existing storage module (Req 14.5).

## Error Handling

| Condition | Source | Handling | UI | Req |
|---|---|---|---|---|
| No alert type selected | `validateCompose` | Send disabled | Button "Choose an alert type"; preview "Choose an alert type" | 2.4, 5.8 |
| Invalid coordinates | `validateCompose.errors.lat/lon` | Send disabled | `#lat-error`/`#lon-error`, `aria-invalid="true"`, preview "coordinates incomplete" | 2.5, 5.9, 8.12, 12.7 |
| Place mode, nothing chosen | `PlaceSearchController.getSelectedIndex()===null` | Send disabled | Hint "Choose a place from the list" | 7.7 |
| No place matches query | `filterPlaces` empty | — | "No matching place" + "Use Coordinates instead" | 7.9, 7.10 |
| GPS permission denied | `GeoFailure.denied` | keep fields | `role="alert"` with denied message | 8.8, 8.11 |
| GPS position unavailable | `GeoFailure.unavailable` | keep fields | `role="alert"` with unavailable message | 8.9, 8.11 |
| GPS timeout (>20 s) | `GeoFailure.timeout` | keep fields | `role="alert"` with timeout message | 8.10, 8.11 |
| GPS unsupported | `geolocationAvailable()===false` | hide button | manual entry still works | 8.3 |
| Audio blocked on send | `AudioBlockedError` from `radio.send` | → `audioBlocked`, keep Compose_State and `pending`, Send enabled; next Send is `retry` (same Alert/ID, current speed) | `role="alert"` with error message; button "Try again · ~S s" | 11.11, 11.12, 11.16, 11.18 |
| Other send rejection | any other error | → `error`, keep `pending`, controls enabled; next Send is `retry` (same Alert/ID, current speed) | "Could not play the alert."; button "Try again · ~S s" | 11.13, 11.16, 11.18 |
| User cancels send | `radio.cancelSend()` → outcome `cancelled` | → `cancelled`, keep Compose_State and `pending`; next Send is `retry` (same Alert/ID, current speed) | "Cancelled." in `#view-send .message`; button "Send again · ~S s" | 11.5, 11.6, 11.17, 11.18 |
| Edit while pending exists | type / headcount / location edit | → `compose`, discard `pending`; next Send allocates a new Message_ID | preview and button update to the edited state | 11.20, 11.22 |
| localStorage unavailable | existing storage module | in-memory fallback (unchanged) | — | 14.5 |

Invalid frames over the air are still handled entirely by the protected `Radio`/decoder and only touch rejection counters (Req 1.6) — the view never changes that path.

## Correctness Properties

*A property is a characteristic or behavior that should hold true across all valid executions of a system — a formal statement about what the system should do. Properties bridge human-readable specifications and machine-verifiable correctness guarantees.*

### Property 1: Message preview segment structure

*For any* Compose_State with a selected alert type and its `validateCompose` result, `buildPreview` produces the non-empty segments in the order label, people, location, speed, joined by `" · "`, where the people segment equals `peopleText(headcount)` ("people unknown" for 0, "1 person" for 1, "N people" for 2..30, "31+ people" for 31), the location segment is omitted for None, the place name for Place, the two-decimal rounded coordinates for valid Coordinates, and "coordinates incomplete" for invalid Coordinates, and the speed segment is `speedShortName(speed)` followed by the rounded estimate.

**Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.9, 5.11, 5.12, 5.13**

### Property 2: Preview people wording is independent of headcountLabel

*For any* headcount in `[0, HEADCOUNT_MAX]`, `peopleText` returns the preview wording ("people unknown", "1 person", "N people", "31+ people") while `headcountLabel` keeps its own wording ("Not specified", "1 person", "N people", "31 or more"), so the two functions differ at headcount 0 and headcount 31 and `src/core/compose.ts` is never changed to match the preview.

**Validates: Requirements 5.4, 5.10**

### Property 3: Severity classification is total and orders the type list

*For any* alert type code, `severityOf` returns exactly one of critical/caution/safe (Trapped and Need medical critical, Need water and Road blocked caution, Safe safe), and in `ALERT_TYPES_BY_SEVERITY` every earlier entry has a severity rank less than or equal to each later entry, with all Critical types before Caution and all Caution before Safe, preserving protocol order within each tier.

**Validates: Requirements 3.1, 3.2, 3.3, 3.6**

### Property 4: Headcount clamp stays in range and is idempotent

*For any* real number `n`, `clampHeadcount(n)` is an integer in `[0, HEADCOUNT_MAX]`, and `clampHeadcount(clampHeadcount(n)) === clampHeadcount(n)`.

**Validates: Requirements 6.3, 6.4, 6.12**

### Property 5: Stepper bounds match the headcount

*For any* headcount in `[0, HEADCOUNT_MAX]`, `minusDisabled` is true exactly when the headcount is 0 and `plusDisabled` is true exactly when the headcount equals `HEADCOUNT_MAX`.

**Validates: Requirements 6.5, 6.6**

### Property 6: Exactly the matching quick chip is selected

*For any* headcount in `[0, HEADCOUNT_MAX]`, `chipSelected(chip, headcount)` is true for a chip if and only if `chipValue(chip)` equals the headcount (with "Unknown" matching 0 and "10+" matching 10), so at most one chip is selected.

**Validates: Requirements 6.9, 6.10, 6.11**

### Property 7: Non-integer count text resets to zero

*For any* string that is not a base-10 integer, `parseCount` returns 0; *for any* integer string, `parseCount` equals `clampHeadcount` of the parsed value.

**Validates: Requirements 6.12, 6.13**

### Property 8: Place filter is an order-preserving case-insensitive subsequence

*For any* query string and the built-in place list, `filterPlaces` returns an order-preserving subsequence of the list in which every included entry contains the query case-insensitively and every excluded entry does not, and an empty or whitespace-only query returns the full list in protocol order.

**Validates: Requirements 7.3, 7.4**

### Property 9: Place mode encodes only the index, never the typed text

*For any* committed place index and *any* typed search text, the Alert built from the resulting Compose_State has `location` equal to `{ kind: 'place', listId, index }` with no occurrence of the typed text, and editing the search text after a commit clears the committed index.

**Validates: Requirements 7.8, 7.11**

### Property 10: Geolocation error mapping is total

*For any* `GeoFailure` value, `geoErrorMessage` returns the fixed non-empty message defined for that failure kind, and a successful position result produces no error message.

**Validates: Requirements 8.8, 8.9, 8.10, 8.11**

### Property 11: GPS coordinate formatting keeps at most six decimals

*For any* finite decimal-degree value, `formatCoord` produces a string with at most six fractional digits that parses back to within 5e-7 of the input.

**Validates: Requirements 8.6**

### Property 12: Speed names and secondary text are fixed per profile

*For any* `SpeedId`, `speedDisplayName`, `speedShortName`, and `speedSecondary` equal the required strings ("Standard (recommended)"/"Standard"/"40 bit/s · ~9 s" for slow, "Extra reliable (slower)"/"Extra reliable"/"20 bit/s · ~18 s" for slower), the seconds come from `Math.round(estimateSeconds(id))`, and `SPEEDS[id].label` remains "Slow"/"Slower".

**Validates: Requirements 9.1, 9.2, 9.3, 9.8**

### Property 13: Remaining seconds is a non-negative, non-increasing integer

*For any* `totalSec ≥ 0` and *any* `elapsedSec`, `remainingSeconds` returns an integer greater than or equal to 0 that equals 0 whenever `elapsedSec ≥ totalSec` and never increases as `elapsedSec` increases.

**Validates: Requirements 11.2, 11.3**

### Property 14: Transmit reducer stays in defined states and locks controls correctly

*For any* sequence of transmit events applied to `txReduce` from `INITIAL_TX`, every resulting `state` is one of the six defined states, `controlsLocked` is true exactly in `sending` and `sent`, a `done` event from `sent` returns to `compose` with `pending === null`, an `edit` in `sending` or `sent` leaves the model unchanged, and the `cancelled`, `audioBlocked`, and `error` states are reachable only from `sending`.

**Validates: Requirements 11.1, 11.4, 11.5, 11.6, 11.7, 11.10, 11.12, 11.13**

### Property 15: A new Message_ID is allocated once per distinct pending alert

*For any* sequence of user actions driven through the Send-click logic and `txReduce` with a counting fake for `radio.ids.next()`, the number of `ids.next()` calls equals the number of Send clicks taken while `pending === null` (the `send` events), which equals the number of distinct pending Alerts created; `resend`, `retry`, and `speedChange` never allocate, and an `edit` or `done` followed by a later Send allocates exactly one new id.

**Validates: Requirements 1.3, 11.15, 11.20, 11.21, 11.22, 11.23**

### Property 16: Retries without edits transmit the identical Alert object and Message_ID

*For any* sequence of `send` then zero or more `retry`/`resend`/`speedChange`/outcome events containing no `edit` or `done`, every transmission after the first uses the same `pending.alert` reference with the same `messageId` as the first; a `speedChange` keeps that pending, a `retry` transmits at the current speed selection, and a `resend` from `sent` transmits at the stored original speed.

**Validates: Requirements 11.9, 11.18, 11.19**

### Property 17: Send button label matches the transmit state and speed

*For any* `TxModel` and selected speed, `sendButtonLabel` returns "Choose an alert type" when no type is selected, and otherwise the state-specific prefix ("Send alert" for compose/sending/sent, "Send again" for cancelled, "Try again" for audioBlocked/error) joined by " · " to `speedEstimate(speed)`.

**Validates: Requirements 2.3, 2.4, 11.16, 11.17, 11.24**

### Property 18: A valid Compose_State builds the same Alert the app transmits

*For any* valid Compose_State and message ID, the Alert object the Send view hands to `radio.send` deep-equals `buildAlert(state, id)` (alert type, headcount, location, message ID, hop count 0), so the refresh transmits the same fields as before.

**Validates: Requirements 1.2, 1.3**

### Property 19: A focused Send_View control is never obscured by the sticky bars

*For any* Target_Width in {360, 390, 768, 1280} and *any* focusable element of the Send_View outside the Send_Bar and Tab_Bar, in both Place and Coordinates compose states, after the browser scrolls that element into view on focus its bounding rectangle does not intersect the Send_Bar rectangle or the Tab_Bar rectangle. This holds because the root `scroll-padding-top` equals the live Tab_Bar height and `scroll-padding-bottom` equals the live Send_Bar height plus `env(safe-area-inset-bottom)`.

**Validates: Requirements 2.8, 13.9**

## Testing Strategy

### Dual approach

- **Property tests** (new, in `tests/`, Vitest node environment, seeded, ≥100 iterations each) cover the DOM-free Properties 1–18 above (`txstate.test.ts` drives `txReduce`, `needsNewId`, `sendButtonLabel`, and a counting fake `ids.next()` for Properties 15 and 16). Property 19 is a geometric check verified by the viewport suite below, not a unit test. Randomness is seeded with the existing `Prng` (mulberry32) so runs are reproducible (reliability-over-speed rule). Each test is tagged `Feature: ui-ux-refresh, Property N: <text>`.
- **Example/unit tests** pin the worked strings and edge cases: preview example "Trapped · 3 people · Standard ~9 s" (Req 5.7), "Choose an alert type" with no type (Req 5.8). An optional static guard (`tests/ui-static.test.ts`) scans `src/app/` for `Extended_Pictographic` code points and U+25CF and checks the spacing and radius tokens (Req 10.2, 10.4, 10.5). The final gate checks that the Protected_Modules are byte-identical with `git diff --stat` and `git status --porcelain` on `src/core`, `src/audio`, and `protocol.md` (Req 1.1, 15.4).

Suggested new unit files: `tests/preview.test.ts`, `tests/severity.test.ts`, `tests/headcount.test.ts`, `tests/place-search.test.ts`, `tests/geo.test.ts`, `tests/speed-names.test.ts`, `tests/txstate.test.ts`. These import only DOM-free helpers, matching the existing node-environment Vitest config (`tests/**/*.test.ts`). Existing unit, simulation, and round-trip tests, seeds, and thresholds are untouched (Req 15.4, reliability-over-speed rule).

### Viewport and accessibility suite (`e2e/layout.spec.ts`, new)

Added to `npm run test:e2e` (base URL `http://127.0.0.1:4173`). For each Target_Width (360, 390, 768, 1280) and each view (Send in both Place and Coordinates compose states, Listen, About) (Req 13.1, 13.2):

1. `document.documentElement.scrollWidth <= window.innerWidth` — no horizontal scroll (Req 13.3).
2. Every visible interactive element has a bounding box ≥48×48 px (Req 13.4, 12.3).
3. Send button bounding box fully inside the viewport at scrollTop and at scrollBottom (Req 13.5, 2.1, 2.7).
4. `@axe-core/playwright` (4.14.1, installed) with tags `wcag2a`, `wcag2aa`, `wcag21a`, `wcag21aa` → zero violations (Req 13.6).
5. Full-page screenshot to `test-results/ui/<width>-<view>.png` (Req 13.7).
6. Focus Not Obscured (Req 13.9, 2.8, Property 19): for the Send view in both the Place and the Coordinates compose state, press Tab through every focusable element. After each Tab, read the focused element's `getBoundingClientRect()` and the `.send-bar` and `role="tablist"` rects, and assert the focused rect does not intersect either bar rect (skipping the Send_Bar's own controls and the tabs themselves). Playwright's default context reports `prefers-reduced-motion: no-preference`, so the `scroll-behavior: smooth` rule applies and the focus scroll animates. After each Tab the test therefore waits until `window.scrollY` is unchanged across two consecutive animation frames (bounded by the test timeout) before it reads the rects.

Any assertion failure fails the suite; no retries that skip a width, no lowered thresholds (Req 13.8, reliability-over-speed rule). Geolocation E2E uses `context.grantPermissions(['geolocation'])` + `context.setGeolocation(...)` to exercise the GPS fill path.

### Message_ID reuse E2E (`e2e/message-id.spec.ts`, new)

The test observes allocation through the record that the unchanged `MessageIdAllocator` (`src/core/msgid.ts`) already writes to `localStorage` under `tl.sent.v1`: `{ ids: number[], keys: { key: string, at: number }[] }`. `ids.next()` appends to `ids` (last 16 kept, never repeating one of them), and `Radio.send` calls `ids.recordSentKey(dedupKey(...))` once per call after audio resumes and before playback starts. A key has the form `messageId:alertType:headcount:location`, so `key.startsWith(`${id}:`)` ties a transmission to its Message_ID. The test reads the record only after `"Cancelled."` appears, which happens after `radio.send` has settled, so the reads are deterministic. Keys are pruned after `DEDUP_WINDOW_SEC` (600 s), far longer than the test. No test hook is added to production code (Req 11.15–11.23, 1.3).

### Existing E2E updates (`e2e/app.spec.ts`, `e2e/screenshots.ts`)

Only selectors for replaced controls change; every asserted text, count, timeout, and the empty foreign-request list stay at original strength (Req 15.2, 15.3). The place control moves from a native `<select>` (`#place`, `selectOption('2')`) to the combobox: the screenshot script and any place selection switch to choosing the listbox option by its accessible name (e.g. "Shelter A") while still committing index 2. The headcount "More people" button name is preserved. `#send`, `#lat`, `#lon`, `#coord-preview`, `.tx-status`, and `#view-send .message` hooks are kept so the offline compose/cancel flow assertions (`"Sending copy 1 of 3"`, `"Cancelled."`, `"12.35, -45.68"`, `"between -90 and 90"`) are unchanged.

### Gates

`npm test`, `npm run lint`, `npm run typecheck`, `npm run build` (including the precache check), and `npm run test:e2e` must all pass (Req 15.1). The `gen:check` step still guards the generated protocol module (tiny-payload rule): no literals for tones, sync word, field widths, or CRC parameters are introduced in app code.
