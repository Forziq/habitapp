CREATE TABLE `habit_pauses` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`habit_id` integer NOT NULL,
	`from_date` text NOT NULL,
	`to_date` text NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `habit_pauses_habit` ON `habit_pauses` (`habit_id`);--> statement-breakpoint
CREATE TABLE `habit_slips` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`habit_id` integer NOT NULL,
	`at` integer NOT NULL,
	`date` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	FOREIGN KEY (`habit_id`) REFERENCES `habits`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `habit_slips_habit` ON `habit_slips` (`habit_id`,`date`);--> statement-breakpoint
CREATE TABLE `moods` (
	`date` text PRIMARY KEY NOT NULL,
	`value` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `habit_logs` ADD `status` text DEFAULT 'done' NOT NULL;--> statement-breakpoint
ALTER TABLE `habit_logs` ADD `note` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `habits` ADD `per_week` integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `habits` ADD `timer_started_at` integer;--> statement-breakpoint
ALTER TABLE `settings` ADD `mood_on` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `streak_alert_on` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `streak_alert_time` text DEFAULT '22:30' NOT NULL;