import type * as StorageDto from './feign-storage.dto'

/**存储对象元数据。*/
export type StorageObject = StorageDto.StorageObjectResponseDto
/**预签名直传上传对象的入参：内容以 Buffer 提供，直传 Garage，不经服务中转。*/
export interface StorageUploadBufferInput {
    /**对象目录前缀，由存储层拼上随机 UUID 生成对象键；不传使用桶根目录*/
    folder?: string
    /**文件内容*/
    buffer: Buffer
    /**原始文件名；写入 storage 文件表；不传时记录为空*/
    fileName?: string
    /**对象内容类型；不传默认 application/octet-stream*/
    contentType?: string
    /**预签名地址有效秒数；不传默认 900*/
    expiresIn?: number
    /**来源服务：记录文件由哪个服务的接口存入；不传记为空*/
    source?: string
}
/**直传上传结果：对象元数据 + 临时下载地址。*/
export interface StorageUploadedObject extends StorageObject {
    /**临时下载预签名地址，默认 900 秒过期，只用于即时返回前端，不能落库*/
    fileUrl: string
    /**下载地址过期时间（ISO 8601）*/
    fileUrlExpiresAt: string
}
/**查询、下载和删除对象共用的请求入参。*/
export type StorageObjectKeyInput = StorageDto.StorageObjectKeyRequestDto
/**下载对象返回的字节内容。*/
export type StorageObjectContent = StorageDto.StorageObjectContentResponseDto
/**检查对象是否存在的返回结果。*/
export type StorageObjectExist = StorageDto.StorageObjectExistResponseDto
/**删除对象的返回结果。*/
export type StorageObjectDeleteResult = StorageDto.StorageObjectDeleteResponseDto
/**按前缀列出存储对象的请求入参。*/
export type StorageListObjectInput = StorageDto.StorageListObjectRequestDto
/**按前缀列出存储对象的返回结果。*/
export type StorageListObjectResult = StorageDto.StorageListObjectResponseDto
/**生成预签名地址的请求入参。*/
export type StoragePresignInput = StorageDto.StoragePresignRequestDto
/**生成预签名地址的返回结果。*/
export type StoragePresignResult = StorageDto.StoragePresignResponseDto

/** Storage 服务 Feign 服务端实现必须满足的接口。 */
export interface FeignClientStorageImplementation {
    /**查询对象元数据**/
    httpBaseStorageObjectResolver(authorization: string, input: StorageObjectKeyInput): Promise<StorageObject>
    /**检查对象是否存在**/
    httpBaseStorageObjectExistResolver(authorization: string, input: StorageObjectKeyInput): Promise<StorageObjectExist>
    /**下载对象内容，返回原始字节（HTTP 响应体为对象字节，不包统一 JSON 外壳）**/
    httpBaseStorageObjectDownload(authorization: string, input: StorageObjectKeyInput): Promise<Buffer>
    /**删除对象，对象不存在时同样返回成功**/
    httpBaseStorageObjectDelete(authorization: string, input: StorageObjectKeyInput): Promise<StorageObjectDeleteResult>
    /**按前缀列出对象和子目录**/
    httpBaseStorageColumnObject(authorization: string, input: StorageListObjectInput): Promise<StorageListObjectResult>
    /**生成对象下载的预签名地址**/
    httpBaseStoragePresignDownload(authorization: string, input: StoragePresignInput): Promise<StoragePresignResult>
    /**生成对象上传的预签名地址**/
    httpBaseStoragePresignUpload(authorization: string, input: StoragePresignInput): Promise<StoragePresignResult>
}
