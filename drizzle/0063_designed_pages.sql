CREATE TABLE `media_page_taste` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`line` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE TABLE `media_page_versions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`page_id` integer NOT NULL,
	`html` text NOT NULL,
	`line` text NOT NULL,
	`standard` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`page_id`) REFERENCES `media_pages`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `media_page_versions_page_idx` ON `media_page_versions` (`page_id`);--> statement-breakpoint
CREATE TABLE `media_pages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`collection_id` integer,
	`tab` text,
	`wish` text DEFAULT '' NOT NULL,
	`version_id` integer,
	`designed_at` integer,
	`last_check` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`collection_id`) REFERENCES `media_collections`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `media_pages_collection_id_unique` ON `media_pages` (`collection_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `media_pages_tab_unique` ON `media_pages` (`tab`);