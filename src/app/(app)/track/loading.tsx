import { LoadingScreen, SkeletonRows, SkeletonTitle } from "@/components/Skeleton";

// Today has no skeleton: its page is ready in milliseconds, and one would hold it back until it had been seen.
export default function Loading() {
  return (
    <LoadingScreen label="Loading">
      <SkeletonTitle />
      <SkeletonRows rows={6} box="none" />
    </LoadingScreen>
  );
}
