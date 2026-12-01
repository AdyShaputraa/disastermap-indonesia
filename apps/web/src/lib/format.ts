const JAKARTA = 'Asia/Jakarta';

const dateTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: JAKARTA,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const dateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: JAKARTA,
  day: '2-digit',
  month: 'short',
  year: 'numeric',
});

const shortDateFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: JAKARTA,
  day: '2-digit',
  month: 'short',
});

const timeFormatter = new Intl.DateTimeFormat('en-GB', {
  timeZone: JAKARTA,
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

const numberFormatter = new Intl.NumberFormat('en-GB');

const compactFormatter = new Intl.NumberFormat('en-GB', {
  notation: 'compact',
  maximumFractionDigits: 1,
});

export function formatNumber(value: number): string {
  return numberFormatter.format(value);
}

export function formatCompact(value: number): string {
  return compactFormatter.format(value);
}

export function formatDateTime(value: string | Date): string {
  return `${dateTimeFormatter.format(new Date(value)).replace(',', '')} WIB`;
}

export function formatDate(value: string | Date): string {
  return dateFormatter.format(new Date(value));
}

export function formatShortDate(value: string | Date): string {
  return shortDateFormatter.format(new Date(value));
}

export function formatMonth(value: string | Date): string {
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: JAKARTA,
    month: 'short',
    year: 'numeric',
  }).format(new Date(value));
}

export function formatTime(value: string | Date): string {
  return `${timeFormatter.format(new Date(value))} WIB`;
}

export function formatRelative(value: string | Date): string {
  const date = new Date(value);
  const seconds = Math.round((date.getTime() - Date.now()) / 1000);
  const absolute = Math.abs(seconds);
  const formatter = new Intl.RelativeTimeFormat('en', { numeric: 'auto' });

  if (absolute < 60) {
    return formatter.format(seconds, 'second');
  }
  if (absolute < 3_600) {
    return formatter.format(Math.round(seconds / 60), 'minute');
  }
  if (absolute < 86_400) {
    return formatter.format(Math.round(seconds / 3_600), 'hour');
  }
  if (absolute < 2_592_000) {
    return formatter.format(Math.round(seconds / 86_400), 'day');
  }

  return formatDate(date);
}

export function formatCoordinate(lng: number, lat: number): string {
  const latitude = `${Math.abs(lat).toFixed(3)}° ${lat >= 0 ? 'N' : 'S'}`;
  const longitude = `${Math.abs(lng).toFixed(3)}° ${lng >= 0 ? 'E' : 'W'}`;

  return `${latitude}, ${longitude}`;
}

export function formatKm(value: number): string {
  if (value < 10) {
    return `${value.toFixed(1)} km`;
  }

  return `${Math.round(value)} km`;
}

export function formatPercent(value: number, total: number): string {
  if (total <= 0) {
    return '0%';
  }

  return `${Math.round((value / total) * 100)}%`;
}

export function formatRange(from: string | null, to: string | null): string {
  if (!from && !to) {
    return 'All stored records';
  }
  if (from && to) {
    return `${formatDate(from)} to ${formatDate(to)}`;
  }
  if (from) {
    return `Since ${formatDate(from)}`;
  }
  if (to) {
    return `Until ${formatDate(to as string)}`;
  }

  return 'All stored records';
}

export function toDateInputValue(iso: string | null): string {
  if (!iso) {
    return '';
  }

  const date = new Date(iso);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');

  return `${year}-${month}-${day}`;
}
