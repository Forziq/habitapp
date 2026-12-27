CREATE TABLE `trade_candles` (
	`trade_id` integer PRIMARY KEY NOT NULL,
	`key` text NOT NULL,
	`candles` text NOT NULL,
	`tries` integer NOT NULL,
	`tried_at` integer NOT NULL,
	`fetched_at` integer,
	FOREIGN KEY (`trade_id`) REFERENCES `trades`(`id`) ON UPDATE no action ON DELETE no action
);
