CREATE TABLE `money_entries` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`list_id` integer NOT NULL,
	`kind` text NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`date` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`subscription_id` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`list_id`) REFERENCES `money_lists`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`subscription_id`) REFERENCES `subscriptions`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `money_entries_date_idx` ON `money_entries` (`date`);--> statement-breakpoint
CREATE INDEX `money_entries_list_idx` ON `money_entries` (`list_id`,`date`);--> statement-breakpoint
CREATE TABLE `money_lists` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`colour` text NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`archived_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`list_id` integer NOT NULL,
	`amount_minor` integer NOT NULL,
	`currency` text DEFAULT 'EUR' NOT NULL,
	`cadence` text NOT NULL,
	`next_renewal` text NOT NULL,
	`anchor_day` integer NOT NULL,
	`remind` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL,
	`updated_at` integer NOT NULL,
	`deleted_at` integer,
	FOREIGN KEY (`list_id`) REFERENCES `money_lists`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `subscriptions_renewal_idx` ON `subscriptions` (`next_renewal`);--> statement-breakpoint
-- One list to begin with, so the first entry needs no setting up.
INSERT INTO `money_lists` (`name`, `colour`, `sort_order`) VALUES ('Personal', 'cobalt', 1);
