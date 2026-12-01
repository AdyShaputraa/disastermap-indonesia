import type { DisasterHazard, DisasterSeverity } from '@disastermap/shared';
import type { ReactNode } from 'react';
import { familyForHazard, HAZARD_META, SEVERITY_META } from '@/lib/meta';
import { Icon, type IconName } from './icons';

const HAZARD_ICONS: Record<DisasterHazard, IconName> = {
  earthquake: 'quake',
  tsunami: 'tsunami',
  volcanic_eruption: 'volcano',
  flood: 'flood',
  cyclone: 'cyclone',
  landslide: 'landslide',
  wildfire: 'wildfire',
  drought: 'drought',
  other: 'other',
};

export function SectionLabel({
  index,
  title,
  trailing,
}: {
  index: string;
  title: string;
  trailing?: ReactNode;
}) {
  return (
    <div className="section-label">
      <span className="section-label__index">{index}</span>
      <span className="section-label__title">{title}</span>
      {trailing ? <span className="section-label__trailing">{trailing}</span> : null}
    </div>
  );
}

export function HazardGlyph({
  hazard,
  size = 16,
  className,
}: {
  hazard: DisasterHazard;
  size?: number;
  className?: string;
}) {
  const family = familyForHazard(hazard);

  return (
    <span
      className={`hazard-glyph ${className ?? ''}`}
      data-family={family}
      title={HAZARD_META[hazard]?.label ?? hazard}
    >
      <Icon name={HAZARD_ICONS[hazard] ?? 'other'} size={size} />
    </span>
  );
}

export function SeverityMeter({
  severity,
  showLabel = true,
}: {
  severity: DisasterSeverity;
  showLabel?: boolean;
}) {
  const rank = SEVERITY_META[severity]?.rank ?? 1;

  return (
    <span className="severity" title={SEVERITY_META[severity]?.description}>
      <span aria-hidden="true" className="severity__bars">
        {[1, 2, 3, 4].map((bar) => (
          <span className="severity__bar" data-on={bar <= rank || undefined} key={bar} />
        ))}
      </span>
      {showLabel ? (
        <span className="severity__label">{SEVERITY_META[severity]?.label ?? severity}</span>
      ) : (
        <span className="sr-only">{SEVERITY_META[severity]?.label ?? severity}</span>
      )}
    </span>
  );
}

export function EmptyState({
  icon = 'info',
  title,
  description,
  action,
}: {
  icon?: IconName;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="empty-state">
      <span className="empty-state__icon">
        <Icon name={icon} size={22} />
      </span>
      <h3>{title}</h3>
      <p>{description}</p>
      {action}
    </div>
  );
}

export function ErrorState({
  title = 'Could not load this view',
  message,
  onRetry,
}: {
  title?: string;
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div className="error-state" role="alert">
      <span className="error-state__icon">
        <Icon name="alert" size={20} />
      </span>
      <div>
        <h3>{title}</h3>
        <p>{message}</p>
        {onRetry ? (
          <button className="text-button" onClick={onRetry} type="button">
            <Icon name="refresh" size={14} /> Retry request
          </button>
        ) : null}
      </div>
    </div>
  );
}

export function Skeleton({ lines = 3, className }: { lines?: number; className?: string }) {
  return (
    <div aria-hidden="true" className={`skeleton ${className ?? ''}`}>
      {Array.from({ length: lines }, (_, index) => (
        // biome-ignore lint/suspicious/noArrayIndexKey: skeleton lines are static decoration with no identity
        <span className="skeleton__line" key={index} />
      ))}
    </div>
  );
}

export function InlineSpinner({ label }: { label: string }) {
  return (
    <span aria-live="polite" className="inline-spinner">
      <span aria-hidden="true" className="inline-spinner__disc" />
      {label}
    </span>
  );
}

export function CountPill({ value, label }: { value: string | number; label: string }) {
  return (
    <span className="count-pill">
      <span className="count-pill__value">{value}</span>
      <span className="count-pill__label">{label}</span>
    </span>
  );
}
