CREATE TABLE `solana_allocations` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`event_id` integer NOT NULL,
	`position_key` text NOT NULL,
	`amount` integer NOT NULL,
	`method` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`event_id`) REFERENCES `solana_events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `solana_allocations_event_idx` ON `solana_allocations` (`event_id`);--> statement-breakpoint
CREATE INDEX `solana_allocations_position_idx` ON `solana_allocations` (`position_key`);--> statement-breakpoint
CREATE TABLE `solana_corrections` (
	`id` text PRIMARY KEY NOT NULL,
	`wallet_id` text NOT NULL,
	`type` text NOT NULL,
	`payload` text NOT NULL,
	`note` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `solana_counterparties` (
	`wallet_id` text NOT NULL,
	`address` text NOT NULL,
	`label` text,
	`kind` text NOT NULL,
	PRIMARY KEY(`wallet_id`, `address`),
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `solana_events` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wallet_id` text NOT NULL,
	`signature` text NOT NULL,
	`event_index` integer NOT NULL,
	`slot` integer NOT NULL,
	`block_time` integer NOT NULL,
	`kind` text NOT NULL,
	`mint` text,
	`token_account` text,
	`token_amount_raw` text NOT NULL,
	`token_decimals` integer,
	`swap_sol` integer NOT NULL,
	`network_base_fee` integer NOT NULL,
	`priority_fee` integer NOT NULL,
	`tip` integer NOT NULL,
	`platform_fee` integer NOT NULL,
	`rent_paid` integer NOT NULL,
	`rent_refunded` integer NOT NULL,
	`venue` text NOT NULL,
	`counterparty` text,
	`flags` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `solana_events_signature_idx` ON `solana_events` (`wallet_id`,`signature`,`event_index`);--> statement-breakpoint
CREATE INDEX `solana_events_mint_idx` ON `solana_events` (`wallet_id`,`mint`,`slot`);--> statement-breakpoint
CREATE INDEX `solana_events_kind_idx` ON `solana_events` (`wallet_id`,`kind`,`block_time`);--> statement-breakpoint
CREATE TABLE `solana_period_reviews` (
	`kind` text NOT NULL,
	`start` text NOT NULL,
	`stats` text NOT NULL,
	`stats_at` integer NOT NULL,
	`lessons` text,
	`patterns` text,
	`notes` text,
	`updated_at` integer NOT NULL,
	PRIMARY KEY(`kind`, `start`)
);
--> statement-breakpoint
CREATE TABLE `solana_position_events` (
	`position_key` text NOT NULL,
	`event_id` integer NOT NULL,
	`role` text NOT NULL,
	PRIMARY KEY(`position_key`, `event_id`),
	FOREIGN KEY (`position_key`) REFERENCES `solana_positions`(`position_key`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`event_id`) REFERENCES `solana_events`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `solana_position_events_event_idx` ON `solana_position_events` (`event_id`);--> statement-breakpoint
CREATE TABLE `solana_positions` (
	`position_key` text PRIMARY KEY NOT NULL,
	`trade_id` integer NOT NULL,
	`wallet_id` text NOT NULL,
	`mint` text NOT NULL,
	`status` text NOT NULL,
	`reentry_of` text,
	`opened_at` integer NOT NULL,
	`closed_at` integer,
	`holding_seconds` integer,
	`buy_count` integer NOT NULL,
	`sell_count` integer NOT NULL,
	`failed_count` integer NOT NULL,
	`qty_bought_raw` text NOT NULL,
	`qty_sold_raw` text NOT NULL,
	`qty_held_raw` text NOT NULL,
	`sol_in` integer NOT NULL,
	`sol_out` integer NOT NULL,
	`basis_remaining` integer NOT NULL,
	`peak_capital` integer NOT NULL,
	`avg_entry_price` text,
	`avg_exit_price` text,
	`entry_mc_sol` text,
	`exit_mc_sol` text,
	`fee_network` integer NOT NULL,
	`fee_priority` integer NOT NULL,
	`fee_tip` integer NOT NULL,
	`fee_platform` integer NOT NULL,
	`fee_failed` integer NOT NULL,
	`fees_total` integer NOT NULL,
	`gross_pnl` integer NOT NULL,
	`net_pnl` integer NOT NULL,
	`roi` text,
	`outcome` text,
	`rent_paid` integer NOT NULL,
	`rent_refunded` integer NOT NULL,
	`entry_venue` text NOT NULL,
	`token_age_at_entry_seconds` integer,
	`flags` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `solana_positions_trade_id_unique` ON `solana_positions` (`trade_id`);--> statement-breakpoint
CREATE INDEX `solana_positions_mint_idx` ON `solana_positions` (`wallet_id`,`mint`);--> statement-breakpoint
CREATE TABLE `solana_rates` (
	`minute` integer PRIMARY KEY NOT NULL,
	`rate` text,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `solana_reflections` (
	`position_key` text PRIMARY KEY NOT NULL,
	`reviewed_at` integer,
	`grade` text,
	`confidence` integer,
	`terminal` text,
	`planned` integer,
	`entry_reason` text,
	`confirmation` text,
	`invalidation` text,
	`planned_target_mc` text,
	`planned_target_pct` text,
	`planned_stop_mc` text,
	`planned_stop_pct` text,
	`went_well` text,
	`went_badly` text,
	`would_change` text,
	`entry_quality` integer,
	`exit_quality` integer,
	`take_again` integer,
	`outcome_driver` text,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `solana_sync_runs` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`wallet_id` text NOT NULL,
	`kind` text NOT NULL,
	`status` text DEFAULT 'running' NOT NULL,
	`started_at` integer NOT NULL,
	`finished_at` integer,
	`pages` integer DEFAULT 0 NOT NULL,
	`fetched` integer DEFAULT 0 NOT NULL,
	`inserted` integer DEFAULT 0 NOT NULL,
	`error` text,
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `solana_sync_runs_wallet_idx` ON `solana_sync_runs` (`wallet_id`,`started_at`);--> statement-breakpoint
CREATE TABLE `solana_tokens` (
	`mint` text PRIMARY KEY NOT NULL,
	`symbol` text,
	`name` text,
	`decimals` integer,
	`supply_raw` text,
	`chain_created_at` integer,
	`metadata_fetched_at` integer
);
--> statement-breakpoint
CREATE TABLE `solana_transactions` (
	`wallet_id` text NOT NULL,
	`signature` text NOT NULL,
	`slot` integer NOT NULL,
	`block_time` integer,
	`payload` text NOT NULL,
	`parse_status` text NOT NULL,
	`parse_error` text,
	`parser_version` integer NOT NULL,
	`fetched_at` integer NOT NULL,
	PRIMARY KEY(`wallet_id`, `signature`),
	FOREIGN KEY (`wallet_id`) REFERENCES `solana_wallets`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `solana_transactions_status_idx` ON `solana_transactions` (`parse_status`);--> statement-breakpoint
CREATE TABLE `solana_wallets` (
	`id` text PRIMARY KEY NOT NULL,
	`address` text NOT NULL,
	`activated_at` integer NOT NULL,
	`history_start` integer,
	`backfill_cursor` text,
	`backfill_complete` integer DEFAULT false NOT NULL,
	`newest_block_time` integer,
	`last_success_at` integer,
	`last_error` text,
	`breakeven_pct` text DEFAULT '1' NOT NULL,
	`dust_pct` text DEFAULT '1' NOT NULL,
	`dust_lamports` integer DEFAULT 1000000 NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `solana_wallets_address_unique` ON `solana_wallets` (`address`);--> statement-breakpoint
ALTER TABLE `trades` ADD `position_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `trades_position_key_unique` ON `trades` (`position_key`);