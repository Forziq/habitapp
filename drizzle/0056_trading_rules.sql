ALTER TABLE `trading_rules` ADD `auto` text;--> statement-breakpoint
ALTER TABLE `trading_rules` ADD `archived_at` integer;--> statement-breakpoint
INSERT INTO `trading_rules` (`name`, `side`) SELECT 'Didn''t chase the entry', 'futures_forex' WHERE NOT EXISTS (SELECT 1 FROM `trading_rules` WHERE lower(`name`) = lower('Didn''t chase the entry'));--> statement-breakpoint
INSERT INTO `trading_rules` (`name`, `side`) SELECT 'Didn''t move the target', 'futures_forex' WHERE NOT EXISTS (SELECT 1 FROM `trading_rules` WHERE lower(`name`) = lower('Didn''t move the target'));--> statement-breakpoint
INSERT INTO `trading_rules` (`name`, `side`, `auto`) SELECT 'Followed my strategy', 'futures_forex', 'conditions' WHERE NOT EXISTS (SELECT 1 FROM `trading_rules` WHERE lower(`name`) = lower('Followed my strategy'));
