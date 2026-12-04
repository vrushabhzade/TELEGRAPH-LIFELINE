# Design Document: Telegraph Lifeline

## Overview

Telegraph Lifeline sends a 10-byte emergency alert between phones as audible two-tone FSK. The app is a static PWA with no backend. A pure TypeScript core (protocol, CRC, modem, channel simulator) has no browser dependencies, so the same code runs in the browser, in Vitest, and inside the developer-only MCP server.

The design favors reliability over speed in every trade-off: slow symbols, a 16-bit CRC, three copies per alert, a decoder that tolerates clock drift, and a display rule that shows nothing unless the CRC is valid.

## Realistic Targets

These numbers go into the README unchanged.

| Item | Target |
|---|---|
| Bit rate | 40 bit/s ("Slow", default) or 20 bit/s ("Slower") |
| Range | A few meters, phone to phone across a table, quiet room |
| Body size (v1) | 10 bytes (8 header + 2 CRC). Protocol cap: 16 bytes |
| One copy (v1) | 112 symbols: 2.8 s Slow, 5.6 s Slower |
| One alert (3 copies + gaps) | 8.9 s Slow, 17.8 s Slower |
| A full 16-byte body (future versions) | 160 symbols: 4.0 s Slow, 8.0 s Slower |
| Loud environments | Not supported, not claimed |

The receiver shows the alert after the first valid copy, so a receiver in good conditions sees it about 2.8 s (Slow) or 5.6 s (Slower) after the sender starts.

## Key Decisions

| Decision | Choice | Main alternative | Why |
|---|---|---|---|
| Tones | Mark 1200 Hz (bit 1), space 2200 Hz (bit 0) | Tones closer together, or above 3 kHz | Inside 1–3 kHz, where phone speakers and mics respond well. Same pair as the Bell 202 modem, which fits the telegraph theme. 1000 Hz spacing tolerates clock offset. Both are integer multiples of 40 Hz and 20 Hz, so the tones are orthogonal over a symbol window at both speeds. |
| Speed profiles | Slow 25 ms (40 bit/s), Slower 50 ms (20 bit/s) | Faster rates | Both sit inside the 20–40 bit/s target. Longer symbols give more energy per bit and more tolerance of room echo. |
| CRC | CRC-16/CCITT-FALSE | CRC-8 | The decoder listens continuously, so noise produces false syncs (about one every 23 minutes, see analysis). CRC-8 would accept 1 in 256 of those. CRC-16 accepts 1 in 65,536. It costs 16 symbols (0.4 s at Slow). |
| Location | 32 bits: place list index or 0.01° grid | Finer coordinates | 0.01° (about 1.1 km) is coarse enough to fit and to limit what strangers learn. Exact position is a non-goal. |
| Receiver speed | Decode both profiles at once | Receiver speed setting | Removes a "speeds don't match" failure. Costs only CPU. |
| Dedup key | Message ID + type + headcount + location | Message ID alone | With only 256 IDs, two senders can pick the same ID. Including the content keeps a collision from hiding a different alert. Hop count is excluded so relayed copies still dedup. |
| Playback | Render the whole transmission into one AudioBuffer | Scheduling OscillatorNodes | Sample-exact timing, guaranteed phase continuity, and the same function feeds the simulator. |
| Capture | AudioWorklet that forwards raw samples | ScriptProcessorNode, AnalyserNode | ScriptProcessorNode is deprecated. AnalyserNode does not guarantee a gap-free sample stream. |
| UI | Vanilla TypeScript, no framework | Preact or React | Three small screens. Fewer dependencies, a smaller precache, and less to keep offline. |
| Code generation scope | Generate all protocol-defined code from protocol.md. DSP is hand-written and reads only generated constants. | Generate the DSP too | Frame layout, constants, CRC parameters, and place list are data and suit generation. Goertzel and sync logic are algorithms, and generating them adds risk. A test rejects protocol literals outside the generated module. See Open Question 6. |

## Architecture

```mermaid
flowchart LR
  subgraph Browser PWA
    C[Compose screen] --> P[frame.pack<br/>generated]
    P --> E[modem/encoder]
    E --> PL[audio/player<br/>AudioBuffer]
    PL --> SPK((Speaker))
    MIC((Mic)) --> WK[audio/capture.worklet]
    WK --> D1[modem/decoder<br/>Slow]
    WK --> D2[modem/decoder<br/>Slower]
    D1 --> F[frame.parse<br/>CRC + field checks]
    D2 --> F
    F --> DD[dedup + alert log]
    DD --> L[Listen screen]
    D1 --> M[signal meter]
    D2 --> M
  end
  subgraph Node only
    T[Vitest tests] --> S[sim/simulate]
    MCP[mcp/server<br/>simulate_channel] --> S
    S --> E2[modem/encoder] --> CH[sim/channel] --> D3[modem/decoder]
  end
  SPEC[protocol.md] --> GEN[scripts/gen-protocol] --> P
```

### Repository layout

```
protocol.md                     normative protocol, contains the machine-readable block
README.md
scripts/gen-protocol.ts         protocol.md -> src/core/generated/protocol.ts
src/core/generated/protocol.ts  GENERATED, committed, never hand-edited
src/core/crc.ts                 table-driven CRC built from generated parameters
src/core/frame.ts               pack(fields) -> body bytes, parse(bytes) -> Result
src/core/location.ts            place/grid encode and decode, rounding
src/core/bits.ts                bytes <-> bit arrays, MSB first
src/core/modem/encoder.ts       bits -> Float32Array samples (pure)
src/core/modem/goertzel.ts      Goertzel filter
src/core/modem/decoder.ts       streaming decoder for one speed profile
src/core/dedup.ts               dedup keys, window, alert log model
src/core/msgid.ts               message ID allocation
src/sim/prng.ts                 seeded PRNG and Gaussian noise
src/sim/channel.ts              drift, band limit, echo, clipping, noise
src/sim/simulate.ts             simulateChannel(), shared by tests and MCP
src/audio/player.ts             AudioContext, playback, cancel, progress
src/audio/mic.ts                getUserMedia, settings check, worklet wiring
src/audio/capture.worklet.ts    forwards mic samples in 2048-sample batches
src/app/                        screens, meter, storage, service worker registration
mcp/server.ts                   stdio MCP server
tests/                          Vitest unit and simulation tests
e2e/                            Playwright offline and fake-microphone tests
```

Toolchain: TypeScript (strict), Vite, vite-plugin-pwa (Workbox), Vitest, Playwright, `@modelcontextprotocol/sdk` with zod for the MCP server.

## Protocol v1 (draft content for protocol.md)

This section is the content that task 1 transcribes into protocol.md. Once protocol.md exists, it is the source of truth and this section is informative.

### Frame on air

| Part | Symbols | Content |
|---|---|---|
| Preamble | 16 | `1010101010101010` |
| Sync word | 16 | `0x2DD4` = `0010110111010100` |
| Header | 64 | 8 bytes, below |
| CRC | 16 | CRC-16/CCITT-FALSE over the 8 header bytes, big-endian |
| **Total** | **112** | |

Bits are sent MSB first within each byte. Multi-byte fields are big-endian. Each copy starts with a 5 ms raised-cosine fade-in inside the first symbol and ends with a 5 ms fade-out inside the last symbol, so the copy length is exactly 112 symbols.

The sync word 0x2DD4 was checked against the preamble: at every shift of 1–8 symbols in either direction, the 24-symbol detection pattern (last 8 preamble bits plus sync word) differs from the stream in at least 7 positions. The decoder accepts at most 1 error, so a shifted false lock needs at least 6 bit errors.

### Header (8 bytes)

| Byte | Bits | Field | Values |
|---|---|---|---|
| 0 | 7..0 | version | `0x01` for v1 |
| 1 | 7..5 | alert type | see table |
| 1 | 4..0 | headcount | 0 = not specified, 1–30 exact, 31 = "31 or more" |
| 2–5 | 31..0 | location code | see below |
| 6 | 7..0 | message ID | 0–255, random per alert |
| 7 | 7..0 | hop count | 0 = original sender. Relays add 1. |

Alert types (3 bits):

| Code | Meaning |
|---|---|
| 0 | reserved, reject |
| 1 | NEED_WATER, "Need water" |
| 2 | NEED_MEDICAL, "Need medical help" |
| 3 | TRAPPED, "Trapped" |
| 4 | SAFE, "Safe" |
| 5 | ROAD_BLOCKED, "Road blocked" |
| 6–7 | reserved, reject |

### Location code (32 bits)

Bit 31 selects the variant.

- **Place (bit 31 = 0)**: bits 30..24 are reserved and must be 0. Bits 23..16 are the place list ID. Bits 15..0 are the index in that list. The all-zero code means "no location". In v1, list ID 1 is the built-in list and index 0 is invalid when the list ID is not 0.
- **Grid (bit 31 = 1)**: bits 30..16 hold `latIndex = round((lat + 90) × 100)`, range 0–18000. Bits 15..0 hold `lonIndex = round((lon + 180) × 100) mod 36000`, range 0–35999. Decoding gives `lat = latIndex / 100 − 90` and `lon = lonIndex / 100 − 180`. The grid step is 0.01°, about 1.1 km north–south.

A receiver that does not know a place list ID shows "Place #index (list ID)" rather than a guessed name. A latIndex above 18000 is invalid and the frame is rejected.

Built-in place list, ID 1 (demo content, see Open Question 2):

| Index | Name |
|---|---|
| 1 | Main entrance |
| 2 | Shelter A |
| 3 | Shelter B |
| 4 | Medical tent |
| 5 | Water point |
| 6 | School |
| 7 | Market |
| 8 | Bridge |
| 9 | North road |
| 10 | South road |
| 11 | East road |
| 12 | West road |

### Validation rules (receiver)

A frame is shown only if all of these hold: the CRC matches, version = 1, alert type is 1–5, reserved location bits are 0, and the location code is valid for its variant. Any failure increments the rejected-frame counter and shows nothing.

### Versioning

Any change to the header layout, the field meanings, the place list, or the modulation requires a new version byte. A v1 receiver rejects other versions and counts them as "unsupported version" in diagnostics.

### Retransmission, dedup, relay constants

- Copies per alert: 3. Gap between copies: 10 symbols of silence (250 ms Slow, 500 ms Slower).
- Dedup window: 600 s, measured from when a key was first seen.
- Maximum hop count for relaying: 3 (stretch).

### Worked examples (verified with a reference CRC implementation)

Example 1: Need medical help, headcount 3, place list 1 index 2 ("Shelter A"), message ID 0x5A, hop 0.

```
header: 01 43 00 01 00 02 5A 00
CRC:    56 C6
body:   01 43 00 01 00 02 5A 00 56 C6
```

Example 2: Safe, headcount 0, coordinates 12.3456, −45.6789 (rounded to 12.35, −45.68), message ID 0xC3, hop 1.

```
latIndex = 10235 (0x27FB), lonIndex = 13432 (0x3478), location = 0xA7FB3478
header: 01 80 A7 FB 34 78 C3 01
CRC:    E3 43
body:   01 80 A7 FB 34 78 C3 01 E3 43
```

CRC check: CRC-16/CCITT-FALSE("123456789") = 0x29B1.

### Machine-readable block

protocol.md contains exactly one fenced JSON block between `<!-- protocol-spec:begin -->` and `<!-- protocol-spec:end -->`. JSON avoids a YAML parser dependency. Sketch:

```json
{
  "version": 1,
  "bitOrder": "msb-first",
  "byteOrder": "big-endian",
  "modulation": { "type": "bfsk", "markHz": 1200, "spaceHz": 2200, "rampMs": 5, "phaseContinuous": true },
  "speeds": { "slow": { "symbolMs": 25, "label": "Slow" }, "slower": { "symbolMs": 50, "label": "Slower" } },
  "defaultSpeed": "slow",
  "preamble": "1010101010101010",
  "sync": { "word": "0x2DD4", "bits": 16, "preambleTailBits": 8, "maxBitErrors": 1 },
  "header": [
    { "name": "version", "bits": 8, "const": 1 },
    { "name": "alertType", "bits": 3, "enum": "AlertType" },
    { "name": "headcount", "bits": 5, "min": 0, "max": 31 },
    { "name": "location", "bits": 32, "codec": "location-v1" },
    { "name": "messageId", "bits": 8 },
    { "name": "hopCount", "bits": 8 }
  ],
  "crc": { "name": "CRC-16/CCITT-FALSE", "width": 16, "poly": "0x1021", "init": "0xFFFF",
           "refIn": false, "refOut": false, "xorOut": "0x0000", "check": "0x29B1" },
  "maxBodyBytes": 16,
  "enums": { "AlertType": { "1": ["NEED_WATER", "Need water"], "2": ["NEED_MEDICAL", "Need medical help"],
             "3": ["TRAPPED", "Trapped"], "4": ["SAFE", "Safe"], "5": ["ROAD_BLOCKED", "Road blocked"] } },
  "location": { "gridStepDeg": 0.01, "latBits": 15, "lonBits": 16,
                "placeLists": { "1": ["Main entrance", "Shelter A", "..."] } },
  "retransmit": { "copies": 3, "gapSymbols": 10 },
  "dedup": { "windowSec": 600 },
  "relay": { "maxHops": 3 },
  "examples": [ { "fields": { "...": "..." }, "bodyHex": "0143000100025A0056C6" } ]
}
```

## Code Generation

`scripts/gen-protocol.ts` (run with `npm run gen:protocol`):

1. Reads protocol.md and extracts the single block between the markers. Zero or several blocks is an error.
2. Validates the rules in Requirement 1.10. Each rule has an ID (for example `R-BODY-SIZE`) that appears in the error message.
3. Writes `src/core/generated/protocol.ts` with a "GENERATED FROM protocol.md, DO NOT EDIT" banner and a SHA-256 of the source block. The file contains:
   - constants (tones, speeds, preamble, sync, ramp, copies, gap, dedup window, maximum hops)
   - an `AlertType` const enum, labels, and a validity predicate
   - the field table plus generated `packHeader(fields): Uint8Array` and `unpackHeader(bytes): HeaderFields` using fixed shifts and masks
   - CRC parameters and a precomputed 256-entry table
   - place lists
   - the worked examples, which tests use as fixtures
4. Formats the output deterministically, so regeneration is byte-identical.

`npm run gen:check` regenerates into memory and fails if the result differs from the committed file. The test suite calls it.

Location encoding is a named codec (`location-v1`) implemented by hand in `location.ts`, because it is a union type. It reads its bit widths and grid step from the generated constants.

A test greps `src/core/modem/**` and `src/core/frame.ts` for protocol literals (1200, 2200, 0x2DD4, 0x1021, the preamble string) and fails if any appear outside the generated module.

## Encoder

`encode(bits: Uint8Array, opts: { sampleRate, symbolMs, amplitude = 0.5 }): Float32Array`

- Symbol `i` covers samples `[round(i·S), round((i+1)·S))`, where `S = sampleRate × symbolMs / 1000`. This handles 44.1 kHz, where S = 1102.5 at Slow.
- A phase accumulator `φ += 2π·f/sampleRate` runs across the whole copy, so frequency changes do not cause phase jumps. This keeps the spectrum clean and avoids audible clicks.
- The fade-in and fade-out multiply the first and last 5 ms by `0.5·(1 − cos(π·t/T))`.
- `renderTransmission(body, opts)` concatenates 3 copies with gaps of 10 symbols. This one function serves both playback and simulation.
- `audio/player.ts` copies the samples into an AudioBuffer at `ctx.sampleRate` and plays one AudioBufferSourceNode. Progress ("Copy n of 3") is computed from `ctx.currentTime`. Cancel calls `stop()` and disconnects, which stops output within one render quantum (about 3 ms).
- Before playback, where `navigator.audioSession` exists, the player sets `type = "playback"`. The microphone track is released during transmission (see Platform constraints).

## Decoder

One `StreamDecoder` instance runs per speed profile. Both receive the same samples.

### Capture

`mic.ts` requests:

```ts
navigator.mediaDevices.getUserMedia({
  audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false, channelCount: 1 }
});
```

It then reads `track.getSettings()` and raises a warning if any of the three processing settings is reported as `true`. The worklet posts `Float32Array` batches of 2048 samples to the main thread with transferable buffers. The decoder runs on the main thread. Its cost is small (see Performance), and queued batches are never dropped, so UI jank delays decoding without losing data.

### Goertzel filter bank

For a target frequency `f` and sample rate `fs`, with `c = 2·cos(2π·f/fs)`:

```
s[n] = x[n] + c·s[n−1] − s[n−2]
power = s1² + s2² − c·s1·s2      (after N samples)
```

Every `S/8` samples (fractional, accumulated as a float), the decoder starts a window of length `S`. Eight windows overlap at any time, one per timing offset. Each window runs four Goertzel filters:

| Filter | Slow | Slower | Purpose |
|---|---|---|---|
| Mark | 1200 Hz | 1200 Hz | bit 1 |
| Space | 2200 Hz | 2200 Hz | bit 0 |
| Probe A | 1680 Hz | 1680 Hz | noise estimate for the meter |
| Probe B | 2720 Hz | 2720 Hz | noise estimate for the meter |

The probe frequencies are integer multiples of 40 Hz and 20 Hz, so they are orthogonal to the tones over aligned windows. They are receiver details, not protocol constants.

When a window completes, the decoder emits a soft value `d = (A1 − A0) / (A1 + A0 + ε)` in [−1, 1], where `A = √E` is the Goertzel magnitude, and a hard bit `d > 0`. Magnitudes, not energies, are used because `d` then falls linearly with timing misalignment, which the timing tracker relies on. It does this for each of the 8 offsets, giving 8 interleaved symbol streams.

### Sync search

Each offset stream keeps a 24-bit shift register. The pattern is the last 8 preamble bits followed by the 16 sync bits. A candidate exists when the Hamming distance is at most 1. Adjacent offsets often match the same frame, so the first match opens a candidate group lasting one symbol period. The group then picks the offset with the highest soft correlation `Σ d_i·p_i` (with `p_i = ±1`) and starts a frame reader at that offset.

### Frame reader and timing tracking

A reader collects 80 symbols (header plus CRC) from its offset. Timing is tracked with a zero-crossing (Gardner-style) detector. At each bit transition, the window centered half a symbol before the current symbol straddles the boundary. With correct timing its soft value is 0. If the reader's windows are late, it leans toward the new bit, and if early, toward the old bit. So `d_mid × sign(new bit) × 4` estimates the timing error in windows (S/8 each). An exponential average (α = 0.3) of this estimate moves the reader one window earlier or later when it passes ±0.5, carrying the remainder. The estimate is seeded from the transitions in the sync pattern, and the residual alignment error is at most S/16. An earlier draft compared `|d|` at adjacent offsets, which carries no direction information on a transition, so it was replaced.

Without tracking, a 1% clock offset accumulates about 0.8 symbol of error over the 80 header and CRC symbols, and the final bits fail. A 0.5% offset accumulates about 0.4 symbol, which leaves little margin once noise is added. With tracking, timing is corrected at each bit transition. Long runs of identical bits give no timing information but also cause no error, because |d| is flat in the middle of a run.

A clock offset also shifts the tone frequencies. At 1%, the 2200 Hz tone moves by 22 Hz. At Slow, the Goertzel main lobe is 40 Hz wide, so the loss is about 5 dB. At Slower, it is 20 Hz wide, so a 22 Hz shift lands near the filter's first null. Slower is therefore specified to ±0.5% (an 11 Hz shift, about 5 dB loss). Real phone audio clocks are normally well within ±0.1%, so both limits leave a large margin.

Up to 4 readers can run at once per profile. When a reader finishes, it passes its 10 bytes to `frame.parse`. After a frame decodes successfully, sync candidates inside that frame's span are dropped, which avoids decoding the same copy twice.

`StreamDecoder` accepts `{ tracking: boolean }` (default true) so the negative-control test can turn tracking off.

### Validation and display

`frame.parse(bytes)` returns `{ ok: true, fields } | { ok: false, reason: "crc" | "version" | "field" }`. Only `ok: true` reaches dedup and the UI. Rejections only increment counters, and diagnostics list them by reason.

### Half-duplex

When transmission starts, the app stops the microphone track and resets both decoders. When playback ends, it waits 300 ms for room echo to decay and then re-acquires the microphone if the user was listening. This avoids self-decoding. It also avoids an iOS problem where an active microphone routes output to the quiet earpiece.

## Link Budget and False-Accept Analysis

These are theoretical upper bounds for white noise. Real rooms add echo, uneven frequency response, and noise that is not white, and they perform worse. The numbers set test expectations. They are not field claims.

A Goertzel window of N samples raises per-symbol SNR over wideband SNR by `N/2`. That is +27.8 dB at Slow (N = 1200 at 48 kHz) and +30.8 dB at Slower (N = 2400). Non-coherent BFSK has `BER = ½·exp(−γ/2)`, where γ is the per-symbol SNR.

| Wideband SNR | Slow γ | Slow BER | Slow 80-bit success | Slower γ | Slower BER | Slower 80-bit success |
|---|---|---|---|---|---|---|
| −10 dB | 17.8 dB | 5e-14 | ~100% | 20.8 dB | 4e-27 | ~100% |
| −15 dB | 12.8 dB | 4e-5 | 99.7% | 15.8 dB | 3e-9 | ~100% |
| −18 dB | 9.8 dB | 4e-3 | 71% | 12.8 dB | 4e-5 | 99.7% |
| −20 dB | 7.8 dB | 2.5e-2 | 13% | 10.8 dB | 1.2e-3 | 91% |

The tests therefore require 100% success down to −10 dB, which leaves at least 5 dB of margin for implementation losses such as up to S/16 misalignment and drift-induced frequency offset. They only report results at −15 and −20 dB.

False syncs in pure noise: treating hard bits as random, a 24-bit pattern with at most 1 error matches with probability 25/2²⁴ ≈ 1.5e-6 per window. Slow evaluates 320 windows per second and Slower 160, so that is about 7e-4 per second, or one false sync about every 23 minutes. CRC-16 passes 1 in 65,536 of those, which is about one false CRC pass every 2.9 years of continuous listening. Requiring version = 1 (1 in 256) and a valid alert type (5 in 8) pushes the false-accept rate beyond 1,000 years. Overlapping windows are correlated, so the real number of independent trials is lower and these estimates are pessimistic.

## Retransmission and Dedup

```ts
interface AlertEntry {
  key: string;            // `${messageId}:${alertType}:${headcount}:${location}`
  fields: HeaderFields;
  firstHeard: number;     // ms epoch
  lastHeard: number;
  copiesHeard: number;
  minHop: number;
  speed: "slow" | "slower";
  toneSnrDb: number;      // at first decode
}
```

- `dedup.ts` holds a `Map<key, AlertEntry>` and takes an injected clock for tests. `accept(fields, now)` returns `{ kind: "new" | "duplicate", entry }`. Keys whose `firstHeard` is older than 600 s are removed before lookup.
- The log is stored in localStorage under `tl.alerts.v1` as JSON, newest first, capped at 50 entries. On load, the entries inside the window seed the dedup map, so a copy heard right after a reload still dedups.
- `msgid.ts` keeps the last 16 sent IDs in `tl.sent.v1` and draws with `crypto.getRandomValues` until it gets an ID not in that set. It also records sent dedup keys, which relay mode uses to recognize the device's own alerts.

## Signal-Quality Meter

Each profile reports metrics at least 5 times per second. The meter shows the best of the two profiles.

- **Level**: RMS in dBFS over the last 200 ms.
- **Clipping**: more than 1% of samples with |x| ≥ 0.99 in the last 500 ms shows "Too loud: move the phones apart or lower the sender's volume."
- **Tone SNR**: per symbol, `max(E_mark, E_space)` at the best of the 8 offsets divided by the mean probe energy over all 8 offsets, summed over 500 ms. Below 10 dB the meter shows "No signal" and no number. In simulation with noise alone, picking the best offset makes the statistic read about 4.4 dB on average, with a peak of 8.1 dB, so 10 dB leaves a margin. With a signal present, it was within about 1 dB of the theoretical per-symbol SNR from −10 to 0 dB wideband, and about 4 dB low at +10 dB.
- **Label**: Good ≥ 15 dB, Fair 12–15 dB, Poor < 12 dB. In white noise, 15 dB tone SNR corresponds to a BER around 7e-8 and 12 dB to around 2e-4 (above 98% frame success). These thresholds are recalibrated on real phones in task 6. Level never affects the label.
- **Receiving**: shown while any reader is active.
- **Counters**: valid frames, and rejected frames broken down by reason.

## UI

Three tabs, mobile-first, high contrast, large targets:

- **Send**: five large preset buttons; location chooser (None, Place list, Coordinates); headcount stepper 0–31 with "Not specified" and "31+" labels; speed selector (Slow/Slower) showing the estimated time ("About 9 s"); a Send button; and a transmission panel with "Copy n of 3", a progress bar, and Cancel.
- **Listen**: Start/Stop listening button, the signal meter, the processing-settings warning when relevant, and the alert log. Each entry shows the type icon and label, headcount, location, the time heard, copies heard, hop count ("direct" for 0), and a "CRC OK" badge.
- **About**: realistic targets, limits, offline status ("Ready offline"), and the version.

Every control is a native button or input with a label. Status changes use `aria-live="polite"`, and new alerts use `aria-live="assertive"`.

## Offline / PWA

- vite-plugin-pwa with `generateSW`, `registerType: "prompt"`, and precache globs covering js, css, html, svg, png, and webmanifest.
- The AudioWorklet module is imported with Vite's `?worker&url` so it gets a hashed asset name and appears in the precache manifest. A build check asserts it is in the manifest.
- No third-party origins: system fonts only, icons bundled, no analytics. A Playwright test fails if any request leaves the app origin.
- The app shows "Ready offline" on the service worker's `offlineReady` event. When an update is waiting, a banner offers Reload, and it is suppressed while transmitting or listening.
- Phones need a valid HTTPS certificate for the service worker to register. Self-signed development certificates break service worker registration in Chrome. Phone testing therefore uses a static HTTPS host (Open Question 1) or `adb reverse` to reach `localhost` on Android.

## Platform Constraints and Risks

| Risk | Mitigation | Verified in |
|---|---|---|
| Microphone needs a secure context; audio needs a user gesture | Check `isSecureContext`; create and resume the AudioContext only in Send/Listen click handlers | README, task 3, task 7 |
| iOS silent switch mutes Web Audio | `navigator.audioSession.type = "playback"` where available; README tells iOS users to check the switch | Device test |
| iOS routes output to the earpiece while the mic is active | Release the mic during transmission (half-duplex) | Device test |
| Re-acquiring the mic after transmission may prompt again on some browsers | Permission is per-origin and normally persists; if re-acquisition fails, show a Resume listening button | Device test |
| Browser ignores the disabled processing constraints | `getSettings()` check and warning; recommend Slower | Task 3 |
| Mic capture stops when the screen locks or the app goes to the background | Screen Wake Lock while listening; README says to keep the app in front | Device test |
| Sample rate is 44.1 kHz or 48 kHz | Fractional symbol timing in the encoder and decoder; tests at both rates | Task 2, task 3 |
| Speaker distortion at maximum volume | Default amplitude 0.5; clipping warning on the receiver | Device test |

## Channel Simulator and MCP Server

### Channel model (`sim/channel.ts`)

Steps are applied in this order, deterministically from `seed`:

1. **Clock offset**: the encoder renders at `fs·(1 + ppm·1e−6)` and the decoder assumes `fs`. This shifts both timing and tone frequency, as a real clock mismatch does.
2. **Band limit** (only if distortion > 0): second-order Butterworth high-pass at 300 Hz and low-pass at 4 kHz, approximating a phone speaker and mic.
3. **Echo** (only if distortion > 0): adds one reflection of gain `0.4·distortion` at 12 ms.
4. **Soft clipping** (only if distortion > 0): `y = A·tanh(g·x/A)/tanh(g)`, with `g = 1 + 9·distortion` and A the peak amplitude.
5. **Noise**: white Gaussian noise (seeded PRNG plus Box-Muller) with RMS equal to `noise_level × signal RMS`. Signal RMS is measured over the active signal after distortion.
6. **Padding**: 0.5 s of noise-only samples before and after, so the decoder must find the sync in a stream.

### `simulateChannel(input)` (`sim/simulate.ts`)

- Packs the payload with the generated `packHeader`, or uses the given 8 hex bytes; computes the CRC; encodes one copy.
- Runs the channel, then feeds the samples to a fresh `StreamDecoder` in 2048-sample chunks, which matches the browser path.
- `success` is true when some decoded frame has `ok: true` and a header byte-for-byte equal to the sent header.
- `bit_error_rate` is measured with oracle timing: the sync and body symbols (96 bits) are sliced at their true drift-adjusted positions with the same Goertzel slicer. This gives a meaningful BER even when sync fails. `bits_compared = 96`.

### MCP tool

Server: `mcp/server.ts`, stdio transport, started with `npm run mcp`. Workspace registration goes in `.kiro/settings/mcp.json`. A ready-to-copy entry is in `mcp/mcp.example.json`. When `message_id` is omitted it defaults to 0, and `hop_count` defaults to 0.

Input schema:

| Name | Type | Required | Default | Range |
|---|---|---|---|---|
| payload | object `{alert_type, headcount, location, message_id?, hop_count?}` or 16-character hex string | yes | | alert_type is one of the 5 names; headcount 0–31; location is `{place: n}`, `{lat, lon}`, or `"none"` |
| noise_level | number | yes | | 0–100 (noise RMS / signal RMS) |
| distortion | number | yes | | 0–1 |
| speed | "slow" \| "slower" | no | "slow" | |
| drift_ppm | number | no | 0 | −20000 to 20000 |
| seed | integer | no | 1 | |
| sample_rate | 44100 \| 48000 | no | 48000 | |

Output:

```json
{
  "success": true,
  "crc_valid": true,
  "bit_error_rate": 0.0,
  "bit_errors": 0,
  "bits_compared": 96,
  "snr_db": 0.0,
  "decoded": { "alert_type": "NEED_MEDICAL", "headcount": 3, "location": { "place": 2, "name": "Shelter A" },
               "message_id": 90, "hop_count": 0 },
  "frames_detected": 1,
  "duration_s": 3.81
}
```

`snr_db` is `−20·log10(noise_level)`, or null when noise_level is 0. Zod validation errors are returned as MCP tool errors that name the field and the allowed range.

## Kiro Steering and Hooks

### `.kiro/steering/offline-first.md` (always included)

- After first load, no feature in the MVP may need the network. New assets must be in the precache.
- No CDNs, web fonts, analytics, or third-party origins.
- Online-only features (the AI stretch) must be optional, hidden when offline, and never block an MVP flow.
- Feature-detect browser APIs (Wake Lock, Audio Session, torch) and degrade quietly.

### `.kiro/steering/tiny-payload.md` (always included)

- The body is at most 16 bytes, header plus CRC. v1 uses 10.
- No free text over the air. All fields are enumerations or bounded integers.
- protocol.md is the source of truth. Edit it, regenerate, and never hand-edit the generated module.
- Any layout, meaning, or place-list change bumps the version byte and updates the worked examples.
- Every added bit must justify the airtime it costs (25 ms per bit at Slow).

### `.kiro/steering/reliability-over-speed.md` (always included)

- Never display data that failed the CRC or field validation.
- Default to the Slow profile. Do not add faster profiles to the UI without passing the round-trip suite at every SNR in Requirement 10.
- Keep the three-copy retransmission and the dedup.
- Do not weaken a test threshold to make a change pass.
- Do not claim performance in loud environments in UI text or documentation.

### `.kiro/hooks/protocol-roundtrip.json`

- Trigger: `PostFileSave`, with a path regex matching `protocol.md`, `src/core/generated/*`, `src/core/crc.ts`, `src/core/frame.ts`, and `src/core/modem/*`.
- Action: the command `npm run hook:protocol`, which runs `npm run gen:protocol` then `npm run test:roundtrip`. The latter runs only the required SNR round trips, timing-drift cases, and corrupted-CRC audio tests. A non-zero exit reports the failing profile, SNR, seed, drift, or rejection case. The hook description says to fix the code, not the test thresholds.

## Error Handling

| Condition | User-visible behavior |
|---|---|
| Insecure context | Listen is disabled: "Microphone needs HTTPS or localhost." |
| Mic permission denied | "Microphone blocked. Allow it in your browser's site settings, then tap Start listening." |
| No microphone | "No microphone found." |
| Processing constraints not honored | Warning banner: "This browser is processing the microphone, so decoding may fail. Try Slower." |
| AudioContext will not start | "Audio is blocked. Tap Send again." |
| Mic re-acquisition after sending fails | "Tap Resume listening." |
| Invalid coordinates | Inline error, Send disabled |
| CRC, version, or field rejection | Counter only, never an alert |
| localStorage unavailable or full | The log works in memory, with a note that it will not survive a reload |

## Testing Strategy

- **Unit (Vitest, Node environment)**: CRC check value; generated pack/unpack against both worked examples; location rounding and bounds (for example longitude 180 wraps to −180, latitude 90 maps to index 18000); single-bit flip rejection of all 80 body bits; reserved-value rejection; message ID allocation; dedup with a fake clock.
- **Generated code**: `gen:check` freshness; a literal grep for protocol constants outside the generated module; generator rule violations exercised with bad fixtures.
- **Encoder**: determinism; Goertzel on each rendered symbol shows the correct tone ≥ 30 dB above the other; no phase jump at boundaries (sample-to-sample difference bounded); peak ≤ amplitude; correct length at 44.1 kHz and 48 kHz.
- **Simulation (`npm run test:roundtrip`)** runs only the required SNR round trips, timing-drift cases, and corrupted-CRC audio tests for fast hook feedback. The complete `npm test` suite also runs false-accept and signal-metric cases:
  - Round trip: 2 profiles × SNR {+20, +10, 0, −10} dB × 20 seeds, at 48 kHz, plus the 0 dB case at 44.1 kHz, all required to pass.
  - Report: −15 and −20 dB success rate and BER, printed as a table.
  - Distortion: 0.5 and 1.0 at +10 dB pass.
  - Drift: ±1000 and ±5000 ppm at +10 dB pass for both profiles; ±10000 ppm passes for Slow. Negative control: Slow at ±10000 ppm with `tracking: false` fails.
  - Corrupted CRC: an audio frame built with a wrong CRC yields no alert and `rejected.crc === 1`.
  - False accepts: 60 s of noise only gives zero alerts; a frame at −30 dB gives zero wrong alerts.
  - Duplicates: a three-copy transmission through the simulator gives one entry with `copiesHeard === 3`.
- **E2E (Playwright, Chromium)**: (a) load and precache online, go offline, reload, compose an alert, start Web Audio playback and cancel it, and verify no request leaves the origin; (b) with a fake microphone, precache online, go offline, decode an alert, verify half-duplex Wake Lock release/reacquisition around a cancelled transmission, stop listening, reload offline, and verify the persisted `CRC OK` alert.
- **Field test (manual, `docs/field-test.md`)**: two named phones, airplane mode, quiet room, 0.5 m and 1 m, 10 sends per profile, recording success, tone SNR, and the noise conditions. This is the evidence for the Definition of Done.

## Performance

Each profile runs 8 offsets × 4 Goertzel filters, so 32 filter updates per sample. At 48 kHz, two profiles cost about 3.1 million updates per second, each 1 multiply and 2 adds. That is a small load for any current phone. Task 3 measures it on a device. A Slower transmission buffer is 17.8 s × 48,000 × 4 bytes ≈ 3.4 MB, which is acceptable.

## Stretch Designs

- **Relay**: an opt-in toggle. When a frame is new, has hop < 3, was not sent or relayed by this device, and relay is on, the app schedules a relay after the channel is quiet (no reader active and "No signal" for 500 ms) plus a random 1–3 s. If another copy with the same key and a hop ≥ the planned hop is heard during the wait, the relay is cancelled, which reduces broadcast storms. The relay sends 3 copies with hop + 1 and a recomputed CRC.
- **Visual flash**: the same frame bits as on-off keying on a full-screen white/black area, or the torch through `applyConstraints({ advanced: [{ torch: true }] })` where supported. Bit period is 200 ms, so the alternating preamble produces at most 2.5 flashes per second, under the WCAG 2.3.1 limit of 3. One copy takes 22.4 s. The user must accept a photosensitivity warning first. `prefers-reduced-motion` disables it by default. Camera-based receiving is not included (Open Question 4).
- **AI field extraction**: a `FieldSuggester` interface `suggest(text): Promise<Suggestion>`. The output is validated against the generated enums and ranges and dropped if invalid, then shown for confirmation. The free text is never stored or transmitted. It is hidden when `navigator.onLine` is false or a request fails. The provider is Open Question 3.

## Open Questions

1. **HTTPS host for phone testing**: GitHub Pages, Netlify, or Cloudflare Pages? It is static hosting only. GitHub Pages is the default unless you prefer another.
2. **Place list contents**: the demo list above, or the real places for a specific site? Changing it later means a version bump.
3. **AI provider (stretch)**: a user-supplied API key stored on the device, or Chrome's built-in on-device model? A key stored in the browser is acceptable for personal use, not for a shared deployment.
4. **Visual flash scope (stretch)**: transmit only, or also camera-based receiving? Receiving is a much larger task.
5. **Target phones for the Definition of Done**: which models and OS versions? One Android Chrome phone and one iPhone Safari would cover the main platform risks.
6. **"Generated from this document"**: this design generates all protocol-defined code from protocol.md and keeps the DSP hand-written but parameterized only by generated constants. Tell me if you want the DSP generated as well.
