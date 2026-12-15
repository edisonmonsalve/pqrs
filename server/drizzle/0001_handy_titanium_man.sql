CREATE INDEX `case_responses_provider_message_idx` ON `case_responses` (`provider_message_id`(191));--> statement-breakpoint
CREATE INDEX `cases_classification_deadline_idx` ON `cases` (`classification_status`,`deadline_at`);--> statement-breakpoint
CREATE INDEX `cases_last_message_idx` ON `cases` (`last_message_id`(191));--> statement-breakpoint
CREATE INDEX `cases_thread_root_message_idx` ON `cases` (`thread_root_message_id`(191));--> statement-breakpoint
CREATE INDEX `email_messages_message_id_idx` ON `email_messages` (`message_id`(191));