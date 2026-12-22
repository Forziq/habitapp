ALTER TABLE `settings` ADD `accent_slots` text DEFAULT '[]' NOT NULL;--> statement-breakpoint
-- The old accents become the new ones nearest to them. A colour Egor picked himself stays, in his first slot.
UPDATE `settings` SET `accent_slots` = json_array(json_object('colour', lower(`accent`), 'name', 'My colour'))
WHERE lower(`accent`) NOT IN ('#08716b', '#1f5fd1', '#6a3fc9', '#b3367a', '#44515a');
--> statement-breakpoint
UPDATE `settings` SET `accent` = CASE lower(`accent`)
  WHEN '#08716b' THEN '#0369a1'
  WHEN '#1f5fd1' THEN '#4f46e5'
  WHEN '#6a3fc9' THEN '#7c3aed'
  WHEN '#b3367a' THEN '#a8219a'
  WHEN '#44515a' THEN '#334155'
  ELSE lower(`accent`)
END;
