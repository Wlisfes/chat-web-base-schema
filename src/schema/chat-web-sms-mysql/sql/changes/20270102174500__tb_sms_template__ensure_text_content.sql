-- 补齐短信模板纯文本列 text_content。
-- 20270102174100 在生产库执行 CHANGE COLUMN content 时失败：该库没有 content 列。
-- 该文件已记入 tb_sms_schema_migration，校验和不能再改，因此用新增量按实际列名收敛。
-- rollback:
-- 无。text_content 是当前建表脚本的正式列，不回退列名。

DROP PROCEDURE IF EXISTS `sp_tb_sms_template_ensure_text_content`;

CREATE PROCEDURE `sp_tb_sms_template_ensure_text_content`()
BEGIN
    IF EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_template'
          AND COLUMN_NAME = 'content'
    ) AND NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_template'
          AND COLUMN_NAME = 'text_content'
    ) THEN
        ALTER TABLE `tb_sms_template`
            CHANGE COLUMN `content` `text_content` text NOT NULL COMMENT '模板内容，变量使用 ${name}';
    ELSEIF NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_template'
          AND COLUMN_NAME = 'text_content'
    ) THEN
        ALTER TABLE `tb_sms_template`
            ADD COLUMN `text_content` text NOT NULL COMMENT '模板内容，变量使用 ${name}' AFTER `audit`;
    END IF;
END;

CALL `sp_tb_sms_template_ensure_text_content`();

DROP PROCEDURE IF EXISTS `sp_tb_sms_template_ensure_text_content`;

ALTER TABLE `tb_sms_template`
    MODIFY COLUMN `text_content` text NOT NULL COMMENT '模板内容，变量使用 ${name}';
