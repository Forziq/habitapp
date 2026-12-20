CREATE TABLE `alarm_logs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`set_at` integer NOT NULL,
	`alarm_at` integer NOT NULL,
	`cycles` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `alarm_logs_set_idx` ON `alarm_logs` (`set_at`);--> statement-breakpoint
CREATE TABLE `wake_times` (
	`date` text PRIMARY KEY NOT NULL,
	`time` text NOT NULL
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `sleep_wake_default` text DEFAULT '09:00';--> statement-breakpoint
ALTER TABLE `settings` ADD `sleep_fall_asleep_min` integer DEFAULT 15 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `sleep_allowance_min` integer DEFAULT 10 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `sleep_week_asked` text;