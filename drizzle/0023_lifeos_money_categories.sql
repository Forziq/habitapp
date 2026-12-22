ALTER TABLE `money_entries` ADD `category` text;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_mode` text DEFAULT 'paper' NOT NULL;