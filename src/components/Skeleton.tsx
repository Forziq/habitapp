import type { ReactNode } from "react";

/** Stand-ins shaped like the page that's loading. They only show if it takes longer than 300 ms. */
export function LoadingScreen({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div role="status" aria-busy="true" aria-label={label} className="late space-y-5">
      {children}
    </div>
  );
}

export function Bone({ className }: { className: string }) {
  return <span className={`skeleton block ${className}`} />;
}

const WIDTHS = ["w-3/5", "w-[45%]", "w-[70%]", "w-1/2", "w-2/3"];

/** Rows with a round or square box in front of two lines. */
export function SkeletonRows({ rows, box }: { rows: number; box: "ring" | "task" | "none" }) {
  return (
    <div className="overflow-hidden rounded-card border border-line bg-surface">
      {Array.from({ length: rows }, (_, row) => (
        <div key={row} className="flex min-h-15 items-center gap-3 border-t border-line px-3.5 first:border-t-0">
          {box === "ring" && <Bone className="size-9 rounded-full!" />}
          {box === "task" && <Bone className="mx-2 size-6" />}
          <span className="flex-1 space-y-1.5">
            <Bone className={`h-3.5 ${WIDTHS[row % WIDTHS.length]}`} />
            <Bone className="h-2.5 w-1/4" />
          </span>
        </div>
      ))}
    </div>
  );
}

export function SkeletonTitle() {
  return <Bone className="h-8 w-36" />;
}
