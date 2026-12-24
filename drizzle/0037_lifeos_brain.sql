CREATE TABLE `brain_items` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`kind` text NOT NULL,
	`text` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`draft` integer DEFAULT false NOT NULL,
	`written_by` text,
	`source_type` text,
	`source_id` integer,
	`expansion` text,
	`last_shown_on` text,
	`still_true_on` text,
	`still_true_count` integer DEFAULT 0 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE INDEX `brain_items_kind_idx` ON `brain_items` (`kind`);--> statement-breakpoint
CREATE INDEX `brain_items_source_idx` ON `brain_items` (`source_type`,`source_id`);--> statement-breakpoint
CREATE TABLE `record_links` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`a_type` text NOT NULL,
	`a_id` integer NOT NULL,
	`b_type` text NOT NULL,
	`b_id` integer NOT NULL,
	`status` text NOT NULL,
	`reason` text,
	`written_by` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `record_links_pair_idx` ON `record_links` (`a_type`,`a_id`,`b_type`,`b_id`);--> statement-breakpoint
CREATE INDEX `record_links_b_idx` ON `record_links` (`b_type`,`b_id`);--> statement-breakpoint
CREATE VIRTUAL TABLE `brain_fts` USING fts5(text, note, kind, source, tokenize = 'porter unicode61 remove_diacritics 2', prefix = '2 3');--> statement-breakpoint
CREATE VIRTUAL TABLE `brain_trigrams` USING fts5(words, tokenize = 'trigram remove_diacritics 1');--> statement-breakpoint
WITH `lines` AS (
	SELECT `id`, `created_at`, trim(`text`, char(9, 10, 13, 32)) AS `whole`, instr(trim(`text`, char(9, 10, 13, 32)), char(10)) AS `cut`
	FROM `inbox_items` WHERE `sorted_to` = 'brain'
), `parts` AS (
	SELECT `id`, `created_at`, `whole`, `cut`, CASE WHEN `cut` = 0 THEN `whole` ELSE trim(substr(`whole`, 1, `cut` - 1), char(9, 13, 32)) END AS `first` FROM `lines`
)
INSERT INTO `brain_items` (`kind`, `text`, `note`, `source_type`, `source_id`, `created_at`, `updated_at`)
SELECT 'idea',
	CASE WHEN length(`first`) > 300 THEN rtrim(substr(`first`, 1, 299)) || '…' ELSE `first` END,
	CASE WHEN length(`first`) > 300 THEN `whole` WHEN `cut` = 0 THEN '' ELSE trim(substr(`whole`, `cut` + 1), char(9, 10, 13, 32)) END,
	'capture', `id`, `created_at`, `created_at`
FROM `parts` ORDER BY `id`;--> statement-breakpoint
INSERT INTO `brain_fts` (rowid, `text`, `note`, `kind`, `source`) SELECT `id`, `text`, `note`, `kind`, '' FROM `brain_items`;--> statement-breakpoint
INSERT INTO `brain_trigrams` (rowid, `words`) SELECT `id`, `text` || char(10) || `note` || char(10) || `kind` || char(10) FROM `brain_items`;
