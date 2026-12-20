CREATE TABLE `ai_jobs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`target_table` text NOT NULL,
	`target_id` integer NOT NULL,
	`status` text DEFAULT 'queued' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`claimed_at` integer,
	`done_at` integer,
	`result` text,
	`error` text
);
--> statement-breakpoint
CREATE UNIQUE INDEX `ai_jobs_open_idx` ON `ai_jobs` (`type`,`target_table`,`target_id`) WHERE "ai_jobs"."status" in ('queued', 'claimed');--> statement-breakpoint
CREATE INDEX `ai_jobs_target_idx` ON `ai_jobs` (`target_table`,`target_id`);--> statement-breakpoint
CREATE TABLE `inbox_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`text` text NOT NULL,
	`photo_key` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`sorted_at` integer,
	`sorted_to` text,
	`task_id` integer,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `inbox_items_sorted_idx` ON `inbox_items` (`sorted_at`);--> statement-breakpoint
ALTER TABLE `settings` ADD `claude_modules_off` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `energy` text;