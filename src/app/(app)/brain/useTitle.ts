"use client";

import { useRouter } from "next/navigation";
import { startTransition, useOptimistic, useState } from "react";
import { pressField } from "@/components/shell/press";
import { useToast } from "@/components/Toast";
import type { MediaStatus } from "@/lib/media";
import { deleteMedia, restoreMedia, updateMedia } from "@/server/actions/media";
import type { MediaView } from "@/server/services/media-items";

/** What every title's page can do: move it on, which asks how it was once it's done, and delete it. */
export function useTitle({ id, title, status: saved }: MediaView, /** Where he goes once it's deleted. */ back: string) {
  const router = useRouter();
  const toast = useToast();
  const [status, showStatus] = useOptimistic(saved);
  const [finishing, setFinishing] = useState(false);

  function move(next: MediaStatus) {
    pressField();
    startTransition(async () => {
      showStatus(next);
      const result = await updateMedia(id, { status: next });
      if (!result.ok) return toast(result.error, { tone: "error" });
      if (next === "done") setFinishing(true);
    });
  }

  function remove() {
    startTransition(async () => {
      const result = await deleteMedia(id);
      if (!result.ok) return toast(result.error, { tone: "error" });
      router.push(back);
      toast(`${title} deleted`, { action: { label: "Undo", onClick: () => void restoreMedia(id).then((undone) => !undone.ok && toast(undone.error, { tone: "error" })) } });
    });
  }

  return { status, move, remove, finishing, setFinishing };
}
