CREATE TABLE `trade_plans` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`day` text NOT NULL,
	`kind` text DEFAULT 'live' NOT NULL,
	`source` text DEFAULT 'futures' NOT NULL,
	`instrument` text,
	`direction` text,
	`entry_price` text,
	`stop_price` text,
	`target_price` text,
	`size` text,
	`setup_id` integer,
	`belief` text,
	`cancel_if` text,
	`status` text DEFAULT 'watching' NOT NULL,
	`reason` text,
	`price_after` text,
	`trade_id` integer,
	`coach` text,
	`marks` text DEFAULT '{}' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`setup_id`) REFERENCES `setups`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trade_plans_day_idx` ON `trade_plans` (`day`);--> statement-breakpoint
CREATE INDEX `trade_plans_trade_idx` ON `trade_plans` (`trade_id`);--> statement-breakpoint
CREATE TABLE `trading_days` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`date` text NOT NULL,
	`comment` text,
	`no_trades_reason` text,
	`coach` text,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trading_days_date_unique` ON `trading_days` (`date`);--> statement-breakpoint
ALTER TABLE `trades` ALTER COLUMN `instrument` DROP NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ALTER COLUMN `direction` DROP NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ALTER COLUMN `entry_price` DROP NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ALTER COLUMN `size` DROP NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ADD `entry_time_known` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ADD `coach` text;--> statement-breakpoint
ALTER TABLE `trades` ADD `marks` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
ALTER TABLE `trade_comments` ALTER COLUMN `trade_id` DROP NOT NULL;--> statement-breakpoint
ALTER TABLE `trade_comments` ADD `plan_id` integer REFERENCES trade_plans(id);--> statement-breakpoint
CREATE INDEX `trade_comments_plan_idx` ON `trade_comments` (`plan_id`);--> statement-breakpoint
ALTER TABLE `trade_screenshots` ALTER COLUMN `trade_id` DROP NOT NULL;--> statement-breakpoint
ALTER TABLE `trade_screenshots` ADD `plan_id` integer REFERENCES trade_plans(id);--> statement-breakpoint
ALTER TABLE `trade_screenshots` ADD `day_id` integer REFERENCES trading_days(id);--> statement-breakpoint
ALTER TABLE `trade_screenshots` ADD `after` integer DEFAULT false NOT NULL;--> statement-breakpoint
CREATE INDEX `trade_screenshots_plan_idx` ON `trade_screenshots` (`plan_id`);--> statement-breakpoint
CREATE INDEX `trade_screenshots_day_idx` ON `trade_screenshots` (`day_id`);