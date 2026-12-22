CREATE TABLE `news_feed` (
	`id` integer PRIMARY KEY NOT NULL,
	`events` text NOT NULL,
	`fetched_at` integer NOT NULL
);
--> statement-breakpoint
ALTER TABLE `settings` ADD `news_filter` text DEFAULT '{"impacts":["high","medium","holiday"],"types":["growth","inflation","employment","central_bank","bonds","housing","consumer_surveys","business_surveys","speeches","misc"],"currencies":["GBP","JPY","USD"],"view":"today"}' NOT NULL;