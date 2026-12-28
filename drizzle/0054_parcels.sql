CREATE TABLE `parcels` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`number` text,
	`courier` integer,
	`courier_name` text DEFAULT '' NOT NULL,
	`courier_url` text,
	`tracking` text NOT NULL,
	`issue` text,
	`status` text DEFAULT 'waiting' NOT NULL,
	`sub_status` text,
	`status_at` integer NOT NULL,
	`expected_from` text,
	`expected_to` text,
	`own_date` text,
	`events` text DEFAULT '[]' NOT NULL,
	`registered_at` integer,
	`checked_at` integer,
	`arrived_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `parcels_on` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `parcels_left` integer;