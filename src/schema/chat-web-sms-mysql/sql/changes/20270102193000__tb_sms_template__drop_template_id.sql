-- 短信模板不再使用独立的模板编号列，删除 template_id 及唯一索引。
-- 按 information_schema 判断后再删，兼容已手工删列或不存在的环境。

DROP PROCEDURE IF EXISTS `sp_tb_sms_template_drop_template_id`;

CREATE PROCEDURE `sp_tb_sms_template_drop_template_id`()
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_template'
          AND INDEX_NAME = 'uk_tb_sms_template_template_id'
    ) THEN
        ALTER TABLE `tb_sms_template` DROP INDEX `uk_tb_sms_template_template_id`;
    END IF;

    IF EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_template'
          AND COLUMN_NAME = 'template_id'
    ) THEN
        ALTER TABLE `tb_sms_template` DROP COLUMN `template_id`;
    END IF;
END;

CALL `sp_tb_sms_template_drop_template_id`();

DROP PROCEDURE IF EXISTS `sp_tb_sms_template_drop_template_id`;

-- rollback:
-- ALTER TABLE `tb_sms_template` ADD COLUMN `template_id` varchar(16) NOT NULL COMMENT '短信模板ID' AFTER `user_key_id`;
-- ALTER TABLE `tb_sms_template` ADD UNIQUE KEY `uk_tb_sms_template_template_id` (`template_id`);
