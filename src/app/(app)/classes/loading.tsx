import { Bone, LoadingScreen, SkeletonRows, SkeletonTitle } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen label="Loading classes">
      <SkeletonTitle />
      <div className="flex items-center justify-between desk:justify-start desk:gap-3">
        <Bone className="size-11 rounded-control!" />
        <Bone className="h-5 w-28" />
        <Bone className="size-11 rounded-control!" />
      </div>
      <SkeletonRows rows={2} box="none" />
      <SkeletonRows rows={3} box="none" />
    </LoadingScreen>
  );
}
