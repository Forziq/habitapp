ALTER TABLE `trade_screenshots` ADD `note` text;--> statement-breakpoint
ALTER TABLE `trades` ADD `kind` text DEFAULT 'live' NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ADD `pnl_auto` integer DEFAULT false NOT NULL;