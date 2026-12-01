import type { Metadata, Viewport } from 'next';
import { Barlow, Barlow_Condensed, IBM_Plex_Mono } from 'next/font/google';
import Script from 'next/script';
import type { ReactNode } from 'react';
import 'maplibre-gl/dist/maplibre-gl.css';
import { AppHeader } from '@/components/app-shell/app-header';
import { Providers } from '@/components/providers';
import './globals.css';

const barlow = Barlow({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-barlow',
  display: 'swap',
});

const barlowCondensed = Barlow_Condensed({
  subsets: ['latin'],
  weight: ['500', '600', '700'],
  variable: '--font-barlow-condensed',
  display: 'swap',
});

const plexMono = IBM_Plex_Mono({
  subsets: ['latin'],
  weight: ['400', '500', '600'],
  variable: '--font-plex-mono',
  display: 'swap',
});

export const metadata: Metadata = {
  title: 'DisasterMap Indonesia',
  description:
    'National disaster map and analytics for Indonesia, built from BMKG, USGS, GDACS, and BNPB records.',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: [
    { media: '(prefers-color-scheme: dark)', color: '#0B1210' },
    { media: '(prefers-color-scheme: light)', color: '#F2EEE3' },
  ],
};

const themeBoot = `(function () {
  try {
    var stored = window.localStorage.getItem('disastermap-theme');
    var theme = stored === 'light' || stored === 'dark' ? stored : 'dark';
    document.documentElement.dataset.theme = theme;
    document.documentElement.style.colorScheme = theme;
  } catch (error) {
    document.documentElement.dataset.theme = 'dark';
  }
})();`;

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html
      lang="en"
      data-theme="dark"
      className={`${barlow.variable} ${barlowCondensed.variable} ${plexMono.variable}`}
      suppressHydrationWarning
    >
      <head>
        <Script id="disastermap-theme-boot" strategy="beforeInteractive">
          {themeBoot}
        </Script>
      </head>
      <body>
        <Providers>
          <a className="skip-link" href="#main-content">
            Skip to content
          </a>
          <div className="app-shell">
            <AppHeader />
            {children}
          </div>
        </Providers>
      </body>
    </html>
  );
}
