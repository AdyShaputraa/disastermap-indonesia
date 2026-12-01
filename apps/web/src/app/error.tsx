'use client';

import { Icon } from '@/components/ui/icons';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="page-message" id="main-content">
      <p className="rail-kicker">Runtime error</p>
      <h1>This view could not render</h1>
      <p className="page-message__copy">
        {error.message || 'An unexpected rendering error occurred.'}
      </p>
      <button className="solid-button" onClick={() => reset()} type="button">
        <Icon name="refresh" size={15} /> Retry render
      </button>
    </main>
  );
}
