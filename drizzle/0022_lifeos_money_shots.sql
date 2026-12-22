CREATE TABLE `money_shots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`photo_key` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`closed_at` integer,
	`model` text
);
--> statement-breakpoint
ALTER TABLE `money_entries` ADD `shot_id` integer REFERENCES money_shots(id);