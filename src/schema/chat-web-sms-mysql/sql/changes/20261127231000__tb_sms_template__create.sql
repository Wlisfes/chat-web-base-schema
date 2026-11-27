-- 新建 SMS 短信模板表：客户按应用提交模板，审核通过后才能用于发送。
-- 回滚：DROP TABLE IF EXISTS `tb_sms_template`;

CREATE TABLE IF NOT EXISTS `tb_sms_template` (
    `key_id` int NOT NULL AUTO_INCREMENT COMMENT '表主键',
    `user_key_id` int NOT NULL COMMENT 'CRM 客户主键',
    `app_key_id` int NOT NULL COMMENT 'SMS 短信应用主键',
    `template_id` varchar(16) NOT NULL COMMENT '短信模板ID',
    `template_name` varchar(64) NOT NULL COMMENT '模板名称',
    `type` varchar(32) NOT NULL COMMENT '短信应用类型：MRKT=营销短信（用于营销推广内容）；NTFY=通知短信（用于业务通知内容）；SOTP=验证码（用于一次性验证码）',
    `audit` varchar(32) NOT NULL COMMENT '短信模板审核状态：pending=待审核（已提交，尚未审核，不能用于发送）；passed=已通过（审核通过，可用于发送短信）；rejected=未通过（审核未通过，不能用于发送短信）；disabled=已禁用（已禁用，不能用于发送）',
    `content` varchar(1000) NOT NULL COMMENT '模板内容，变量使用 ${name}',
    `reject_reason` varchar(512) NULL COMMENT '审核驳回原因',
    `create_by` varchar(19) NOT NULL COMMENT '创建账号UID',
    `modify_by` varchar(19) NULL COMMENT '更新账号UID',
    `create_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) COMMENT '创建时间',
    `modify_time` datetime(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3) ON UPDATE CURRENT_TIMESTAMP(3) COMMENT '更新时间',
    PRIMARY KEY (`key_id`),
    UNIQUE KEY `uk_tb_sms_template_template_id` (`template_id`),
    KEY `idx_tb_sms_template_user_create_time` (`user_key_id`, `create_time`),
    KEY `idx_tb_sms_template_app_create_time` (`app_key_id`, `create_time`),
    KEY `idx_tb_sms_template_audit` (`audit`)
) ENGINE = InnoDB AUTO_INCREMENT = 1002001 DEFAULT CHARACTER SET = utf8mb4 COLLATE = utf8mb4_unicode_ci COMMENT = 'SMS 短信模板表';
