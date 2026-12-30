CREATE TABLE `subscription_refusals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `brain_items` ADD `task_id` integer REFERENCES tasks(id) ON DELETE set null;--> statement-breakpoint
ALTER TABLE `brain_items` ADD `done_at` integer;--> statement-breakpoint
UPDATE `brain_items` SET `task_id` = (SELECT max(`b_id`) FROM `record_links` WHERE `a_type` = 'brain' AND `a_id` = `brain_items`.`id` AND `b_type` = 'task' AND `status` = 'kept' AND `written_by` IS NULL AND `b_id` IN (SELECT `id` FROM `tasks`) AND `b_id` NOT IN (SELECT json_extract(`value`, '$.taskId') FROM json_each(`brain_items`.`expansion`, '$.tasks') WHERE json_extract(`value`, '$.taskId') IS NOT NULL)) WHERE `kind` = 'idea';