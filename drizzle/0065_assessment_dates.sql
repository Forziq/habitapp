ALTER TABLE `assessments` ADD `due_date` text;--> statement-breakpoint
ALTER TABLE `assessments` ADD `task_id` integer REFERENCES tasks(id) ON DELETE set null;