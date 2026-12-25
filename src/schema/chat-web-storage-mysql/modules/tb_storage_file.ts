import { Column, Entity, Index } from 'typeorm'
import { ApiProperty } from '@nestjs/swagger'
import { IsNotEmpty, IsOptional, IsString, MaxLength } from 'class-validator'
import { DataBaseByAdapter, DataBaseByDto } from '@/utils'

export enum TbStorageFileColumn {
    KEY_ID = 'key_id',
    FILE_ID = 'file_id',
    FILE_NAME = 'file_name',
    FILE_KEY = 'file_key',
    FILE_SIZE = 'file_size',
    BUCKET = 'bucket',
    SOURCE = 'source',
    CREATE_BY = 'create_by',
    MODIFY_BY = 'modify_by',
    CREATE_TIME = 'create_time',
    MODIFY_TIME = 'modify_time'
}

/** 存储文件记录：只保存对象元数据，文件内容不进数据库。 */
export class TbStorageFileDto extends DataBaseByDto {
    @ApiProperty({ description: '文件ID：对象键末尾的 UUID，不是表主键', example: '680b5a6e-6054-42ea-a3f7-e9032630471b' })
    @IsString({ message: '文件ID必须是字符串' })
    @IsNotEmpty({ message: '文件ID必填' })
    @MaxLength(36, { message: '文件ID长度不能超过36位' })
    fileId: string

    @ApiProperty({
        description: '文件名：调用方传入的原始文件名；预签名上传未提供是为空',
        required: false,
        example: 'numbers.csv'
    })
    @IsOptional()
    @IsString({ message: '文件名必须是字符串' })
    @MaxLength(255, { message: '文件名长度不能超过255位' })
    fileName: string

    @ApiProperty({
        description: '对象键：目录前缀加随机 UUID 生成，文件内容不进数据库',
        example: 'sms/sheet/680b5a6e-6054-42ea-a3f7-e9032630471b'
    })
    @IsString({ message: '对象键必须是字符串' })
    @IsNotEmpty({ message: '对象键必填' })
    @MaxLength(1024, { message: '对象键长度不能超过1024位' })
    fileKey: string

    @ApiProperty({ description: '文件字节数；预签名上传时为空，未写入数据库', required: false, example: 20480 })
    @IsOptional()
    fileSize: number

    @ApiProperty({ description: '存储桶', example: 'web' })
    @IsString({ message: '存储桶必须是字符串' })
    @IsNotEmpty({ message: '存储桶必填' })
    @MaxLength(64, { message: '存储桶长度不能超过64位' })
    bucket: string

    @ApiProperty({
        description: '来源服务：记录文件由哪个服务的接口存入；未传时为空',
        required: false,
        example: 'chat-web-sms-service'
    })
    @IsOptional()
    @IsString({ message: '来源服务必须是字符串' })
    @MaxLength(64, { message: '来源服务长度不能超过64位' })
    source: string
}

@Index('uk_tb_storage_file_file_id', ['fileId'], { unique: true })
@Index('uk_tb_storage_file_file_key', ['fileKey'], { unique: true })
@Index('idx_tb_storage_file_bucket_create_time', ['bucket', 'createTime'])
@Index('idx_tb_storage_file_source_create_time', ['source', 'createTime'])
@Entity({ name: 'tb_storage_file', comment: 'Storage 存储文件表' })
export class TbStorageFile extends DataBaseByAdapter {
    @Column({
        name: TbStorageFileColumn.FILE_ID,
        type: 'varchar',
        length: 36,
        nullable: false,
        comment: '文件ID：对象键末尾的 UUID，不是表主键'
    })
    fileId: string

    @Column({
        name: TbStorageFileColumn.FILE_NAME,
        type: 'varchar',
        length: 255,
        nullable: true,
        comment: '文件名：调用方传入的原始文件名；预签名上传未提供是为空'
    })
    fileName: string

    @Column({
        name: TbStorageFileColumn.FILE_KEY,
        type: 'varchar',
        length: 1024,
        nullable: false,
        comment: '对象键：目录前缀加随机 UUID 生成，文件内容不进数据库'
    })
    fileKey: string

    @Column({
        name: TbStorageFileColumn.FILE_SIZE,
        type: 'int',
        nullable: true,
        comment: '文件字节数；预签名上传时为空，未写入数据库'
    })
    fileSize: number

    @Column({
        name: TbStorageFileColumn.BUCKET,
        type: 'varchar',
        length: 64,
        nullable: false,
        comment: '存储桶'
    })
    bucket: string

    @Column({
        name: TbStorageFileColumn.SOURCE,
        type: 'varchar',
        length: 64,
        nullable: true,
        comment: '来源服务：记录文件由哪个服务的接口存入'
    })
    source: string
}
