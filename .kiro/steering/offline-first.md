---
inclusion: always
---

# Offline first

Telegraph Lifeline is used where there is no network. After the first load, it must work with the phone in airplane mode.

- No MVP feature may need the network after first load. Compose, send, listen, decode, and the alert log must all work offline.
- Every asset the app needs (JS, CSS, HTML, the AudioWorklet module, icons, manifest) must be in the service worker precache. When you add an asset, confirm it appears in the build's precache manifest.
- Do not add CDNs, web fonts, analytics, remote images, or any request to another origin. Use system fonts and bundled icons.
- There is no backend server. Static hosting of the built files is the only deployment.
- Online-only features (such as the optional AI step) must be opt-in, hidden while offline, and must never block an MVP flow.
- Feature-detect optional browser APIs (Screen Wake Lock, Audio Session, torch) and degrade quietly when they are missing.
- Persist user data on the device only (localStorage), and keep working in memory if storage fails.
- Microphone access needs a secure context (HTTPS or localhost), and audio must start from a user gesture. Never try to start audio on page load.
