-- 号码文件 ID 改为对象键末尾的 UUID。已有 16 位占位值从对象键回填，再放宽到 36 位。
-- 幂等：列已经是 36 位且没有 16 位占位值时不改数据。
-- 回滚：不回滚。36 位 UUID 无法无损收窄回 16 位。

UPDATE `tb_sms_number_file`
SET `file_id` = SUBSTRING_INDEX(`file_key`, '/', -1)
WHERE CHAR_LENGTH(`file_id`) = 16
  AND SUBSTRING_INDEX(`file_key`, '/', -1) REGEXP '^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$';

ALTER TABLE `tb_sms_number_file`
    MODIFY COLUMN `file_id` varchar(36) NOT NULL COMMENT '号码文件ID：对象键末尾的 UUID，不是表主键';
