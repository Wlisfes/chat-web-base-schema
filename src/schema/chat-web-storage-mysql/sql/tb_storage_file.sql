CREATE TABLE IF NOT EXISTS `tb_storage_file` (
    `key_id` int NOT NULL AUTO_INCREMENT COMMENT '表主键',
    `file_id` varchar(36) NOT NULL COMMENT '文件ID：对象键末尾的 UUID，不是表主键',
    `file_name` varchar(255) NULL COMMENT '文件名：调用方传入的原始文件名；预签名上传未提供是为空',
    `file_key` varchar(1024) NOT NULL COMMENT '对象键：目录前缀加随机 UUID 生成，文件内容不进数据库',
    `file_size` int NULL COMMENT '文件字节数；预签名上传时为空，未写入数据库',
    `bucket` varchar(64) NOT NULL COMMENT '存储桶',
    `source` varchar(64) NULL COMMENT '来源服务：记录文件由哪个服务的接口存入',
    `create_by` varchar(19) NOT NULL COMMENT '创建账号UID',
    `modify_by` varchar(19) NULL COMMENT '更新账号UID',
    `create_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `modify_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (`key_id`),
    UNIQUE KEY `uk_tb_storage_file_file_id` (`file_id`),
    UNIQUE KEY `uk_tb_storage_file_file_key` (`file_key`),
    KEY `idx_tb_storage_file_bucket_create_time` (`bucket`, `create_time`),
    KEY `idx_tb_storage_file_source_create_time` (`source`, `create_time`)
) ENGINE = InnoDB AUTO_INCREMENT = 1003001 DEFAULT CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'Storage 存储文件表';
