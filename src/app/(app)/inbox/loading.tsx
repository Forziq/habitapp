import { LoadingScreen, SkeletonRows, SkeletonTitle } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen label="Loading">
      <SkeletonTitle />
      <SkeletonRows rows={3} box="none" />
    </LoadingScreen>
  );
}
