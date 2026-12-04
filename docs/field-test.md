# Two-phone field test

This log is the evidence for the Definition of Done: two real phones in airplane mode pass an alert across a table with the CRC validated. **Status: not yet run.**

## Setup

| | Sender | Receiver |
|---|---|---|
| Model | | |
| OS version | | |
| Browser and version | | |
| App URL | | |
| "Ready offline" shown before airplane mode | ☐ | ☐ |
| Airplane mode on, Wi-Fi off, Bluetooth off | ☐ | ☐ |
| Mic processing warning shown on receiver | — | ☐ yes ☐ no |

Room: ______ Background noise (describe, or dB SPL if measured): ______
Sender media volume: ______

## Procedure

1. Load the app on both phones while online and wait for **Ready offline**.
2. Turn on airplane mode, turn Wi-Fi and Bluetooth off, and reload the app on both phones.
3. Receiver: Listen → Start listening.
4. Sender: Need medical help, 3 people, Shelter A → Send alert.
5. Record whether the receiver shows the alert with **CRC OK**, the tone SNR reading, and copies heard.
6. Repeat 10 times per speed at each distance.

## Results

| Speed | Distance | Sends | Decoded (CRC OK) | Wrong alerts | Tone SNR range | Notes |
|---|---|---|---|---|---|---|
| Standard (recommended) | 0.5 m | 10 | | | | |
| Standard (recommended) | 1 m | 10 | | | | |
| Extra reliable (slower) | 0.5 m | 10 | | | | |
| Extra reliable (slower) | 1 m | 10 | | | | |

"Wrong alerts" must be 0. Any wrong alert is a release blocker.

## Meter calibration (task 6.3)

Current thresholds: Good ≥ 15 dB, Fair 12–15 dB, Poor < 12 dB tone SNR. Record the readings at which decoding stopped being reliable, and adjust `src/core/quality.ts` and the design if needed.

| Observation | Tone SNR |
|---|---|
| Lowest reading with 10/10 decodes | |
| Highest reading with a failed decode | |

## Decoder CPU

Measured in Node on the development machine: both speed decoders together process 3.8 s of 48 kHz audio in about 21 ms, about 0.6% of one desktop core. Record the phone figure here (Chrome DevTools Performance panel while listening):

| Phone | Main-thread CPU while listening |
|---|---|
| | |
