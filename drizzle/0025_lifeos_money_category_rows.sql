CREATE TABLE `money_categories` (
	`key` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`help` text NOT NULL,
	`icon` text NOT NULL,
	`tone` text DEFAULT 'slate' NOT NULL,
	`sort_order` integer NOT NULL,
	`archived_at` integer,
	`created_at` integer DEFAULT (unixepoch('subsec') * 1000) NOT NULL
);
--> statement-breakpoint
-- The usual ones, with the keys entries have already. "other" stays last.
INSERT INTO `money_categories` (`key`, `name`, `help`, `icon`, `tone`, `sort_order`) VALUES
	('groceries', 'Groceries', 'Supermarkets and food to cook.', 'basket', 'cobalt', 1),
	('eating_out', 'Eating out', 'Cafés, restaurants, takeaways, pubs, a shop''s lunch.', 'meal', 'violet', 2),
	('shopping', 'Shopping', 'Clothes, things for the house, gifts, electronics.', 'bag', 'berry', 3),
	('transport', 'Transport', 'Buses, trains, taxis, fuel.', 'bus', 'lagoon', 4),
	('subscriptions', 'Subscriptions', 'What renews by itself.', 'repeat', 'slate', 5),
	('health', 'Health', 'Pharmacy, doctor, gym by the visit.', 'heart', 'slate', 6),
	('fun', 'Fun', 'Cinema, concerts, games, trips.', 'ticket', 'slate', 7),
	('family', 'Family', 'Money sent to family.', 'house', 'slate', 8),
	('friends', 'Friends', 'Money sent to friends.', 'people', 'slate', 9),
	('web_tools', 'Web and tools', 'Domains, hosting and credit for online tools, when it doesn''t renew by itself.', 'globe', 'slate', 10),
	('fees', 'Fees and documents', 'Bank and card fees, registrations, ID photos and other paperwork.', 'document', 'slate', 11),
	('investing', 'Investing', 'Crypto, shares, money put into a trading account.', 'chart', 'slate', 12),
	('other', 'Other', 'Known, but none of the others. Only as a last resort.', 'receipt', 'slate', 1000);
