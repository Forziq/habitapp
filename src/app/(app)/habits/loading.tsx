import { Bone, LoadingScreen, SkeletonRows, SkeletonTitle } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen label="Loading habits">
      <SkeletonTitle />
      <Bone className="h-36 w-full rounded-card! desk:h-28" />
      <SkeletonRows rows={5} box="ring" />
    </LoadingScreen>
  );
}
