# Requirements Document

## Introduction

This spec covers a presentation, interaction, and accessibility refresh of the Telegraph Lifeline PWA (Send, Listen, and About screens). The goal is to make composing and sending an emergency alert faster to understand and harder to get wrong on a phone, without changing what is transmitted or how it is encoded.

The refresh adds a large sticky Send button with the estimated transmit time, a severity color hierarchy for alert types, a strong selected state, a live message preview, a new headcount control, a searchable place picker, a "Use my GPS" button for coordinates, plain-language speed names, a single bundled icon set, explicit sending/sent/cancelled/audio-blocked states, and WCAG 2.1 AA conformance. Results are verified at 360, 390, 768, and 1280 px viewport widths.

Everything sent over the air stays as it is today: the Alert fields, the frame format, the modem, the three-copy retransmission, and the receiver deduplication. `src/core/`, `src/audio/`, `protocol.md`, and `src/core/generated/protocol.ts` are not modified. The steering rules `offline-first`, `tiny-payload`, and `reliability-over-speed` apply throughout.

User decisions from the clarify phase:

- Place selection is a search box over the built-in place list. The user must pick a listed place. When no place matches, the list offers "Use Coordinates instead". Typed search text is never sent.
- Speed display names are "Standard (recommended)" for profile `slow` (the default) and "Extra reliable (slower)" for profile `slower`, with bit/s and seconds as secondary text. The labels in `protocol.md` stay unchanged. The new names apply in the Send screen, the Listen log, the About table, and the README. These names replace the originally requested "Faster (less reliable)" / "More reliable (slower)" at the user's choice.
- Headcount quick chips are 1, 2, 3, 5, 10+, and Unknown. "10+" sets exactly 10, the stepper continues to 31, and "Unknown" resets the display to "-" (headcount 0).
- Resend re-sends the same Alert with the same message ID.

User decisions from the review phase:

- A focused control in the Send_View is never hidden behind the sticky Send_Bar or the sticky Tab_Bar. The Send_View uses `scroll-padding` for this, and the Viewport_Check_Suite checks it at every Target_Width.
- "Try again" after an audio-blocked or other send error, and "Send again" after Cancel, re-send the same Alert object with the same Message_ID, like Resend. Changing only the speed keeps the same Alert and Message_ID. Editing the alert type, headcount, or location discards the pending Alert, and the next send allocates a new Message_ID. A new Message_ID is allocated only for a new alert.
- The Message_Preview shows "31+ people" for headcount 31. This wording is preview-only: `headcountLabel` in `src/core/compose.ts` and the Listen_View log keep their current text.

## Glossary

- **App**: The Telegraph Lifeline PWA built from this repository and served as static files.
- **Send_View**: The App screen with `id="view-send"`, where the user composes and sends an Alert.
- **Listen_View**: The App screen with `id="view-listen"`, where the user starts listening and sees the received-alert log.
- **About_View**: The App screen with `id="view-about"`, which shows offline status, real limits, and the transmission-time table.
- **Alert**: The structured message built by `buildAlert` in `src/core/compose.ts`: alert type, headcount, location, message ID, and hop count.
- **Message_ID**: The 8-bit message identifier of an Alert, allocated by `radio.ids.next()`.
- **Compose_State**: The alert type, headcount, location choice, and speed currently selected in the Send_View.
- **Alert_Type_Option**: One of the five selectable alert types in the Send_View: Need water, Need medical help, Trapped, Safe, Road blocked (labels from `protocol.md`).
- **Severity_Level**: The visual urgency class of an alert type. Critical = Trapped and Need medical help (red). Caution = Need water and Road blocked (amber). Safe = Safe (green).
- **Selected_State**: The visual appearance of a chosen option: filled background, thick border, and a check icon.
- **Send_Bar**: The region of the Send_View that holds the Send button, the estimated transmit time, and the transmit status. The Send_Bar stays fixed to the bottom of the viewport while the Send_View scrolls.
- **Tab_Bar**: The App's `role="tablist"` navigation (Send, Listen, About), which stays fixed to the top of the viewport while the active view scrolls.
- **Pending_Alert**: The Alert object that the Send_View most recently passed to `Radio.send`, held in memory so that Resend, "Send again", and "Try again" transmit the same Alert with the same Message_ID. The Send_View discards the Pending_Alert when the user activates Done or edits the alert type, headcount, or location.
- **Send_Button**: The primary button in the Send_Bar that starts transmission of the Alert described by the Compose_State.
- **Estimated_Transmit_Time**: `Math.round(estimateSeconds(speed))` seconds for all three copies: 9 s for Standard and 18 s for Extra reliable with protocol v1.
- **Message_Preview**: A card in the Send_View that summarizes, in one line, the Alert the Send_Button would transmit.
- **Headcount_Control**: The Send_View control group for the number of people: a minus button, a count field, a plus button, and the Quick_Chips.
- **Quick_Chip**: A one-tap headcount button. The chips are "1", "2", "3", "5", "10+" (sets 10), and "Unknown" (sets 0).
- **Headcount_Display**: The visible value in the count field. The Headcount_Display shows "-" for headcount 0 and the integer otherwise.
- **HEADCOUNT_MAX**: The largest headcount the protocol encodes, 31 (`2 ** HEADCOUNT_BITS - 1`).
- **Location_Mode**: The "Where?" choice: None, Place, or Coordinates.
- **Built_In_Place_List**: `PLACE_LISTS[DEFAULT_PLACE_LIST_ID]` from the generated protocol module.
- **Place_Search**: The Place-mode text field with a filtered list of Built_In_Place_List entries, exposed as an ARIA combobox.
- **Coordinates_Panel**: The Coordinates-mode fields (Latitude, Longitude), the rounding preview (`#coord-preview`), and the GPS_Button.
- **GPS_Button**: The "Use my GPS" button in the Coordinates_Panel that reads the device position through `navigator.geolocation`.
- **Speed_Option**: One of the two selectable speed profiles in the Send_View, identified by profile ID `slow` or `slower`.
- **Speed_Display_Name**: The user-facing name of a speed profile: "Standard (recommended)" for `slow` and "Extra reliable (slower)" for `slower`.
- **Speed_Short_Name**: The compact speed name used in the Message_Preview and the Listen_View log: "Standard" for `slow` and "Extra reliable" for `slower`.
- **Transmit_State**: The state of the Send_Bar. The states are Compose, Sending, Sent, Cancelled, Audio_Blocked, and Error.
- **Icon_Set**: The Lucide icons from the `lucide` npm package, bundled into the App build.
- **Design_Tokens**: The CSS custom properties in `src/app/styles.css` for spacing, radius, and color.
- **Target_Widths**: The viewport widths 360, 390, 768, and 1280 CSS px.
- **Viewport_Check_Suite**: The Playwright test file added under `e2e/` that runs the layout, target-size, sticky-Send, accessibility, and screenshot checks at each Target_Width as part of `npm run test:e2e`.
- **Interactive_Element**: Any visible `button`, `a`, `input`, `select`, `summary`, or element with an interactive ARIA role in the App.
- **Protected_Modules**: `src/core/` (including `src/core/generated/protocol.ts`), `src/audio/`, and `protocol.md`.
- **Change_List**: The before/after change list document produced by this spec at `docs/ui-ux-changes.md`.

## Requirements

### Requirement 1: Preserve functionality and encoding

**User Story:** As a maintainer, I want the refresh to change only presentation and interaction, so that the alert format, decoding reliability, and test results stay exactly as they are.

#### Acceptance Criteria

1. THE App SHALL keep every file in the Protected_Modules byte-identical to its state before this spec.
2. WHEN the Send_Button transmits, THE App SHALL build the Alert with the existing `buildAlert` function and transmit the Alert with the existing `Radio.send` method.
3. THE App SHALL transmit the same alert type, headcount, location, and hop count 0 for a given Compose_State as the App did before this spec, and SHALL assign the Message_ID according to Requirement 11.
4. THE App SHALL keep `slow` as the default Speed_Option and SHALL offer exactly the two speed profiles in `SPEED_IDS`.
5. THE App SHALL keep the three-copy retransmission and the receiver deduplication unchanged.
6. THE Listen_View SHALL display only alerts that the existing Radio accepted into the alert log, and rejected frames SHALL only change the rejection counters.
7. THE App SHALL keep the existing real-limits text, which states a quiet place and a range of a few meters, in the Send_View and About_View.

### Requirement 2: Sticky Send button with estimated transmit time

**User Story:** As a person sending an alert, I want a large Send button that is always on screen and shows how long sending takes, so that I can send without scrolling and know how long to hold the phones together.

#### Acceptance Criteria

1. WHILE the Send_View is visible, THE Send_Bar SHALL stay fully inside the viewport at every scroll position of the Send_View.
2. THE Send_Button SHALL be at least 56 CSS px tall and SHALL span the full width of the Send_View content column.
3. WHILE the Compose_State is valid and the Transmit_State is Compose, THE Send_Button SHALL show the label "Send alert" together with the Estimated_Transmit_Time for the selected Speed_Option, formatted as "~9 s" for Standard and "~18 s" for Extra reliable and joined by " · ", for example "Send alert · ~9 s".
4. WHILE no Alert_Type_Option is selected, THE Send_Button SHALL be disabled and SHALL show the label "Choose an alert type".
5. WHILE the Compose_State is invalid, THE Send_Button SHALL be disabled.
6. WHEN the user changes the Speed_Option, THE Send_Button SHALL show the Estimated_Transmit_Time of the new Speed_Option within one rendered frame.
7. THE Send_Bar SHALL leave the last control of the Send_View reachable, so that the Send_Bar covers no part of any Interactive_Element when the Send_View is scrolled to the bottom.
8. WHEN an Interactive_Element in the Send_View outside the Send_Bar receives focus by keyboard or by a programmatic `focus()` call, THE Send_View SHALL scroll the element fully into view below the Tab_Bar and above the Send_Bar, using `scroll-padding-top` equal to the Tab_Bar height and `scroll-padding-bottom` equal to the Send_Bar height including `env(safe-area-inset-bottom)`, so that the focused element is not obscured (WCAG 2.2 Success Criterion 2.4.11 Focus Not Obscured (Minimum)).

### Requirement 3: Severity hierarchy for alert types

**User Story:** As a person under stress, I want alert types to look as urgent as they are, so that I find the right one at a glance.

#### Acceptance Criteria

1. THE App SHALL show the Trapped and Need medical help Alert_Type_Options with the Critical Severity_Level color (red).
2. THE App SHALL show the Need water and Road blocked Alert_Type_Options with the Caution Severity_Level color (amber).
3. THE App SHALL show the Safe Alert_Type_Option with the Safe Severity_Level color (green).
4. THE App SHALL show every Alert_Type_Option with a Severity_Level color, an Icon_Set icon, and the text label from `protocol.md`.
5. THE Listen_View SHALL show every received-alert log entry with the Severity_Level color, the Icon_Set icon, and the text label of the entry's alert type.
6. THE Send_View SHALL order the Alert_Type_Options with the Critical options first, then the Caution options, then the Safe option.

### Requirement 4: Strong selected state

**User Story:** As a person sending an alert, I want my choices to look clearly chosen, so that I can confirm the alert before sending.

#### Acceptance Criteria

1. WHEN the user selects an Alert_Type_Option, Quick_Chip, Location_Mode, Speed_Option, or Place_Search entry, THE App SHALL show the selected option in the Selected_State.
2. THE Selected_State SHALL consist of a filled background, a border at least 3 CSS px wide, and a visible Icon_Set check icon.
3. THE App SHALL show unselected options with a border at most 1 CSS px wide and without the check icon, so that the selection is distinguishable without color.
4. THE App SHALL expose the selection state of each Alert_Type_Option and Quick_Chip through `aria-pressed`, and of each Location_Mode and Speed_Option through the checked state of a native radio input.

### Requirement 5: Live message preview

**User Story:** As a person sending an alert, I want a one-line summary of what will be sent, so that I can check the alert before pressing Send.

#### Acceptance Criteria

1. THE Send_View SHALL show the Message_Preview directly above the Send_Bar, with the accessible name "Message preview".
2. WHEN the Compose_State changes, THE Message_Preview SHALL update within one rendered frame.
3. WHILE an Alert_Type_Option is selected, THE Message_Preview SHALL show the segments alert label, people, location, and speed, in that order, separated by " · ".
4. THE Message_Preview people segment SHALL show "1 person" for headcount 1, "N people" for headcount N from 2 to 30, "31+ people" for headcount 31 (HEADCOUNT_MAX), and "people unknown" for headcount 0.
5. THE Message_Preview location segment SHALL show the place name for Place mode, the rounded coordinates from `validateCompose` formatted to two decimals for Coordinates mode, and SHALL be omitted for None mode.
6. THE Message_Preview speed segment SHALL show the Speed_Short_Name followed by the Estimated_Transmit_Time, for example "Standard ~9 s".
7. WHEN the Compose_State is alert type Trapped, headcount 3, Location_Mode None, and speed `slow`, THE Message_Preview SHALL show "Trapped · 3 people · Standard ~9 s".
8. WHILE no Alert_Type_Option is selected, THE Message_Preview SHALL show "Choose an alert type".
9. WHILE the Location_Mode is Coordinates and the coordinates are invalid, THE Message_Preview location segment SHALL show "coordinates incomplete".
10. THE App SHALL apply the people wording of criterion 4 to the Message_Preview only, SHALL keep `headcountLabel` in `src/core/compose.ts` unchanged, and THE Listen_View SHALL keep showing `headcountLabel(headcount)` for received alerts.
11. WHEN the Compose_State is alert type Need medical help, headcount 31, Location_Mode Place with "Shelter A" chosen, and speed `slower`, THE Message_Preview SHALL show "Need medical help · 31+ people · Shelter A · Extra reliable ~18 s".
12. WHEN the Compose_State is alert type Safe, headcount 1, Location_Mode None, and speed `slow`, THE Message_Preview SHALL show "Safe · 1 person · Standard ~9 s".
13. WHEN the Compose_State is alert type Need water, headcount 0, Location_Mode None, and speed `slow`, THE Message_Preview SHALL show "Need water · people unknown · Standard ~9 s".

### Requirement 6: Headcount control

**User Story:** As a person sending an alert, I want to set the number of people with one or two taps, so that I do not need to type on a small keyboard.

#### Acceptance Criteria

1. WHEN the Send_View first renders, THE Headcount_Display SHALL show "-" and the Compose_State headcount SHALL be 0.
2. THE Headcount_Control minus and plus buttons SHALL each be at least 48 × 48 CSS px.
3. WHEN the user activates the plus button, THE Headcount_Control SHALL increase the headcount by 1 up to HEADCOUNT_MAX.
4. WHEN the user activates the minus button, THE Headcount_Control SHALL decrease the headcount by 1 down to 0.
5. WHILE the headcount is 0, THE Headcount_Control SHALL disable the minus button.
6. WHILE the headcount equals HEADCOUNT_MAX, THE Headcount_Control SHALL disable the plus button.
7. THE Headcount_Control SHALL show the Quick_Chips "1", "2", "3", "5", "10+", and "Unknown", in that order.
8. WHEN the user activates the Quick_Chip "1", "2", "3", or "5", THE Headcount_Control SHALL set the headcount to the chip's number.
9. WHEN the user activates the Quick_Chip "10+", THE Headcount_Control SHALL set the headcount to exactly 10.
10. WHEN the user activates the Quick_Chip "Unknown", THE Headcount_Control SHALL set the headcount to 0 and the Headcount_Display SHALL show "-".
11. WHILE the headcount equals the value of a Quick_Chip, THE Headcount_Control SHALL show that Quick_Chip in the Selected_State, with "Unknown" matching headcount 0.
12. WHEN the user types an integer into the count field, THE Headcount_Control SHALL set the headcount to that integer clamped to the range 0 to HEADCOUNT_MAX.
13. IF the user leaves the count field with text that is not an integer, THEN THE Headcount_Control SHALL set the headcount to 0 and show "-".
14. THE count field SHALL have the role `spinbutton`, the accessible name "Number of people", `aria-valuemin` 0, `aria-valuemax` HEADCOUNT_MAX, and `aria-valuenow` equal to the headcount, and WHILE the headcount is 0, THE count field SHALL expose `aria-valuetext` "Not specified".
15. WHEN the count field has focus and the user presses ArrowUp or ArrowDown, THE Headcount_Control SHALL increase or decrease the headcount by 1 within the range 0 to HEADCOUNT_MAX.

### Requirement 7: Place search over the built-in list

**User Story:** As a person sending an alert, I want to find a place by typing part of its name, so that I can choose quickly from the list without sending anything I typed.

#### Acceptance Criteria

1. WHILE the Location_Mode is Place, THE Send_View SHALL show the Place_Search and SHALL hide the Coordinates_Panel.
2. THE Place_Search SHALL implement the ARIA 1.2 combobox pattern with `role="combobox"`, `aria-expanded`, `aria-controls`, an associated `role="listbox"`, and `role="option"` entries.
3. WHEN the user types in the Place_Search, THE Place_Search SHALL list every Built_In_Place_List entry whose name contains the typed text, compared case-insensitively.
4. WHILE the Place_Search text is empty and the list is open, THE Place_Search SHALL list every Built_In_Place_List entry in protocol order.
5. WHEN the user chooses a listed entry by pointer, Enter key, or touch, THE Place_Search SHALL set the Compose_State location to that entry's place index and SHALL show the entry's name in the field.
6. THE Place_Search SHALL support ArrowDown, ArrowUp, Enter, and Escape keys as defined by the ARIA combobox pattern.
7. WHILE the Location_Mode is Place and no listed entry is chosen, THE Send_Button SHALL be disabled and THE Place_Search SHALL show the hint "Choose a place from the list".
8. WHEN the user edits the Place_Search text after choosing an entry, THE Place_Search SHALL clear the chosen entry until the user chooses a listed entry again.
9. IF the typed text matches no Built_In_Place_List entry, THEN THE Place_Search SHALL show "No matching place" in a status element outside the listbox and a "Use Coordinates instead" option inside the listbox.
10. WHEN the user activates "Use Coordinates instead", THE Send_View SHALL switch the Location_Mode to Coordinates and move focus to the Latitude field.
11. THE App SHALL encode only the Built_In_Place_List index for Place mode, and the typed Place_Search text SHALL stay out of the Alert and out of local storage.

### Requirement 8: Coordinates entry and "Use my GPS"

**User Story:** As a person sending an alert, I want to fill in my coordinates from the phone's GPS, so that I do not have to read and type numbers in an emergency.

#### Acceptance Criteria

1. WHILE the Location_Mode is Coordinates, THE Send_View SHALL show the Latitude field, the Longitude field, the GPS_Button, and the rounding preview `#coord-preview`.
2. WHERE `navigator.geolocation` is available in a secure context, THE Coordinates_Panel SHALL show the GPS_Button labelled "Use my GPS".
3. WHERE `navigator.geolocation` is unavailable, THE Coordinates_Panel SHALL hide the GPS_Button and keep manual entry working.
4. THE App SHALL request the device position only from a user activation of the GPS_Button and SHALL make no position request on page load.
5. WHEN the user activates the GPS_Button, THE GPS_Button SHALL show "Locating…" and SHALL be disabled until the position request ends.
6. WHEN the position request succeeds, THE Coordinates_Panel SHALL fill the Latitude and Longitude fields with the reported decimal degrees, using at most 6 decimal places.
7. WHEN the GPS_Button fills the fields, THE App SHALL update `#coord-preview` with the rounded coordinates and SHALL leave the Transmit_State unchanged, so that sending requires a separate Send_Button activation.
8. IF the position request fails with `PERMISSION_DENIED`, THEN THE Coordinates_Panel SHALL show "Location permission is off. Allow it in browser settings or type the coordinates."
9. IF the position request fails with `POSITION_UNAVAILABLE`, THEN THE Coordinates_Panel SHALL show "Position unavailable. Move near a window or type the coordinates."
10. IF the position request does not finish within 20 seconds, THEN THE Coordinates_Panel SHALL show "Getting a position took too long. Try again or type the coordinates."
11. IF the position request fails, THEN THE Coordinates_Panel SHALL keep the existing field values and SHALL announce the error through an element with `role="alert"`.
12. THE Coordinates_Panel SHALL keep the existing validation messages in `#lat-error` and `#lon-error` and the existing rounding text in `#coord-preview`.

### Requirement 9: Plain-language speed names

**User Story:** As a person sending an alert, I want speed options named by what they mean for me, so that I choose the reliable option without knowing what bit/s means.

#### Acceptance Criteria

1. THE Send_View SHALL show the Speed_Option `slow` with the primary text "Standard (recommended)" and the secondary text "40 bit/s · ~9 s".
2. THE Send_View SHALL show the Speed_Option `slower` with the primary text "Extra reliable (slower)" and the secondary text "20 bit/s · ~18 s".
3. THE App SHALL derive the bit/s and seconds values from `SPEEDS` and `estimateSeconds` in the generated protocol and compose modules.
4. THE Listen_View log entry path line SHALL show the Speed_Short_Name of the speed at which the entry was decoded.
5. THE About_View transmission-time table SHALL show the Speed_Display_Name in the Speed column.
6. THE Listen_View processing warning and the About_View tips SHALL refer to the `slower` profile as "Extra reliable (slower)".
7. THE README SHALL use the Speed_Display_Names in its speed tables and usage steps and SHALL state once which `protocol.md` profile ID each Speed_Display_Name maps to.
8. THE App SHALL keep the `label` values "Slow" and "Slower" in `protocol.md` and the generated protocol module unchanged.

### Requirement 10: Icon set and visual consistency

**User Story:** As a user, I want one consistent icon style and spacing, so that the screens look coherent and render the same on every phone.

#### Acceptance Criteria

1. THE App SHALL render every icon from the Icon_Set, imported from the `lucide` npm package and bundled into the build output.
2. THE App SHALL render no character with the Unicode `Extended_Pictographic` property and no U+25CF (●) in any view text.
3. THE App SHALL mark every decorative icon with `aria-hidden="true"`, and every icon-only button SHALL have an accessible name.
4. THE Design_Tokens SHALL define spacing values that are multiples of 4 CSS px, and every `margin`, `padding`, and `gap` declaration in `src/app/styles.css` SHALL use a spacing token or the value 0.
5. THE App SHALL give buttons, chips, inputs, and cards a border radius between 12 and 16 CSS px inclusive.
6. THE App SHALL use the system font stack only.

### Requirement 11: Transmit states

**User Story:** As a person sending an alert, I want to see what the phone is doing during and after sending, so that I know when to keep the phones together and whether to resend.

#### Acceptance Criteria

1. WHEN the user activates the enabled Send_Button, THE Send_Bar SHALL enter the Sending Transmit_State.
2. WHILE the Transmit_State is Sending, THE Send_Bar SHALL show "Sending copy N of 3" in `.tx-status`, a progress bar, the remaining seconds as "About S s left", and a Cancel button.
3. WHILE the Transmit_State is Sending, THE Send_Bar SHALL update the remaining seconds at least once per second, computed as the ceiling of total seconds minus elapsed seconds and not less than 0.
4. WHILE the Transmit_State is Sending or Sent, THE Send_View SHALL disable the compose controls, so that the Message_Preview matches the transmitted Alert.
5. WHEN the user activates Cancel, THE App SHALL call `radio.cancelSend()` and THE Send_Bar SHALL enter the Cancelled Transmit_State.
6. WHILE the Transmit_State is Cancelled, THE Send_View SHALL show "Cancelled." in `#view-send .message`, SHALL keep the Compose_State, and SHALL enable the compose controls and the Send_Button.
7. WHEN all three copies finish playing, THE Send_Bar SHALL enter the Sent Transmit_State.
8. WHILE the Transmit_State is Sent, THE Send_Bar SHALL show "Sent 3 copies. Ask the other person to check their Listen screen.", a Resend button, and a Done button.
9. WHEN the user activates Resend, THE App SHALL transmit the same Alert, with the same Message_ID and the same speed as the previous transmission, and THE Send_Bar SHALL enter the Sending Transmit_State.
10. WHEN the user activates Done, THE Send_View SHALL return to the Compose Transmit_State with no alert type selected, headcount 0, Location_Mode None, and the current Speed_Option kept.
11. IF `Radio.send` rejects with `AudioBlockedError`, THEN THE Send_Bar SHALL enter the Audio_Blocked Transmit_State and show the error message in an element with `role="alert"`.
12. WHILE the Transmit_State is Audio_Blocked, THE Send_View SHALL keep the Compose_State and SHALL enable the Send_Button, so that the next activation retries from a user gesture.
13. IF `Radio.send` rejects with any other error, THEN THE Send_Bar SHALL enter the Error Transmit_State, show "Could not play the alert.", and return the compose controls to the enabled state.
14. WHEN the Transmit_State changes, THE Send_Bar SHALL announce the new status through a polite live region, and THE Send_Bar SHALL keep the remaining-seconds text outside every live region.
15. WHEN the Send_View passes an Alert to `Radio.send`, THE Send_View SHALL hold that Alert object as the Pending_Alert.
16. WHILE the Transmit_State is Audio_Blocked or Error, THE Send_Button SHALL show the label "Try again" together with the Estimated_Transmit_Time of the selected Speed_Option, joined by " · ", for example "Try again · ~9 s".
17. WHILE the Transmit_State is Cancelled, THE Send_Button SHALL show the label "Send again" together with the Estimated_Transmit_Time of the selected Speed_Option, joined by " · ", for example "Send again · ~9 s".
18. WHEN the user activates the Send_Button while the Transmit_State is Audio_Blocked, Error, or Cancelled, THE App SHALL transmit the same Pending_Alert object with the same Message_ID at the currently selected Speed_Option, and THE Send_Bar SHALL enter the Sending Transmit_State.
19. WHEN the user changes the Speed_Option while a Pending_Alert exists, THE Send_View SHALL keep the Pending_Alert and its Message_ID, and THE App SHALL transmit the Pending_Alert at the newly selected Speed_Option on the next Send_Button activation.
20. WHEN the user edits the alert type, headcount, Location_Mode, chosen place, Place_Search text, Latitude, or Longitude while a Pending_Alert exists, THE Send_View SHALL discard the Pending_Alert and THE Send_Bar SHALL enter the Compose Transmit_State.
21. WHEN the user activates Done, THE Send_View SHALL discard the Pending_Alert.
22. WHEN the user activates the Send_Button while no Pending_Alert exists, THE App SHALL allocate a new Message_ID with exactly one call to `radio.ids.next()` and SHALL build the Alert with `buildAlert`.
23. THE App SHALL call `radio.ids.next()` only for a Send_Button activation with no Pending_Alert, so that Resend, "Send again", and "Try again" reuse the Message_ID and a receiver logs the alert once.
24. WHILE the Transmit_State is Sending or Sent, THE Send_Button SHALL be disabled and SHALL show the label "Send alert" together with the Estimated_Transmit_Time of the selected Speed_Option, so that Cancel, Resend, and Done are the only transmit actions.

### Requirement 12: Accessibility

**User Story:** As a user with low vision, motor impairment, or a screen reader, I want every screen to meet WCAG 2.1 AA, so that I can send and read alerts.

#### Acceptance Criteria

1. THE App SHALL give normal text a contrast ratio of at least 4.5:1 and large text a contrast ratio of at least 3:1 against its background.
2. THE App SHALL give Severity_Level colors, borders of form controls, the Selected_State border, and focus indicators a contrast ratio of at least 3:1 against adjacent colors.
3. THE App SHALL make every Interactive_Element at least 48 × 48 CSS px, where the target of a visually hidden native radio input is its associated label box.
4. WHEN an Interactive_Element receives keyboard focus, THE App SHALL show a focus indicator at least 2 CSS px thick through `:focus-visible`, drawn on the associated label box for a visually hidden native radio input.
5. THE App SHALL keep the existing tablist roles (`tablist`, `tab`, `aria-selected`, `aria-controls`) and the ArrowLeft and ArrowRight tab navigation.
6. THE App SHALL give each form group an accessible name through `fieldset` and `legend` or `role="group"` with `aria-labelledby`.
7. THE App SHALL associate each validation message with its field through `aria-describedby` and SHALL set `aria-invalid="true"` on a field while the field shows a validation message.
8. THE App SHALL keep every Interactive_Element reachable and operable with the keyboard alone, in a focus order that follows the visual order.
9. WHILE the `prefers-reduced-motion: reduce` media query matches, THE App SHALL disable CSS transitions and animations.
10. WHILE the `prefers-reduced-motion: reduce` media query matches, THE Send_Bar SHALL keep updating the remaining-seconds text of the Sending Transmit_State.

### Requirement 13: Automated checks at the Target_Widths

**User Story:** As a maintainer, I want automated checks at phone, tablet, and desktop widths, so that layout and accessibility regressions fail CI.

#### Acceptance Criteria

1. THE Viewport_Check_Suite SHALL run at each Target_Width (360, 390, 768, and 1280 CSS px) on the Send_View, the Listen_View, and the About_View.
2. THE Viewport_Check_Suite SHALL check the Send_View in the Compose state with Place mode chosen and in the Compose state with Coordinates mode chosen.
3. WHEN the Viewport_Check_Suite renders a view at a Target_Width, THE Viewport_Check_Suite SHALL assert that `document.documentElement.scrollWidth` is at most `window.innerWidth`.
4. WHEN the Viewport_Check_Suite renders a view at a Target_Width, THE Viewport_Check_Suite SHALL assert that every visible Interactive_Element has a bounding box at least 48 CSS px wide and 48 CSS px tall, measuring the associated label box for a visually hidden native radio input.
5. WHEN the Viewport_Check_Suite renders the Send_View at a Target_Width, THE Viewport_Check_Suite SHALL assert that the Send_Button bounding box lies fully inside the viewport with the page scrolled to the top and with the page scrolled to the bottom.
6. WHEN the Viewport_Check_Suite renders a view at a Target_Width, THE Viewport_Check_Suite SHALL run axe-core through `@axe-core/playwright` with the tags `wcag2a`, `wcag2aa`, `wcag21a`, and `wcag21aa` and SHALL assert zero violations.
7. WHEN the Viewport_Check_Suite renders a view at a Target_Width, THE Viewport_Check_Suite SHALL save a full-page screenshot to `test-results/ui/<width>-<view>.png`.
8. THE Viewport_Check_Suite SHALL fail on any assertion failure, without retries that skip a Target_Width and without lowered thresholds.
9. WHEN the Viewport_Check_Suite renders the Send_View at a Target_Width in each state of criterion 2, THE Viewport_Check_Suite SHALL press Tab through every focusable element of the Send_View and SHALL assert that the bounding box of each focused element outside the Send_Bar and the Tab_Bar does not intersect the Send_Bar bounding box or the Tab_Bar bounding box.

### Requirement 14: Offline, privacy, and build constraints

**User Story:** As a user with no network, I want the refreshed App to work fully in airplane mode, so that the new look does not cost the core promise.

#### Acceptance Criteria

1. THE App SHALL include every new asset, including any icon file, in the service worker precache, and `npm run build` SHALL pass its precache check.
2. THE App SHALL make no request to another origin, including CDNs, web fonts, and remote images.
3. WHILE the device is offline after the first load, THE App SHALL support compose, Place_Search, Message_Preview, Headcount_Control, send, Resend, listen, and the alert log.
4. THE App SHALL start audio only from a user gesture on the Send_Button, the Resend button, the listen toggle, or the existing "Resume listening" button.
5. THE App SHALL keep the Speed_Option persisted through the existing `Settings` class and SHALL store no new user data other than through the existing storage module.

### Requirement 15: Test and quality gates

**User Story:** As a maintainer, I want the existing gates to keep passing with their original strength, so that the refresh cannot hide a regression.

#### Acceptance Criteria

1. THE App SHALL pass `npm test`, `npm run lint`, `npm run typecheck`, `npm run build`, and `npm run test:e2e`.
2. THE App SHALL keep every assertion in `e2e/app.spec.ts` at its original strength: the same visible texts ("Sending copy 1 of 3", "Cancelled.", "12.35, -45.68", "between -90 and 90", "Stop listening", "Need medical help", "3 people", "Shelter A", "CRC OK", "Ready offline"), the same counts, the same timeouts, and the same empty foreign-request list.
3. WHERE a selector in `e2e/app.spec.ts` or `e2e/screenshots.ts` refers to a control that this spec replaces, THE App SHALL update only the selector to target the replacement control.
4. THE App SHALL keep all existing unit and simulation tests, seeds, and thresholds unchanged.

### Requirement 16: Before/after change list

**User Story:** As the product owner, I want a before/after list of every visible change, so that I can review the refresh and see where my decisions changed the original request.

#### Acceptance Criteria

1. THE Change_List SHALL be a Markdown file at `docs/ui-ux-changes.md`.
2. THE Change_List SHALL contain one entry for each of the ten requested items: sticky Send button, severity hierarchy, selected state, message preview, headcount control, Where? (place search and GPS), speed names, icon set and spacing, transmit states, and accessibility.
3. THE Change_List SHALL give each entry a "Before" description of the current behavior and an "After" description of the refreshed behavior.
4. THE Change_List SHALL state that the speed names "Standard (recommended)" and "Extra reliable (slower)" replace the originally requested "Faster (less reliable)" and "More reliable (slower)" at the user's choice.
5. THE Change_List SHALL record the other clarify-phase decisions: place search must resolve to a listed place with "Use Coordinates instead" on no match and typed text never sent, "10+" sets exactly 10 with the stepper continuing to 31, "Unknown" resets to "-", and Resend reuses the same Alert and Message_ID.
6. THE Change_List SHALL reference the screenshots from Requirement 13 for each Target_Width.
7. THE Change_List SHALL list every changed file and SHALL confirm that the Protected_Modules are unchanged.
8. THE Change_List SHALL record the review-phase decisions: focused controls stay clear of the Send_Bar and Tab_Bar through `scroll-padding`, "Try again" and "Send again" reuse the Pending_Alert and its Message_ID at the current speed selection while Resend from Sent keeps the original speed, a speed change keeps the Message_ID, and the Message_Preview shows "31+ people" for headcount 31 while the Listen_View keeps `headcountLabel`.

## Non-goals

- Changes to the frame format, header fields, place list, modulation, CRC, version byte, or anything in `protocol.md` and `src/core/generated/protocol.ts`.
- Changes to `src/core/` or `src/audio/` logic, including decoding, deduplication, relaying, and message ID allocation.
- A faster speed profile, or a renamed protocol label.
- Free-text fields of any kind over the air, including the Place_Search text.
- New alert types, new fields, or headcount values above 31.
- Any network-dependent feature, backend, analytics, web font, or CDN asset.
- Dark mode, theming options, and localization.
- Claims that the App works in loud environments or over more than a few meters.
