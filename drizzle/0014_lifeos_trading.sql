CREATE TABLE `csv_templates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`preset` text,
	`source` text NOT NULL,
	`account_id` integer,
	`mapping` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `csv_templates_name_unique` ON `csv_templates` (`name`);--> statement-breakpoint
CREATE TABLE `emotions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `emotions_name_unique` ON `emotions` (`name`);--> statement-breakpoint
CREATE TABLE `rule_results` (
	`trade_id` integer NOT NULL,
	`rule_id` integer NOT NULL,
	`result` text NOT NULL,
	PRIMARY KEY(`trade_id`, `rule_id`),
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`rule_id`) REFERENCES `trading_rules`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `setups` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `setups_name_unique` ON `setups` (`name`);--> statement-breakpoint
CREATE TABLE `trade_comments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trade_id` integer NOT NULL,
	`body` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trade_comments_trade_idx` ON `trade_comments` (`trade_id`);--> statement-breakpoint
CREATE TABLE `trade_emotions` (
	`trade_id` integer NOT NULL,
	`emotion_id` integer NOT NULL,
	PRIMARY KEY(`trade_id`, `emotion_id`),
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`emotion_id`) REFERENCES `emotions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `trade_imports` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`template_id` integer,
	`filename` text NOT NULL,
	`rows` integer NOT NULL,
	`imported` integer NOT NULL,
	`duplicates` integer NOT NULL,
	`problems` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`template_id`) REFERENCES `csv_templates`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `trade_screenshots` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`trade_id` integer NOT NULL,
	`key` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trade_screenshots_key_unique` ON `trade_screenshots` (`key`);--> statement-breakpoint
CREATE INDEX `trade_screenshots_trade_idx` ON `trade_screenshots` (`trade_id`);--> statement-breakpoint
CREATE TABLE `trade_tag_links` (
	`trade_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`trade_id`, `tag_id`),
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`tag_id`) REFERENCES `trade_tags`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `trade_tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`polarity` text NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trade_tags_name_unique` ON `trade_tags` (`name`);--> statement-breakpoint
CREATE TABLE `trades` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`source` text NOT NULL,
	`account_id` integer,
	`instrument` text NOT NULL,
	`direction` text NOT NULL,
	`entry_at` integer NOT NULL,
	`exit_at` integer,
	`entry_price` text NOT NULL,
	`exit_price` text,
	`stop_price` text,
	`target_price` text,
	`size` text NOT NULL,
	`pnl_minor` integer,
	`fees_minor` integer DEFAULT 0 NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`setup_id` integer,
	`lesson` text,
	`claude_notes` text,
	`claude_flags` text,
	`claude_addition` text,
	`claude_reviewed_at` integer,
	`import_id` integer,
	`dedupe_key` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`setup_id`) REFERENCES `setups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`import_id`) REFERENCES `trade_imports`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trades_entry_idx` ON `trades` (`entry_at`);--> statement-breakpoint
CREATE INDEX `trades_dedupe_idx` ON `trades` (`dedupe_key`);--> statement-breakpoint
CREATE TABLE `trading_accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`source` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trading_accounts_name_unique` ON `trading_accounts` (`name`);--> statement-breakpoint
CREATE TABLE `trading_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`description` text,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trading_rules_name_unique` ON `trading_rules` (`name`);--> statement-breakpoint
CREATE TABLE `trading_sessions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`plan` text,
	`bias` text,
	`max_trades` integer,
	`mood` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trading_sessions_date_unique` ON `trading_sessions` (`date`);--> statement-breakpoint
INSERT INTO `trade_tags` (`name`, `polarity`) VALUES ('FOMO', 'mistake'), ('Late entry', 'mistake'), ('Early entry', 'mistake'), ('Overtrading', 'mistake'), ('Revenge trade', 'mistake'), ('Oversized', 'mistake'), ('Moved stop', 'mistake'), ('Early exit', 'mistake'), ('Held too long', 'mistake'), ('Ignored invalidation', 'mistake'), ('No confirmation', 'mistake'), ('Chased', 'mistake'), ('Boredom trade', 'mistake'), ('Good execution', 'positive'), ('A+ setup', 'positive'), ('Followed plan', 'positive'), ('Patient entry', 'positive'), ('Clean exit', 'positive');--> statement-breakpoint
INSERT INTO `emotions` (`name`) VALUES ('Calm'), ('Focused'), ('Confident'), ('Excited'), ('Anxious'), ('Frustrated'), ('Bored'), ('Tired');
