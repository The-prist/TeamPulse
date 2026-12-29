-- V7 fixed old rows, but later registrations continued to use the legacy role.
ALTER TABLE `user` ALTER COLUMN `role` SET DEFAULT 'employee';
UPDATE `user` SET `role` = 'employee' WHERE `role` = 'member';
