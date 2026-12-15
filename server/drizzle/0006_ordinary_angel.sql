ALTER TABLE `case_assignments` DROP FOREIGN KEY `case_assignments_assigned_by_id_users_id_fk`;
--> statement-breakpoint
ALTER TABLE `case_assignments` MODIFY COLUMN `assigned_by_id` char(36);--> statement-breakpoint
ALTER TABLE `case_assignments` ADD CONSTRAINT `case_assignments_assigned_by_id_users_id_fk` FOREIGN KEY (`assigned_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;