"use client";

export default function Error({ reset }: { error: Error; reset: () => void }) {
  return (
    <div role="alert" className="rounded-2xl bg-surface p-6 text-center">
      <p className="mb-4">Something went wrong.</p>
      <button type="button" onClick={reset} className="min-h-12 rounded-xl bg-accent-fill px-6 font-semibold text-white">
        Try again
      </button>
    </div>
  );
}
