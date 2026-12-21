CREATE TABLE `health_days` (
	`date` text PRIMARY KEY NOT NULL,
	`steps` integer,
	`sleep_minutes` integer,
	`workouts` integer,
	`mindful_minutes` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `journal_entries` (
	`date` text PRIMARY KEY NOT NULL,
	`went_well` text DEFAULT '' NOT NULL,
	`went_badly` text DEFAULT '' NOT NULL,
	`for_tomorrow` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `top_tasks` (
	`date` text NOT NULL,
	`task_id` integer NOT NULL,
	`position` integer NOT NULL,
	PRIMARY KEY(`date`, `task_id`),
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
ALTER TABLE `focus_sessions` ADD `paused_at` integer;--> statement-breakpoint
ALTER TABLE `focus_sessions` ADD `paused_ms` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `wind_down_on` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `wind_down_time` text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `wind_down_done_on` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_open_time` text DEFAULT '14:30' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `now_task_id` integer;--> statement-breakpoint
ALTER TABLE `settings` ADD `now_task_date` text;