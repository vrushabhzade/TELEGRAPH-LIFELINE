# MVP requirements evidence

Verified locally on 2026-12-04. This is a release-candidate checklist, not evidence for the physical-phone Definition of Done.

| Requirement | Status | Evidence |
|---|---|---|
| 1. Protocol and generated code | Pass | `protocol.md`; `scripts/protocol-gen-lib.ts`; generated `src/core/generated/protocol.ts`; `tests/protocol.test.ts`; `tests/generator.test.ts`; `npm run gen:check` passed. |
| 2. BFSK encoder and Web Audio | Pass | `src/core/modem/encoder.ts`; `src/audio/player.ts`; `src/audio/context.ts`; `tests/encoder.test.ts`; `tests/player.test.ts`. Cancel calls `AudioBufferSourceNode.stop()` synchronously and the regression test verifies it completes within 100 ms. |
| 3. Goertzel decoder, sync, CRC gate | Pass locally; phone CPU pending | `src/core/modem/decoder.ts`; `src/audio/mic.ts`; `src/audio/capture.worklet.ts`; `src/app/radio.ts`; `tests/sim/*`; `tests/mic.test.ts`. Both speed decoders run concurrently. Invalid CRC/fields never reach `AlertLog`. Microphone constraints are asserted exactly. Phone CPU measurement remains in `docs/field-test.md`. |
| 4. Compose screen | Pass | `src/app/send-view.ts`; `src/core/compose.ts`; `src/core/msgid.ts`; `tests/compose.test.ts`; offline Playwright flow in `e2e/app.spec.ts`. |
| 5. Three copies and dedup | Pass | `src/core/modem/encoder.ts`; `src/core/dedup.ts`; `tests/dedup.test.ts`. Persisted entries are revalidated against their canonical header before the UI can show `CRC OK`. |
| 6. Signal meter and speed selector | Pass locally; phone calibration pending | `src/core/modem/level.ts`; `src/core/quality.ts`; `src/app/listen-view.ts`; `tests/meter.test.ts`; `tests/sim/signal-metrics.test.ts`. Quality uses tone SNR, never input level. Physical threshold calibration remains in `docs/field-test.md`. |
| 7. Offline PWA | Pass locally | `vite.config.ts`; `scripts/check-precache.ts`; `src/app/pwa.ts`; `e2e/app.spec.ts`. Playwright precaches online, switches fully offline, sends/cancels audio, decodes a fake-microphone alert, exercises half-duplex Wake Lock release/reacquire, reloads offline, and verifies the persisted `CRC OK` alert. No cross-origin runtime request occurs. |
| 8. MCP `simulate_channel` | Pass | `mcp/server.ts`; `mcp/simulate-tool.ts`; `.kiro/settings/mcp.json`; `tests/mcp.test.ts`. A real stdio client call returned success with CRC valid, BER 0, 96 bits compared, and the expected alert. Repeated calls were identical; malformed distortion returned an MCP input-validation error. |
| 9. Kiro steering and hook | Pass | `.kiro/steering/*.md`; `.kiro/hooks/protocol-roundtrip.json`; `npm run hook:protocol` passed 41 round-trip, drift, and corrupted-CRC tests. |
| 10. Automated tests | Pass | `npm test`: 15 files and 172 tests passed. `npm run test:roundtrip`: 3 files and 41 tests passed. Low-SNR report: Slow 19/20 at −15 dB and 3/20 at −20 dB; Slower 20/20 and 17/20. These are simulation results, not field claims. |
| 11. Honest documentation | Pass | `README.md`; `src/app/about-view.ts`. Both state 20–40 bit/s, few-meter quiet-room range, three-copy reliability, loud-environment limitation, emergency-services disclaimer, non-goals, and HTTPS/user-gesture requirements. |

## Final local validation

| Command | Result |
|---|---|
| `npm ci` | 509 packages audited, 0 vulnerabilities |
| `npm test` | 15 test files, 172 tests passed |
| `npm run lint` | Passed |
| `npm run typecheck` | Passed |
| `npm run build` | Passed; 17 precache entries; AudioWorklet, manifest, and icons included; no external URLs |
| GitHub Pages workflow | `.github/workflows/deploy-pages.yml` builds with Node 24, uploads only `dist/`, and deploys through the protected `github-pages` environment |
| `npm run hook:protocol` | Passed; generated module refreshed; 41 focused modem tests passed |
| `npm run test:e2e` | 2 Playwright tests passed, including complete offline send/receive/persist flow |
| `npm audit` | 0 vulnerabilities |
| MCP stdio smoke test | Success, CRC valid, BER 0, deterministic repeat, malformed input rejected |

## External blockers: Definition of Done

Do not mark these complete until the evidence exists:

1. GitHub Pages deployment is configured in `.github/workflows/deploy-pages.yml`. In GitHub, set **Settings → Pages → Source** to **GitHub Actions**, then confirm the workflow publishes `https://vrushabhzade.github.io/TELEGRAPH-LIFELINE/`.
2. On two real phones, load once online and wait for **Ready offline**.
3. Enable airplane mode and turn Wi-Fi and Bluetooth off on both phones; reload.
4. Run the 40-send matrix in `docs/field-test.md`: 10 sends per speed at 0.5 m and 1 m. Record phone models, OS/browser versions, decode count, wrong-alert count, and tone SNR range.
5. Measure receiver main-thread CPU while listening and calibrate the Good/Fair/Poor thresholds from the recorded phone results. Any threshold change must update `src/core/quality.ts`, the design, and tests.
6. Record the shot list in `docs/demo.md` and add the video file or link.

Any wrong decoded alert is a release blocker.
