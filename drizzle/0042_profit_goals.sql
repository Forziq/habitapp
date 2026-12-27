ALTER TABLE `goals` ADD `repeats` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `goals` ADD `seen_reached_at` integer;--> statement-breakpoint
ALTER TABLE `money_entries` ADD `profit` integer;--> statement-breakpoint
ALTER TABLE `money_entries` ADD `profit_by` text;--> statement-breakpoint
ALTER TABLE `money_lists` ADD `counts_as_profit` integer DEFAULT false NOT NULL;--> statement-breakpoint
UPDATE `money_lists` SET `counts_as_profit` = 1 WHERE lower(trim(`name`)) IN ('reselling', 'trading');
