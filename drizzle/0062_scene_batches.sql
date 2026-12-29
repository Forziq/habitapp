CREATE TABLE `media_scene_batches` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `media_scenes` ADD `batch_id` integer REFERENCES media_scene_batches(id);--> statement-breakpoint
ALTER TABLE `media_scenes` ADD `asked_at` integer;