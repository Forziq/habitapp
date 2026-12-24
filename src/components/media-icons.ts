import { BookOpen, Clapperboard, Gamepad2, Tv, type LucideIcon } from "lucide-react";
import type { MediaKind } from "@/lib/media";

export const MEDIA_ICONS: Record<MediaKind, LucideIcon> = { film: Clapperboard, show: Tv, book: BookOpen, game: Gamepad2 };
