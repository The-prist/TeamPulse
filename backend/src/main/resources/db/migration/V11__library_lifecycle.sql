ALTER TABLE library_item
 ADD trash_at DATETIME NULL,
 ADD trash_slot CHAR(36) NOT NULL DEFAULT '',
 ADD digest BINARY(32) GENERATED ALWAYS AS (UNHEX(SHA2(original,256))) STORED,
 DROP INDEX ux_library_path,
 ADD UNIQUE KEY ux_library_path(space_key,parent_id,name,trash_slot),
 ADD KEY ix_library_digest(space_key,trash_at,digest);

CREATE TABLE library_version (
 item_id CHAR(36) NOT NULL, revision INT NOT NULL,
 name VARCHAR(150) NOT NULL, category VARCHAR(60) NOT NULL, manual BOOLEAN NOT NULL,
 bytes_count INT NOT NULL, original MEDIUMBLOB NOT NULL,
 saved_at DATETIME NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(item_id,revision),
 FOREIGN KEY(item_id) REFERENCES library_item(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
