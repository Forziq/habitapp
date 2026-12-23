CREATE TABLE `fx_rates` (
	`id` integer PRIMARY KEY NOT NULL,
	`date` text NOT NULL,
	`rates` text NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `position_sizing` text DEFAULT '{"currency":"EUR","balance":null,"riskIn":"percent","risk":"1","ounces":"100"}' NOT NULL;