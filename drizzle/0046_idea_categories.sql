CREATE TABLE `idea_categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`tone` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
ALTER TABLE `brain_items` ADD `category_id` integer REFERENCES idea_categories(id);--> statement-breakpoint
ALTER TABLE `settings` ADD `idea_sort` text DEFAULT 'newest' NOT NULL;