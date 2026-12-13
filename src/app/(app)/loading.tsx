import { Bone, LoadingScreen, SkeletonRows } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen label="Loading today">
      <div className="flex min-h-11 items-center justify-between">
        <Bone className="h-3.5 w-36 desk:h-8 desk:w-52" />
        <Bone className="size-11 rounded-control!" />
      </div>
      <div className="space-y-3.5 rounded-card border border-line bg-surface p-4">
        <Bone className="h-3 w-22" />
        <Bone className="h-11 w-28" />
        <Bone className="h-1.5 w-full" />
      </div>
      <Bone className="h-3 w-15" />
      <SkeletonRows rows={4} box="ring" />
    </LoadingScreen>
  );
}
