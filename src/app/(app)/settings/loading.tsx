import { LoadingScreen, SkeletonRows, SkeletonTitle } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen label="Loading settings">
      <div className="desk:hidden"><SkeletonTitle /></div>
      <SkeletonRows rows={1} box="none" />
      <SkeletonRows rows={4} box="none" />
    </LoadingScreen>
  );
}
