---
inclusion: always
---

# Tiny payload

Every bit costs airtime: 25 ms at Slow, 50 ms at Slower.

- The body (header plus CRC) is at most 16 bytes. Protocol v1 uses 10 bytes.
- No free text over the air. Every field is an enumeration or a bounded integer.
- `protocol.md` is the single source of truth for the frame format. To change the protocol, edit its machine-readable block, run `npm run gen:protocol`, and commit the regenerated `src/core/generated/protocol.ts`.
- Never hand-edit `src/core/generated/protocol.ts`. `npm run gen:check` fails if it is stale.
- Modem and frame code must import protocol constants (tones, sync word, preamble, CRC parameters, field widths) from the generated module, never write them as literals.
- Any change to the header layout, a field's meaning, the place list, or the modulation requires a new version byte and updated worked examples.
- Justify every added bit in terms of the airtime it costs and what the receiver gains.
