-- 短信模板不再绑定短信应用，删除应用主键及对应索引；类型改由模板自身维护。
ALTER TABLE `tb_sms_template` DROP INDEX `idx_tb_sms_template_app_create_time`;
ALTER TABLE `tb_sms_template` DROP COLUMN `app_key_id`;
ALTER TABLE `tb_sms_template` ADD INDEX `idx_tb_sms_template_type` (`type`);
ALTER TABLE `tb_sms_template`
    MODIFY COLUMN `type` varchar(32) NOT NULL COMMENT '模板类型：MRKT=营销短信（用于营销推广内容）；NTFY=通知短信（用于业务通知内容）；SOTP=验证码（用于一次性验证码）';

-- rollback:
-- ALTER TABLE `tb_sms_template` DROP INDEX `idx_tb_sms_template_type`;
-- ALTER TABLE `tb_sms_template` ADD COLUMN `app_key_id` int NOT NULL COMMENT 'SMS 短信应用主键' AFTER `user_key_id`;
-- ALTER TABLE `tb_sms_template` ADD INDEX `idx_tb_sms_template_app_create_time` (`app_key_id`, `create_time`);
