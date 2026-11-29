-- 短信模板补充富文本内容，并把发送内容改为 text。
-- 回滚：ALTER TABLE `tb_sms_template` DROP COLUMN `html_content`, MODIFY COLUMN `content` varchar(1000) NOT NULL COMMENT '模板内容，变量使用 ${name}';

ALTER TABLE `tb_sms_template`
    MODIFY COLUMN `content` text NOT NULL COMMENT '模板内容，变量使用 ${name}',
    ADD COLUMN `html_content` text NOT NULL COMMENT '模板富文本内容' AFTER `content`;
