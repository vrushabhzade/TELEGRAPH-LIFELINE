/**
 * Frame body = header + CRC. pack() builds it, parse() validates it.
 * parse() is the only gate between decoded audio and the UI: a frame that fails
 * any check yields no fields at all.
 */
import { crc, crcBytes } from './crc.ts';
import {
  BODY_BYTES,
  CRC_BYTES,
  HEADER_BYTES,
  PROTOCOL_VERSION,
  isAlertType,
  packHeader,
  unpackHeader,
  type AlertType,
  type HeaderFields,
} from './generated/protocol.ts';
import { decodeLocation, encodeLocation, type Location } from './location.ts';

export interface Alert {
  alertType: AlertType;
  /** 0 = not specified, 31 = "31 or more". */
  headcount: number;
  location: Location;
  messageId: number;
  hopCount: number;
}

export type RejectReason = 'crc' | 'version' | 'field';

export type ParseResult =
  | { ok: true; alert: Alert; header: HeaderFields; body: Uint8Array }
  | { ok: false; reason: RejectReason };

/** Build a body from header fields as given (no semantic checks). Used by tests and the simulator. */
export function packHeaderBody(header: HeaderFields): Uint8Array {
  const h = packHeader(header);
  const body = new Uint8Array(BODY_BYTES);
  body.set(h, 0);
  body.set(crcBytes(h), HEADER_BYTES);
  return body;
}

export function alertToHeader(alert: Alert): HeaderFields {
  if (!isAlertType(alert.alertType)) throw new RangeError(`unknown alert type ${alert.alertType}`);
  return {
    version: PROTOCOL_VERSION,
    alertType: alert.alertType,
    headcount: alert.headcount,
    location: encodeLocation(alert.location),
    messageId: alert.messageId,
    hopCount: alert.hopCount,
  };
}

/** Build the on-air body for an alert. Throws RangeError if a field is out of range. */
export function pack(alert: Alert): Uint8Array {
  return packHeaderBody(alertToHeader(alert));
}

/** Validate a received body. Only `ok: true` results may be shown to the user. */
export function parse(body: ArrayLike<number>): ParseResult {
  if (body.length !== BODY_BYTES) return { ok: false, reason: 'crc' };
  const header = Uint8Array.from({ length: HEADER_BYTES }, (_, i) => body[i] as number);
  let received = 0;
  for (let i = 0; i < CRC_BYTES; i++) received = received * 256 + (body[HEADER_BYTES + i] as number);
  if (crc(header) !== received) return { ok: false, reason: 'crc' };

  const fields = unpackHeader(header);
  if (fields.version !== PROTOCOL_VERSION) return { ok: false, reason: 'version' };
  if (!isAlertType(fields.alertType)) return { ok: false, reason: 'field' };
  const location = decodeLocation(fields.location);
  if (location === null) return { ok: false, reason: 'field' };

  return {
    ok: true,
    header: fields,
    body: Uint8Array.from(body),
    alert: {
      alertType: fields.alertType,
      headcount: fields.headcount,
      location,
      messageId: fields.messageId,
      hopCount: fields.hopCount,
    },
  };
}
