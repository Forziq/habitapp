CREATE TABLE `setup_conditions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`setup_id` integer NOT NULL,
	`text` text NOT NULL,
	`position` integer NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`setup_id`) REFERENCES `setups`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `setup_conditions_setup_idx` ON `setup_conditions` (`setup_id`);--> statement-breakpoint
CREATE TABLE `trade_conditions` (
	`trade_id` integer NOT NULL,
	`condition_id` integer NOT NULL,
	`met` integer NOT NULL,
	PRIMARY KEY(`trade_id`, `condition_id`),
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`condition_id`) REFERENCES `setup_conditions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `trade_conditions_condition_idx` ON `trade_conditions` (`condition_id`);--> statement-breakpoint
ALTER TABLE `setups` ADD `idea` text;--> statement-breakpoint
ALTER TABLE `trade_screenshots` ADD `setup_id` integer REFERENCES setups(id);--> statement-breakpoint
CREATE INDEX `trade_screenshots_setup_idx` ON `trade_screenshots` (`setup_id`);