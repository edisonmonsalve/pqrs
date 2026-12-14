CREATE TABLE `alerts` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`threshold` varchar(20) NOT NULL,
	`dedupe_key` varchar(160) NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'PENDING',
	`sent_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `alerts_id` PRIMARY KEY(`id`),
	CONSTRAINT `alerts_dedupe_uq` UNIQUE(`dedupe_key`),
	CONSTRAINT `alerts_threshold_chk` CHECK(`alerts`.`threshold` in ('70', '100', 'OVERDUE'))
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` char(36) NOT NULL,
	`email_message_id` char(36) NOT NULL,
	`filename` varchar(255) NOT NULL,
	`content_type` varchar(120) NOT NULL,
	`size_bytes` bigint unsigned NOT NULL,
	`storage_key` varchar(512) NOT NULL,
	`sha256` char(64) NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `attachments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `audit_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`actor_user_id` char(36),
	`actor_role` varchar(32),
	`action` varchar(64) NOT NULL,
	`entity_type` varchar(64) NOT NULL,
	`entity_id` varchar(64),
	`before_json` json,
	`after_json` json,
	`ip` varchar(45),
	`user_agent` varchar(512),
	`request_id` varchar(100),
	`occurred_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `audit_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `case_assignments` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`assignee_id` char(36) NOT NULL,
	`assigned_by_id` char(36) NOT NULL,
	`reason` varchar(500),
	`assigned_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`unassigned_at` datetime(3),
	CONSTRAINT `case_assignments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `case_events` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`case_id` char(36) NOT NULL,
	`event_type` varchar(64) NOT NULL,
	`actor_user_id` char(36),
	`actor_role` varchar(32),
	`occurred_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`before_json` json,
	`after_json` json,
	`metadata_json` json,
	`ip` varchar(45),
	`user_agent` varchar(512),
	`request_id` varchar(100),
	`hash` char(64),
	`prev_hash` char(64),
	CONSTRAINT `case_events_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `case_notes` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`author_id` char(36) NOT NULL,
	`body` text NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `case_notes_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `case_responses` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`author_id` char(36) NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'DRAFT',
	`subject` varchar(500) NOT NULL,
	`body_text` longtext,
	`body_html` longtext,
	`recipients_json` json NOT NULL,
	`cc_json` json,
	`approved_by_id` char(36),
	`approved_at` datetime(3),
	`sent_at` datetime(3),
	`provider_message_id` varchar(998),
	`failure_reason` text,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `case_responses_id` PRIMARY KEY(`id`),
	CONSTRAINT `case_responses_status_chk` CHECK(`case_responses`.`status` in ('DRAFT', 'PENDING_APPROVAL', 'SENT', 'FAILED'))
);
--> statement-breakpoint
CREATE TABLE `cases` (
	`id` char(36) NOT NULL,
	`radicado` varchar(32),
	`provisional_radicado` varchar(32),
	`client_id` char(36),
	`pqr_type_id` char(36),
	`status` varchar(32) NOT NULL DEFAULT 'RADICADA',
	`classification_status` varchar(20) NOT NULL DEFAULT 'PENDING',
	`origin` varchar(20) NOT NULL DEFAULT 'EMAIL',
	`assignee_id` char(36),
	`subject` varchar(500) NOT NULL,
	`sender_email` varchar(254) NOT NULL,
	`sender_name` varchar(160),
	`received_at` datetime(3) NOT NULL,
	`date_header` datetime(3) NOT NULL,
	`deadline_at` datetime(3),
	`internal_goal_at` datetime(3),
	`closed_at` datetime(3),
	`reopened_at` datetime(3),
	`last_message_id` varchar(998),
	`thread_root_message_id` varchar(998),
	`thread_root_hash` char(64),
	`version` int unsigned NOT NULL DEFAULT 0,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `cases_id` PRIMARY KEY(`id`),
	CONSTRAINT `cases_radicado_uq` UNIQUE(`radicado`),
	CONSTRAINT `cases_provisional_radicado_uq` UNIQUE(`provisional_radicado`),
	CONSTRAINT `cases_status_chk` CHECK(`cases`.`status` in ('RADICADA', 'ASIGNADA', 'EN_GESTION', 'RESPONDIDA', 'CERRADA', 'REABIERTA')),
	CONSTRAINT `cases_classification_chk` CHECK(`cases`.`classification_status` in ('PENDING', 'CLASSIFIED')),
	CONSTRAINT `cases_origin_chk` CHECK(`cases`.`origin` in ('EMAIL', 'MANUAL', 'MIGRATED'))
);
--> statement-breakpoint
CREATE TABLE `clients` (
	`id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`code` varchar(12) NOT NULL,
	`radicado_format` varchar(64) NOT NULL DEFAULT '{prefix}-{year}-{seq:6}',
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `clients_id` PRIMARY KEY(`id`),
	CONSTRAINT `clients_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `data_access_logs` (
	`id` bigint unsigned AUTO_INCREMENT NOT NULL,
	`user_id` char(36),
	`case_id` char(36),
	`action` varchar(64) NOT NULL,
	`fields_json` json,
	`ip` varchar(45),
	`user_agent` varchar(512),
	`occurred_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `data_access_logs_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `email_messages` (
	`id` char(36) NOT NULL,
	`case_id` char(36) NOT NULL,
	`mailbox_id` char(36),
	`direction` varchar(12) NOT NULL,
	`message_id` varchar(998) NOT NULL,
	`message_id_hash` char(64) NOT NULL,
	`fingerprint` char(64) NOT NULL,
	`in_reply_to` varchar(998),
	`references_header` text,
	`from_email` varchar(254) NOT NULL,
	`from_name` varchar(160),
	`to_json` json NOT NULL,
	`cc_json` json,
	`subject` varchar(500) NOT NULL,
	`sent_at` datetime(3),
	`received_at` datetime(3),
	`body_text` longtext,
	`body_html` longtext,
	`raw_path` varchar(512),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `email_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `email_messages_mailbox_message_uq` UNIQUE(`mailbox_id`,`message_id_hash`),
	CONSTRAINT `email_messages_direction_chk` CHECK(`email_messages`.`direction` in ('INBOUND', 'OUTBOUND'))
);
--> statement-breakpoint
CREATE TABLE `holidays` (
	`date` date NOT NULL,
	`name` varchar(120) NOT NULL,
	`year` int NOT NULL,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `holidays_date` PRIMARY KEY(`date`)
);
--> statement-breakpoint
CREATE TABLE `mailboxes` (
	`id` char(36) NOT NULL,
	`name` varchar(120) NOT NULL,
	`email` varchar(254) NOT NULL,
	`purpose` varchar(32) NOT NULL DEFAULT 'PQR',
	`active` boolean NOT NULL DEFAULT true,
	`uid_validity` bigint unsigned NOT NULL DEFAULT 0,
	`last_uid` bigint unsigned NOT NULL DEFAULT 0,
	`last_synced_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `mailboxes_id` PRIMARY KEY(`id`),
	CONSTRAINT `mailboxes_email_uq` UNIQUE(`email`)
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`case_id` char(36),
	`type` varchar(64) NOT NULL,
	`title` varchar(200) NOT NULL,
	`body` text,
	`read_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `outbox_messages` (
	`id` char(36) NOT NULL,
	`type` varchar(64) NOT NULL,
	`payload_json` json NOT NULL,
	`status` varchar(20) NOT NULL DEFAULT 'PENDING',
	`available_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`attempts` int unsigned NOT NULL DEFAULT 0,
	`last_error` text,
	`processed_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `outbox_messages_id` PRIMARY KEY(`id`),
	CONSTRAINT `outbox_status_chk` CHECK(`outbox_messages`.`status` in ('PENDING', 'PROCESSING', 'SENT', 'FAILED', 'DEAD'))
);
--> statement-breakpoint
CREATE TABLE `pqr_types` (
	`id` char(36) NOT NULL,
	`code` varchar(32) NOT NULL,
	`name` varchar(120) NOT NULL,
	`description` text,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `pqr_types_id` PRIMARY KEY(`id`),
	CONSTRAINT `pqr_types_code_uq` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `radicado_sequences` (
	`client_id` char(36) NOT NULL,
	`year` int NOT NULL,
	`last_value` int unsigned NOT NULL DEFAULT 0,
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `radicado_sequences_pk` PRIMARY KEY(`client_id`,`year`)
);
--> statement-breakpoint
CREATE TABLE `refresh_tokens` (
	`id` char(36) NOT NULL,
	`user_id` char(36) NOT NULL,
	`token_hash` char(64) NOT NULL,
	`expires_at` datetime(3) NOT NULL,
	`revoked_at` datetime(3),
	`replaced_by_token_hash` char(64),
	`user_agent` varchar(512),
	`ip` varchar(45),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	CONSTRAINT `refresh_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `refresh_tokens_hash_uq` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `response_templates` (
	`id` char(36) NOT NULL,
	`client_id` char(36),
	`pqr_type_id` char(36),
	`name` varchar(160) NOT NULL,
	`subject` varchar(500) NOT NULL,
	`body` longtext NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `response_templates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `settings` (
	`key` varchar(80) NOT NULL,
	`value_json` json NOT NULL,
	`updated_by_id` char(36),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `settings_key` PRIMARY KEY(`key`)
);
--> statement-breakpoint
CREATE TABLE `sla_rules` (
	`id` char(36) NOT NULL,
	`client_id` char(36) NOT NULL,
	`pqr_type_id` char(36) NOT NULL,
	`business_days` int unsigned NOT NULL,
	`internal_goal_days` int unsigned NOT NULL DEFAULT 2,
	`valid_from` date NOT NULL,
	`valid_to` date,
	`active` boolean NOT NULL DEFAULT true,
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `sla_rules_id` PRIMARY KEY(`id`),
	CONSTRAINT `sla_rules_client_type_from_uq` UNIQUE(`client_id`,`pqr_type_id`,`valid_from`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` char(36) NOT NULL,
	`email` varchar(254) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`full_name` varchar(160) NOT NULL,
	`role` varchar(32) NOT NULL,
	`active` boolean NOT NULL DEFAULT true,
	`token_version` int NOT NULL DEFAULT 0,
	`last_login_at` datetime(3),
	`created_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
	`updated_at` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3),
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_email_uq` UNIQUE(`email`),
	CONSTRAINT `users_role_chk` CHECK(`users`.`role` in ('AUXILIAR', 'COORDINADOR', 'ADMINISTRADOR', 'AUDITOR'))
);
--> statement-breakpoint
ALTER TABLE `alerts` ADD CONSTRAINT `alerts_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_email_message_id_email_messages_id_fk` FOREIGN KEY (`email_message_id`) REFERENCES `email_messages`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `audit_events` ADD CONSTRAINT `audit_events_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_assignments` ADD CONSTRAINT `case_assignments_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_assignments` ADD CONSTRAINT `case_assignments_assignee_id_users_id_fk` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_assignments` ADD CONSTRAINT `case_assignments_assigned_by_id_users_id_fk` FOREIGN KEY (`assigned_by_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_events` ADD CONSTRAINT `case_events_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_events` ADD CONSTRAINT `case_events_actor_user_id_users_id_fk` FOREIGN KEY (`actor_user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_notes` ADD CONSTRAINT `case_notes_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_notes` ADD CONSTRAINT `case_notes_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_responses` ADD CONSTRAINT `case_responses_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_responses` ADD CONSTRAINT `case_responses_author_id_users_id_fk` FOREIGN KEY (`author_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `case_responses` ADD CONSTRAINT `case_responses_approved_by_id_users_id_fk` FOREIGN KEY (`approved_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cases` ADD CONSTRAINT `cases_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cases` ADD CONSTRAINT `cases_pqr_type_id_pqr_types_id_fk` FOREIGN KEY (`pqr_type_id`) REFERENCES `pqr_types`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `cases` ADD CONSTRAINT `cases_assignee_id_users_id_fk` FOREIGN KEY (`assignee_id`) REFERENCES `users`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `data_access_logs` ADD CONSTRAINT `data_access_logs_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `data_access_logs` ADD CONSTRAINT `data_access_logs_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_messages` ADD CONSTRAINT `email_messages_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `email_messages` ADD CONSTRAINT `email_messages_mailbox_id_mailboxes_id_fk` FOREIGN KEY (`mailbox_id`) REFERENCES `mailboxes`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_case_id_cases_id_fk` FOREIGN KEY (`case_id`) REFERENCES `cases`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `radicado_sequences` ADD CONSTRAINT `radicado_sequences_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_user_id_users_id_fk` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `response_templates` ADD CONSTRAINT `response_templates_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `response_templates` ADD CONSTRAINT `response_templates_pqr_type_id_pqr_types_id_fk` FOREIGN KEY (`pqr_type_id`) REFERENCES `pqr_types`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `settings` ADD CONSTRAINT `settings_updated_by_id_users_id_fk` FOREIGN KEY (`updated_by_id`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sla_rules` ADD CONSTRAINT `sla_rules_client_id_clients_id_fk` FOREIGN KEY (`client_id`) REFERENCES `clients`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `sla_rules` ADD CONSTRAINT `sla_rules_pqr_type_id_pqr_types_id_fk` FOREIGN KEY (`pqr_type_id`) REFERENCES `pqr_types`(`id`) ON DELETE restrict ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `alerts_case_idx` ON `alerts` (`case_id`);--> statement-breakpoint
CREATE INDEX `attachments_message_idx` ON `attachments` (`email_message_id`);--> statement-breakpoint
CREATE INDEX `audit_events_actor_idx` ON `audit_events` (`actor_user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `audit_events_entity_idx` ON `audit_events` (`entity_type`,`entity_id`);--> statement-breakpoint
CREATE INDEX `case_assignments_case_idx` ON `case_assignments` (`case_id`);--> statement-breakpoint
CREATE INDEX `case_assignments_assignee_idx` ON `case_assignments` (`assignee_id`);--> statement-breakpoint
CREATE INDEX `case_events_case_idx` ON `case_events` (`case_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `case_events_actor_idx` ON `case_events` (`actor_user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `case_notes_case_idx` ON `case_notes` (`case_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `case_responses_case_idx` ON `case_responses` (`case_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `cases_status_deadline_idx` ON `cases` (`status`,`deadline_at`);--> statement-breakpoint
CREATE INDEX `cases_assignee_status_idx` ON `cases` (`assignee_id`,`status`);--> statement-breakpoint
CREATE INDEX `cases_client_idx` ON `cases` (`client_id`);--> statement-breakpoint
CREATE INDEX `cases_pqr_type_idx` ON `cases` (`pqr_type_id`);--> statement-breakpoint
CREATE INDEX `cases_deadline_idx` ON `cases` (`deadline_at`);--> statement-breakpoint
CREATE INDEX `cases_internal_goal_idx` ON `cases` (`internal_goal_at`);--> statement-breakpoint
CREATE INDEX `cases_received_idx` ON `cases` (`received_at`);--> statement-breakpoint
CREATE INDEX `cases_thread_root_idx` ON `cases` (`thread_root_hash`);--> statement-breakpoint
CREATE INDEX `data_access_user_idx` ON `data_access_logs` (`user_id`,`occurred_at`);--> statement-breakpoint
CREATE INDEX `email_messages_case_idx` ON `email_messages` (`case_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `email_messages_fingerprint_idx` ON `email_messages` (`mailbox_id`,`fingerprint`);--> statement-breakpoint
CREATE INDEX `holidays_year_idx` ON `holidays` (`year`);--> statement-breakpoint
CREATE INDEX `notifications_user_idx` ON `notifications` (`user_id`,`read_at`);--> statement-breakpoint
CREATE INDEX `outbox_status_available_idx` ON `outbox_messages` (`status`,`available_at`);--> statement-breakpoint
CREATE INDEX `refresh_tokens_user_idx` ON `refresh_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `refresh_tokens_expires_idx` ON `refresh_tokens` (`expires_at`);--> statement-breakpoint
CREATE INDEX `response_templates_lookup_idx` ON `response_templates` (`client_id`,`pqr_type_id`);--> statement-breakpoint
CREATE INDEX `sla_rules_lookup_idx` ON `sla_rules` (`client_id`,`pqr_type_id`,`active`);--> statement-breakpoint
CREATE INDEX `users_role_idx` ON `users` (`role`);