import type { ReactNode, SVGProps } from 'react';

export type IconName =
  | 'search'
  | 'close'
  | 'filter'
  | 'layers'
  | 'list'
  | 'marker'
  | 'external'
  | 'clock'
  | 'calendar'
  | 'chevron-down'
  | 'sun'
  | 'moon'
  | 'plus'
  | 'minus'
  | 'target'
  | 'reset'
  | 'check'
  | 'alert'
  | 'map'
  | 'analytics'
  | 'database'
  | 'refresh'
  | 'info'
  | 'arrow-right'
  | 'quake'
  | 'flood'
  | 'tsunami'
  | 'landslide'
  | 'volcano'
  | 'wildfire'
  | 'drought'
  | 'cyclone'
  | 'other'
  | 'heat';

const paths: Record<IconName, ReactNode> = {
  search: (
    <>
      <circle cx="10.5" cy="10.5" r="5.5" />
      <path d="m15 15 5 5" />
    </>
  ),
  close: <path d="M6 6l12 12M18 6 6 18" />,
  filter: (
    <>
      <path d="M3 6h18M6 12h12M10 18h4" />
      <circle cx="7" cy="6" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="14" cy="12" r="1.8" fill="currentColor" stroke="none" />
      <circle cx="11" cy="18" r="1.8" fill="currentColor" stroke="none" />
    </>
  ),
  layers: (
    <>
      <path d="m12 3 9 5-9 5-9-5 9-5Z" />
      <path d="m3 13 9 5 9-5" />
    </>
  ),
  list: <path d="M8 6h13M8 12h13M8 18h13M3 6h.01M3 12h.01M3 18h.01" />,
  marker: (
    <>
      <path d="M12 21s7-5.5 7-12a7 7 0 1 0-14 0c0 6.5 7 12 7 12Z" />
      <circle cx="12" cy="9" r="2.5" />
    </>
  ),
  external: <path d="M14 4h6v6M20 4l-9 9M18 13v6H5V6h6" />,
  clock: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 7.5V12l3 2" />
    </>
  ),
  calendar: (
    <>
      <rect x="4" y="5.5" width="16" height="15" rx="1.5" />
      <path d="M8 3v5M16 3v5M4 10h16" />
    </>
  ),
  'chevron-down': <path d="m6 9 6 6 6-6" />,
  sun: (
    <>
      <circle cx="12" cy="12" r="4" />
      <path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" />
    </>
  ),
  moon: <path d="M20 15.2A8.5 8.5 0 0 1 8.8 4 8.5 8.5 0 1 0 20 15.2Z" />,
  plus: <path d="M12 5v14M5 12h14" />,
  minus: <path d="M5 12h14" />,
  target: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="12" r="3" />
      <path d="M12 2v4M12 18v4M2 12h4M18 12h4" />
    </>
  ),
  reset: (
    <>
      <path d="M4 10a8 8 0 1 1 2.3 6.7" />
      <path d="M4 4v6h6" />
    </>
  ),
  check: <path d="m5 12 4 4L19 6" />,
  alert: (
    <>
      <path d="M12 3 2.8 20h18.4L12 3Z" />
      <path d="M12 9v5M12 17h.01" />
    </>
  ),
  map: (
    <>
      <path d="m3 6 6-3 6 3 6-3v15l-6 3-6-3-6 3V6Z" />
      <path d="M9 3v15M15 6v15" />
    </>
  ),
  analytics: (
    <>
      <path d="M4 20V4M4 20h16" />
      <path d="M8 16v-5M12 16V7M16 16v-3M20 16v-8" />
    </>
  ),
  database: (
    <>
      <ellipse cx="12" cy="5.5" rx="8" ry="3" />
      <path d="M4 5.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
      <path d="M4 11.5v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6" />
    </>
  ),
  refresh: (
    <>
      <path d="M20 8a8.5 8.5 0 0 0-15.5 2M4 16a8.5 8.5 0 0 0 15.5-2" />
      <path d="M20 3v5h-5M4 21v-5h5" />
    </>
  ),
  info: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 11v5M12 8h.01" />
    </>
  ),
  'arrow-right': <path d="M4 12h15M13 6l6 6-6 6" />,
  quake: (
    <>
      <path d="M3 12h3l2-6 3 12 2.5-8 2 4H21" />
      <path d="M4 19h16M4 5h16" opacity=".35" />
    </>
  ),
  flood: (
    <>
      <path d="M3 9c2.2-2 4.4-2 6.5 0s4.3 2 6.5 0 3.5-1.4 5-.7" />
      <path d="M3 14c2.2-2 4.4-2 6.5 0s4.3 2 6.5 0 3.5-1.4 5-.7" />
      <path d="M3 19c2.2-2 4.4-2 6.5 0s4.3 2 6.5 0 3.5-1.4 5-.7" />
    </>
  ),
  tsunami: (
    <>
      <path d="M3 17c4-1 5-4 5-8 0-2 1-3.5 3-3.5 2.2 0 3 1.6 3 3.5 0 3-1.5 5-4 6" />
      <path d="M3 20h18" />
      <path d="M14 15c2.5-.6 4-2 5-4" />
    </>
  ),
  landslide: (
    <>
      <path d="M3 19 12 4l3 5-4 3 4 2-3 5H3Z" />
      <path d="M16 8h3M18 4h2M17 14h4" opacity=".6" />
    </>
  ),
  volcano: (
    <>
      <path d="M9 20 13 8h-2l4 12H9ZM13 8h-2" />
      <path d="M7 20h10M10 5c0-1.5 1-2.5 2.5-2.5S15 3.5 15 5" opacity=".7" />
      <path d="M4 20h2M18 20h2" />
    </>
  ),
  wildfire: (
    <>
      <path d="M12 21c4 0 6-2.6 6-6 0-3-2-5-3.5-7.5-1.5 2-2 3-2.5 5C11 10 9 8 9 4.5 7 7 5 10 5 14c0 4 3 7 7 7Z" />
      <path d="M12 18c1.5 0 2.5-1 2.5-2.5S13 12 12 10c-1 2-2.5 3.5-2.5 5.5S10.5 18 12 18Z" />
    </>
  ),
  drought: (
    <>
      <path d="M3 20h18" />
      <path d="M5 17c3-2 5-5 7-9 2 4 4 7 7 9" />
      <path d="M8 17v3M12 17v3M16 17v3" opacity=".5" />
    </>
  ),
  cyclone: (
    <>
      <path d="M12 12a4 4 0 1 0-4-4c0 4 3 7 7 7 4 0 6-2.5 6-6" />
      <path d="M12 12a4 4 0 1 1 4-4c0 4-3 7-7 7-4 0-6-2.5-6-6" opacity=".55" />
    </>
  ),
  other: (
    <>
      <circle cx="12" cy="12" r="8.5" />
      <path d="M12 8v.01M12 11v5" />
    </>
  ),
  heat: (
    <>
      <circle cx="8" cy="14" r="3" opacity=".9" />
      <circle cx="15" cy="10" r="4" opacity=".5" />
      <circle cx="19" cy="15" r="2.5" opacity=".3" />
    </>
  ),
};

export interface IconProps extends Omit<SVGProps<SVGSVGElement>, 'name'> {
  name: IconName;
  size?: number;
}

export function Icon({ name, size = 18, className, ...props }: IconProps) {
  return (
    <svg
      aria-hidden="true"
      className={className}
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth={1.6}
      viewBox="0 0 24 24"
      width={size}
      {...props}
    >
      {paths[name]}
    </svg>
  );
}
