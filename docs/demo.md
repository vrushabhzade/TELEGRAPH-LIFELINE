# Backup demo video

**Status: not yet recorded.**

Link or file: ______

## Shot list

1. Both phones side by side, status bars visible showing the airplane-mode icon (and Wi-Fi/Bluetooth off).
2. Receiver: Listen → Start listening. Signal reads "No signal".
3. Sender: tap Need medical help, Place → Shelter A, headcount 3, Standard (recommended) → Send alert.
4. Show "Sending copy 1 of 3" and the receiver's signal meter changing to Good and "Receiving".
5. Receiver shows "Need medical help · 3 people · Shelter A" with the **CRC OK** badge, then copies heard rising to 3.
6. Optional: About screen showing the real limits (a few meters, quiet room).

## Fallback without a second phone

Generate a WAV of a transmission and play it from a laptop to one phone:

```sh
npx tsx scripts/make-wav.ts demo.wav 20 slow
```
