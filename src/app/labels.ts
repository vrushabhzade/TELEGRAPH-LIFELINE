// icons.ts has no DOM access at load (it only calls createElement inside icon()),
// so this module stays importable from Node tests. Labels come from protocol.md.
import { estimateSeconds } from '../core/compose.ts';
import { ALERT_TYPE_LIST, AlertType, SPEEDS, type AlertTypeInfo, type SpeedId } from '../core/generated/protocol.ts';
import { Construction, Droplet, HeartPulse, ShieldCheck, Siren, type IconNode } from './icons.ts';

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

// ---- Severity ----

export type Severity = 'critical' | 'caution' | 'safe';

const SEVERITY: Readonly<Record<AlertType, Severity>> = {
  [AlertType.TRAPPED]: 'critical',
  [AlertType.NEED_MEDICAL]: 'critical',
  [AlertType.NEED_WATER]: 'caution',
  [AlertType.ROAD_BLOCKED]: 'caution',
  [AlertType.SAFE]: 'safe',
};

const SEVERITY_RANK: Readonly<Record<Severity, number>> = { critical: 0, caution: 1, safe: 2 };

/** Total over the five alert codes. */
export function severityOf(code: AlertType): Severity {
  return SEVERITY[code];
}

const ICON_NODES: Readonly<Record<AlertType, IconNode>> = {
  [AlertType.NEED_WATER]: Droplet,
  [AlertType.NEED_MEDICAL]: HeartPulse,
  [AlertType.TRAPPED]: Siren,
  [AlertType.SAFE]: ShieldCheck,
  [AlertType.ROAD_BLOCKED]: Construction,
};

/** Lucide icon node for an alert type. */
export function alertIconNode(code: AlertType): IconNode {
  return ICON_NODES[code];
}

/** Alert types ordered Critical, then Caution, then Safe, protocol order within a tier. */
export const ALERT_TYPES_BY_SEVERITY: readonly AlertTypeInfo[] = ALERT_TYPE_LIST.map((info, index) => ({ info, index }))
  .sort((a, b) => SEVERITY_RANK[severityOf(a.info.code)] - SEVERITY_RANK[severityOf(b.info.code)] || a.index - b.index)
  .map((x) => x.info);

// ---- Speed names ----
// Display names only. SPEEDS[id].label ("Slow"/"Slower") stays the protocol label and is not shown.

const SPEED_DISPLAY: Readonly<Record<SpeedId, { display: string; short: string }>> = {
  slow: { display: 'Standard (recommended)', short: 'Standard' },
  slower: { display: 'Extra reliable (slower)', short: 'Extra reliable' },
};

export function speedDisplayName(id: SpeedId): string {
  return SPEED_DISPLAY[id].display;
}

export function speedShortName(id: SpeedId): string {
  return SPEED_DISPLAY[id].short;
}

/** Estimated transmit time for all copies, e.g. "~9 s". */
export function speedEstimate(id: SpeedId): string {
  return `~${Math.round(estimateSeconds(id))} s`;
}

/** Bit rate and estimate, e.g. "40 bit/s · ~9 s". One bit per symbol. */
export function speedSecondary(id: SpeedId): string {
  return `${1000 / SPEEDS[id].symbolMs} bit/s · ${speedEstimate(id)}`;
}
