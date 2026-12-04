# Demo video generator

`make.ps1` creates a **2:20 simulated demo** of Telegraph Lifeline. It records two Chromium phone-sized pages, feeds a production-encoder WAV into the receiver's fake microphone, synthesizes an offline voice-over, burns captions into the video, and mixes in the real BFSK tones.

This is a repeatable product demo, not the Definition of Done proof. The required proof still needs two physical phones in airplane mode.

## Requirements

- Windows PowerShell with `System.Speech`
- Node dependencies installed (`npm ci`)
- Playwright Chromium installed (`npx playwright install chromium`)
- `ffmpeg` and `ffprobe` on `PATH`
- An installed Windows English speech voice (default: Microsoft David Desktop)

## Build

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/demo-video/make.ps1
```

Use another installed voice or speaking rate:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File scripts/demo-video/make.ps1 -Voice "Microsoft Zira Desktop" -Rate 0
```

The output is `test-results/demo/telegraph-lifeline-demo.mp4`. The fixed narration and timings are in `narration.json`; the recording flow is in `record.ts`.