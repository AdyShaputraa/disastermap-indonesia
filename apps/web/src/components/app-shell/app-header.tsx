'use client';

import { useQuery } from '@tanstack/react-query';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Icon } from '@/components/ui/icons';
import { fetchJson } from '@/lib/api';
import { useUIStore } from '@/stores/ui-store';

interface MetaResponse {
  service: string;
  version: string;
  environment: string;
  timestamp: string;
}

const NAV = [
  { href: '/', label: 'National map' },
  { href: '/analytics', label: 'Analytics' },
  { href: '/analytics#data-sources', label: 'Sources' },
];

export function AppHeader() {
  const pathname = usePathname();
  const meta = useQuery({
    queryKey: ['api-meta'],
    queryFn: ({ signal }) => fetchJson<MetaResponse>('/v1/meta', undefined, signal),
    staleTime: 30_000,
    refetchInterval: 30_000,
    retry: 0,
  });

  return (
    <header className="app-header">
      <div className="app-header__inner">
        <Link className="wordmark" href="/" aria-label="DisasterMap Indonesia home">
          <span className="wordmark__name">DisasterMap</span>
          <span className="wordmark__place">Indonesia</span>
        </Link>

        <nav className="main-nav" aria-label="Primary">
          {NAV.map((item) => {
            const base = item.href.split('#')[0];
            const active = pathname === base && !item.href.includes('#');

            return (
              <Link
                aria-current={active ? 'page' : undefined}
                className="main-nav__link"
                data-active={active || undefined}
                href={item.href}
                key={item.href}
              >
                {item.label}
              </Link>
            );
          })}
        </nav>

        <div className="header-tools">
          <span
            aria-live="polite"
            className="api-status"
            data-state={meta.isError ? 'offline' : meta.isPending ? 'pending' : 'online'}
            title={
              meta.isError
                ? 'The API status endpoint did not respond.'
                : `API ${meta.data?.version ?? ''} is reachable.`
            }
          >
            <span className="api-status__dot" aria-hidden="true" />
            <span className="api-status__label">
              {meta.isError ? 'API unreachable' : meta.isPending ? 'Checking API' : 'API online'}
            </span>
          </span>
          <ThemeToggle />
        </div>
      </div>
    </header>
  );
}

export function ThemeToggle() {
  const [ready, setReady] = useState(false);
  const theme = useUIStore((state) => state.theme);
  const setTheme = useUIStore((state) => state.setTheme);

  useEffect(() => {
    const current = document.documentElement.dataset.theme;
    setTheme(current === 'light' ? 'light' : 'dark');
    setReady(true);
  }, [setTheme]);

  function toggle() {
    const next = theme === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    document.documentElement.style.colorScheme = next;
    window.localStorage.setItem('disastermap-theme', next);
    setTheme(next);
  }

  const target = theme === 'dark' ? 'light' : 'dark';

  return (
    <button
      aria-label={`Switch to ${target} theme`}
      className="icon-button theme-toggle"
      data-ready={ready || undefined}
      onClick={toggle}
      title={`Switch to ${target} theme`}
      type="button"
    >
      <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={18} />
    </button>
  );
}
