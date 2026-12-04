# Demo videos

## Simulated browser demo

- [Watch or download the 2:20 MP4](demo/telegraph-lifeline-simulated-demo.mp4)
- [Captions and narration transcript](demo/telegraph-lifeline-simulated-demo.srt)

This video uses two Chromium pages sized like phones. The receiver's fake microphone is fed a recording made by the production BFSK encoder. It demonstrates offline reload, composing an alert, the three-copy transmission, CRC validation, receiver deduplication, GPS rounding, and the documented limits. It is clearly labelled **Simulated demo** in the frame and narration.

Rebuild it with:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/demo-video/make.ps1
```

## Required real-phone backup video

**Status: not yet recorded.** The simulated demo above does not satisfy the Definition of Done. The required backup must show two physical phones in airplane mode passing an alert across a table.

### Shot list

1. Both phones side by side, status bars visible showing the airplane-mode icon, with Wi-Fi and Bluetooth off.
2. Receiver: Listen → Start listening. Signal reads "No signal".
3. Sender: Need medical help, Place → Shelter A, headcount 3, Standard (recommended) → Send alert.
4. Show "Sending copy 1 of 3" and the receiver's signal meter changing to Good and "Receiving".
5. Receiver shows "Need medical help · 3 people · Shelter A" with the **CRC OK** badge, then copies heard rising to 3.
6. Optional: About screen showing the real limits: a few meters in a quiet room.

## Fallback with one phone

Generate a WAV and play it from a laptop to the phone:

```sh
npx tsx scripts/make-wav.ts demo.wav 20 slow
```