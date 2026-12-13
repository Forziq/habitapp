"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="rounded-control bg-surface p-6 text-center">
      <p className="mb-4">Something went wrong.</p>
      <button type="button" onClick={reset} className="min-h-12 rounded-control bg-accent px-6 font-semibold text-on-accent">
        Try again
      </button>
    </div>
  );
}
