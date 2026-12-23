ALTER TABLE `trade_screenshots` ADD `session_id` integer REFERENCES trading_sessions(id);--> statement-breakpoint
CREATE INDEX `trade_screenshots_session_idx` ON `trade_screenshots` (`session_id`);