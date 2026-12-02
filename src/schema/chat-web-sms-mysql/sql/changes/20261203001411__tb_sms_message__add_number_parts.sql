-- 客户短信第一期：发送记录补国际区号和国内号码。mcc、status_code、status_message、segments、price、currency 已存在，不重复添加。
-- 历史记录无法可靠拆分号码，新列允许为空；新发送由服务写入。不新增给客户看完整号码的打码字段。
-- 回滚：ALTER TABLE `tb_sms_message` DROP COLUMN `national_number`, DROP COLUMN `country_code`;

ALTER TABLE `tb_sms_message`
    ADD COLUMN `country_code` varchar(10) NULL COMMENT '国家/地区国际区号：不带 + 号，与接收号码的区号部分一致' AFTER `mcc`,
    ADD COLUMN `national_number` varchar(32) NULL COMMENT '国内号码：不含国际区号。库内保存完整号码，打码只在接口层处理，这里不新增展示用打码字段' AFTER `country_code`;
