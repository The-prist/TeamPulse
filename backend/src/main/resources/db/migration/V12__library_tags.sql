-- 文件版本保存当时确认的标签。并发版本号只属于当前文件，回退历史时也只递增。
ALTER TABLE library_item
 ADD tags JSON NOT NULL DEFAULT (JSON_ARRAY()),
 ADD tag_version INT NOT NULL DEFAULT 0;

ALTER TABLE library_version
 ADD tags JSON NOT NULL DEFAULT (JSON_ARRAY());
