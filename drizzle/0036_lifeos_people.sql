CREATE TABLE `gift_ideas` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`person_id` integer NOT NULL,
	`text` text NOT NULL,
	`given_on` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `gift_ideas_person_idx` ON `gift_ideas` (`person_id`);--> statement-breakpoint
CREATE TABLE `people` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`group_id` integer,
	`description` text DEFAULT '' NOT NULL,
	`birthday` text,
	`notes` text DEFAULT '' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`group_id`) REFERENCES `people_groups`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `people_group_idx` ON `people` (`group_id`);--> statement-breakpoint
CREATE TABLE `people_groups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`aliases` text DEFAULT '[]' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `person_facts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`person_id` integer NOT NULL,
	`text` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`person_id`) REFERENCES `people`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `person_facts_person_idx` ON `person_facts` (`person_id`);--> statement-breakpoint
ALTER TABLE `inbox_items` ADD `person_id` integer REFERENCES people(id);--> statement-breakpoint
CREATE VIRTUAL TABLE `people_fts` USING fts5(name, groups, description, facts, notes, tokenize = 'porter unicode61 remove_diacritics 2', prefix = '2 3');--> statement-breakpoint
CREATE VIRTUAL TABLE `people_trigrams` USING fts5(words, tokenize = 'trigram remove_diacritics 1');--> statement-breakpoint
INSERT INTO `people_groups` (`name`, `aliases`) VALUES
	('College', '["uni","university","TU Dublin"]'),
	('Family', '["relatives"]'),
	('Friends', '["mates"]'),
	('Minecraft server', '["Minecraft","server"]');
