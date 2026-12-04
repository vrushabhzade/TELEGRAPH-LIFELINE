# Requirements Document: Telegraph Lifeline

## Introduction

Telegraph Lifeline is an offline-capable Progressive Web App (PWA) that sends a short, structured emergency alert from one phone to another as audible sound, in the spirit of telegraph signaling. A sender picks a preset alert type, a coarse location, and a headcount. The phone plays the alert as two-tone frequency-shift keying (BFSK). A nearby phone listens through its microphone, decodes the tones, checks a CRC, and shows the alert only if the CRC is valid.

The link is deliberately slow and short-range. The target is 20–40 bits per second in a quiet room over a few meters. The design favors reliability over speed throughout. The app has no backend server, and it must not claim to work in loud environments.

Requirements 1–7 cover the MVP in priority order. Requirements 8–11 cover tooling, tests, and documentation. Requirements 12–14 are stretch goals.

## Glossary

- **Frame**: one complete over-the-air transmission unit: preamble, sync word, header, and CRC.
- **Header**: the protocol fields covered by the CRC (version, alert type, headcount, location code, message ID, hop count).
- **Body**: the header plus the CRC. The body is the "payload" whose size is capped at 16 bytes.
- **Symbol**: one tone of fixed duration carrying one bit.
- **Mark / Space**: the tones for bit 1 and bit 0.
- **Preamble**: a known alternating bit pattern at the start of a frame, used for tone and timing acquisition.
- **Sync word**: a fixed 16-bit pattern after the preamble that marks where the header starts.
- **Copy**: one of the three identical frames sent for a single alert.
- **Speed profile**: a named symbol duration. "Slow" and "Slower" are the two user-facing profiles.
- **Dedup key**: the message ID together with the alert type, headcount, and location code. Hop count is excluded.
- **Wideband SNR**: signal RMS divided by noise RMS over the full sampled bandwidth, in dB. Used by the simulator.
- **Tone SNR**: energy in the strongest tone filter divided by energy in off-tone probe filters, in dB. Shown on the signal-quality meter.
- **Place list**: a small numbered list of named locations defined in protocol.md and built into the app.
- **Generated protocol module**: the TypeScript file produced from protocol.md by the code generator.

## Requirements

### Requirement 1: Protocol specification (protocol.md)

**User Story:** As a developer, I want one bit-exact protocol document from which the protocol code is generated, so that every encoder and decoder agrees on the frame format.

#### Acceptance Criteria

1. THE protocol.md document SHALL define the frame in transmission order: preamble, sync word, header, CRC, including bit order (MSB first) and byte order (big-endian).
2. THE protocol.md document SHALL define these header fields and widths: version (8 bits), alert type (3 bits), headcount (5 bits), location code (32 bits), message ID (8 bits), hop count (8 bits).
3. THE protocol.md document SHALL specify CRC-16/CCITT-FALSE (polynomial 0x1021, init 0xFFFF, no reflection, xorout 0x0000) computed over the header bytes, and SHALL state the check value 0x29B1 for the ASCII string "123456789".
4. THE protocol.md document SHALL limit the body (header plus CRC) to at most 16 bytes.
5. THE protocol.md document SHALL define the meaning of every alert type code, the headcount range, both location code variants (place list index and coarse coordinate grid), the place list contents, and the treatment of reserved values.
6. THE protocol.md document SHALL define the modulation parameters: mark and space tone frequencies within 1000–3000 Hz, the symbol duration of each speed profile, the preamble bits, the sync word, and the start and end ramp.
7. THE protocol.md document SHALL contain one machine-readable specification block that is the single source of every protocol constant.
8. THE protocol.md document SHALL include at least two worked examples that map field values to the exact body bytes in hexadecimal, including the CRC.
9. WHEN the code generator runs, THE code generator SHALL produce the generated protocol module from the machine-readable block, containing constants, enumerations, field layout, pack and unpack functions, CRC parameters, and the place list.
10. IF the machine-readable block violates a rule (body over 16 bytes, header bits not a whole number of bytes, tone outside 1000–3000 Hz, duplicate enumeration codes, or a tone frequency that is not an integer multiple of 1/(symbol duration) for every speed profile), THEN THE code generator SHALL exit with a non-zero status and name the violated rule.
11. IF the committed generated protocol module differs from the output of the code generator for the current protocol.md, THEN THE test suite SHALL fail.
12. THE encoder and the decoder SHALL read every protocol constant from the generated protocol module and SHALL NOT hard-code protocol constants.
13. THE protocol.md document SHALL state that any change to the header layout, the place list, or the meaning of a field requires incrementing the version byte.

### Requirement 2: Encoder (BFSK over Web Audio)

**User Story:** As a sender, I want my phone to play the alert as clear, steady tones, so that a nearby phone can decode it reliably.

#### Acceptance Criteria

1. THE Encoder SHALL modulate each bit as one symbol using binary frequency-shift keying, with the mark tone for bit 1 and the space tone for bit 0, as defined in protocol.md.
2. THE Encoder SHALL keep phase continuous across symbol boundaries.
3. THE Encoder SHALL apply a raised-cosine amplitude ramp of the duration defined in protocol.md at the start and end of each copy.
4. THE Encoder SHALL accept a symbol duration parameter and SHALL default to the "Slow" speed profile.
5. THE Encoder SHALL render samples at the sample rate of the playback AudioContext and SHALL place symbol boundaries correctly when the samples per symbol is not an integer.
6. THE Encoder SHALL be a pure function that returns identical samples for identical inputs, with no dependency on browser APIs.
7. THE Encoder SHALL limit peak amplitude to a configurable value with a default of 0.5 of full scale, and SHALL NOT exceed 1.0.
8. WHEN the user taps Send, THE app SHALL resume or create the AudioContext inside that user gesture and play the rendered samples through Web Audio.
9. IF the AudioContext cannot start, THEN THE app SHALL tell the user that audio is blocked and ask them to tap Send again.
10. WHERE the Audio Session API is available, THE app SHALL set the audio session type to "playback" while transmitting, so that the device's silent switch does not mute the alert.

### Requirement 3: Decoder (microphone, Goertzel, sync, CRC)

**User Story:** As a receiver, I want my phone to listen, decode alerts, and show only alerts that pass the CRC, so that I never act on corrupted data.

#### Acceptance Criteria

1. WHEN the user taps Start listening, THE app SHALL call getUserMedia with audio constraints echoCancellation set to false, noiseSuppression set to false, autoGainControl set to false, and channelCount set to 1.
2. WHEN the microphone stream starts, THE app SHALL read the track settings, and IF the browser reports echoCancellation, noiseSuppression, or autoGainControl as enabled, THEN THE app SHALL show a warning that decoding may be degraded on this browser.
3. THE Decoder SHALL measure mark and space tone energy with Goertzel filters over windows one symbol long.
4. THE Decoder SHALL evaluate symbol windows at eight evenly spaced timing offsets per symbol duration.
5. WHEN the last eight preamble bits and the sync word match with at most one bit error, THE Decoder SHALL lock to the timing offset with the highest soft correlation and read the header and CRC symbols.
6. WHILE reading a frame, THE Decoder SHALL keep searching for new sync words and SHALL support at least four frames in progress per speed profile, so that a false sync cannot hide a real frame.
7. WHILE reading a frame, THE Decoder SHALL track symbol timing so that it decodes frames with a sender-to-receiver sample clock offset of up to ±0.5% at either speed profile and up to ±1% at the Slow profile.
8. THE Decoder SHALL decode the "Slow" and "Slower" speed profiles at the same time, so that the receiver needs no speed setting.
9. WHEN a frame's CRC is valid and every field holds a value defined for that version, THE app SHALL display the decoded alert.
10. IF a frame's CRC is invalid, THEN THE app SHALL NOT display any field from that frame and SHALL increment a rejected-frame counter.
11. IF a frame has a valid CRC but an unsupported version or a reserved field value, THEN THE app SHALL NOT display it as an alert and SHALL increment the rejected-frame counter.
12. WHILE the app is transmitting, THE app SHALL stop feeding microphone input to the Decoder until 300 ms after playback ends.
13. IF microphone permission is denied, THEN THE app SHALL explain how to grant it in browser settings.
14. IF the page is not a secure context, THEN THE app SHALL explain that microphone access needs HTTPS or localhost.
15. WHILE listening, WHERE the Screen Wake Lock API is available, THE app SHALL hold a screen wake lock.

### Requirement 4: Compose screen

**User Story:** As a person in an emergency, I want to build an alert with a few taps from fixed choices, so that it is quick to send and fits in a tiny payload.

#### Acceptance Criteria

1. THE Compose screen SHALL offer exactly five alert presets: Need water, Need medical help, Trapped, Safe, Road blocked.
2. THE Compose screen SHALL let the user set the location to one of: no location, an entry from the built-in place list, or typed decimal latitude and longitude.
3. WHEN the user types coordinates, THE Compose screen SHALL round them to the 0.01° grid defined in protocol.md and show the rounded value before sending.
4. IF typed coordinates are not numbers or are outside latitude −90 to 90 or longitude −180 to 180, THEN THE Compose screen SHALL show an inline error and disable Send.
5. THE Compose screen SHALL let the user set a headcount from 0 to 31, where 0 means "not specified" and 31 means "31 or more".
6. THE app SHALL NOT place free text in the over-the-air payload, and the Compose screen SHALL NOT contain any free-text field that feeds the payload.
7. THE Compose screen SHALL show the estimated total transmission time for the selected speed profile before the user sends.
8. WHEN the user sends a new alert, THE app SHALL assign a random message ID from crypto.getRandomValues that differs from the last 16 message IDs sent by this device.
9. THE Compose screen SHALL keep Send disabled until an alert type is selected.
10. THE Compose screen SHALL provide accessible names for all controls, support keyboard operation, and use touch targets of at least 44 × 44 CSS pixels.

### Requirement 5: Retransmission and deduplication

**User Story:** As a sender, I want each alert repeated automatically, and as a receiver, I want to see it once, so that one lost copy does not lose the alert and repeats do not clutter the screen.

#### Acceptance Criteria

1. WHEN the user sends an alert, THE app SHALL transmit the identical frame three times, separated by silence lasting ten symbol durations.
2. WHILE transmitting, THE app SHALL show which copy is playing (for example "Copy 2 of 3") and a Cancel button.
3. WHEN the user taps Cancel, THE app SHALL stop audio output within 100 ms.
4. WHEN a valid frame arrives whose dedup key was first seen within the last 10 minutes, THE app SHALL NOT create a new alert entry and SHALL update that entry's copies-heard count, last-heard time, and lowest hop count.
5. WHEN a valid frame arrives with a known message ID but a different alert type, headcount, or location code, THE app SHALL treat it as a separate alert.
6. WHEN a dedup key is older than 10 minutes, THE app SHALL forget it, so that a later frame with the same key creates a new entry.
7. THE app SHALL store the last 50 received alerts on the device so that they survive a reload while offline.

### Requirement 6: Signal-quality meter and speed selector

**User Story:** As a user, I want to see whether the phones can hear each other and to choose a slower, more robust speed, so that I can fix placement or noise before giving up.

#### Acceptance Criteria

1. WHILE listening, THE app SHALL show the microphone input level in dBFS, updated at least five times per second.
2. WHILE listening, THE app SHALL show the tone SNR in dB with a label of Good, Fair, or Poor, using the thresholds in the design document.
3. IF more than 1% of samples in a 500 ms window have an absolute value of at least 0.99, THEN THE app SHALL show a clipping warning telling the user to move the phones apart or lower the volume.
4. WHILE the Decoder is reading a frame, THE app SHALL show a "receiving" indicator.
5. WHILE listening, THE app SHALL show the counts of valid frames and rejected frames.
6. THE app SHALL offer a speed selector with "Slow" (25 ms symbols, 40 bit/s, default) and "Slower" (50 ms symbols, 20 bit/s).
7. THE app SHALL store the selected speed profile on the device and apply it to transmissions.
8. THE app SHALL NOT label the signal as Good based on input level alone.

### Requirement 7: Offline operation (service worker)

**User Story:** As a user without network coverage, I want the app to open and work completely offline after one visit, so that I can use it in a disaster area.

#### Acceptance Criteria

1. WHEN the app has loaded once over HTTPS and the service worker has finished precaching, THE app SHALL open and support composing, sending, listening, decoding, and viewing the alert log with no network connection.
2. THE service worker SHALL precache every asset the MVP needs, including the AudioWorklet module, icons, and the web app manifest.
3. THE MVP SHALL NOT make runtime requests to any origin other than its own.
4. WHEN precaching completes, THE app SHALL show a "Ready offline" indicator.
5. WHEN a new app version is available, THE app SHALL offer a reload prompt, and SHALL NOT reload automatically while transmitting or listening.
6. THE app SHALL provide a web app manifest that lets supported browsers install it.
7. THE README SHALL state that microphone access requires HTTPS or localhost, that audio playback and capture must be started by a user gesture, and that the first load must happen online.

### Requirement 8: MCP server with simulate_channel

**User Story:** As a developer or presenter, I want a tool that runs the real encoder and decoder through a simulated noisy channel, so that I can test and demo the modem without phones.

#### Acceptance Criteria

1. THE MCP server SHALL expose a tool named simulate_channel with required inputs payload, noise_level, and distortion.
2. THE simulate_channel tool SHALL accept payload either as structured fields (alert type, headcount, location, optional message ID, optional hop count) or as a hexadecimal string of the 8 header bytes.
3. THE simulate_channel tool SHALL interpret noise_level as the ratio of noise RMS to signal RMS (0 means no noise) and distortion as a value from 0 to 1 that controls the channel model defined in the design document.
4. THE simulate_channel tool SHALL accept optional inputs for speed profile, sample clock offset in parts per million, random seed, and sample rate.
5. WHEN called, THE simulate_channel tool SHALL encode the payload with the production encoder, apply the channel model, decode with the production decoder, and return success, CRC validity, bit-error rate, bit errors, bits compared, effective wideband SNR in dB, and the decoded fields or null.
6. THE simulate_channel tool SHALL report success as true only when a decoded frame has a valid CRC and matches the sent header exactly.
7. WHEN called twice with the same inputs and seed, THE simulate_channel tool SHALL return identical results.
8. IF an input is out of range or malformed, THEN THE simulate_channel tool SHALL return an error that names the input and the allowed range.
9. THE MCP server SHALL run locally over stdio and SHALL NOT be required by the PWA at runtime.

### Requirement 9: Kiro steering and hooks

**User Story:** As a developer using Kiro, I want project rules and automatic checks, so that changes keep the app offline-first, tiny, and reliable.

#### Acceptance Criteria

1. THE repository SHALL contain .kiro/steering/offline-first.md, .kiro/steering/tiny-payload.md, and .kiro/steering/reliability-over-speed.md, each stating concrete rules for this project.
2. THE repository SHALL contain a Kiro hook in .kiro/hooks/ that triggers when protocol.md, the generated protocol module, the CRC module, the frame module, or any file in the modem encoder or decoder changes.
3. WHEN the hook triggers, THE hook SHALL regenerate the protocol module and run the round-trip tests at several noise levels, and report failures.

### Requirement 10: Automated tests

**User Story:** As a developer, I want tests that prove the modem works across noise, corruption, duplicates, and clock drift, so that I can change code without breaking the link.

#### Acceptance Criteria

1. THE test suite SHALL run round-trip tests through the simulated channel for both speed profiles at wideband SNRs of +20, +10, 0, and −10 dB, with 20 fixed seeds each, and SHALL require every case to decode the exact header.
2. THE test suite SHALL record decode success rate and bit-error rate at −15 and −20 dB wideband SNR in a printed report without failing on them.
3. THE test suite SHALL verify that the Decoder produces no alerts from 60 seconds of simulated noise alone and no wrong alerts from a frame buried at −30 dB wideband SNR.
4. THE test suite SHALL verify corrupted-CRC rejection: every single-bit flip of a valid body is rejected by the frame parser, and an audio frame with a deliberately wrong CRC produces no displayed alert and increments the rejected-frame counter.
5. THE test suite SHALL verify deduplication: three copies of one frame produce one alert entry with three copies heard; the same message ID with different content produces two entries; a relayed copy with a higher hop count updates the existing entry; and the same key after the 10-minute window creates a new entry.
6. THE test suite SHALL verify timing drift: frames encoded with sample clock offsets of ±0.1% and ±0.5% decode correctly at +10 dB wideband SNR for both speed profiles, and frames with ±1% offsets decode correctly for the Slow profile.
7. THE test suite SHALL include a negative control showing that with timing tracking disabled, the ±1% Slow drift case fails, so that the drift test can detect a broken tracker.
8. THE test suite SHALL verify the CRC check value, both worked examples from protocol.md, coordinate rounding, and the freshness of the generated protocol module.
9. THE test suite SHALL provide a separate command that runs only the round-trip, drift, and corrupted-CRC tests, for use by the Kiro hook.

### Requirement 11: Documentation and honest claims

**User Story:** As a user or evaluator, I want the documentation to state real limits, so that nobody relies on the app where it cannot work.

#### Acceptance Criteria

1. THE README SHALL state the realistic targets: 20–40 bit/s in a quiet room, a range of a few meters, and per-copy and total transmission times for each speed profile.
2. THE README SHALL state that the design favors reliability over speed and explain the three-copy retransmission.
3. THE README and the app SHALL NOT claim that the app works in loud environments, and THE README SHALL state that it is not expected to work in loud environments.
4. THE README SHALL state that the app does not replace emergency services.
5. THE README SHALL list the non-goals: no Bluetooth, no WebRTC relay, no ultrasonic mode, and no server.
6. THE README SHALL describe how to run the app on phones over HTTPS and how to run the tests and the MCP server.

### Requirement 12 (Stretch): Relay mode

**User Story:** As a person between two groups, I want my phone to repeat alerts it hears, so that an alert can travel further than one phone's range.

#### Acceptance Criteria

1. WHERE relay mode is enabled, WHEN the app receives a valid alert that is new by dedup key and has a hop count below the maximum defined in protocol.md, THE app SHALL retransmit it three times with the hop count increased by one and the CRC recomputed.
2. WHERE relay mode is enabled, THE app SHALL wait a random delay of 1–3 seconds after the channel is quiet before relaying.
3. WHERE relay mode is enabled, THE app SHALL NOT relay an alert it originated or has already relayed.
4. THE app SHALL show the hop count of each received alert, with 0 shown as "direct".

### Requirement 13 (Stretch): Visual flash transmission

**User Story:** As a deaf or hard-of-hearing user, or in a place where sound is not usable, I want the alert to be sent as light flashes.

#### Acceptance Criteria

1. WHERE visual flash mode is enabled, THE app SHALL transmit the frame bits as on-off screen flashes, or torch flashes where the torch constraint is supported.
2. THE app SHALL NOT exceed three flashes per second, in line with WCAG 2.3.1.
3. WHEN the user enables visual flash mode, THE app SHALL show a photosensitivity warning and require confirmation.

### Requirement 14 (Stretch): Optional AI field extraction

**User Story:** As a user with network access, I want to describe my situation in my own words and have the app suggest the preset fields, so that composing is easier.

#### Acceptance Criteria

1. WHILE the device is online, WHERE the AI step is enabled, THE Compose screen SHALL accept free text and return a suggested alert type, headcount, and location.
2. THE app SHALL require the user to confirm or edit the suggested fields before sending.
3. THE app SHALL NOT transmit the free text over the air or store it in the alert log.
4. WHILE the device is offline, THE app SHALL hide the AI step and keep all MVP functions available.
5. IF the AI step fails or returns values outside the preset fields, THEN THE app SHALL discard the suggestion and leave the fields for manual entry.

## Non-Goals

- No Bluetooth or WebRTC relay.
- No ultrasonic or near-ultrasonic mode.
- No backend server. Static hosting of the PWA files and the local developer-only MCP server do not count as an app server.
- No support for loud environments, and no claims of such support.
- No free text in the over-the-air payload.
- No encryption or sender authentication in v1. Any phone in range can read and forge alerts. This is stated in the README.

## Definition of Done

1. Two real phones, both in airplane mode with Wi-Fi and Bluetooth off, pass an alert across a table: the sender's alert appears on the receiver with the CRC validated.
2. A recorded backup demo video exists that shows both phones in airplane mode, the alert being sent, and the decoded alert on the receiver.
3. All automated tests in Requirement 10 pass.
