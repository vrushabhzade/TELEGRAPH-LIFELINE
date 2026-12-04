# Telegraph Lifeline Protocol, version 1

This document is normative. The machine-readable block at the end is the single source of every protocol constant. `npm run gen:protocol` turns it into `src/core/generated/protocol.ts`, and the encoder, decoder, and frame code read constants only from that generated module.

Key words: "must" and "must not" are requirements. Anything else is explanation.

## 1. Overview

A sender transmits one short alert as binary frequency-shift keying (BFSK) through the phone speaker. A receiver decodes it from the microphone. Each alert is a single frame of 112 symbols, one bit per symbol, sent three times.

| Item | Value |
|---|---|
| Modulation | BFSK, phase-continuous |
| Mark (bit 1) | 1200 Hz |
| Space (bit 0) | 2200 Hz |
| Speed profiles | Slow: 25 ms per symbol (40 bit/s), the default. Slower: 50 ms per symbol (20 bit/s). |
| Frame | 16 preamble + 16 sync + 64 header + 16 CRC = 112 symbols |
| Body (header + CRC) | 10 bytes. Must not exceed 16 bytes in any version. |
| One copy | 2.8 s Slow, 5.6 s Slower |
| One alert (3 copies, 2 gaps) | 8.9 s Slow, 17.8 s Slower |

## 2. Modulation

- Each bit is one symbol. Bit 1 is the mark tone (1200 Hz). Bit 0 is the space tone (2200 Hz).
- Phase must be continuous across symbol boundaries. The oscillator keeps running and only its frequency changes.
- Symbol `i` of a copy occupies the time interval `[i·T, (i+1)·T)`, where `T` is the symbol duration of the speed profile. At a sample rate `fs`, symbol `i` covers samples `round(i·T·fs)` up to but not including `round((i+1)·T·fs)`.
- Each copy starts with a raised-cosine fade-in over its first 5 ms and ends with a fade-out over its last 5 ms. The fades lie inside the first and last symbols, so a copy lasts exactly 112 symbols.
- Each tone frequency must be an integer multiple of `1/T` for every speed profile (40 Hz for Slow, 20 Hz for Slower). This makes the two tones orthogonal over a symbol-aligned window.
- Tones must lie within 1000–3000 Hz.

## 3. Frame

Transmission order:

| Part | Symbols | Content |
|---|---|---|
| Preamble | 16 | `1010101010101010` |
| Sync word | 16 | `0x2DD4` (`0010110111010100`) |
| Header | 64 | 8 bytes, section 4 |
| CRC | 16 | section 5 |

- Bits are sent most significant bit first within each byte.
- Multi-byte fields are big-endian.
- A receiver detects a frame by matching the last 8 preamble bits followed by the 16 sync bits (24 symbols) with at most 1 bit error.

The sync word was chosen so that, at every shift of 1 to 8 symbols in either direction, the 24-symbol detection pattern differs from the transmitted stream in at least 7 positions.

## 4. Header

| Byte | Bits | Field | Rule |
|---|---|---|---|
| 0 | 7..0 | version | Must be `0x01` for this version. |
| 1 | 7..5 | alert type | Section 4.1. |
| 1 | 4..0 | headcount | 0 = not specified, 1–30 = exact count, 31 = "31 or more". |
| 2–5 | 31..0 | location code | Section 4.2. |
| 6 | 7..0 | message ID | 0–255, chosen at random by the sender for each new alert. |
| 7 | 7..0 | hop count | 0 = original sender. Each relay adds 1. |

### 4.1 Alert type

| Code | Identifier | Label |
|---|---|---|
| 0 | reserved | Receivers must reject. |
| 1 | NEED_WATER | Need water |
| 2 | NEED_MEDICAL | Need medical help |
| 3 | TRAPPED | Trapped |
| 4 | SAFE | Safe |
| 5 | ROAD_BLOCKED | Road blocked |
| 6–7 | reserved | Receivers must reject. |

### 4.2 Location code

Bit 31 selects the variant.

**Place variant (bit 31 = 0)**

| Bits | Content |
|---|---|
| 30..24 | Reserved. Must be 0. |
| 23..16 | Place list ID |
| 15..0 | Index in the place list |

- The all-zero code (`0x00000000`) means "no location given".
- If the list ID is 0, the index must be 0.
- If the list ID is not 0, the index must be at least 1.
- A receiver that knows the list shows the place name. A receiver that does not know the list ID, or finds the index beyond the end of a known list, shows "Place #index (list ID)" and must not guess a name.

**Grid variant (bit 31 = 1)**

| Bits | Content |
|---|---|
| 30..16 | `latIndex = round((lat + 90) × 100)`, 0 to 18000 |
| 15..0 | `lonIndex = round((lon + 180) × 100) mod 36000`, 0 to 35999 |

- Decoding: `lat = latIndex / 100 − 90`, `lon = lonIndex / 100 − 180`.
- The grid step is 0.01°, about 1.1 km north–south. This is deliberately coarse.
- A `latIndex` above 18000 or a `lonIndex` above 35999 is invalid and the frame must be rejected.
- Longitude 180 wraps to −180.

### 4.3 Place list 1 (built in)

| Index | Name |
|---|---|
| 1 | Main entrance |
| 2 | Shelter A |
| 3 | Shelter B |
| 4 | Medical tent |
| 5 | Water point |
| 6 | School |
| 7 | Market |
| 8 | Bridge |
| 9 | North road |
| 10 | South road |
| 11 | East road |
| 12 | West road |

This is demonstration content. Replacing it for a real site is a protocol change (section 8).

## 5. CRC

- Algorithm: CRC-16/CCITT-FALSE (also catalogued as CRC-16/IBM-3740).
- Parameters: width 16, polynomial `0x1021`, initial value `0xFFFF`, input not reflected, output not reflected, final XOR `0x0000`.
- Check value: the CRC of the ASCII string `123456789` is `0x29B1`.
- Coverage: the 8 header bytes.
- Placement: immediately after the header, big-endian.

## 6. Receiver validation

A receiver must display a frame only if all of the following hold:

1. The CRC matches.
2. The version is 1.
3. The alert type is 1–5.
4. The location code is valid for its variant (section 4.2).

Any failure must be counted and must not display any field from the frame. Reasons are reported as `crc`, `version`, or `field`.

## 7. Retransmission, deduplication, relay

- A sender transmits each alert as 3 identical copies, separated by 10 symbols of silence (250 ms at Slow, 500 ms at Slower).
- A receiver deduplicates by the key (message ID, alert type, headcount, location code). Hop count is not part of the key, so relayed copies match the original.
- A key is remembered for 600 seconds from when it was first received.
- A relay (optional feature) retransmits a new alert with hop count + 1 and a recomputed CRC, only if the received hop count is below 3.

## 8. Versioning

Any change to the header layout, a field's meaning, the place list, the modulation, or the CRC requires a new version byte and new worked examples. A version 1 receiver must reject frames with any other version.

## 9. Worked examples

**Example 1.** Need medical help, headcount 3, place list 1 index 2 ("Shelter A"), message ID `0x5A`, hop count 0.

```
version      01
type|count   43            (2 << 5) | 3
location     00 01 00 02   place variant, list 1, index 2
message ID   5A
hop count    00
CRC          56 C6
body         01 43 00 01 00 02 5A 00 56 C6
```

**Example 2.** Safe, headcount not specified, coordinates 12.3456, −45.6789 (rounded to 12.35, −45.68), message ID `0xC3`, hop count 1.

```
latIndex     round(102.3456 × 100) = 10235 = 0x27FB
lonIndex     round(134.3211 × 100) = 13432 = 0x3478
location     A7 FB 34 78   0x80000000 | 0x27FB << 16 | 0x3478
version      01
type|count   80            (4 << 5) | 0
message ID   C3
hop count    01
CRC          E3 43
body         01 80 A7 FB 34 78 C3 01 E3 43
```

## 10. Machine-readable specification

The code generator reads only the JSON block below. Keep it consistent with the prose above. The generator validates it and fails with a named rule if a constraint is broken.

Place list arrays are 1-based: the first name is index 1.

<!-- protocol-spec:begin -->
```json
{
  "version": 1,
  "bitOrder": "msb-first",
  "byteOrder": "big-endian",
  "modulation": {
    "type": "bfsk",
    "markHz": 1200,
    "spaceHz": 2200,
    "markBit": 1,
    "rampMs": 5,
    "phaseContinuous": true
  },
  "speeds": {
    "slow": { "symbolMs": 25, "label": "Slow" },
    "slower": { "symbolMs": 50, "label": "Slower" }
  },
  "defaultSpeed": "slow",
  "preamble": "1010101010101010",
  "sync": {
    "word": "0x2DD4",
    "bits": 16,
    "preambleTailBits": 8,
    "maxBitErrors": 1
  },
  "header": [
    { "name": "version", "bits": 8, "const": 1 },
    { "name": "alertType", "bits": 3, "enum": "AlertType" },
    { "name": "headcount", "bits": 5, "min": 0, "max": 31 },
    { "name": "location", "bits": 32, "codec": "location-v1" },
    { "name": "messageId", "bits": 8, "min": 0, "max": 255 },
    { "name": "hopCount", "bits": 8, "min": 0, "max": 255 }
  ],
  "crc": {
    "name": "CRC-16/CCITT-FALSE",
    "width": 16,
    "poly": "0x1021",
    "init": "0xFFFF",
    "refIn": false,
    "refOut": false,
    "xorOut": "0x0000",
    "check": "0x29B1"
  },
  "maxBodyBytes": 16,
  "enums": {
    "AlertType": [
      { "code": 1, "id": "NEED_WATER", "label": "Need water" },
      { "code": 2, "id": "NEED_MEDICAL", "label": "Need medical help" },
      { "code": 3, "id": "TRAPPED", "label": "Trapped" },
      { "code": 4, "id": "SAFE", "label": "Safe" },
      { "code": 5, "id": "ROAD_BLOCKED", "label": "Road blocked" }
    ]
  },
  "location": {
    "codec": "location-v1",
    "kindBit": 31,
    "place": { "reservedBits": 7, "listIdBits": 8, "indexBits": 16 },
    "grid": {
      "stepDeg": 0.01,
      "latBits": 15,
      "lonBits": 16,
      "latOffsetDeg": 90,
      "lonOffsetDeg": 180,
      "latMaxIndex": 18000,
      "lonModulo": 36000
    },
    "placeLists": {
      "1": [
        "Main entrance",
        "Shelter A",
        "Shelter B",
        "Medical tent",
        "Water point",
        "School",
        "Market",
        "Bridge",
        "North road",
        "South road",
        "East road",
        "West road"
      ]
    }
  },
  "retransmit": { "copies": 3, "gapSymbols": 10 },
  "dedup": { "windowSec": 600 },
  "relay": { "maxHops": 3 },
  "examples": [
    {
      "name": "Need medical help, 3 people, Shelter A",
      "fields": { "version": 1, "alertType": 2, "headcount": 3, "location": "0x00010002", "messageId": 90, "hopCount": 0 },
      "bodyHex": "0143000100025A0056C6"
    },
    {
      "name": "Safe, grid 12.35 -45.68, relayed once",
      "fields": { "version": 1, "alertType": 4, "headcount": 0, "location": "0xA7FB3478", "messageId": 195, "hopCount": 1 },
      "bodyHex": "0180A7FB3478C301E343"
    }
  ]
}
```
<!-- protocol-spec:end -->
