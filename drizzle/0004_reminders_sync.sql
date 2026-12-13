CREATE TABLE `dav_items` (
	`collection` text NOT NULL,
	`name` text NOT NULL,
	`etag` text,
	`seq` integer NOT NULL,
	PRIMARY KEY(`collection`, `name`)
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `habits_in_reminders` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `tasks` ADD `dav_name` text;--> statement-breakpoint
ALTER TABLE `tasks` ADD `dav_uid` text;--> statement-breakpoint
CREATE UNIQUE INDEX `tasks_dav_name_idx` ON `tasks` (`dav_name`);--> statement-breakpoint
CREATE INDEX `tasks_dav_uid_idx` ON `tasks` (`dav_uid`);