-- 短信模板补充富文本内容，并把发送内容改为 text。
-- 线上曾手工补过 html_content，但迁移台账没有记录。线上 MySQL 不支持 ADD COLUMN IF NOT EXISTS，按 information_schema 判断后再加列。
-- 回滚：ALTER TABLE `tb_sms_template` DROP COLUMN `html_content`, MODIFY COLUMN `content` varchar(1000) NOT NULL COMMENT '模板内容，变量使用 ${name}';

ALTER TABLE `tb_sms_template`
    MODIFY COLUMN `content` text NOT NULL COMMENT '模板内容，变量使用 ${name}';

DROP PROCEDURE IF EXISTS `sp_tb_sms_template_add_html_content`;

CREATE PROCEDURE `sp_tb_sms_template_add_html_content`()
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_template'
          AND COLUMN_NAME = 'html_content'
    ) THEN
        ALTER TABLE `tb_sms_template`
            ADD COLUMN `html_content` text NOT NULL COMMENT '模板富文本内容' AFTER `content`;
    END IF;
END;

CALL `sp_tb_sms_template_add_html_content`();

DROP PROCEDURE IF EXISTS `sp_tb_sms_template_add_html_content`;

ALTER TABLE `tb_sms_template`
    MODIFY COLUMN `html_content` text NOT NULL COMMENT '模板富文本内容';
