ALTER TABLE `tb_storage_file`
    ADD COLUMN `source` varchar(64) NULL COMMENT '来源服务：记录文件由哪个服务的接口存入' AFTER `bucket`,
    ADD KEY `idx_tb_storage_file_source_create_time` (`source`, `create_time`);
