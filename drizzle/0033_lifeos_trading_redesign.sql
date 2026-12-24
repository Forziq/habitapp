ALTER TABLE `solana_sync_runs` ADD `added` integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE `trades` ADD `held_news` text;--> statement-breakpoint
ALTER TABLE `trading_days` ADD `review_only` integer DEFAULT false NOT NULL;