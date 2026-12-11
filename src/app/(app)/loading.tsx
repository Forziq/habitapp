export default function Loading() {
  return (
    <div role="status" className="animate-pulse space-y-4" aria-busy="true" aria-label="Loading">
      <div className="h-8 w-48 rounded-lg bg-separator" />
      <div className="h-20 rounded-2xl bg-separator" />
      <div className="h-20 rounded-2xl bg-separator" />
      <div className="h-20 rounded-2xl bg-separator" />
    </div>
  );
}
