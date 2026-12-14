CREATE TABLE `class_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`encrypted_url` text NOT NULL,
	`week_ones` text DEFAULT '[]' NOT NULL,
	`skipped` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`last_tried_at` integer,
	`last_fetched_at` integer,
	`last_error` text,
	`found_empty` integer DEFAULT false NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE TABLE `link_classes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`link_id` integer NOT NULL,
	`value` text NOT NULL,
	`seen` text NOT NULL,
	FOREIGN KEY (`link_id`) REFERENCES `class_links`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
ALTER TABLE `class_series` ADD `link_class_id` integer REFERENCES link_classes(id);