CREATE TABLE `assessments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`module` text NOT NULL,
	`name` text NOT NULL,
	`weight` integer NOT NULL,
	`mark` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer
);
--> statement-breakpoint
CREATE INDEX `assessments_module_idx` ON `assessments` (`module`);--> statement-breakpoint
CREATE TABLE `grade_targets` (
	`module` text PRIMARY KEY NOT NULL,
	`target` integer NOT NULL
);
--> statement-breakpoint
CREATE TABLE `prop_accounts` (
	`account_id` integer PRIMARY KEY NOT NULL,
	`firm` text NOT NULL,
	`stage` text NOT NULL,
	`size_minor` integer NOT NULL,
	`target_minor` integer,
	`daily_loss_minor` integer,
	`drawdown_minor` integer NOT NULL,
	`drawdown_kind` text NOT NULL,
	`floor_stops_minor` integer,
	`consistency_percent` integer,
	`payout_dates` text DEFAULT '[]' NOT NULL,
	`started_on` text NOT NULL,
	`day_starts_at` text DEFAULT '23:00' NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`account_id`) REFERENCES `trading_accounts`(`id`) ON UPDATE no action ON DELETE no action
);
