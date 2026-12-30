DELETE FROM `alarm_logs` WHERE `id` NOT IN (SELECT `id` FROM (SELECT `id`, row_number() OVER (PARTITION BY date(`set_at` / 1000 - 43200, 'unixepoch') ORDER BY `set_at` DESC, `id` DESC) AS `place` FROM `alarm_logs`) WHERE `place` = 1);--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `sleep_wake_default`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `sleep_allowance_min`;