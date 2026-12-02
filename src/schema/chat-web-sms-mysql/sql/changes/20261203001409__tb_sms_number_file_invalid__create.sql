-- 新建 SMS 短信号码文件无效样例表：只保留样例行，不是全量无效行。
-- 回滚：DROP TABLE IF EXISTS `tb_sms_number_file_invalid`;
CREATE TABLE IF NOT EXISTS `tb_sms_number_file_invalid` (
    `key_id` int NOT NULL AUTO_INCREMENT COMMENT '表主键',
    `file_key_id` int NOT NULL COMMENT '号码文件主键：对应 tb_sms_number_file.key_id，约定名 file_id',
    `row_number` int NOT NULL COMMENT '文件行号：从 1 开始',
    `raw_content` varchar(1024) NOT NULL COMMENT '无效行原文样例：超长由服务截断，不是全量无效行',
    `reason` varchar(512) NOT NULL COMMENT '无效原因',
    `create_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `modify_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (`key_id`),
    KEY `idx_tb_sms_number_file_invalid_file_row` (`file_key_id`, `row_number`)
) ENGINE = InnoDB AUTO_INCREMENT = 1002001 DEFAULT CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'SMS 短信号码文件无效样例表';
