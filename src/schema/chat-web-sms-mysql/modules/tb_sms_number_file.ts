import { Column, Entity, Index } from 'typeorm'
import { ApiProperty } from '@nestjs/swagger'
import { IsEnum, IsInt, IsNotEmpty, IsOptional, IsString, MaxLength, Min } from 'class-validator'
import { DataBaseByAdapter, DataBaseByDto, defineEnumMetadata } from '@/utils'

export enum TbSmsNumberFileColumn {
    KEY_ID = 'key_id',
    USER_KEY_ID = 'user_key_id',
    FILE_ID = 'file_id',
    FILE_NAME = 'file_name',
    FILE_KEY = 'file_key',
    FILE_SIZE = 'file_size',
    STATUS = 'status',
    VALID_COUNT = 'valid_count',
    INVALID_COUNT = 'invalid_count',
    DUPLICATE_COUNT = 'duplicate_count',
    TOTAL_COUNT = 'total_count',
    ERROR_MESSAGE = 'error_message',
    CREATE_BY = 'create_by',
    MODIFY_BY = 'modify_by',
    CREATE_TIME = 'create_time',
    MODIFY_TIME = 'modify_time'
}

/** 号码文件只存对象键和校验统计，文件内容与号码不进数据库。 */
export enum TbSmsNumberFileStatus {
    PARSING = 'parsing',
    VALIDATED = 'validated',
    FORMAT_ERROR = 'format_error'
}

export const TbSmsNumberFileStatusDefinition = defineEnumMetadata(TbSmsNumberFileStatus, '号码文件状态', {
    [TbSmsNumberFileStatus.PARSING]: { label: '解析中', description: '正在读取对象存储文件并统计号码', type: 'info' },
    [TbSmsNumberFileStatus.VALIDATED]: { label: '已校验', description: '格式通过，可用于创建发送任务', type: 'success' },
    [TbSmsNumberFileStatus.FORMAT_ERROR]: {
        label: '格式错误',
        description: '超过 50 万行或文件不可读，不能用于发送',
        type: 'error'
    }
})

export class TbSmsNumberFileDto extends DataBaseByDto {
    @ApiProperty({ description: 'CRM 客户主键：由服务端从 token 写入，不由调用方传入', example: 10241010 })
    @IsInt({ message: '客户主键必须是整数' })
    @Min(1, { message: '客户主键必须大于0' })
    userKeyId: number

    @ApiProperty({ description: '号码文件ID，取对象键末尾的 UUID', example: '680b5a6e-6054-42ea-a3f7-e9032630471b' })
    @IsString({ message: '号码文件ID必须是字符串' })
    @IsNotEmpty({ message: '号码文件ID必填' })
    @MaxLength(36, { message: '号码文件ID长度不能超过36位' })
    fileId: string

    @ApiProperty({ description: '号码文件名', example: 'numbers.csv' })
    @IsString({ message: '号码文件名必须是字符串' })
    @IsNotEmpty({ message: '号码文件名必填' })
    @MaxLength(255, { message: '号码文件名长度不能超过255位' })
    fileName: string

    @ApiProperty({
        description: '号码文件对象键：文件内容不进数据库，与任务 file_key 使用同一键',
        example: 'sms/sheet/20261203/numbers.csv'
    })
    @IsString({ message: '号码文件对象键必须是字符串' })
    @IsNotEmpty({ message: '号码文件对象键必填' })
    @MaxLength(128, { message: '号码文件对象键长度不能超过128位' })
    fileKey: string

    @ApiProperty({ description: '文件字节数', example: 20480 })
    @IsInt({ message: '文件字节数必须是整数' })
    @Min(0, { message: '文件字节数不能小于0' })
    fileSize: number

    @ApiProperty({
        description: TbSmsNumberFileStatusDefinition.comment,
        enum: TbSmsNumberFileStatus,
        enumName: 'TbSmsNumberFileStatus',
        example: TbSmsNumberFileStatus.VALIDATED
    })
    @IsEnum(TbSmsNumberFileStatus, { message: '号码文件状态格式错误' })
    status: TbSmsNumberFileStatus

    @ApiProperty({ description: '可用于发送的号码条数', example: 100 })
    @IsInt({ message: '有效条数必须是整数' })
    @Min(0, { message: '有效条数不能小于0' })
    validCount: number

    @ApiProperty({ description: '无效号码条数：全量无效行不落库，样例见无效样例表', example: 2 })
    @IsInt({ message: '无效条数必须是整数' })
    @Min(0, { message: '无效条数不能小于0' })
    invalidCount: number

    @ApiProperty({ description: '重复号码条数：不写入发送记录', example: 1 })
    @IsInt({ message: '重复条数必须是整数' })
    @Min(0, { message: '重复条数不能小于0' })
    duplicateCount: number

    @ApiProperty({ description: '文件总行数：含有效、无效和重复', example: 103 })
    @IsInt({ message: '文件总行数必须是整数' })
    @Min(0, { message: '文件总行数不能小于0' })
    totalCount: number

    @ApiProperty({
        description: '格式错误原因：例如超过 50 万行、文件不可读；校验通过时为空',
        required: false,
        example: '超过 50 万行'
    })
    @IsOptional()
    @IsString({ message: '格式错误原因必须是字符串' })
    @MaxLength(512, { message: '格式错误原因长度不能超过512位' })
    errorMessage: string
}

@Index('uk_tb_sms_number_file_file_id', ['fileId'], { unique: true })
@Index('uk_tb_sms_number_file_file_key', ['fileKey'], { unique: true })
@Index('idx_tb_sms_number_file_user_create_time', ['userKeyId', 'createTime'])
@Index('idx_tb_sms_number_file_status', ['status'])
@Entity({ name: 'tb_sms_number_file', comment: 'SMS 短信号码文件表' })
export class TbSmsNumberFile extends DataBaseByAdapter {
    @Column({
        name: TbSmsNumberFileColumn.USER_KEY_ID,
        type: 'int',
        nullable: false,
        comment: 'CRM 客户主键：由服务端从 token 写入，不由调用方传入'
    })
    userKeyId: number

    @Column({
        name: TbSmsNumberFileColumn.FILE_ID,
        type: 'varchar',
        length: 36,
        nullable: false,
        comment: '号码文件ID：对象键末尾的 UUID，不是表主键'
    })
    fileId: string

    @Column({ name: TbSmsNumberFileColumn.FILE_NAME, type: 'varchar', length: 255, nullable: false, comment: '号码文件名' })
    fileName: string

    @Column({
        name: TbSmsNumberFileColumn.FILE_KEY,
        type: 'varchar',
        length: 128,
        nullable: false,
        comment: '号码文件对象键：文件内容不进数据库，与任务 file_key 使用同一键'
    })
    fileKey: string

    @Column({ name: TbSmsNumberFileColumn.FILE_SIZE, type: 'int', nullable: false, comment: '文件字节数' })
    fileSize: number

    @Column({
        name: TbSmsNumberFileColumn.STATUS,
        type: 'varchar',
        length: 32,
        nullable: false,
        default: TbSmsNumberFileStatus.PARSING,
        comment: TbSmsNumberFileStatusDefinition.comment
    })
    status: TbSmsNumberFileStatus

    @Column({
        name: TbSmsNumberFileColumn.VALID_COUNT,
        type: 'int',
        nullable: false,
        default: 0,
        comment: '可用于发送的号码条数'
    })
    validCount: number

    @Column({
        name: TbSmsNumberFileColumn.INVALID_COUNT,
        type: 'int',
        nullable: false,
        default: 0,
        comment: '无效号码条数：全量无效行不落库，样例见 tb_sms_number_file_invalid'
    })
    invalidCount: number

    @Column({
        name: TbSmsNumberFileColumn.DUPLICATE_COUNT,
        type: 'int',
        nullable: false,
        default: 0,
        comment: '重复号码条数：不写入发送记录'
    })
    duplicateCount: number

    @Column({
        name: TbSmsNumberFileColumn.TOTAL_COUNT,
        type: 'int',
        nullable: false,
        default: 0,
        comment: '文件总行数：含有效、无效和重复'
    })
    totalCount: number

    @Column({
        name: TbSmsNumberFileColumn.ERROR_MESSAGE,
        type: 'varchar',
        length: 512,
        nullable: true,
        comment: '格式错误原因：例如超过 50 万行、文件不可读；校验通过时为空'
    })
    errorMessage: string
}
