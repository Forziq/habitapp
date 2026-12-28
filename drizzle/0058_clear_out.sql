UPDATE `brain_items` SET `source_type` = NULL, `source_id` = NULL WHERE `source_type` = 'stall';--> statement-breakpoint
DELETE FROM `ai_jobs` WHERE `type` = 'tag_energy';--> statement-breakpoint
UPDATE `settings` SET `claude_modules_off` = (SELECT json_group_array(`value`) FROM json_each(`settings`.`claude_modules_off`) WHERE `value` <> 'journal');--> statement-breakpoint
DROP TABLE `ai_usage`;--> statement-breakpoint
DROP TABLE `energy_log`;--> statement-breakpoint
DROP TABLE `focus_sessions`;--> statement-breakpoint
DROP TABLE `journal_entries`;--> statement-breakpoint
DROP TABLE `moods`;--> statement-breakpoint
DROP TABLE `solana_imports`;--> statement-breakpoint
DROP TABLE `stuck_logs`;--> statement-breakpoint
ALTER TABLE `money_shots` DROP COLUMN `model`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `evening_time`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `evening_on`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `mood_on`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `wind_down_on`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `wind_down_time`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `wind_down_done_on`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `now_task_id`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `now_task_date`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `ai_on`;--> statement-breakpoint
ALTER TABLE `settings` DROP COLUMN `ai_cap_cents`;--> statement-breakpoint
ALTER TABLE `tasks` DROP COLUMN `energy`;