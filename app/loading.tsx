/** Suspense fallback for every page while its session-dependent content streams in. */
export default function Loading() {
  return (
    <div className="loading">
      <span className="spinner" aria-hidden="true" />
      Loading…
    </div>
  );
}
