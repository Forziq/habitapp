PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_settings` (
	`user_id` integer PRIMARY KEY NOT NULL,
	`day_end_hour` integer DEFAULT 4 NOT NULL,
	`morning_time` text DEFAULT '08:00' NOT NULL,
	`morning_on` integer DEFAULT true NOT NULL,
	`evening_time` text DEFAULT '21:00' NOT NULL,
	`evening_on` integer DEFAULT true NOT NULL,
	`accent` text DEFAULT '#08716b' NOT NULL,
	`theme` text DEFAULT 'system' NOT NULL,
	`dark_style` text DEFAULT 'graphite' NOT NULL,
	`motion` text DEFAULT 'full' NOT NULL,
	`week_start` text DEFAULT 'monday' NOT NULL,
	`calendar_token` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
-- The new columns take their defaults, and the accent moves to the redesign's default (Lagoon).
INSERT INTO `__new_settings`("user_id", "day_end_hour", "morning_time", "morning_on", "evening_time", "evening_on", "calendar_token") SELECT "user_id", "day_end_hour", "morning_time", "morning_on", "evening_time", "evening_on", "calendar_token" FROM `settings`;--> statement-breakpoint
DROP TABLE `settings`;--> statement-breakpoint
ALTER TABLE `__new_settings` RENAME TO `settings`;--> statement-breakpoint
PRAGMA foreign_keys=ON;