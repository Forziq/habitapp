CREATE TABLE `media_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`title` text NOT NULL,
	`creator` text DEFAULT '' NOT NULL,
	`year` integer,
	`status` text DEFAULT 'backlog' NOT NULL,
	`rating` integer,
	`take` text DEFAULT '' NOT NULL,
	`started_on` text,
	`finished_on` text,
	`cover_key` text,
	`external_id` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE INDEX `media_items_kind_idx` ON `media_items` (`kind`,`status`);--> statement-breakpoint
CREATE TABLE `reading_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`media_id` integer NOT NULL,
	`date` text NOT NULL,
	`summary` text NOT NULL,
	`position` text DEFAULT '' NOT NULL,
	`habit_id` integer,
	`task_id` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `reading_logs_media_idx` ON `reading_logs` (`media_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `reading_logs_habit_idx` ON `reading_logs` (`habit_id`,`date`);--> statement-breakpoint
CREATE UNIQUE INDEX `reading_logs_task_idx` ON `reading_logs` (`task_id`);--> statement-breakpoint
ALTER TABLE `habits` ADD `media_id` integer REFERENCES media_items(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `habits` ADD `media_since` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `media_id` integer REFERENCES media_items(id) ON DELETE set null;