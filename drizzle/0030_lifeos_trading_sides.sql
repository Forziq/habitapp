DROP INDEX `trading_days_date_unique`;--> statement-breakpoint
ALTER TABLE `trading_days` ADD `side` text DEFAULT 'futures_forex' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `trading_days_date_side_unique` ON `trading_days` (`date`,`side`);--> statement-breakpoint
DROP INDEX `trading_sessions_date_unique`;--> statement-breakpoint
ALTER TABLE `trading_sessions` ADD `side` text DEFAULT 'futures_forex' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `trading_sessions_date_side_unique` ON `trading_sessions` (`date`,`side`);--> statement-breakpoint
ALTER TABLE `settings` ADD `trading_side` text DEFAULT 'futures_forex' NOT NULL;--> statement-breakpoint
ALTER TABLE `setups` ADD `side` text;--> statement-breakpoint
ALTER TABLE `trade_tags` ADD `side` text;--> statement-breakpoint
ALTER TABLE `trading_rules` ADD `side` text;--> statement-breakpoint
-- What the old Solana journal's import made, and nothing else uses, is for Solana only. Its lists are named by
-- their old ids in the backup, and their ids here are in solana_imports.lists.
UPDATE `trade_tags` SET `side` = 'solana'
WHERE EXISTS (
	SELECT 1 FROM `solana_imports` i, json_each(i.`backup`, '$.tables.tags') old, json_each(i.`lists`) here
	WHERE here.key = json_extract(old.value, '$.id') AND here.value = `trade_tags`.`id` AND abs(`trade_tags`.`created_at` - i.`created_at`) < 60000
) AND NOT EXISTS (
	SELECT 1 FROM `trade_tag_links` l JOIN `trades` t ON t.`id` = l.`trade_id` WHERE l.`tag_id` = `trade_tags`.`id` AND t.`source` <> 'solana'
);--> statement-breakpoint
UPDATE `setups` SET `side` = 'solana'
WHERE EXISTS (
	SELECT 1 FROM `solana_imports` i, json_each(i.`backup`, '$.tables.strategies') old, json_each(i.`lists`) here
	WHERE here.key = json_extract(old.value, '$.id') AND here.value = `setups`.`id` AND abs(`setups`.`created_at` - i.`created_at`) < 60000
) AND NOT EXISTS (SELECT 1 FROM `trades` t WHERE t.`setup_id` = `setups`.`id` AND t.`source` <> 'solana')
AND NOT EXISTS (SELECT 1 FROM `trade_plans` p WHERE p.`setup_id` = `setups`.`id`);--> statement-breakpoint
UPDATE `trading_rules` SET `side` = 'solana'
WHERE EXISTS (
	SELECT 1 FROM `solana_imports` i, json_each(i.`backup`, '$.tables.rules') old, json_each(i.`lists`) here
	WHERE here.key = json_extract(old.value, '$.id') AND here.value = `trading_rules`.`id` AND abs(`trading_rules`.`created_at` - i.`created_at`) < 60000
) AND NOT EXISTS (
	SELECT 1 FROM `rule_results` r JOIN `trades` t ON t.`id` = r.`trade_id` WHERE r.`rule_id` = `trading_rules`.`id` AND t.`source` <> 'solana'
);--> statement-breakpoint
-- So are the wrap-ups it made. One that Egor had written here already stays where it was, with the old words under his.
UPDATE `trading_days` SET `side` = 'solana'
WHERE EXISTS (
	SELECT 1 FROM `solana_imports` i, json_each(json_array(json_extract(i.`backup`, '$.tables.daily_reviews'), json_extract(i.`backup`, '$.tables.ai_daily_reviews'))) source, json_each(source.value) old
	WHERE json_extract(old.value, '$.day') = `trading_days`.`date` AND abs(`trading_days`.`created_at` - i.`created_at`) < 60000
);
