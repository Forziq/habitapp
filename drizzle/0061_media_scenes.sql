CREATE TABLE `media_scenes` (
	`media_id` integer PRIMARY KEY NOT NULL,
	`recipe` text,
	`state` text DEFAULT 'waiting' NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`media_id`) REFERENCES `media_items`(`id`) ON UPDATE no action ON DELETE cascade
);
