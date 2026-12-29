-- 仅保存当前版本的建议和摘录。每次重新生成递增 generation，防止较慢的请求覆盖新结果。
CREATE TABLE library_insight (
 item_id CHAR(36) PRIMARY KEY,
 revision INT NOT NULL,
 generation BIGINT NOT NULL DEFAULT 1,
 result JSON NOT NULL,
 FOREIGN KEY (item_id) REFERENCES library_item(id) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4;
