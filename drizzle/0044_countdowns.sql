CREATE TABLE `countdowns` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`date` text NOT NULL,
	`time` text,
	`format` text DEFAULT 'days' NOT NULL,
	`on_cockpit` integer DEFAULT false NOT NULL,
	`near_days` integer DEFAULT 7,
	`yearly` integer DEFAULT false NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
