CREATE TABLE `perfume_changes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`perfume_id` integer NOT NULL,
	`field` text NOT NULL,
	`before` text,
	`after` text,
	`source` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'waiting' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`perfume_id`) REFERENCES `perfumes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `perfume_changes_waiting_idx` ON `perfume_changes` (`perfume_id`,`status`);--> statement-breakpoint
CREATE TABLE `perfume_notes` (
	`perfume_id` integer NOT NULL,
	`phase` text NOT NULL,
	`name` text NOT NULL,
	`position` integer NOT NULL,
	`family` text,
	`said` integer DEFAULT 0 NOT NULL,
	PRIMARY KEY(`perfume_id`, `phase`, `name`),
	FOREIGN KEY (`perfume_id`) REFERENCES `perfumes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `perfumes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`house` text DEFAULT '' NOT NULL,
	`strength` text DEFAULT '' NOT NULL,
	`year` integer,
	`perfumer` text DEFAULT '' NOT NULL,
	`family` text DEFAULT '' NOT NULL,
	`shelf` text DEFAULT 'tried' NOT NULL,
	`rating` real,
	`take` text DEFAULT '' NOT NULL,
	`buy_again` integer,
	`feel` text DEFAULT '[]' NOT NULL,
	`wear` text DEFAULT '[]' NOT NULL,
	`shape` text,
	`look` text,
	`plain` text DEFAULT '' NOT NULL,
	`wanted_shape` text,
	`wanted_shape_seen` integer DEFAULT false NOT NULL,
	`original_id` integer,
	`original_bottle` text,
	`intense` integer DEFAULT false NOT NULL,
	`number` text,
	`vault_found` text DEFAULT '[]' NOT NULL,
	`source` text,
	`external_id` text,
	`facts_by` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`original_id`) REFERENCES `perfumes`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `perfumes_shelf_idx` ON `perfumes` (`shelf`);