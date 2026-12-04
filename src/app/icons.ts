// Single icon wrapper for the app views. Icons are named imports from the
// `lucide` package, so Vite bundles only the referenced icon nodes into the
// app JS chunk, which the service worker already precaches. No runtime fetch
// and no separate icon asset (offline-first, Req 10.1, 14.1, 14.2).

import { createElement, type IconNode } from 'lucide';

export type { IconNode };

export interface IconOptions {
  /** Accessible label. When omitted the icon is decorative (aria-hidden). */
  label?: string;
  /** Pixel size for width and height. Default 24. */
  size?: number;
  class?: string;
}

/** Build an inline SVG icon. Decorative by default (aria-hidden="true"). */
export function icon(node: IconNode, opts: IconOptions = {}): SVGElement {
  const size = String(opts.size ?? 24);
  const el = createElement(node, {
    width: size,
    height: size,
    'stroke-width': '2',
    focusable: 'false',
  });
  if (opts.class) el.setAttribute('class', opts.class);
  if (opts.label) {
    el.setAttribute('role', 'img');
    el.setAttribute('aria-label', opts.label);
  } else {
    el.setAttribute('aria-hidden', 'true');
  }
  return el;
}

// Icon nodes used by the views. Views import icons from this module only.
export {
  Ban,
  Check,
  CircleCheck,
  CircleX,
  Construction,
  Crosshair,
  Droplet,
  Ear,
  HeartPulse,
  Info,
  LocateFixed,
  MapPin,
  MapPinOff,
  Mic,
  MicOff,
  Minus,
  Plus,
  RotateCcw,
  Search,
  Send,
  Shield,
  ShieldCheck,
  Siren,
  Timer,
  Trash,
  Users,
  WifiOff,
  X,
  Zap,
} from 'lucide';
