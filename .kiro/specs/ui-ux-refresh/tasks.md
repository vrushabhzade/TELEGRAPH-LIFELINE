# Implementation Plan: UI/UX Refresh

## Overview

The refresh is built in TypeScript inside `src/app/`, `src/app/styles.css`, `e2e/`, `tests/`, `docs/`, and the README. The tasks are ordered so the App builds and works after each group:

1. Icons, label helpers, and design tokens (including the `--tabbar-h` / `--sendbar-h` scroll-padding properties). Existing callers keep working because the emoji `alertIcon` stays until the views stop using it.
2. DOM-free helpers with seeded Vitest unit and property tests, including the preview-only people wording and the Pending_Alert transmit model.
3. The Send view rebuild, including Message_ID reuse and the Send_Bar height measurement.
4. The Listen view, About view, and app shell (including the Tab_Bar height measurement).
5. Styles completion and README speed names.
6. E2E updates and the new viewport (with Focus Not Obscured), accessibility, geolocation, and Message_ID reuse suites.
7. The before/after change list, with the clarify-phase and review-phase decisions.
8. Final gates.

`lucide` and `@axe-core/playwright` are already installed (`package.json` and `package-lock.json` are modified and uncommitted), so no task adds a dependency. `src/core/`, `src/audio/`, `protocol.md`, and `src/core/generated/protocol.ts` are never edited. Property tests use the existing seeded `Prng` from `src/sim/prng.ts` with a fixed seed and at least 100 iterations each, because the project has no property-testing library. Property numbers match the sequential Properties 1–19 in `design.md`.

## Tasks

- [x] 1. Add the icon wrapper, label helpers, and design tokens
  - [x] 1.1 Create `src/app/icons.ts`
    - Export `icon(node, opts)` as specified in the design: named imports from `lucide` with `createElement`, a default size of 24, `stroke-width` 2, and `focusable="false"`
    - Set `aria-hidden="true"` when no `label` is given. Set `role="img"` and `aria-label` when a label is given
    - Re-export the named Lucide icon nodes the views need (`Droplet`, `HeartPulse`, `Siren`, `ShieldCheck`, `Construction`, `Check`, `Send`, `Ear`, `Info`, `X`, `RotateCcw`, `MapPin`, `MapPinOff`, `Crosshair`, `LocateFixed`, `Search`, `Users`, `Minus`, `Plus`, `Zap`, `Shield`, `Mic`, `MicOff`, `CircleCheck`, `WifiOff`, `Timer`, `Trash`, `CircleX`, `Ban`) so views import icons from one module
    - Use only bundled imports, with no runtime fetch and no new asset file
    - _Requirements: 10.1, 10.3, 14.1, 14.2_

  - [x] 1.2 Extend `src/app/labels.ts` with severity and speed-name helpers
    - Add `Severity`, `severityOf(code)`, `alertIconNode(code)`, and `ALERT_TYPES_BY_SEVERITY` (a stable sort of `ALERT_TYPE_LIST` by rank critical 0, caution 1, safe 2)
    - Add `speedDisplayName`, `speedShortName`, `speedSecondary`, and `speedEstimate`. Derive bit/s from `SPEEDS` and seconds from `Math.round(estimateSeconds(id))`, with no literal tone, timing, or field-width constants
    - Keep `alertLabel`, `formatTime`, and `hopText`. Keep the emoji `alertIcon` for now so the current Send and Listen views still build. Task 11.4 removes it
    - Do not read or change `SPEEDS[id].label` ("Slow"/"Slower")
    - _Requirements: 3.1, 3.2, 3.3, 3.4, 3.6, 9.1, 9.2, 9.3, 9.8_

  - [x] 1.3 Add design tokens and the scroll-padding properties to `src/app/styles.css`
    - Add the `:root` custom properties from the design: spacing `--space-1` to `--space-8` (all multiples of 4 px), `--radius` 14 px and `--radius-sm` 12 px, and the color tokens (`--bg`, `--surface`, `--surface-2`, `--text`, `--muted`, `--sev-critical`, `--sev-caution`, `--sev-safe`, `--selected`, `--ink`, `--control-border`, `--focus`, `--disabled-bg`, `--disabled-text`), with the measured contrast ratios from the design in comments. Keep `--accent`, `--good`, `--fair`, and `--poor` with their current values
    - Add `--tabbar-h: 0px` and `--sendbar-h: 0px` to `:root`, and the rule `html { scroll-padding-top: var(--tabbar-h); scroll-padding-bottom: calc(var(--sendbar-h) + env(safe-area-inset-bottom)); }`. The 0 px defaults keep the current layout unchanged until tasks 9.7 and 11.3 write the measured heights
    - Set the `body` font to the system font stack only
    - Add the tokens without removing existing rules, so the current screens keep rendering and working (shades and the 14 px radius change slightly)
    - _Requirements: 2.8, 10.4, 10.5, 10.6, 12.1, 12.2_

  - [x] 1.4 Write property test for severity classification in `tests/severity.test.ts`
    - **Property 3: Severity classification is total and orders the type list**
    - Seeded `Prng`, at least 100 iterations over alert codes and pairs of indices into `ALERT_TYPES_BY_SEVERITY`
    - **Validates: Requirements 3.1, 3.2, 3.3, 3.6**

  - [x] 1.5 Write property test for speed names in `tests/speed-names.test.ts`
    - **Property 12: Speed names and secondary text are fixed per profile**
    - Assert the exact strings for `slow` and `slower`, the seconds against `Math.round(estimateSeconds(id))`, and that `SPEEDS[id].label` is still "Slow"/"Slower"
    - **Validates: Requirements 9.1, 9.2, 9.3, 9.8**

- [x] 2. Checkpoint: foundations
  - Run `npm test`, `npm run lint`, and `npm run typecheck`. Ensure all tests pass, ask the user if questions arise.

- [x] 3. Implement the headcount model
  - [x] 3.1 Create `src/app/headcount.ts`
    - Export `HEADCOUNT_CHIPS` (`'1','2','3','5','10+','Unknown'` in that order), `ChipId`, `chipValue`, `chipSelected`, `clampHeadcount`, `parseCount`, `headcountDisplay`, `minusDisabled`, and `plusDisabled` as specified in the design
    - Import `HEADCOUNT_MAX` from `src/core/compose.ts`. Do not write 31 as a literal
    - `parseCount` returns 0 for any text that is not a base-10 integer, and the clamped value otherwise
    - _Requirements: 6.1, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13_

  - [x] 3.2 Write property test for the headcount clamp in `tests/headcount.test.ts`
    - **Property 4: Headcount clamp stays in range and is idempotent**
    - Seeded `Prng` generating reals, including negatives, fractions, and values above `HEADCOUNT_MAX`
    - **Validates: Requirements 6.3, 6.4, 6.12**

  - [x] 3.3 Write property test for the stepper bounds in `tests/headcount.test.ts`
    - **Property 5: Stepper bounds match the headcount**
    - **Validates: Requirements 6.5, 6.6**

  - [x] 3.4 Write property test for quick-chip selection in `tests/headcount.test.ts`
    - **Property 6: Exactly the matching quick chip is selected**
    - Also assert the chip order, `chipValue('10+') === 10`, `chipValue('Unknown') === 0`, and `headcountDisplay(0) === '-'`
    - **Validates: Requirements 6.7, 6.9, 6.10, 6.11**

  - [x] 3.5 Write property test for count parsing in `tests/headcount.test.ts`
    - **Property 7: Non-integer count text resets to zero**
    - Seeded generation of integer strings and non-integer strings (empty, whitespace, "1.5", "abc", "3x", "-")
    - **Validates: Requirements 6.12, 6.13**

- [x] 4. Implement the place search model
  - [x] 4.1 Create `src/app/place-search.ts`
    - Export `filterPlaces(list, query)` that returns `{ index, name }` with 1-based protocol indices, matches case-insensitively, keeps protocol order, and returns the full list for an empty or whitespace query
    - Export a pure combobox reducer (`placeSearchReduce(state, event)`) over `{ query, open, activeIndex, committedIndex }` with the events `input`, `arrowDown`, `arrowUp`, `enter`, `escape`, `choose`, and `reset`. An `input` event after a commit clears `committedIndex`. An `enter` event on the "Use Coordinates instead" row reports a `useCoordinates` outcome
    - Keep the typed query view-local. The reducer exposes only `committedIndex` for the Alert
    - _Requirements: 7.3, 7.4, 7.5, 7.6, 7.8, 7.9, 7.11_

  - [x] 4.2 Write property test for the place filter in `tests/place-search.test.ts`
    - **Property 8: Place filter is an order-preserving case-insensitive subsequence**
    - Use `PLACE_LISTS[DEFAULT_PLACE_LIST_ID]` plus seeded random queries built from substrings of place names, case flips, and random characters
    - **Validates: Requirements 7.3, 7.4**

  - [x] 4.3 Write unit tests for the combobox reducer in `tests/place-search.test.ts`
    - Cover ArrowDown and ArrowUp wrapping, Enter committing the active option, Escape closing the list, editing after a commit clearing the committed index, and the no-match state offering "Use Coordinates instead"
    - _Requirements: 7.5, 7.6, 7.8, 7.9, 7.10_

- [x] 5. Implement the message preview and compose-state mapping
  - [x] 5.1 Create `src/app/preview.ts`
    - Export `peopleText(headcount)`: 0 → "people unknown", 1 → "1 person", 2 to 30 → "N people", `HEADCOUNT_MAX` (31) → "31+ people". Import `HEADCOUNT_MAX` from `src/core/compose.ts` instead of writing 31. Do not alias or call `headcountLabel`, and do not edit `src/core/compose.ts`
    - Export `buildPreview(state, check)` following the design rules: "Choose an alert type" with no type, otherwise label, people (`peopleText(state.headcount)`), location (omitted for None, place name for Place, `toFixed(2)` rounded coordinates from `check` for valid Coordinates, "coordinates incomplete" for invalid Coordinates), and speed (`speedShortName` + `speedEstimate`), joined by " · "
    - Export `composeStateFrom(fields)`, a pure mapping from the Send view's local fields (alert type, headcount, location mode, committed place index, lat and lon strings, speed) to `ComposeState`. It never takes the typed place query. Place mode without a committed index maps to a state that the view treats as invalid
    - _Requirements: 1.3, 5.3, 5.4, 5.5, 5.6, 5.7, 5.8, 5.9, 5.10, 5.11, 5.12, 5.13, 7.7, 7.11_

  - [x] 5.2 Write property test for preview structure in `tests/preview.test.ts`
    - **Property 1: Message preview segment structure**
    - Seeded generation of alert types, headcounts 0 to `HEADCOUNT_MAX`, all three location modes (valid and invalid coordinate strings), and both speeds. Use `validateCompose` for `check`
    - Assert the people segment equals `peopleText(headcount)` for every generated headcount
    - **Validates: Requirements 5.3, 5.4, 5.5, 5.6, 5.9, 5.11, 5.12, 5.13**

  - [x] 5.3 Write unit tests for the preview examples in `tests/preview.test.ts`
    - Assert `peopleText` returns "people unknown" for 0, "1 person" for 1, "2 people" for 2, "30 people" for 30, and "31+ people" for 31
    - Assert "Trapped · 3 people · Standard ~9 s" for Trapped, 3, None, `slow`
    - Assert "Need medical help · 31+ people · Shelter A · Extra reliable ~18 s" for Need medical help, 31, Place "Shelter A", `slower`
    - Assert "Safe · 1 person · Standard ~9 s" for Safe, 1, None, `slow`
    - Assert "Need water · people unknown · Standard ~9 s" for Need water, 0, None, `slow`
    - Assert "Choose an alert type" with no alert type
    - _Requirements: 2.3, 5.4, 5.7, 5.8, 5.11, 5.12, 5.13_

  - [x] 5.4 Write property test for place-only encoding in `tests/compose-state.test.ts`
    - **Property 9: Place mode encodes only the index, never the typed text**
    - For seeded committed indices and random typed text, assert `buildAlert(composeStateFrom(...), id).location` is `{ kind: 'place', listId, index }`, that the serialized Alert contains no typed text, and that `placeSearchReduce` with an `input` event after a commit clears the committed index
    - **Validates: Requirements 7.8, 7.11**

  - [x] 5.5 Write property test for Alert equivalence in `tests/compose-state.test.ts`
    - **Property 18: A valid Compose_State builds the same Alert the app transmits**
    - For seeded valid field sets and message IDs 0 to 255, assert the Alert built from `composeStateFrom(fields)` deep-equals `buildAlert` called on the equivalent hand-built `ComposeState`, with hop count 0
    - **Validates: Requirements 1.2, 1.3**

  - [x] 5.6 Write property test for preview-only people wording in `tests/preview.test.ts`
    - **Property 2: Preview people wording is independent of headcountLabel**
    - For every headcount 0 to `HEADCOUNT_MAX` (seeded order, at least 100 iterations), assert `peopleText` returns the preview wording and `headcountLabel` from `src/core/compose.ts` returns its own wording, and that the two differ at 0 ("people unknown" vs "Not specified") and at 31 ("31+ people" vs "31 or more")
    - Do not edit `headcountLabel` or `src/core/compose.ts`. Task 17 confirms `src/core/` is unchanged
    - **Validates: Requirements 5.4, 5.10**

- [x] 6. Implement the geolocation helper
  - [x] 6.1 Create `src/app/geo.ts`
    - Export `GeoResult`, `GeoFailure`, `geolocationAvailable()` (true only when `isSecureContext` is set and `navigator.geolocation` exists), `getCurrentPosition(timeoutMs = 20000)`, `geoErrorMessage(f)`, and `formatCoord(deg)`
    - `getCurrentPosition` uses `{ enableHighAccuracy: true, timeout: 20000 }`, maps error codes 1/2/3 to `denied`/`unavailable`/`timeout`, and adds a defensive `setTimeout` that rejects with `timeout`
    - No module-level call to `navigator.geolocation`. The module only reads it inside the functions
    - _Requirements: 8.2, 8.3, 8.4, 8.6, 8.8, 8.9, 8.10_

  - [x] 6.2 Write property test for the error mapping in `tests/geo.test.ts`
    - **Property 10: Geolocation error mapping is total**
    - Assert the three exact messages from the requirements and a non-empty message for `unsupported`
    - **Validates: Requirements 8.8, 8.9, 8.10, 8.11**

  - [x] 6.3 Write property test for coordinate formatting in `tests/geo.test.ts`
    - **Property 11: GPS coordinate formatting keeps at most six decimals**
    - Seeded latitudes in [-90, 90] and longitudes in [-180, 180]
    - **Validates: Requirements 8.6**

  - [x] 6.4 Write unit tests for `getCurrentPosition` in `tests/geo.test.ts`
    - Stub `globalThis.navigator.geolocation` and `isSecureContext`. Cover success, each error code, the defensive 20 s timeout using Vitest fake timers, and `geolocationAvailable()` returning false when the API or the secure context is missing
    - _Requirements: 8.2, 8.3, 8.5, 8.10_

- [x] 7. Implement the transmit model and Pending_Alert reducer
  - [x] 7.1 Create `src/app/txstate.ts`
    - Export `TxState`, `PendingAlert { alert, speed }`, `TxModel { state, pending }`, and `INITIAL_TX = { state: 'compose', pending: null }`
    - Export `TxEvent` with the events `send { alert, speed }`, `retry { speed }`, `resend`, `ended`, `cancelled`, `audioBlocked`, `error`, `speedChange { speed }`, `edit`, and `done`
    - Export `txReduce(m, e)` following the design transition table: `send` from compose sets `pending`; `retry` from cancelled, audioBlocked, or error keeps the same `pending.alert` and updates `pending.speed`; `resend` from sent keeps `pending` unchanged; `speedChange` never changes `state` or `pending`; `edit` from compose, cancelled, audioBlocked, or error and `done` from sent return to compose with `pending = null`; `edit` in sending or sent leaves the model unchanged because the controls are locked; unknown pairs return the model unchanged
    - Export `needsNewId(m)` (true exactly when `m.pending === null`), `sendButtonLabel(m, speed, hasType)` ("Choose an alert type" with no type; otherwise "Send alert" for compose, sending, and sent, "Send again" for cancelled, "Try again" for audioBlocked and error, followed by " · " and `speedEstimate(speed)`), `controlsLocked`, and `remainingSeconds(total, elapsed) = max(0, ceil(total - elapsed))`
    - Export `sendClickEvent(m, speed, allocate, build)`, the pure Send-click logic: when `needsNewId(m)` it calls `allocate()` exactly once, builds the Alert with `build(id)`, and returns `send`; from sent it returns `resend`; from cancelled, audioBlocked, or error it returns `retry { speed }`; from sending it returns null. It never calls `allocate` when a Pending_Alert exists
    - _Requirements: 1.3, 2.3, 2.4, 11.1, 11.3, 11.4, 11.5, 11.6, 11.7, 11.9, 11.10, 11.12, 11.13, 11.15, 11.16, 11.17, 11.18, 11.19, 11.20, 11.21, 11.22, 11.23, 11.24_

  - [x] 7.2 Write property test for remaining seconds in `tests/txstate.test.ts`
    - **Property 13: Remaining seconds is a non-negative, non-increasing integer**
    - **Validates: Requirements 11.2, 11.3**

  - [x] 7.3 Write property test for the reducer in `tests/txstate.test.ts`
    - **Property 14: Transmit reducer stays in defined states and locks controls correctly**
    - Seeded random event sequences of length 1 to 50 from `INITIAL_TX`, drawn from all ten event kinds (with fake Alerts for `send`)
    - Assert every `state` is one of the six states, `controlsLocked` is true exactly in sending and sent, `done` from sent returns to compose with `pending === null`, `edit` in sending or sent leaves the model unchanged, and cancelled, audioBlocked, and error are entered only from sending
    - **Validates: Requirements 11.1, 11.4, 11.5, 11.6, 11.7, 11.10, 11.12, 11.13**

  - [x] 7.4 Write property test for Message_ID allocation in `tests/txstate.test.ts`
    - **Property 15: A new Message_ID is allocated once per distinct pending alert**
    - Seeded random user-action sequences (Send click, Cancel, playback end, audio-blocked and other errors, speed change, edit, Done) driven through `sendClickEvent` and `txReduce`, with a counting fake `allocate` standing in for `radio.ids.next()`
    - Assert the `allocate` call count equals the number of Send clicks taken while `pending === null`, equals the number of distinct `pending.alert` objects created, and does not change on `resend`, `retry`, or `speedChange`; after an `edit` or `done`, the next Send click allocates exactly once
    - **Validates: Requirements 1.3, 11.15, 11.20, 11.21, 11.22, 11.23**

  - [x] 7.5 Write property test for Pending_Alert reuse in `tests/txstate.test.ts`
    - **Property 16: Retries without edits transmit the identical Alert object and Message_ID**
    - Seeded sequences of one `send` followed by `retry`, `resend`, `speedChange`, and outcome events with no `edit` or `done`. Assert every later transmission uses the same `pending.alert` reference and `messageId` as the first, `speedChange` keeps `pending`, `retry` transmits at the current speed selection, and `resend` from sent transmits at the stored `pending.speed`
    - Include the fixed case Send → Cancel → speed change → Send again: one `allocate` call and the same Alert reference at the new speed
    - **Validates: Requirements 11.9, 11.18, 11.19**

  - [x] 7.6 Write property test for the Send button label in `tests/txstate.test.ts`
    - **Property 17: Send button label matches the transmit state and speed**
    - For every generated `TxModel` (all six states) and both speeds, assert "Choose an alert type" without a type, and otherwise the state prefix joined by " · " to `speedEstimate(speed)`, including the exact strings "Send alert · ~9 s", "Send again · ~9 s", "Try again · ~18 s"
    - **Validates: Requirements 2.3, 2.4, 11.16, 11.17, 11.24**

- [x] 8. Checkpoint: helpers
  - Run `npm test`, `npm run lint`, and `npm run typecheck`. Confirm the existing unit, simulation, and round-trip tests ran with unchanged seeds and thresholds. Ensure all tests pass, ask the user if questions arise.

- [x] 9. Rebuild the Send view
  - [x] 9.1 Create the place combobox controller in `src/app/place-combobox.ts`
    - Implement `PlaceSearchController` from the design around `filterPlaces` and `placeSearchReduce`: `input[role=combobox]` with `aria-expanded`, `aria-controls`, `aria-autocomplete="list"`, and `aria-activedescendant`; a `ul[role=listbox]` with `li[role=option]` entries that use `aria-selected` and a check icon on the committed entry
    - Handle pointer, touch, and Enter commits; ArrowDown, ArrowUp, and Escape; the "No matching place" text in a `role="status"` element outside the listbox; and the "Use Coordinates instead" `role="option"` inside the listbox that fires `onUseCoordinates`
    - Show the hint "Choose a place from the list" linked through `aria-describedby` while nothing is committed
    - Make each option row at least 48 px tall
    - _Requirements: 4.1, 4.2, 7.1, 7.2, 7.3, 7.4, 7.5, 7.6, 7.7, 7.8, 7.9, 7.10, 7.11, 12.3, 12.7_

  - [x] 9.2 Rebuild the alert-type and speed sections of `src/app/send-view.ts`
    - Keep the `createSendView(radio, settings)` signature and the `#view-send` hook
    - "What do you need?" `fieldset` and `legend`: one `button` per entry of `ALERT_TYPES_BY_SEVERITY` with `aria-pressed`, a `sev-critical`/`sev-caution`/`sev-safe` class, the alert icon from `alertIconNode`, the protocol label, and a check icon shown only when selected
    - Speed `fieldset`: two native radios for `SPEED_IDS` showing `speedDisplayName` as primary text and `speedSecondary` as secondary text. Default `slow`. Persist through the existing `Settings` class only
    - Keep the existing real-limits text (quiet place, a few meters)
    - Replace the `alertIcon` import with `icon(alertIconNode(...))`
    - _Requirements: 1.4, 1.7, 3.1, 3.2, 3.3, 3.4, 3.6, 4.1, 4.2, 4.3, 4.4, 9.1, 9.2, 9.3, 12.6, 14.5_

  - [x] 9.3 Add the headcount control to `src/app/send-view.ts`
    - "How many people?" `fieldset` with a minus button keeping the accessible name "Fewer people", a count field, and a plus button keeping the accessible name "More people"
    - Count field: `input type="text" inputmode="numeric" role="spinbutton"` with `aria-label="Number of people"`, `aria-valuemin="0"`, `aria-valuemax` from `HEADCOUNT_MAX`, `aria-valuenow` equal to the headcount, `aria-valuetext="Not specified"` while 0, and the value from `headcountDisplay`. ArrowUp and ArrowDown step the headcount within 0 to `HEADCOUNT_MAX`
    - Render the six Quick_Chips from `HEADCOUNT_CHIPS` as `aria-pressed` buttons using `chipValue` and `chipSelected`
    - Typing: on `input`, integer text updates the headcount without rewriting the field; non-integer text waits. On `change` and `blur`, apply `parseCount` and rewrite the field with `headcountDisplay`. On `focus`, select the field text so a typed digit replaces "-"
    - Disable minus and plus with `minusDisabled` and `plusDisabled`. Initial headcount is 0
    - _Requirements: 6.1, 6.2, 6.3, 6.4, 6.5, 6.6, 6.7, 6.8, 6.9, 6.10, 6.11, 6.12, 6.13, 6.14, 6.15, 4.1, 4.4, 12.6_

  - [x] 9.4 Add the Where? section to `src/app/send-view.ts`
    - "Where?" `fieldset` with native radios None, Place, and Coordinates
    - Place mode shows the `place-combobox.ts` controller and hides the Coordinates_Panel. "Use Coordinates instead" switches to Coordinates and focuses `#lat` with a plain `focus()` (no `preventScroll`), so the root `scroll-padding` applies
    - Coordinates mode keeps `#lat`, `#lon`, `#lat-error`, `#lon-error`, and `#coord-preview` with the existing validation and rounding text. Set `aria-invalid="true"` and `aria-describedby` on a field while it shows an error
    - Render the "Use my GPS" button only when `geolocationAvailable()` is true. On click, show "Locating…" and disable it, fill the fields with `formatCoord`, update `#coord-preview`, and leave the Transmit_State unchanged. On failure, keep the field values and show `geoErrorMessage` in a `role="alert"` element
    - Build the state through `composeStateFrom`, so the typed place query never reaches the Alert or storage
    - _Requirements: 2.8, 7.1, 7.7, 7.10, 7.11, 8.1, 8.2, 8.3, 8.4, 8.5, 8.6, 8.7, 8.8, 8.9, 8.10, 8.11, 8.12, 12.6, 12.7_

  - [x] 9.5 Add the preview card, the sticky Send bar, and the render loop to `src/app/send-view.ts`
    - Add a Message_Preview card (accessible name "Message preview") directly above the Send bar, filled by `buildPreview`
    - Add the `.send-bar` with the full-width `#send` button. Set its label from `sendButtonLabel(model, speed, hasType)`, which gives "Choose an alert type" with no type and "Send alert · ~S s" in Compose. Disable it with no type, while the Compose_State is invalid, while Place mode has no committed place, or while `controlsLocked(model.state)` is true (Sending and Sent)
    - Use a single synchronous `render()` called from every control's event handler, so the preview, button label, estimate, chip, type, mode, and speed states update within one frame
    - Make the Send bar the last child of `#view-send`, so with `position: sticky` it returns to normal flow at full scroll and covers no control. Add no spacer element
    - _Requirements: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7, 5.1, 5.2, 5.3, 5.8, 11.24_

  - [x] 9.6 Implement the transmit states, Pending_Alert reuse, locking, and focus management in `src/app/send-view.ts`
    - Hold one `TxModel` starting at `INITIAL_TX` and update it only through `txReduce`
    - Send click: call `sendClickEvent(model, speed, () => radio.ids.next(), (id) => buildAlert(state, id))`, so `radio.ids.next()` is called only when `needsNewId(model)` is true. Dispatch the returned event, then call the unchanged `radio.send(model.pending.alert, model.pending.speed, onProgress)`. Resend from Sent goes through the same path and transmits the stored Alert at `pending.speed`. "Send again" and "Try again" transmit the stored Alert at the current speed selection
    - Dispatch `edit` from every compose edit handler (alert type, headcount buttons, field, and chips, Location_Mode radios, place commit and Place_Search text, `#lat`, `#lon`, and the GPS fill) before `render()`. Dispatch `speedChange` (never `edit`) from the speed radios, which keeps the Pending_Alert and its Message_ID. Done dispatches `done`
    - Show the Send button labels from `sendButtonLabel`: "Send alert · ~S s" in Compose, "Send again · ~S s" after Cancel, and "Try again · ~S s" after Audio_Blocked or Error
    - On every Send and Resend click, reset `.tx-status` to "Starting…" and the progress bar to 0 before calling `radio.send`, as the current view does, so a stale "Sending copy 1 of 3" never satisfies an E2E wait before the new playback starts
    - Sending: show "Sending copy N of 3" in `.tx-status`, a progress bar, "About S s left" from `remainingSeconds` updated by a 250 ms `setInterval` (not CSS), and a Cancel button that calls `radio.cancelSend()`
    - Cancelled: show "Cancelled." in `#view-send .message`, keep the Compose_State and the Pending_Alert, and re-enable the controls
    - Sent: show "Sent 3 copies. Ask the other person to check their Listen screen." with Resend (same stored Alert, same message ID, same speed) and Done (dispatch `done`, then reset alert type, headcount 0, and Location_Mode None, and keep the speed)
    - `AudioBlockedError`: Audio_Blocked state, the error in a `role="alert"` element, the Compose_State and Pending_Alert kept, Send enabled. Any other error: Error state, "Could not play the alert.", the Pending_Alert kept, and controls enabled
    - Set `disabled` on the compose `fieldset`s while `controlsLocked(model.state)` is true. Announce every state change in a polite live region, and keep "About S s left" and the progress bar outside every live region
    - Focus: move focus to Cancel on Sending, to Resend on Sent, back to `#send` on Cancelled, Audio_Blocked, and error, and to the first alert-type button on Done. Use plain `focus()` without `preventScroll`. Start audio only from the Send and Resend clicks
    - _Requirements: 1.2, 1.3, 1.5, 2.3, 2.8, 11.1, 11.2, 11.3, 11.4, 11.5, 11.6, 11.7, 11.8, 11.9, 11.10, 11.11, 11.12, 11.13, 11.14, 11.15, 11.16, 11.17, 11.18, 11.19, 11.20, 11.21, 11.22, 11.23, 11.24, 12.8, 12.10, 14.4_

  - [x] 9.7 Wire the Send_Bar height to `--sendbar-h` in `src/app/send-view.ts`
    - Observe `.send-bar` with a `ResizeObserver` and write `Math.ceil(borderBoxHeight)` px to `document.documentElement.style.setProperty('--sendbar-h', ...)`, so the value follows the Compose, Sending, Sent, Cancelled, Audio_Blocked, and Error panels and wrapped labels. Do not add `env(safe-area-inset-bottom)` in JS; the CSS rule from task 1.3 adds it
    - Write `0px` when `#view-send` is hidden or the measured height is 0, so Listen and About reserve only the Tab_Bar height. Re-measure when the view is shown again
    - Feature-detect `ResizeObserver`. When it is missing, measure with `getBoundingClientRect()` at the end of each `render()` and degrade quietly
    - _Requirements: 2.1, 2.7, 2.8_

- [x] 10. Checkpoint: Send view
  - Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`. Ensure all tests pass, ask the user if questions arise.

- [x] 11. Refresh the Listen view, About view, and app shell
  - [x] 11.1 Update `src/app/listen-view.ts`
    - Render each log entry with `icon(alertIconNode(code))`, the severity class from `severityOf`, and the label. Keep the "CRC OK" badge, "3 people", "Shelter A", and "Need medical help" texts
    - Keep `headcountLabel(headcount)` for the people text of each log entry. Do not use the preview-only `peopleText`
    - Show `speedShortName(e.speed)` on the Path line instead of `SPEEDS[e.speed].label`
    - Refer to the `slower` profile as "Extra reliable (slower)" in the processing warning
    - Replace the U+25CF "Receiving" bullet with a Lucide icon. Keep the exact text "Stop listening" on `#listen-toggle` (asserted with `toHaveText`), with any icon added as a decorative SVG
    - Keep "Resume listening" starting audio only from its click
    - Do not change how entries enter the log, so only Radio-accepted alerts appear and rejections only change counters. Make the toggle, "Resume listening", and "Clear log" at least 48 × 48 px
    - _Requirements: 1.6, 3.5, 5.10, 9.4, 9.6, 10.1, 10.2, 10.3, 12.3, 14.4, 15.2_

  - [x] 11.2 Update `src/app/about-view.ts`
    - Show `speedDisplayName(id)` in the transmission-time table Speed column. Refer to `slower` as "Extra reliable (slower)" in the tips
    - Replace the "✓" before "Ready offline" in `#offline-status` with a Lucide icon and keep the text "Ready offline"
    - Keep the real-limits text unchanged
    - _Requirements: 1.7, 9.5, 9.6, 10.1, 10.2, 10.3, 15.2_

  - [x] 11.3 Update `src/app/main.ts` (tabs, Tab_Bar height, header, offline badge, and update banner)
    - Add decorative Lucide icons (`Send`, `Ear`, `Info`) to the tabs. Keep `tablist`, `tab`, `aria-selected`, `aria-controls`, and the ArrowLeft and ArrowRight navigation
    - Observe the `role="tablist"` element with a `ResizeObserver` and write `Math.ceil(borderBoxHeight)` px to `--tabbar-h` on the document root. Feature-detect `ResizeObserver` and fall back to one `getBoundingClientRect()` measurement on load and on `resize`
    - In `select(i)`, set `--sendbar-h` to `0px` when the Send view is not the selected view. The Send view's observer from task 9.7 restores the measured height when it is shown. `radio.onNewAlert(() => select(1))` goes through the same path
    - Keep the "Telegraph Lifeline" heading and `.offline-badge`. Use the `WifiOff`/`CircleCheck` icons in the badge and the update banner, and replace any emoji or U+25CF glyph
    - Make tabs and banner buttons at least 48 × 48 px and give any icon-only button an accessible name
    - _Requirements: 2.8, 10.1, 10.2, 10.3, 12.3, 12.5, 12.8_

  - [x] 11.4 Remove the emoji `alertIcon` and the `ICONS` map from `src/app/labels.ts`
    - Confirm with a search that no remaining module imports `alertIcon`
    - _Requirements: 10.2_

- [x] 12. Checkpoint: all views
  - Run `npm test`, `npm run lint`, `npm run typecheck`, and `npm run build`. Ensure all tests pass, ask the user if questions arise.

- [x] 13. Complete the styles and README
  - [x] 13.1 Complete `src/app/styles.css`
    - Convert every `margin`, `padding`, and `gap` declaration to a spacing token or 0. Give buttons, chips, inputs, cards, and the combobox list a radius of `--radius` or `--radius-sm`
    - Give every interactive element `min-height` and `min-width` of 48 px. Make `#send` at least 56 px tall and as wide as the content column. Cap the content column width at 768 and 1280 px viewports, with no horizontal overflow at 360 px
    - Severity styles: critical red, caution amber, and safe green for alert-type buttons and log entries, with `--ink` text on fills
    - Selected state: a 3 px border in the same color as the fill (severity color for alert types, `--selected` for chips, Location_Mode, Speed_Option, and place options), `--ink` text, and a visible `--ink` check icon. Unselected: `--surface` fill, a 1 px `--control-border` border, and the check hidden. Unselected alert-type buttons show the severity color on the icon and a left stripe
    - `.send-bar`: `position: sticky; bottom: 0` with an opaque `--bg` background and `env(safe-area-inset-bottom)` padding. Set no `overflow` on its ancestors, and keep `html` as the scroll container that carries the `scroll-padding` rule from task 1.3. Keep the tabs `position: sticky; top: 0`
    - Smooth scrolling: put `html { scroll-behavior: smooth; }` only inside `@media (prefers-reduced-motion: no-preference)`, so the default instant scroll applies when reduced motion is requested
    - `:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }` so the ring sits outside filled controls, plus `.seg input:focus-visible + span` with the same outline for visually hidden radios. Never use `outline: none`, an offset below 2 px, or `overflow: hidden` that clips a ring
    - `@media (prefers-reduced-motion: reduce)`: disable transitions and animations on all elements
    - Style the disabled state with `--disabled-bg`/`--disabled-text`, and the progress bar, preview card, combobox, and GPS button
    - _Requirements: 2.1, 2.2, 2.7, 2.8, 3.1, 3.2, 3.3, 4.2, 4.3, 10.4, 10.5, 10.6, 12.1, 12.2, 12.3, 12.4, 12.9_

  - [x] 13.2 Update `README.md` speed names
    - Use "Standard (recommended)" and "Extra reliable (slower)" in the speed tables and usage steps. State once that they map to the `protocol.md` profiles `slow` and `slower`
    - Keep the real-limits wording (quiet room, a few meters), with no claim about loud environments
    - _Requirements: 9.7, 1.7_

  - [ ]* 13.3 Write a static guard test in `tests/ui-static.test.ts`
    - Read `src/app/styles.css` and assert every `margin`, `padding`, and `gap` value is a `var(--space-*)` token, a `calc()` of tokens and `env()`, or 0. Assert every `border-radius` value is a radius token
    - Assert `scroll-behavior: smooth` appears only inside a `prefers-reduced-motion: no-preference` block, and that the `html` rule sets `scroll-padding-top: var(--tabbar-h)` and a `scroll-padding-bottom` using `var(--sendbar-h)` and `env(safe-area-inset-bottom)`
    - Read `src/app/*.ts` and assert no string contains an `\p{Extended_Pictographic}` code point or U+25CF
    - _Requirements: 2.8, 10.2, 10.4, 10.5, 12.9_

- [x] 14. Update and add E2E tests
  - [x] 14.1 Update selectors in `e2e/app.spec.ts`
    - Change only selectors whose control was replaced. Keep every asserted text ("Sending copy 1 of 3", "Cancelled.", "12.35, -45.68", "between -90 and 90", "Stop listening", "Need medical help", "3 people", "Shelter A", "CRC OK", "Ready offline"), every count, every timeout, and the `expect(foreign).toEqual([])` checks unchanged
    - _Requirements: 15.2, 15.3_

  - [x] 14.2 Update selectors in `e2e/screenshots.ts`
    - Replace `#place` `selectOption('2')` with typing into the place combobox and clicking `getByRole('option', { name: 'Shelter A' })`, which still commits index 2. Keep the "More people" clicks and the output paths
    - _Requirements: 15.3_

  - [x] 14.3 Add the viewport check suite in `e2e/layout.spec.ts`
    - Loop over viewports 360×740, 390×844, 768×1024, and 1280×800 with `test.use({ viewport })` per `describe`. Check Send in Place mode, Send in Coordinates mode, Listen, and About
    - Assert `document.documentElement.scrollWidth <= window.innerWidth`
    - Assert every visible `button`, `a`, `input`, `select`, `summary`, and `[role=button|tab|option|combobox|radio]` element has a bounding box of at least 48 × 48 px. For native radios, measure the associated label box that serves as the target
    - Assert the `#send` bounding box lies inside the viewport at scroll top and at scroll bottom, and that it overlaps no other interactive element at scroll bottom
    - Run `new AxeBuilder({ page }).withTags(['wcag2a','wcag2aa','wcag21a','wcag21aa'])` and assert zero violations
    - Save `page.screenshot({ fullPage: true })` to `test-results/ui/<width>-<view>.png`
    - No retries, no skipped widths, and no lowered thresholds
    - _Requirements: 2.1, 2.7, 12.1, 12.2, 12.3, 13.1, 13.2, 13.3, 13.4, 13.5, 13.6, 13.7, 13.8_

  - [x] 14.4 Add the geolocation E2E in `e2e/geolocation.spec.ts`
    - Success: `context.grantPermissions(['geolocation'])` and `context.setGeolocation({ latitude: 12.3456, longitude: -45.6789 })`. Choose Coordinates and click "Use my GPS". Assert that `#lat` and `#lon` are filled, that `#coord-preview` contains "12.35, -45.68", that `.tx-status` does not show "Sending", and that `#send` is enabled
    - Failure: use `addInitScript` to stub `getCurrentPosition` so it calls the error callback with code 1. Assert the denied message in `role="alert"` and that previously typed field values are kept
    - On load: use `addInitScript` to count `getCurrentPosition` calls and assert 0 before the button click
    - Assert the foreign-request list is empty
    - _Requirements: 8.2, 8.4, 8.5, 8.6, 8.7, 8.8, 8.11, 14.2_

  - [ ]* 14.5 Add a reduced-motion E2E in `e2e/reduced-motion.spec.ts`
    - Use `page.emulateMedia({ reducedMotion: 'reduce' })`. Assert computed `transition-duration` and `animation-name` are disabled on the Send bar and buttons, that computed `scroll-behavior` on `html` is `auto`, and that "About S s left" decreases while Sending before Cancel
    - _Requirements: 12.9, 12.10_

  - [ ]* 14.6 Add a keyboard-only E2E in `e2e/keyboard.spec.ts`
    - Using only the keyboard, select an alert type, choose Place, use ArrowDown and Enter in the combobox, set the headcount with a chip, and reach `#send`. Assert the focus order follows the visual order and that `:focus-visible` shows an outline at least 2 px wide
    - _Requirements: 7.6, 12.4, 12.8_

  - [x] 14.7 Add the Focus Not Obscured check to `e2e/layout.spec.ts`
    - **Property 19: A focused Send_View control is never obscured by the sticky bars**
    - In each Target_Width `describe` (360, 390, 768, 1280), for the Send view in the Place compose state and in the Coordinates compose state, focus the selected Send tab and press Tab until focus leaves `#view-send`
    - After each Tab, wait until `window.scrollY` is unchanged across two consecutive animation frames (the default Playwright context reports `prefers-reduced-motion: no-preference`, so the focus scroll is smooth, not instant), then read the focused element's `getBoundingClientRect()` and the rects of `.send-bar` and `[role="tablist"]`. For each focused element outside the Send_Bar and the Tab_Bar, assert its rect does not intersect either bar rect (zero-area overlap allowed only at a shared edge, no pixel tolerance)
    - Assert at least one focusable element was checked per state, so an empty loop cannot pass. No retries, no skipped widths, and no lowered thresholds
    - **Validates: Requirements 2.8, 13.2, 13.8, 13.9**

  - [x] 14.8 Add the Message_ID reuse E2E in `e2e/message-id.spec.ts`
    - Read the `MessageIdAllocator` record with `page.evaluate(() => JSON.parse(localStorage.getItem('tl.sent.v1') ?? 'null'))`. Its shape is `{ ids: number[], keys: { key: string, at: number }[] }`: `ids` holds allocated Message_IDs, and `keys` gets one entry per `radio.send` call that reaches playback, where `key` is `messageId:alertType:headcount:location`. Add no test hook to production code
    - Read the record only after `#view-send .message` shows "Cancelled.", which appears after `radio.send` has settled, so `recordSentKey` has run and the 300 ms half-duplex tail is over before the next click
    - In a fresh context (empty storage, default speed Standard): select Safe, click `#send`, wait for `.tx-status` to be visible with "Sending copy 1 of 3", click Cancel, and wait for "Cancelled.". Assert `ids` has length 1, `keys` has length 1, and `#send` reads "Send again · ~9 s"
    - Choose the Extra reliable speed radio, assert `#send` reads "Send again · ~18 s", click `#send`, wait for "Sending copy 1 of 3", click Cancel, and wait for "Cancelled.". Assert `ids` still has length 1, `keys` has length 2, `keys[0].key === keys[1].key`, and both start with `${ids[0]}:`
    - Then select a different alert type (Trapped, an edit), assert `#send` reads "Send alert · ~18 s", click `#send`, wait for "Sending copy 1 of 3", click Cancel, and wait for "Cancelled.". Assert `ids` has length 2, `ids[1] !== ids[0]`, `keys` has length 3, and `keys[2].key` starts with `${ids[1]}:`, so an edit allocates exactly one new Message_ID
    - Assert the foreign-request list is empty. Keep every existing `e2e/app.spec.ts` assertion unchanged
    - _Requirements: 1.3, 2.3, 11.15, 11.17, 11.18, 11.19, 11.20, 11.22, 11.23_

- [x] 15. Checkpoint: E2E
  - Run `npm run test:e2e`. Ensure all tests pass at every Target_Width, ask the user if questions arise.

- [x] 16. Write the before/after change list at `docs/ui-ux-changes.md`
  - Add one entry for each of the ten requested items (sticky Send button, severity hierarchy, selected state, message preview, headcount control, Where? place search and GPS, speed names, icon set and spacing, transmit states, accessibility), each with "Before" and "After"
  - State that "Standard (recommended)" and "Extra reliable (slower)" replace the originally requested "Faster (less reliable)" and "More reliable (slower)" at the user's choice
  - Record the other clarify decisions: the place search must resolve to a listed place, offers "Use Coordinates instead" on no match, and never sends typed text; "10+" sets exactly 10 and the stepper continues to 31; "Unknown" resets to "-"; Resend reuses the same Alert and Message_ID
  - Record the review-phase decisions: focused controls stay clear of the Send_Bar and Tab_Bar through root `scroll-padding` driven by `--tabbar-h` and `--sendbar-h`, checked at every Target_Width; "Try again" and "Send again" reuse the Pending_Alert and its Message_ID at the current speed selection while Resend from Sent keeps the original speed, a speed change keeps the Message_ID, and an edit to type, headcount, or location discards the Pending_Alert so the next send allocates a new Message_ID; the Message_Preview shows "31+ people" for headcount 31 while `headcountLabel` and the Listen_View log keep "31 or more"
  - Link the screenshots `test-results/ui/<width>-<view>.png` for each Target_Width
  - List every changed file and confirm that `src/core/`, `src/audio/`, `protocol.md`, and `src/core/generated/protocol.ts` are unchanged
  - _Requirements: 16.1, 16.2, 16.3, 16.4, 16.5, 16.6, 16.7, 16.8_

- [x] 17. Final checkpoint: run all gates
  - Run `npm test`, `npm run lint`, `npm run typecheck`, `npm run build` (including the precache check in `scripts/check-precache.ts`), and `npm run test:e2e`
  - Run `git diff --stat -- src/core src/audio protocol.md` and `git status --porcelain -- src/core src/audio protocol.md`, and confirm both are empty (this also confirms `headcountLabel` in `src/core/compose.ts` is unchanged)
  - Report any failure instead of weakening a test. Ensure all tests pass, ask the user if questions arise.
  - _Requirements: 1.1, 5.10, 14.1, 14.3, 15.1, 15.4_

## Notes

- Tasks marked with `*` are genuinely optional extras (a static style and glyph guard, a reduced-motion E2E, and a keyboard-only E2E). All other test tasks are required, including the Focus Not Obscured check (14.7) and the Message_ID reuse E2E (14.8).
- `composeStateFrom` (preview.ts), `placeSearchReduce` (place-search.ts), `sendClickEvent` (txstate.ts), and `src/app/place-combobox.ts` are small additions to the design. They keep the Send view logic testable in the Node Vitest environment and keep `send-view.ts` manageable. `sendClickEvent` is the design's "Send-click logic" moved into a pure function, so Property 15 tests the code the view runs. They add no new behavior.
- Task 14.8 observes Message_ID allocation through the existing `tl.sent.v1` record that `MessageIdAllocator` in `src/core/msgid.ts` already persists, so no test hook or production change is needed.
- `alertIcon` stays in `labels.ts` until task 11.4, so the App builds after every group.
- Property tests use `Prng` from `src/sim/prng.ts` with fixed seeds for reproducibility. Each test is titled `Feature: ui-ux-refresh, Property N: <text>`, with N from `design.md` Properties 1–19. Property 19 is a geometric E2E check (task 14.7), not a Vitest property test.
- Existing unit, simulation, and round-trip tests, seeds, and thresholds are not touched.

## Task Dependency Graph

```json
{
  "waves": [
    { "id": 0, "tasks": ["1.1", "1.2", "1.3"] },
    { "id": 1, "tasks": ["1.4", "1.5"] },
    { "id": 2, "tasks": ["2"] },
    { "id": 3, "tasks": ["3.1", "4.1", "5.1", "6.1", "7.1"] },
    { "id": 4, "tasks": ["3.2", "4.2", "5.2", "5.4", "6.2", "7.2"] },
    { "id": 5, "tasks": ["3.3", "4.3", "5.3", "5.5", "6.3", "7.3"] },
    { "id": 6, "tasks": ["3.4", "5.6", "6.4", "7.4"] },
    { "id": 7, "tasks": ["3.5", "7.5"] },
    { "id": 8, "tasks": ["7.6"] },
    { "id": 9, "tasks": ["8"] },
    { "id": 10, "tasks": ["9.1", "9.2"] },
    { "id": 11, "tasks": ["9.3"] },
    { "id": 12, "tasks": ["9.4"] },
    { "id": 13, "tasks": ["9.5"] },
    { "id": 14, "tasks": ["9.6"] },
    { "id": 15, "tasks": ["9.7"] },
    { "id": 16, "tasks": ["10"] },
    { "id": 17, "tasks": ["11.1", "11.2", "11.3"] },
    { "id": 18, "tasks": ["11.4"] },
    { "id": 19, "tasks": ["12"] },
    { "id": 20, "tasks": ["13.1", "13.2"] },
    { "id": 21, "tasks": ["13.3"] },
    { "id": 22, "tasks": ["14.1", "14.2", "14.3", "14.4", "14.8"] },
    { "id": 23, "tasks": ["14.5", "14.6", "14.7"] },
    { "id": 24, "tasks": ["15"] },
    { "id": 25, "tasks": ["16"] },
    { "id": 26, "tasks": ["17"] }
  ]
}
```
