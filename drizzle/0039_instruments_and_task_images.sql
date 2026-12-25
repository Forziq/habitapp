CREATE TABLE `task_images` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`task_id` integer NOT NULL,
	`key` text NOT NULL,
	`width` integer NOT NULL,
	`height` integer NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	FOREIGN KEY (`task_id`) REFERENCES `tasks`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `task_images_task_idx` ON `task_images` (`task_id`);--> statement-breakpoint
CREATE INDEX `task_images_key_idx` ON `task_images` (`key`);--> statement-breakpoint
CREATE TABLE `trading_instruments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`source` text NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `trading_instruments_name_unique` ON `trading_instruments` (`name`);--> statement-breakpoint
INSERT INTO `trading_instruments` (`name`, `source`)
SELECT upper(trim(`instrument`)), min(`source`) FROM (
	SELECT `instrument`, `source` FROM `trades` WHERE `deleted_at` IS NULL AND `source` IN ('futures', 'forex')
	UNION ALL SELECT `instrument`, `source` FROM `trade_plans` WHERE `deleted_at` IS NULL
) WHERE trim(coalesce(`instrument`, '')) <> '' GROUP BY upper(trim(`instrument`));
