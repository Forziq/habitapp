export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-40 rounded-lg bg-line" />
      <div className="h-12 rounded-control bg-line" />
      <div className="h-48 rounded-control bg-line" />
    </div>
  );
}
