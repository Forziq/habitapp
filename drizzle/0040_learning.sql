CREATE TABLE `learn_playlists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`youtube_id` text NOT NULL,
	`title` text DEFAULT '' NOT NULL,
	`chosen_at` integer NOT NULL,
	`synced_at` integer
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learn_playlists_youtube_id_unique` ON `learn_playlists` (`youtube_id`);--> statement-breakpoint
CREATE TABLE `learn_videos` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`playlist_id` integer NOT NULL,
	`youtube_id` text NOT NULL,
	`title` text NOT NULL,
	`position` integer NOT NULL,
	`watched_at` integer,
	`brain_item_id` integer,
	`rule_id` integer,
	`removed` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`playlist_id`) REFERENCES `learn_playlists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`brain_item_id`) REFERENCES `brain_items`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`rule_id`) REFERENCES `trading_rules`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE UNIQUE INDEX `learn_videos_unique` ON `learn_videos` (`playlist_id`,`youtube_id`);--> statement-breakpoint
ALTER TABLE `trades` ADD `take_again` text;