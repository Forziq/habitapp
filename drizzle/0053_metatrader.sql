CREATE TABLE `mt5_accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`login` text NOT NULL,
	`server` text NOT NULL,
	`currency` text NOT NULL,
	`mode` text NOT NULL,
	`account_id` integer,
	`last_seen_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `mt5_accounts_unique` ON `mt5_accounts` (`login`,`server`);--> statement-breakpoint
CREATE TABLE `mt5_positions` (
	`mt5_account_id` integer NOT NULL,
	`position` text NOT NULL,
	`trade_id` integer NOT NULL,
	PRIMARY KEY(`mt5_account_id`, `position`),
	FOREIGN KEY (`mt5_account_id`) REFERENCES `mt5_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `mt5_positions_trade_idx` ON `mt5_positions` (`trade_id`);