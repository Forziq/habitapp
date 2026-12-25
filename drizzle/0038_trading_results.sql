ALTER TABLE `settings` ADD `trading_neutral_colours` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_lead` text DEFAULT 'rules' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_write_first` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_calendar` text DEFAULT 'rules' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_fold_totals` text DEFAULT 'session' NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_rate_range` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_rates_from` integer DEFAULT 20 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_without_best` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_size_drift` integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_luck` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_losing_runs` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_planned_loss` integer DEFAULT true NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_compare_last` integer DEFAULT 20 NOT NULL;