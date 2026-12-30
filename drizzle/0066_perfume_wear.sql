ALTER TABLE `perfumes` ADD `wear_by_claude` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `perfumes` ADD `wear_refused` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
ALTER TABLE `perfumes` ADD `wear_advice` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `perfumes` ADD `wear_question` text;--> statement-breakpoint
ALTER TABLE `perfumes` ADD `wear_settled` text DEFAULT '[]' NOT NULL;