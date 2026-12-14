CREATE TABLE `class_exceptions` (
	`series_id` integer NOT NULL,
	`date` text NOT NULL,
	`kind` text NOT NULL,
	`new_date` text,
	`new_start` text,
	`new_end` text,
	`new_room` text,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	PRIMARY KEY(`series_id`, `date`),
	FOREIGN KEY (`series_id`) REFERENCES `class_series`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE TABLE `class_series` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`module_code` text DEFAULT '' NOT NULL,
	`title` text NOT NULL,
	`kind` text DEFAULT 'lecture' NOT NULL,
	`room` text DEFAULT '' NOT NULL,
	`weekday` text NOT NULL,
	`start` text NOT NULL,
	`end` text NOT NULL,
	`valid_from` text NOT NULL,
	`valid_until` text,
	`week_one` text NOT NULL,
	`week_rule` text DEFAULT 'all' NOT NULL,
	`weeks` text DEFAULT '[]' NOT NULL,
	`excluded_dates` text DEFAULT '[]' NOT NULL,
	`colour` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE TABLE `external_calendars` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`encrypted_url` text NOT NULL,
	`colour` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`last_tried_at` integer,
	`last_fetched_at` integer,
	`last_error` text,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE TABLE `external_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`calendar_id` integer NOT NULL,
	`title` text NOT NULL,
	`location` text DEFAULT '' NOT NULL,
	`date` text NOT NULL,
	`start` text,
	`end_date` text NOT NULL,
	`end` text,
	FOREIGN KEY (`calendar_id`) REFERENCES `external_calendars`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `external_events_date_idx` ON `external_events` (`date`);--> statement-breakpoint
CREATE INDEX `external_events_calendar_idx` ON `external_events` (`calendar_id`);