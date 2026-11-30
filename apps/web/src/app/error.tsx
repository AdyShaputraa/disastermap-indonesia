'use client';

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <main className="shell">
      <header className="masthead">
        <p className="eyebrow">DisasterMap Indonesia / platform scaffold</p>
        <h1>The status page could not render.</h1>
        <p className="lede">
          This usually means the web app could not validate its environment or reach the API.
        </p>
      </header>
      <p className="notice" data-tone="error">
        {error.message}
      </p>
      <p>
        <button type="button" className="retry" onClick={() => reset()}>
          Retry rendering
        </button>
      </p>
    </main>
  );
}
