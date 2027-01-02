-- 短信模板纯文本内容字段由 content 改名为 text_content，与富文本 html_content 成对。
ALTER TABLE `tb_sms_template` CHANGE COLUMN `content` `text_content` text NOT NULL COMMENT '模板内容，变量使用 ${name}';

-- rollback:
-- ALTER TABLE `tb_sms_template` CHANGE COLUMN `text_content` `content` text NOT NULL COMMENT '模板内容，变量使用 ${name}';
