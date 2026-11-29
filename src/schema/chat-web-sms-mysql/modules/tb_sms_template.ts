import { Column, Entity, Index } from 'typeorm'
import { ApiProperty } from '@nestjs/swagger'
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { DataBaseByAdapter, DataBaseByDto, defineEnumMetadata } from '@/utils'
import { TbSmsAppType, TbSmsAppTypeDefinition } from './tb_sms_app'

export enum TbSmsTemplateColumn {
    KEY_ID = 'key_id',
    USER_KEY_ID = 'user_key_id',
    APP_KEY_ID = 'app_key_id',
    TEMPLATE_ID = 'template_id',
    TEMPLATE_NAME = 'template_name',
    TYPE = 'type',
    AUDIT = 'audit',
    CONTENT = 'content',
    HTML_CONTENT = 'html_content',
    REJECT_REASON = 'reject_reason',
    CREATE_BY = 'create_by',
    MODIFY_BY = 'modify_by',
    CREATE_TIME = 'create_time',
    MODIFY_TIME = 'modify_time'
}

export enum TbSmsTemplateAudit {
    PENDING = 'pending',
    PASSED = 'passed',
    REJECTED = 'rejected',
    DISABLED = 'disabled'
}

export const TbSmsTemplateAuditDefinition = defineEnumMetadata(TbSmsTemplateAudit, '短信模板审核状态', {
    [TbSmsTemplateAudit.PENDING]: { label: '待审核', description: '已提交，尚未审核，不能用于发送', type: 'warning' },
    [TbSmsTemplateAudit.PASSED]: { label: '已通过', description: '审核通过，可用于发送短信', type: 'success' },
    [TbSmsTemplateAudit.REJECTED]: { label: '未通过', description: '审核未通过，不能用于发送短信', type: 'error' },
    [TbSmsTemplateAudit.DISABLED]: { label: '已禁用', description: '已禁用，不能用于发送', type: 'info' }
})

export class TbSmsTemplateDto extends DataBaseByDto {
    @ApiProperty({ description: 'CRM 客户主键', example: 10241000 })
    @IsInt({ message: '客户主键必须是整数' })
    @Min(1, { message: '客户主键必须大于0' })
    userKeyId: number

    @ApiProperty({ description: 'SMS 短信应用主键', example: 1002009 })
    @IsInt({ message: '短信应用主键必须是整数' })
    @Min(1, { message: '短信应用主键必须大于0' })
    appKeyId: number

    @ApiProperty({ description: '短信模板ID，固定16位字母数字', example: 'SMS202611270001' })
    @IsString({ message: '短信模板ID必须是字符串' })
    @IsNotEmpty({ message: '短信模板ID必填' })
    @MaxLength(16, { message: '短信模板ID长度不能超过16位' })
    templateId: string

    @ApiProperty({ description: '模板名称', example: '登录动态验证码' })
    @IsString({ message: '模板名称必须是字符串' })
    @IsNotEmpty({ message: '模板名称必填' })
    @MaxLength(64, { message: '模板名称长度不能超过64位' })
    templateName: string

    @ApiProperty({ description: TbSmsAppTypeDefinition.comment, enum: TbSmsAppType, enumName: 'TbSmsAppType' })
    @IsEnum(TbSmsAppType, { message: '短信类型格式错误' })
    type: TbSmsAppType

    @ApiProperty({ description: TbSmsTemplateAuditDefinition.comment, enum: TbSmsTemplateAudit, enumName: 'TbSmsTemplateAudit' })
    @IsEnum(TbSmsTemplateAudit, { message: '短信模板审核状态格式错误' })
    audit: TbSmsTemplateAudit

    @ApiProperty({ description: '模板内容，变量使用 ${name}', example: '您的验证码为 ${code}，5分钟内有效。' })
    @IsString({ message: '模板内容必须是字符串' })
    @IsNotEmpty({ message: '模板内容必填' })
    @MaxLength(1024, { message: '模板内容长度不能超过1024位' })
    content: string

    @ApiProperty({ description: '模板富文本内容', example: '<p>您的验证码为 ${code}，5分钟内有效。</p>' })
    @IsString({ message: '模板富文本内容必须是字符串' })
    @IsNotEmpty({ message: '模板富文本内容必填' })
    htmlContent: string

    @ApiProperty({ description: '审核驳回原因', required: false, example: '营销内容缺少退订说明' })
    @IsOptional()
    @IsString({ message: '审核驳回原因必须是字符串' })
    @MaxLength(512, { message: '审核驳回原因长度不能超过512位' })
    rejectReason: string
}

@Index('uk_tb_sms_template_template_id', ['templateId'], { unique: true })
@Index('idx_tb_sms_template_user_create_time', ['userKeyId', 'createTime'])
@Index('idx_tb_sms_template_app_create_time', ['appKeyId', 'createTime'])
@Index('idx_tb_sms_template_audit', ['audit'])
@Entity({ name: 'tb_sms_template', comment: 'SMS 短信模板表' })
export class TbSmsTemplate extends DataBaseByAdapter {
    @Column({ name: TbSmsTemplateColumn.USER_KEY_ID, type: 'int', nullable: false, comment: 'CRM 客户主键' })
    userKeyId: number

    @Column({ name: TbSmsTemplateColumn.APP_KEY_ID, type: 'int', nullable: false, comment: 'SMS 短信应用主键' })
    appKeyId: number

    @Column({ name: TbSmsTemplateColumn.TEMPLATE_ID, type: 'varchar', length: 16, nullable: false, comment: '短信模板ID' })
    templateId: string

    @Column({ name: TbSmsTemplateColumn.TEMPLATE_NAME, type: 'varchar', length: 64, nullable: false, comment: '模板名称' })
    templateName: string

    @Column({ name: TbSmsTemplateColumn.TYPE, type: 'varchar', length: 32, nullable: false, comment: TbSmsAppTypeDefinition.comment })
    type: TbSmsAppType

    @Column({
        name: TbSmsTemplateColumn.AUDIT,
        type: 'varchar',
        length: 32,
        nullable: false,
        comment: TbSmsTemplateAuditDefinition.comment
    })
    audit: TbSmsTemplateAudit

    @Column({ name: TbSmsTemplateColumn.CONTENT, type: 'text', nullable: false, comment: '模板内容，变量使用 ${name}' })
    content: string

    @Column({ name: TbSmsTemplateColumn.HTML_CONTENT, type: 'text', nullable: false, comment: '模板富文本内容' })
    htmlContent: string

    @Column({ name: TbSmsTemplateColumn.REJECT_REASON, type: 'varchar', length: 512, nullable: true, comment: '审核驳回原因' })
    rejectReason: string
}
