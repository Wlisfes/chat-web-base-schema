import { Column, Entity, Index } from 'typeorm'
import { ApiProperty } from '@nestjs/swagger'
import { IsInt, IsNotEmpty, IsString, MaxLength, Min } from 'class-validator'
import { DataBaseAdapter, DataBaseDto } from '@/utils'

export enum TbSmsNumberFileInvalidColumn {
    KEY_ID = 'key_id',
    FILE_KEY_ID = 'file_key_id',
    ROW_NUMBER = 'row_number',
    RAW_CONTENT = 'raw_content',
    REASON = 'reason',
    CREATE_TIME = 'create_time',
    MODIFY_TIME = 'modify_time'
}

/** 无效样例，不是全量无效行。file_key_id 指向 tb_sms_number_file.key_id。 */
export class TbSmsNumberFileInvalidDto extends DataBaseDto {
    @ApiProperty({ description: '号码文件主键：对应 tb_sms_number_file.key_id', example: 1002001 })
    @IsInt({ message: '号码文件主键必须是整数' })
    @Min(1, { message: '号码文件主键必须大于0' })
    fileKeyId: number

    @ApiProperty({ description: '文件行号：从 1 开始', example: 12 })
    @IsInt({ message: '文件行号必须是整数' })
    @Min(1, { message: '文件行号必须大于0' })
    rowNumber: number

    @ApiProperty({ description: '无效行原文样例：超长由服务截断，不是全量无效行', example: 'abc' })
    @IsString({ message: '无效行原文必须是字符串' })
    @MaxLength(1024, { message: '无效行原文长度不能超过1024位' })
    rawContent: string

    @ApiProperty({ description: '无效原因', example: '不是有效号码' })
    @IsString({ message: '无效原因必须是字符串' })
    @IsNotEmpty({ message: '无效原因必填' })
    @MaxLength(512, { message: '无效原因长度不能超过512位' })
    reason: string
}

@Index('idx_tb_sms_number_file_invalid_file_row', ['fileKeyId', 'rowNumber'])
@Entity({ name: 'tb_sms_number_file_invalid', comment: 'SMS 短信号码文件无效样例表' })
export class TbSmsNumberFileInvalid extends DataBaseAdapter {
    @Column({
        name: TbSmsNumberFileInvalidColumn.FILE_KEY_ID,
        type: 'int',
        nullable: false,
        comment: '号码文件主键：对应 tb_sms_number_file.key_id，约定名 file_id'
    })
    fileKeyId: number

    @Column({ name: TbSmsNumberFileInvalidColumn.ROW_NUMBER, type: 'int', nullable: false, comment: '文件行号：从 1 开始' })
    rowNumber: number

    @Column({
        name: TbSmsNumberFileInvalidColumn.RAW_CONTENT,
        type: 'varchar',
        length: 1024,
        nullable: false,
        comment: '无效行原文样例：超长由服务截断，不是全量无效行'
    })
    rawContent: string

    @Column({ name: TbSmsNumberFileInvalidColumn.REASON, type: 'varchar', length: 512, nullable: false, comment: '无效原因' })
    reason: string
}
