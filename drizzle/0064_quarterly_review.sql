CREATE TABLE `review_answers` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`review_id` integer NOT NULL,
	`question_id` integer NOT NULL,
	`question` text NOT NULL,
	`position` integer NOT NULL,
	`goal_id` integer,
	`goal_name` text,
	`goal_period` text,
	`goal_figure` text,
	`answer` text NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`review_id`) REFERENCES `reviews`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `review_questions`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`goal_id`) REFERENCES `goals`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `review_answers_review_idx` ON `review_answers` (`review_id`);--> statement-breakpoint
CREATE TABLE `review_questions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`text` text NOT NULL,
	`per_goal` integer DEFAULT false NOT NULL,
	`position` integer NOT NULL,
	`archived` integer DEFAULT false NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
ALTER TABLE `reviews` ADD `finished_at` integer;--> statement-breakpoint
INSERT INTO `review_questions` (`text`, `per_goal`, `position`) VALUES
	('What went well?', false, 1),
	('What didn''t?', false, 2),
	('What did you learn?', false, 3),
	('What''s the number, what will you do each week, and what could stop it?', true, 4),
	('What will you stop doing?', false, 5);
