CREATE TABLE `case_reads` (
	`case_id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`read_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `case_reads_pk` PRIMARY KEY(`case_id`,`user_id`)
);
--> statement-breakpoint
ALTER TABLE `case_reads` ADD CONSTRAINT `case_reads_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_reads` ADD CONSTRAINT `case_reads_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;