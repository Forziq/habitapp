CREATE TABLE `practice_attempts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`number` integer NOT NULL,
	`version` integer NOT NULL,
	`rules` text NOT NULL,
	`started_at` integer NOT NULL,
	`stopped_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_attempts_number_unique` ON `practice_attempts` (`account_id`,`number`);--> statement-breakpoint
CREATE TABLE `practice_payouts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`stage_id` integer NOT NULL,
	`at` integer NOT NULL,
	`amount_minor` integer NOT NULL,
	`received_minor` integer NOT NULL,
	FOREIGN KEY (`stage_id`) REFERENCES `practice_stages`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `practice_payouts_stage_idx` ON `practice_payouts` (`stage_id`);--> statement-breakpoint
CREATE TABLE `practice_rule_sets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`version` integer NOT NULL,
	`rules` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_rule_sets_version_unique` ON `practice_rule_sets` (`account_id`,`version`);--> statement-breakpoint
CREATE TABLE `practice_stages` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`attempt_id` integer NOT NULL,
	`stage` integer NOT NULL,
	`started_at` integer NOT NULL,
	`closed_at` integer,
	`outcome` text,
	`trades_key` text,
	FOREIGN KEY (`attempt_id`) REFERENCES `practice_attempts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `practice_stages_stage_unique` ON `practice_stages` (`attempt_id`,`stage`);--> statement-breakpoint
ALTER TABLE `trade_plans` ADD `account_id` integer REFERENCES trading_accounts(id);--> statement-breakpoint
ALTER TABLE `trades` ADD `worst_price` text;--> statement-breakpoint
ALTER TABLE `trades` ADD `best_price` text;--> statement-breakpoint
ALTER TABLE `trades` ADD `near_news` text;--> statement-breakpoint
ALTER TABLE `trading_accounts` ADD `practice` integer DEFAULT false NOT NULL;