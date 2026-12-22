CREATE TABLE `ai_usage` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`at` integer NOT NULL,
	`kind` text NOT NULL,
	`model` text NOT NULL,
	`cost_micros` integer NOT NULL
);
--> statement-breakpoint
CREATE INDEX `ai_usage_at_idx` ON `ai_usage` (`at`);--> statement-breakpoint
ALTER TABLE `settings` ADD `ai_on` integer DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE `settings` ADD `ai_cap_cents` integer DEFAULT 500 NOT NULL;