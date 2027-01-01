ALTER TABLE `settings` ADD `all_day_time` text DEFAULT '09:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `renewal_days` integer DEFAULT 2 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `birthdays_on` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `birthday_days` integer DEFAULT 14 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `daily_limit_on` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `daily_limit` integer DEFAULT 3 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_on` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_from` text DEFAULT '22:00' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `quiet_until` text DEFAULT '08:00' NOT NULL;