# UI/UX refresh: before/after

Scope: Send, Listen, and About screens. "Before" is the committed code at `558a0ce`. "After" is the current working tree. Nothing sent over the air changed: same Alert fields, frame format, modem, three copies, and receiver deduplication.

## Changes

| # | Item | Before | After |
|---|---|---|---|
| 1 | Sticky Send button | "Send alert" button in normal flow at the bottom of the form, with "Takes about 9 s…" below it. On a phone it was off screen until you scrolled. | Send_Bar sticks to the viewport bottom. Full-width button, at least 56 px tall, label "Send alert · ~9 s" (or "~18 s"). It shows "Choose an alert type" and is disabled until a type is picked. |
| 2 | Severity hierarchy | All five types looked the same (amber when selected), in protocol order: Need water, Need medical help, Trapped, Safe, Road blocked. | Red: Need medical help, then Trapped. Amber: Need water, then Road blocked. Green: Safe. Protocol order within a tier. Each button and each Listen log entry has the severity color, an icon, and the `protocol.md` label. |
| 3 | Selected state | 2 px amber border and a dark amber fill. No check mark. | Filled background (severity color for alert types, light fill for the other options), 3 px border, and a check icon. Unselected options have a 1 px border and no check. |
| 4 | Message preview | None. Only "3 people" under the headcount field. | "Message preview" card above the Send_Bar, for example "Trapped · 3 people · Standard ~9 s". Shows "Choose an alert type" with no type and "coordinates incomplete" for invalid coordinates. |
| 5 | Headcount control | Number input starting at 0, text "−" and "+" buttons. | Count field shows "-" for 0 (spinbutton, "Not specified" for 0), 48 px minus and plus buttons, and quick chips 1, 2, 3, 5, 10+, Unknown. ArrowUp/ArrowDown step by 1, range 0 to 31. |
| 6 | Where? (place search and GPS) | Place mode used a `<select>` that preselected the first place. Coordinates had Latitude and Longitude fields only. | Place mode is a search combobox over the built-in list, with "Choose a place from the list" until a place is picked. Coordinates has a "Use my GPS" button that fills the fields only. Sending still needs a tap on Send. |
| 7 | Speed names | "Slow · 40 bit/s · ~9 s" and "Slower · 20 bit/s · ~18 s". The log and About used "Slow"/"Slower". | "Standard (recommended)" and "Extra reliable (slower)", with "40 bit/s · ~9 s" and "20 bit/s · ~18 s" as secondary text. The log shows "Standard"/"Extra reliable". About, tips, the processing warning, README, demo, and field-test docs use the new names. |
| 8 | Icon set and spacing | System emoji for alert types, "● Receiving", "✓ Ready offline". Mixed px spacing, radius 10–12 px plus pill badges, 560 px column. | Lucide icons bundled into the app JS (no extra asset or request). Spacing tokens of 4, 8, 12, 16, 24, 32 px. Radius 12–14 px. 720 px column. System font stack. |
| 9 | Transmit states | Sending panel with status, progress bar, and Cancel. Afterwards one line: "Sent 3 copies…", "Cancelled.", or an error. No Resend. Every tap allocated a new Message_ID. | Sending: "Sending copy N of 3", progress bar, "About S s left", Cancel. Sent: message plus Resend and Done. Cancelled: "Send again · ~9 s". Audio blocked or error: "Try again · ~9 s". Compose controls are locked while Sending and Sent, so the preview matches what was sent. |
| 10 | Accessibility | Focus ring was present. Link buttons were 44 px tall. No automated contrast or axe checks. Sticky tab bar could cover a focused field. | Every target is at least 48 × 48 px. Colors have measured contrast (text ≥ 4.5:1, borders and severity ≥ 3:1). 3 px `:focus-visible` ring. `aria-invalid` and `aria-describedby` are set only while an error shows. Reduced motion turns off transitions. Focused controls stay clear of both sticky bars. |

Implementation notes:

- Icons are all decorative. The `icon()` helper in `src/app/icons.ts` sets `aria-hidden="true"` and `focusable="false"`, and every button's name comes from its visible text. The minus and plus buttons have no text, so they get `aria-label` "Fewer people" and "More people". The check icon stays in the DOM and is shown only on the selected option, so selecting an option does not shift the layout.
- Alert icons: Siren (Trapped), HeartPulse (Need medical help), Droplet (Need water), Construction (Road blocked), ShieldCheck (Safe).
- GPS without geolocation: the button is not rendered when `navigator.geolocation` is missing or the page is not a secure context, and manual entry still works. If the request fails anyway, the panel shows "This browser cannot read the position. Type the coordinates." The denied, unavailable, and 20 s timeout messages match requirements 8.8–8.10.

## Decisions

Clarify phase:

- **Speed names.** "Standard (recommended)" (`slow`, default) and "Extra reliable (slower)" (`slower`) replace the originally requested "Faster (less reliable)" and "More reliable (slower)", at the user's choice. The `protocol.md` labels "Slow" and "Slower" are unchanged.
- **Place search** must resolve to a listed place. When nothing matches, it shows "No matching place" and offers "Use Coordinates instead", which switches to Coordinates and focuses Latitude. Only the place index is sent. The typed text is never sent or stored.
- **"10+"** sets exactly 10, and the stepper continues to 31. **"Unknown"** resets the field to "-" (headcount 0).
- **Resend** sends the same Alert with the same Message_ID.

Review phase:

- **Focus not obscured.** The root has `scroll-padding-top: var(--tabbar-h)` and `scroll-padding-bottom: calc(var(--sendbar-h) + env(safe-area-inset-bottom))`. `main.ts` and `send-view.ts` write the live bar heights. The layout suite checks this at every Target_Width.
- **Message_ID reuse.** "Try again" (after audio blocked or an error) and "Send again" (after Cancel) re-send the Pending_Alert with its Message_ID at the speed selected now. Resend from Sent keeps the original speed. Changing only the speed keeps the Message_ID. Editing the type, headcount, or location discards the Pending_Alert, so the next send allocates a new Message_ID.
- **"31+ people".** The preview shows "31+ people" for headcount 31. `headcountLabel` in `src/core/compose.ts` and the Listen log still show "31 or more".

## Verification

Run on the current working tree, 27 of 27 passed:

- `npx playwright test e2e/layout.spec.ts` at 360×740, 390×844, 768×1024, and 1280×800, for Send (Place), Send (Coordinates), Listen, and About. Every case checks no horizontal overflow (`scrollWidth ≤ innerWidth`), every visible target at least 48 × 48 px, the Send button inside the viewport at top and bottom scroll (Send views), and zero axe-core violations for `wcag2a`, `wcag2aa`, `wcag21a`, and `wcag21aa`. A separate test per width tabs through both Send states and checks that no focused control overlaps the Tab_Bar or the Send_Bar.
- `e2e/geolocation.spec.ts`: "Use my GPS" fills the fields without sending and makes no request on load. A denied request keeps the typed values and announces the error.
- `e2e/message-id.spec.ts`: "Send again" and a speed change reuse the Message_ID, and an edit allocates exactly one new one.

The suite has no retries, skipped widths, or lowered thresholds. Unit and simulation tests, seeds, and thresholds are unchanged.

## Screenshots

`test-results/` is gitignored, so these files are not in the repository. Run `npx playwright test e2e/layout.spec.ts` to regenerate them.

| Width | Send (Place) | Send (Coordinates) | Listen | About |
|---|---|---|---|---|
| 360 | [360-send-place](../test-results/ui/360-send-place.png) | [360-send-coords](../test-results/ui/360-send-coords.png) | [360-listen](../test-results/ui/360-listen.png) | [360-about](../test-results/ui/360-about.png) |
| 390 | [390-send-place](../test-results/ui/390-send-place.png) | [390-send-coords](../test-results/ui/390-send-coords.png) | [390-listen](../test-results/ui/390-listen.png) | [390-about](../test-results/ui/390-about.png) |
| 768 | [768-send-place](../test-results/ui/768-send-place.png) | [768-send-coords](../test-results/ui/768-send-coords.png) | [768-listen](../test-results/ui/768-listen.png) | [768-about](../test-results/ui/768-about.png) |
| 1280 | [1280-send-place](../test-results/ui/1280-send-place.png) | [1280-send-coords](../test-results/ui/1280-send-coords.png) | [1280-listen](../test-results/ui/1280-listen.png) | [1280-about](../test-results/ui/1280-about.png) |

## Changed files

From `git status --porcelain`.

Modified:

- `README.md`, `docs/demo.md`, `docs/field-test.md`: speed names
- `package.json`, `package-lock.json`: dev dependencies `lucide` and `@axe-core/playwright`
- `e2e/screenshots.ts`: place selector now uses the search box
- `src/app/about-view.ts`, `src/app/labels.ts`, `src/app/listen-view.ts`, `src/app/main.ts`, `src/app/send-view.ts`, `src/app/styles.css`

Added:

- `src/app/geo.ts`, `src/app/headcount.ts`, `src/app/icons.ts`, `src/app/place-combobox.ts`, `src/app/place-search.ts`, `src/app/preview.ts`, `src/app/txstate.ts`
- `tests/compose-state.test.ts`, `tests/geo.test.ts`, `tests/headcount.test.ts`, `tests/place-search.test.ts`, `tests/preview.test.ts`, `tests/severity.test.ts`, `tests/speed-names.test.ts`, `tests/txstate.test.ts`
- `e2e/layout.spec.ts`, `e2e/geolocation.spec.ts`, `e2e/message-id.spec.ts`
- `docs/ui-ux-changes.md` (this file)
- `.kiro/specs/ui-ux-refresh/` (spec documents)

Protected paths are unchanged. `git status --porcelain -- src/core src/audio protocol.md` prints nothing, which covers `src/core/generated/protocol.ts` too.
