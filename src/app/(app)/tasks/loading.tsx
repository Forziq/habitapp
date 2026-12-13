import { Bone, LoadingScreen, SkeletonRows, SkeletonTitle } from "@/components/Skeleton";

export default function Loading() {
  return (
    <LoadingScreen label="Loading tasks">
      <SkeletonTitle />
      <div className="flex gap-2 overflow-hidden desk:hidden">
        {["w-20", "w-20", "w-28", "w-24"].map((width, i) => <Bone key={i} className={`h-9 shrink-0 ${width}`} />)}
      </div>
      <SkeletonRows rows={5} box="task" />
    </LoadingScreen>
  );
}
