CREATE TABLE `extension_settings` (
	`id` integer PRIMARY KEY NOT NULL,
	`config` text NOT NULL,
	`version` integer DEFAULT 1 NOT NULL,
	`pulled_at` integer,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `solana_captures` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wallet_id` text NOT NULL,
	`client_id` text NOT NULL,
	`mint` text NOT NULL,
	`captured_at` integer NOT NULL,
	`source` text NOT NULL,
	`strategy` text,
	`decision_ms` integer,
	`typed_amount` integer,
	`stats` text NOT NULL,
	`ignored_warnings` text NOT NULL,
	`matched_post` text,
	`recap` text,
	`price_path` text,
	`position_key` text,
	`shot_key` text,
	`shot_width` integer,
	`shot_height` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `solana_captures_client_id_unique` ON `solana_captures` (`client_id`);--> statement-breakpoint
CREATE INDEX `solana_captures_mint_idx` ON `solana_captures` (`wallet_id`,`mint`);--> statement-breakpoint
CREATE TABLE `solana_imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`backup` text NOT NULL,
	`lists` text NOT NULL,
	`done` text DEFAULT '[]' NOT NULL,
	`shots` text DEFAULT '{}' NOT NULL,
	`figures` text,
	`figures_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `solana_passes` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`client_id` text NOT NULL,
	`mint` text NOT NULL,
	`passed_at` integer NOT NULL,
	`strategy` text,
	`stats` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `solana_passes_client_id_unique` ON `solana_passes` (`client_id`);