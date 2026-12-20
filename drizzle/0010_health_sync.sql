ALTER TABLE `habit_logs` ADD `source` text DEFAULT 'manual' NOT NULL;--> statement-breakpoint
ALTER TABLE `habits` ADD `health_metric` text;--> statement-breakpoint
ALTER TABLE `habits` ADD `health_threshold` integer;