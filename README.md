# Telegraph Lifeline

An offline web app that sends a short, structured emergency alert from one phone to another **as sound**, like a telegraph. The sender picks an alert type, a place, and a headcount. The phone plays it as two alternating tones. A nearby phone listens, decodes, checks a CRC, and shows the alert only if the check passes.

No network, Bluetooth, or server is used after the first load.

**Demo:** [Watch the 2:20 simulated browser demo](docs/demo/telegraph-lifeline-simulated-demo.mp4). It uses two browser phone views and a fake microphone; the physical two-phone proof is still pending.

> **This does not replace emergency services.** If you can reach them, call them.

## Realistic targets

Audio data transfer through a phone speaker and microphone is slow. This app is designed for **reliability over speed**: slow symbols, a 16-bit CRC, and every alert sent three times.

The app offers two speeds: **Standard (recommended)**, the default, and **Extra reliable (slower)**. They map to the [protocol.md](protocol.md) profiles `slow` and `slower`.

| | Standard (recommended) | Extra reliable (slower) |
|---|---|---|
| Bit rate | 40 bit/s | 20 bit/s |
| One copy (112 symbols: preamble, sync, 10-byte body) | 2.8 s | 5.6 s |
| One alert (3 copies + gaps) | 8.9 s | 17.8 s |
| Time to show the alert, good conditions | about 2.8 s | about 5.6 s |

- **Range: a few meters.** Phones on the same table or held close.
- **Quiet rooms only.** It is **not expected to work in loud environments** (traffic, crowds, machinery, wind, music). Do not rely on it there.
- The body is 10 bytes (the protocol allows at most 16). There is no free text over the air: only an alert type, a headcount (0–31), a location code, a message ID, and a hop count.

### Why three copies

A cough, a door, or a dropped phone can corrupt one copy. The sender repeats the identical frame three times. The receiver shows the first copy that passes the CRC and counts the rest as duplicates (by message ID and content), so one alert appears once.

### Simulated results

From `npm run test:roundtrip` (white noise, 20 seeds, 48 kHz). "Wideband SNR" is total signal power over total noise power across the whole audio band.

| Wideband SNR | Standard (recommended) | Extra reliable (slower) |
|---|---|---|
| +20, +10, 0, −10 dB | 20/20 decoded (required) | 20/20 decoded (required) |
| −15 dB | 19/20 | 20/20 |
| −20 dB | 3/20 | 17/20 |

Real rooms add echo, uneven speaker response, and noise that is not white. Expect real-world results to be worse than simulation. The two-phone field test log is in [docs/field-test.md](docs/field-test.md).

## What it is not (non-goals)

- No Bluetooth and no WebRTC relay.
- No ultrasonic mode. All tones are audible (1200 Hz and 2200 Hz).
- No server. The app is static files; the MCP server below is a local developer tool only.
- No support for loud environments.
- **No encryption or authentication.** Anyone in earshot can hear an alert or play a fake one.

## Using it

1. **Open the app once while online, over HTTPS** (or on `localhost`), and wait for **Ready offline**. The first load must happen online; after that it works in airplane mode.
2. Sender: **Send** tab → choose an alert type, a place or coordinates, and a headcount → **Send alert**. Turn the media volume up. On iPhone, also check the silent switch.
3. Receiver: **Listen** tab → **Start listening**, keep the screen on and the app in front. A valid alert appears with a **CRC OK** badge.
4. If the signal reads **Poor**, move closer, reduce background noise, or switch the sender to **Extra reliable (slower)** (the receiver decodes both speeds automatically).

Typed coordinates are rounded to a 0.01° grid (about 1 km) before sending. The app shows the rounded value first.

### Browser requirements

- **Microphone access needs a secure context: HTTPS or `localhost`.** Over plain HTTP on a LAN address, the Listen screen cannot start.
- **Audio must be started by a user gesture.** Playback starts when you tap **Send alert** and capture when you tap **Start listening**. Nothing plays on page load.
- The app asks the browser to turn off echo cancellation, noise suppression, and automatic gain, because they distort tones. If a browser keeps any of them on, the Listen screen shows a warning.

## Running on phones

The service worker needs a valid HTTPS certificate on phones; self-signed development certificates prevent offline mode.

- **GitHub Pages:** in the repository, open **Settings → Pages** and set **Source** to **GitHub Actions**. `.github/workflows/deploy-pages.yml` then builds and verifies the PWA on every push to `main`, and publishes `dist/` at `https://vrushabhzade.github.io/TELEGRAPH-LIFELINE/`.
- **Other static HTTPS hosts:** run `npm run build` and publish `dist/`. The build uses relative paths, so it works from a sub-path.
- **Android over USB:** run `npm run build && npm run preview`, then `adb reverse tcp:4173 tcp:4173`, and open `http://localhost:4173` in Chrome on the phone. `localhost` counts as a secure context.

## Development

Requires Node 20 or later.

```sh
npm install
npm run dev            # local dev server
npm test               # gen:check + all unit and simulation tests
npm run test:roundtrip # required SNR round trips, drift, and corrupted-CRC tests only
npm run build          # type check, build, verify the precache manifest
npx playwright install chromium && npx playwright test   # offline + fake-microphone E2E
```

### Protocol

[protocol.md](protocol.md) is the normative, bit-exact protocol. Its machine-readable JSON block is the single source of every protocol constant. `npm run gen:protocol` generates `src/core/generated/protocol.ts` (constants, enums, field layout, pack/unpack, CRC table, place list). Never edit the generated file; `npm run gen:check` fails if it is stale. The encoder and decoder import every protocol constant from it, and a test fails if a protocol literal appears elsewhere.

### MCP server

`simulate_channel(payload, noise_level, distortion)` encodes an alert with the production encoder, adds noise and optional distortion, decodes it with the production decoder, and returns success, CRC validity, and bit-error rate. Deterministic for a given seed.

```sh
npm run mcp            # stdio server
```

To register it in Kiro, copy the entry from [mcp/mcp.example.json](mcp/mcp.example.json) into `.kiro/settings/mcp.json`.

Example call:

```json
{ "payload": { "alert_type": "NEED_MEDICAL", "headcount": 3, "location": { "place": 2 } },
  "noise_level": 1, "distortion": 0.3, "speed": "slow", "seed": 7 }
```

`noise_level` is noise RMS divided by signal RMS (1 = 0 dB, 3.16 = −10 dB). Optional inputs: `speed`, `drift_ppm`, `seed`, `sample_rate`.

To make a WAV of a transmission for demos: `npx tsx scripts/make-wav.ts out.wav 20 slow`.

### Kiro project files

- `.kiro/specs/telegraph-lifeline/`: requirements (EARS), design, tasks.
- `.kiro/steering/`: `offline-first.md`, `tiny-payload.md`, `reliability-over-speed.md`.
- `.kiro/hooks/protocol-roundtrip.json`: when `protocol.md`, the generated module, the CRC/frame modules, or the modem changes, regenerates the protocol module and runs the round-trip tests.
