CREATE TABLE library_item (
 id CHAR(36) PRIMARY KEY, space_key VARCHAR(32) NOT NULL,
 parent_id VARCHAR(36) NOT NULL DEFAULT '', owner_id BIGINT NOT NULL,
 name VARCHAR(150) NOT NULL, kind VARCHAR(12) NOT NULL,
 category VARCHAR(60) NOT NULL DEFAULT '', manual BOOLEAN NOT NULL DEFAULT FALSE,
 bytes_count INT NOT NULL DEFAULT 0, original MEDIUMBLOB,
 revision INT NOT NULL DEFAULT 1,
 updated_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
 UNIQUE KEY ux_library_path (space_key,parent_id,name)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE library_passage (
 item_id CHAR(36) NOT NULL, seq INT NOT NULL,
 locator VARCHAR(64) NOT NULL, body TEXT NOT NULL, entities TEXT NOT NULL,
 PRIMARY KEY (item_id,seq),
 FOREIGN KEY (item_id) REFERENCES library_item(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;

CREATE TABLE library_link (
 item_id CHAR(36) NOT NULL, target_kind VARCHAR(12) NOT NULL, target_id BIGINT NOT NULL,
 PRIMARY KEY(item_id,target_kind,target_id), KEY ix_link(target_kind,target_id),
 FOREIGN KEY (item_id) REFERENCES library_item(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
