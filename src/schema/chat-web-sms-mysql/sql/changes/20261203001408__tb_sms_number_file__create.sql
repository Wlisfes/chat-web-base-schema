-- 新建 SMS 短信号码文件表：只存对象键和校验统计，文件内容与号码不进数据库。
-- 回滚：DROP TABLE IF EXISTS `tb_sms_number_file`;
CREATE TABLE IF NOT EXISTS `tb_sms_number_file` (
    `key_id` int NOT NULL AUTO_INCREMENT COMMENT '表主键',
    `user_key_id` int NOT NULL COMMENT 'CRM 客户主键：由服务端从 token 写入，不由调用方传入',
    `file_name` varchar(255) NOT NULL COMMENT '号码文件名',
    `file_key` varchar(128) NOT NULL COMMENT '号码文件对象键：文件内容不进数据库，与任务 file_key 使用同一键',
    `file_size` int NOT NULL COMMENT '文件字节数',
    `status` varchar(32) NOT NULL DEFAULT 'parsing' COMMENT '号码文件状态：parsing=解析中（正在读取对象存储文件并统计号码）；validated=已校验（格式通过，可用于创建发送任务）；format_error=格式错误（超过 50 万行或文件不可读，不能用于发送）',
    `valid_count` int NOT NULL DEFAULT 0 COMMENT '可用于发送的号码条数',
    `invalid_count` int NOT NULL DEFAULT 0 COMMENT '无效号码条数：全量无效行不落库，样例见 tb_sms_number_file_invalid',
    `duplicate_count` int NOT NULL DEFAULT 0 COMMENT '重复号码条数：不写入发送记录',
    `total_count` int NOT NULL DEFAULT 0 COMMENT '文件总行数：含有效、无效和重复',
    `error_message` varchar(512) NULL COMMENT '格式错误原因：例如超过 50 万行、文件不可读；校验通过时为空',
    `create_by` varchar(19) NOT NULL COMMENT '创建账号UID',
    `modify_by` varchar(19) NULL COMMENT '更新账号UID',
    `create_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `modify_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (`key_id`),
    UNIQUE KEY `uk_tb_sms_number_file_file_key` (`file_key`),
    KEY `idx_tb_sms_number_file_user_create_time` (`user_key_id`, `create_time`),
    KEY `idx_tb_sms_number_file_status` (`status`)
) ENGINE = InnoDB AUTO_INCREMENT = 1002001 DEFAULT CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'SMS 短信号码文件表';
