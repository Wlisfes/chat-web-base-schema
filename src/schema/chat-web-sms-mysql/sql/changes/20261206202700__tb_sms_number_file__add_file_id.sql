-- 号码文件新增对外业务编号 file_id。已有记录先用主键补 16 位占位值，再改成非空并加唯一索引。
-- 测试库已提前执行过一次，迁移台账没有记录。线上 MySQL 不支持 ADD COLUMN IF NOT EXISTS，按 information_schema 判断后再加列和索引。
-- 回滚：ALTER TABLE `tb_sms_number_file` DROP INDEX `uk_tb_sms_number_file_file_id`, DROP COLUMN `file_id`;

DROP PROCEDURE IF EXISTS `sp_tb_sms_number_file_add_file_id`;

CREATE PROCEDURE `sp_tb_sms_number_file_add_file_id`()
BEGIN
    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.COLUMNS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_number_file'
          AND COLUMN_NAME = 'file_id'
    ) THEN
        ALTER TABLE `tb_sms_number_file`
            ADD COLUMN `file_id` varchar(16) NULL COMMENT '号码文件ID：固定16位字母数字，由服务端生成，不是对象键' AFTER `user_key_id`;
    END IF;

    UPDATE `tb_sms_number_file`
    SET `file_id` = LPAD(`key_id`, 16, '0')
    WHERE `file_id` IS NULL OR CHAR_LENGTH(`file_id`) = 0;

    IF NOT EXISTS (
        SELECT 1
        FROM information_schema.STATISTICS
        WHERE TABLE_SCHEMA = DATABASE()
          AND TABLE_NAME = 'tb_sms_number_file'
          AND INDEX_NAME = 'uk_tb_sms_number_file_file_id'
    ) THEN
        ALTER TABLE `tb_sms_number_file`
            ADD UNIQUE KEY `uk_tb_sms_number_file_file_id` (`file_id`);
    END IF;
END;

CALL `sp_tb_sms_number_file_add_file_id`();

DROP PROCEDURE IF EXISTS `sp_tb_sms_number_file_add_file_id`;

ALTER TABLE `tb_sms_number_file`
    MODIFY COLUMN `file_id` varchar(16) NOT NULL COMMENT '号码文件ID：固定16位字母数字，由服务端生成，不是对象键';
