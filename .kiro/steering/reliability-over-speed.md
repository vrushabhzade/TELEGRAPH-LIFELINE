---
inclusion: always
---

# Reliability over speed

A late alert is better than a wrong one.

- Never display data from a frame that failed the CRC or field validation. Rejections only increment counters.
- The default speed profile is Slow (40 bit/s). Do not add a faster profile to the UI unless it passes the full round-trip suite (`npm run test:roundtrip`) at every SNR listed in the requirements.
- Keep the three-copy retransmission and receiver deduplication.
- Do not weaken a test threshold, reduce seeds, or skip a case to make a change pass. Fix the code or report the failure.
- Seed all randomness in tests and simulations so results are reproducible.
- Do not claim the app works in loud environments, in UI text or in documentation. State the real limits: a quiet room, a few meters.
- Prefer simple, verifiable signal processing over clever, fragile tuning. When changing the decoder, run the round-trip, drift, and corrupted-CRC tests.
