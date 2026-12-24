CREATE TABLE `reviews` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`period` text NOT NULL,
	`change` text DEFAULT '' NOT NULL,
	`plan` text DEFAULT '[]' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `reviews_period_idx` ON `reviews` (`kind`,`period`);--> statement-breakpoint
CREATE TABLE `task_moves` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`task_id` integer NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	`at` integer NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_moves_task_idx` ON `task_moves` (`task_id`);--> statement-breakpoint
CREATE INDEX `task_moves_at_idx` ON `task_moves` (`at`);--> statement-breakpoint
ALTER TABLE `settings` ADD `review_on` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `review_day` integer DEFAULT 6 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `review_time` text DEFAULT '19:00' NOT NULL;