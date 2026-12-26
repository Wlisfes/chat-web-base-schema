import type * as StorageDto from './feign-storage.dto'

/**存储对象元数据的基础字段。*/
export type StorageObject = StorageDto.StorageObjectResponseDto
/**查询对象元数据的响应：对象元数据 + 文件字段（fileId、fileName、fileKey、fileSize、bucket、source）。*/
export type StorageObjectInfo = StorageDto.StorageObjectInfoResponseDto
/**按文件 ID 查询文件信息的入参。*/
export type StorageFileIdInput = StorageDto.StorageFileIdRequestDto
/**文件信息：上传、获取文件信息、获取下载地址三个接口共用的文件字段。*/
export type StorageFileInfo = StorageDto.StorageFileInfoResponseDto
/**按文件 ID 查询文件信息的结果；文件表没有记录时不返回数据。*/
export type StorageFileInfoResult = StorageDto.StorageFileInfoResponseDto
/**上传对象的入参：内容以 Buffer 提供，由 Storage 服务上传到 Garage 并把记录写入 storage 文件表。*/
export interface StorageUploadBufferInput {
    /**对象目录前缀，由存储层拼上随机 UUID 生成对象键；不传使用桶根目录*/
    folder?: string
    /**文件内容*/
    buffer: Buffer
    /**对象内容类型；不传默认 application/octet-stream*/
    contentType?: string
    /**来源服务：记录文件由哪个服务的接口存入；不传记为空*/
    source?: string
    /**创建人（操作人账号或已摘要的服务调用者）；不传记为 system*/
    createBy?: string
}
/**服务间上传对象的请求参数（文件内容由调用方通过二进制请求体单独发送）。*/
export type StorageUploadObjectInput = StorageDto.StorageUploadObjectRequestDto
/**服务间上传对象的响应：文件字段（fileId、fileName、fileKey、fileSize、bucket、source）+ 临时下载地址。*/
export type StorageUploadObjectResult = StorageDto.StorageUploadObjectResponseDto
/**上传结果：文件字段 + 临时下载地址。*/
export type StorageUploadedObject = StorageUploadObjectResult
/**服务间上传对象传给服务端实现的参数：文件内容 + 请求头里的元数据 + 鉴权凭据。*/
export interface StorageUploadObjectOptions extends StorageUploadObjectInput {
    /**文件内容*/
    buffer: Buffer
    /**网关转发的 Bearer 凭据，供服务端校验服务间令牌。*/
    authorization?: string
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
/**生成下载预签名地址的返回结果：预签名地址 + 文件字段（fileId、fileName、fileKey、fileSize、bucket、source）。*/
export type StoragePresignDownloadResult = StorageDto.StoragePresignDownloadResponseDto

/** Storage 服务 Feign 服务端实现必须满足的接口。 */
export interface FeignClientStorageImplementation {
    /**查询对象元数据，并返回 storage 文件表记录的文件字段（fileId、fileName 等）**/
    httpBaseStorageObjectResolver(authorization: string, input: StorageObjectKeyInput): Promise<StorageObjectInfo>
    /**按文件 ID 查询文件信息；文件 ID 即对象键末尾的随机 UUID**/
    httpBaseStorageFileResolver(authorization: string, input: StorageFileIdInput): Promise<StorageFileInfoResult | undefined>
    /**检查对象是否存在**/
    httpBaseStorageObjectExistResolver(authorization: string, input: StorageObjectKeyInput): Promise<StorageObjectExist>
    /**下载对象内容，返回原始字节（HTTP 响应体为对象字节，不包统一 JSON 外壳）**/
    httpBaseStorageObjectDownload(authorization: string, input: StorageObjectKeyInput): Promise<Buffer>
    /**删除对象，对象不存在时同样返回成功**/
    httpBaseStorageObjectDelete(authorization: string, input: StorageObjectKeyInput): Promise<StorageObjectDeleteResult>
    /**按前缀列出对象和子目录**/
    httpBaseStorageColumnObject(authorization: string, input: StorageListObjectInput): Promise<StorageListObjectResult>
    /**生成对象下载的预签名地址，并返回文件字段（fileId、fileName、fileKey、fileSize、bucket、source）**/
    httpBaseStoragePresignDownload(authorization: string, input: StoragePresignInput): Promise<StoragePresignDownloadResult>
    /**生成对象上传的预签名地址**/
    httpBaseStoragePresignUpload(authorization: string, input: StoragePresignInput): Promise<StoragePresignResult>
    /**服务间上传对象：入参与其他 Feign 接口一致（authorization + 业务入参），storage 生成对象键、上传 Garage、写入文件表并返回文件字段与临时下载地址**/
    httpBaseStorageUploadObject(authorization: string, input: StorageUploadObjectOptions): Promise<StorageUploadObjectResult>
}
