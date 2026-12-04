import { ALERT_TYPE_LIST, AlertType } from '../core/generated/protocol.ts';

/** Icons are system emoji (no fonts or images to download). Labels come from protocol.md. */
const ICONS: Record<number, string> = {
  [AlertType.NEED_WATER]: '💧',
  [AlertType.NEED_MEDICAL]: '🩺',
  [AlertType.TRAPPED]: '🆘',
  [AlertType.SAFE]: '✅',
  [AlertType.ROAD_BLOCKED]: '🚧',
};

export function alertIcon(code: number): string {
  return ICONS[code] ?? '❔';
}

export function alertLabel(code: number): string {
  return ALERT_TYPE_LIST.find((a) => a.code === code)?.label ?? `Type ${code}`;
}

export function formatTime(ms: number): string {
  return new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });
}

export function hopText(hop: number): string {
  if (hop === 0) return 'direct';
  return hop === 1 ? 'relayed once' : `relayed ${hop} times`;
}
