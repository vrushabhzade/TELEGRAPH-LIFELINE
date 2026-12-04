<p align="center">
  <img src="public/icons/icon-192.png" width="112" height="112" alt="Telegraph Lifeline icon">
</p>

<h1 align="center">Telegraph Lifeline</h1>

<p align="center">
  <strong>Send structured emergency alerts between nearby phones as audible sound.</strong><br>
  Offline-first · No account · No backend · CRC-validated
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="#protocol-v1">Protocol</a> ·
  <a href="#testing">Testing</a> ·
  <a href="#deployment">Deployment</a>
</p>

> [!IMPORTANT]
> Telegraph Lifeline is an experimental short-range tool. It does **not** replace emergency services. Use it in a quiet room over a few meters; it is not designed for traffic, crowds, machinery, wind, or music.

## At a glance

| | Standard (recommended) | Extra reliable (slower) |
|---|---:|---:|
| Protocol profile | `slow` | `slower` |
| Bit rate | 40 bit/s | 20 bit/s |
| One 112-symbol copy | 2.8 s | 5.6 s |
| Three copies + gaps | 8.9 s | 17.8 s |
| Typical display time in good conditions | ~2.8 s | ~5.6 s |

| Capability | What the app does |
|---|---|
| **Structured alerts** | Need medical help, trapped, need water, road blocked, or safe |
| **Location** | Built-in place list or coordinates rounded to a 0.01° grid |
| **Reliability** | CRC-16 validation, three-copy transmission, receiver deduplication |
| **Offline use** | Compose, send, listen, decode, and alert history work after the first load |
| **Accessible UI** | 48 px targets, severity colors paired with icons and labels, keyboard focus protection, reduced-motion support |
| **Developer simulation** | Deterministic noisy-channel tests and an MCP `simulate_channel` tool |

## Interface

### Send

1. Pick an alert type. Critical alerts use red, caution alerts amber, and Safe green; every choice also has an icon and text.
2. Choose no location, search the built-in place list, or enter coordinates. **Use my GPS** only fills the coordinate fields; the app still rounds and previews them before sending.
3. Set the people count with the stepper or quick chips. `Unknown` sends headcount 0; `10+` sets exactly 10 and the stepper continues to 31.
4. Review the live message preview and tap the sticky **Send alert · ~9 s** button.
5. During transmission, the app shows copy progress, a countdown, and Cancel. Resend reuses the same message ID so the receiver does not create a duplicate entry.

### Listen

Tap **Start listening** and keep the app in the foreground. The signal meter reports tone SNR, clipping, valid frames, and rejected frames. The UI displays an alert only after both CRC and field validation pass.

### About

The About tab keeps the realistic limits visible: audible tones, a quiet room, a few meters, slow transfer, no encryption, and no replacement for emergency services.

## How it works

```mermaid
flowchart LR
  A[Compose preset fields] --> B[Pack 8-byte header]
  B --> C[Append CRC-16]
  C --> D[Add preamble and sync]
  D --> E[1200 / 2200 Hz BFSK]
  E --> F[Phone speaker]
  F --> G[Nearby microphone]
  G --> H[Goertzel tone detector]
  H --> I{CRC and fields valid?}
  I -- No --> J[Reject and count]
  I -- Yes --> K[Deduplicate and display]
```

The sender renders the full waveform with phase-continuous binary frequency-shift keying. The receiver evaluates both supported speeds simultaneously across eight timing offsets, finds the preamble and sync word, follows clock drift, and parses only complete validated frames.

## Protocol v1

`protocol.md` is the bit-exact source of truth. Its machine-readable JSON block generates `src/core/generated/protocol.ts`; do not edit the generated file by hand.

### On-air frame

| Part | Size | Purpose |
|---|---:|---|
| Alternating preamble | 16 bits | Tone and timing acquisition |
| Sync word | 16 bits | Marks the header boundary |
| Header | 64 bits | Version, alert type, headcount, location, message ID, hop count |
| CRC-16 | 16 bits | Rejects corrupted frames |
| **Total** | **112 bits** | One transmitted copy |

The body is 10 bytes in v1 and is capped at 16 bytes. There is no free text over the air. Every field is an enumeration or bounded integer.

### Modulation

- Mark / bit 1: **1200 Hz**
- Space / bit 0: **2200 Hz**
- Default amplitude: **0.5 full scale**
- Start/end ramp: **5 ms raised cosine**
- Bit and byte order: **MSB first, big-endian**
- CRC: **CRC-16/CCITT-FALSE**

See [`protocol.md`](protocol.md) for worked hexadecimal examples and validation rules.

## Quick start

### Requirements

- Node.js 20 or later
- A modern browser with Web Audio and `getUserMedia`
- HTTPS or a loopback address (`localhost` / `127.0.0.1`) for microphone access

### Install and run

```sh
npm ci
npm run dev
```

Open **http://127.0.0.1:5173/**.

### Production build

```sh
npm run build
npm run preview
```

The build is written to `dist/`. It also verifies that the service worker precaches the app, AudioWorklet, manifest, and icons, and that no unexpected external URL is shipped.

## Offline use on phones

1. Open the deployed HTTPS site on both phones while online.
2. Wait until each phone shows **Ready offline**.
3. Turn on airplane mode and turn Wi-Fi and Bluetooth off.
4. Reload both pages.
5. Start listening on one phone and send from the other.

For Android development over USB:

```sh
npm run build
npm run preview
adb reverse tcp:4173 tcp:4173
```

Then open `http://localhost:4173` on the phone. `localhost` counts as a secure context.

## Testing

The suite is deterministic: simulations use fixed seeds, and test thresholds are never weakened to make a change pass.

```sh
npm test               # generated-code check + unit and simulation tests
npm run test:roundtrip # required SNR, timing-drift, and corrupted-CRC suite
npm run lint
npm run typecheck
npm run build           # production build + offline precache audit
npm run test:e2e        # offline, fake microphone, GPS, layout and accessibility
```

Latest verified local run:

| Gate | Result |
|---|---:|
| Vitest | 240 / 240 passed |
| Playwright | 29 / 29 passed |
| Layouts | 360, 390, 768, and 1280 px |
| Accessibility | Zero axe violations for WCAG 2.0/2.1 A and AA |
| Dependency audit | 0 known vulnerabilities |

### Channel simulation results

White Gaussian noise, 48 kHz, 20 fixed seeds per point:

| Wideband SNR | Standard | Extra reliable |
|---|---:|---:|
| +20, +10, 0, −10 dB | 20/20 required | 20/20 required |
| −15 dB | 19/20 | 20/20 |
| −20 dB | 3/20 | 17/20 |

These are simulation results, not field claims. Real rooms add echo, uneven frequency response, and non-white noise.

## MCP channel simulator

The local developer-only MCP server exposes `simulate_channel(payload, noise_level, distortion)`. It calls the production encoder and decoder and returns CRC validity, decoded fields, bit errors, bit-error rate, and effective SNR.

```sh
npm run mcp
```

Example arguments:

```json
{
  "payload": {
    "alert_type": "NEED_MEDICAL",
    "headcount": 3,
    "location": { "place": 2 }
  },
  "noise_level": 1,
  "distortion": 0.3,
  "speed": "slow",
  "seed": 7
}
```

The MCP server runs over stdio and is never needed by the PWA at runtime.

## Deployment

### GitHub Pages

1. Open **Settings → Pages** in the GitHub repository.
2. Set **Build and deployment → Source** to **GitHub Actions**.
3. Push to `main` or manually run **Build and deploy GitHub Pages**.

The workflow always builds and validates the PWA. If Pages is not enabled, deployment is skipped without marking the build as failed. Once enabled, the same workflow uploads `dist/` and deploys it to:

**https://vrushabhzade.github.io/TELEGRAPH-LIFELINE/**

### Other static hosts

Upload `dist/` to any static HTTPS host. There is no application backend.

## Project structure

```text
protocol.md                         Protocol prose + machine-readable specification
scripts/gen-protocol.ts             Deterministic protocol code generator
src/core/generated/protocol.ts      Generated constants, layout, enums and pack/unpack
src/core/modem/                     Pure encoder, decoder and Goertzel filter
src/audio/                          Browser playback, microphone and AudioWorklet wiring
src/app/                            Send / Listen / About UI and local state
src/sim/                            Seeded channel simulator
mcp/                                Local stdio MCP server
tests/                              Unit and simulation tests
e2e/                                Playwright offline, media and accessibility tests
.kiro/specs/                        Requirements, design and implementation plans
.kiro/steering/                     Project rules
```

## Security and privacy

- Alerts are **not encrypted or authenticated**. Anyone within audible range can hear or imitate them.
- The app has no account, analytics, remote fonts, CDN assets, or backend server.
- Alert history and preferences stay on the device in `localStorage`.
- Typed place-search text is not sent or stored; only a selected place index enters the frame.
- Coordinates are deliberately coarse.

## Documentation

- [`protocol.md`](protocol.md) — bit-exact protocol and worked examples
- [`docs/field-test.md`](docs/field-test.md) — real-phone validation checklist and results table
- [`docs/demo.md`](docs/demo.md) — required real-phone backup-video shot list
- [`docs/ui-ux-changes.md`](docs/ui-ux-changes.md) — before/after UI changes and viewport verification
- [`.kiro/specs/telegraph-lifeline/`](.kiro/specs/telegraph-lifeline/) — base requirements, design, and tasks
- [`.kiro/specs/ui-ux-refresh/`](.kiro/specs/ui-ux-refresh/) — UI refresh requirements, design, and tasks

## Project status

- [x] Protocol v1 and generated protocol module
- [x] BFSK encoder and Goertzel decoder
- [x] Compose, transmit, receive, deduplication and local alert history
- [x] Offline PWA build and precache verification
- [x] MCP channel simulator
- [x] Four-width UI and accessibility checks
- [ ] Two-real-phone airplane-mode field test
- [ ] Physical-phone backup video

Physical-device evidence is intentionally left unchecked until it has actually been recorded.

## License

Telegraph Lifeline is available under the **MIT License**. See [`LICENSE`](LICENSE) for the full terms.
