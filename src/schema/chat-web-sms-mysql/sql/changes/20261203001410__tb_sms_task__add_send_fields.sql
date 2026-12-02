-- 客户短信第一期：任务补录入方式、整批变量、渲染长度、编码、单条计费条数、报价快照和失败原因。
-- 已有 source、plan_time、currency、amount、计数和 file_key/file_name 不重复添加。已有任务按 file_key 回填录入方式。
-- 回滚：ALTER TABLE `tb_sms_task` DROP COLUMN `failure_reason`, DROP COLUMN `quote_snapshot_json`, DROP COLUMN `billing_segments`, DROP COLUMN `encoding`, DROP COLUMN `rendered_length`, DROP COLUMN `variables_json`, DROP COLUMN `input_mode`;

ALTER TABLE `tb_sms_task`
    ADD COLUMN `input_mode` varchar(32) NULL COMMENT '短信任务录入方式：manual=手工录入（号码由调用方逐条提交，不写入任务行）；file=号码文件（号码来自已校验的号码文件，任务只存对象键和文件名）' AFTER `file_name`,
    ADD COLUMN `variables_json` text NULL COMMENT '整批变量：同一任务共用一组模板变量，没有按行不同变量' AFTER `input_mode`,
    ADD COLUMN `rendered_length` int NULL COMMENT '渲染后字符数：整批同一模板和同一组变量渲染后的字符数，不按行变化' AFTER `variables_json`,
    ADD COLUMN `encoding` varchar(16) NULL COMMENT '编码方式：GSM7=GSM7（纯英文、数字和常用符号）；UCS2=UCS2（包含中文、emoji 等非 GSM7 字符）' AFTER `rendered_length`,
    ADD COLUMN `billing_segments` int NULL COMMENT '单条计费条数：整批同一渲染结果按编码计算的计费条数，不是各发送记录 segments 之和；合计仍用 charge_count' AFTER `encoding`,
    ADD COLUMN `quote_snapshot_json` text NULL COMMENT '报价快照：创建任务时锁定的报价，多国家号码按区号或 MCC 分组存放，不建余额或统计仓' AFTER `billing_segments`,
    ADD COLUMN `failure_reason` varchar(1024) NULL COMMENT '任务失败原因：任务级失败说明，号码文件格式错误写在号码文件 error_message' AFTER `quote_snapshot_json`;

UPDATE `tb_sms_task`
SET `input_mode` = CASE
    WHEN `file_key` IS NOT NULL AND CHAR_LENGTH(`file_key`) > 0 THEN 'file'
    ELSE 'manual'
END
WHERE `input_mode` IS NULL;

ALTER TABLE `tb_sms_task`
    MODIFY COLUMN `input_mode` varchar(32) NOT NULL DEFAULT 'manual' COMMENT '短信任务录入方式：manual=手工录入（号码由调用方逐条提交，不写入任务行）；file=号码文件（号码来自已校验的号码文件，任务只存对象键和文件名）';
