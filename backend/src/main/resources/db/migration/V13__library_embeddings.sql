-- The passage itself is the durable work queue. Existing rows start pending.
-- A finished or exhausted model is skipped until the model or passage changes.
ALTER TABLE library_passage
 ADD embedding_epoch BIGINT NOT NULL DEFAULT 0,
 ADD prewarm_model CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NULL,
 ADD prewarm_failures TINYINT UNSIGNED NOT NULL DEFAULT 0,
 ADD prewarm_due DATETIME(6) NULL DEFAULT CURRENT_TIMESTAMP(6),
 ADD KEY ix_library_prewarm (prewarm_model,prewarm_due);

UPDATE library_passage p JOIN library_item f ON f.id=p.item_id
 SET p.prewarm_due=NULL WHERE f.trash_at IS NOT NULL;

CREATE TABLE library_embedding (
 item_id CHAR(36) NOT NULL, seq INT NOT NULL,
 fragment_hash BINARY(32) NOT NULL,
 revision INT NOT NULL, model_id CHAR(64) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,
 dimensions SMALLINT UNSIGNED NOT NULL, vector_data BLOB NOT NULL,
 PRIMARY KEY (item_id,seq,fragment_hash),
 FOREIGN KEY (item_id,seq) REFERENCES library_passage(item_id,seq) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
