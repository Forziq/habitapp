CREATE TABLE `media_collection_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`collection_id` integer NOT NULL,
	`media_id` integer NOT NULL,
	`position` integer DEFAULT 0 NOT NULL,
	`section` text DEFAULT '' NOT NULL,
	`tag` text DEFAULT 'essential' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`added_by` text DEFAULT 'hand' NOT NULL,
	`taken_out` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`collection_id`) REFERENCES `media_collections`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_collection_items_once` ON `media_collection_items` (`collection_id`,`media_id`);--> statement-breakpoint
CREATE INDEX `media_collection_items_media_idx` ON `media_collection_items` (`media_id`);--> statement-breakpoint
CREATE TABLE `media_collections` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`style` text NOT NULL,
	`line` text DEFAULT '' NOT NULL,
	`genre` text,
	`route` text DEFAULT 'full' NOT NULL,
	`pinned` integer DEFAULT false NOT NULL,
	`opened_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
ALTER TABLE `media_items` ADD `minutes` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `minutes_from` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `pages` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `seasons` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `episodes` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `released_on` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `genres` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `language` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `backdrop_key` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `colours` text;--> statement-breakpoint
ALTER TABLE `media_items` ADD `details_state` text DEFAULT 'done' NOT NULL;--> statement-breakpoint
ALTER TABLE `media_items` ADD `details_checked_at` integer;--> statement-breakpoint
ALTER TABLE `media_items` ADD `tmdb_fields` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
CREATE INDEX `media_items_details_idx` ON `media_items` (`details_state`);--> statement-breakpoint
-- Every title without a cover is looked up once.
UPDATE `media_items` SET `details_state` = 'waiting' WHERE `cover_key` IS NULL AND `deleted_at` IS NULL;
