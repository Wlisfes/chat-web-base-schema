import { ConfigService } from '@nestjs/config'
import { FeignBinaryRequest, FeignBinaryResponse, FeignBody, FeignClient, FeignHeader, FeignPost } from '../feign.decorator'
import { FeignWebClient } from '../feign.web.client'
import * as StorageDto from './feign-storage.dto'
import type * as StorageTypes from './feign-storage.interface'

/**
 * Storage 服务业务 Feign 客户端。
 *
 * 对象存储在服务间共享，不做用户级数据隔离，统一使用服务间凭据调用。
 * 请求通过 Gateway 访问 Storage 服务的 `/feign/storage` 服务间入口；Gateway 地址和超时读取
 * Nacos `gateway.feign.url` 与 `gateway.feign.timeout`，服务端在分发实现方法前校验 `gateway.feign.service_token`。
 */
@FeignClient({
    name: 'Storage 服务',
    prefix: '/feign/storage',
    serviceTokenKey: 'gateway.feign.service_token',
    baseUrlConfigKey: 'gateway.feign.url',
    timeoutConfigKey: 'gateway.feign.timeout'
})
export class FeignClientStorageManager extends FeignWebClient<StorageTypes.FeignClientStorageImplementation> {
    constructor(service?: StorageTypes.FeignClientStorageImplementation, configService?: ConfigService) {
        super(service, configService)
    }

    /**查询对象元数据**/
    @FeignPost('/object/resolve', {
        operation: { summary: '供内部服务查询对象元数据' },
        request: { source: 'body', type: StorageDto.StorageObjectKeyRequestDto },
        response: {
            type: StorageDto.StorageObjectInfoResponseDto,
            description: '对象元数据与 storage 文件表记录的文件字段（fileId、fileName、fileKey、fileSize、bucket、source）'
        }
    })
    async httpBaseStorageObjectResolver(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageObjectKeyInput
    ): Promise<StorageTypes.StorageObjectInfo> {
        return this.dispatch('httpBaseStorageObjectResolver', _authorization, _input)
    }

    /**按文件 ID 查询文件信息**/
    @FeignPost('/file/resolve', {
        operation: { summary: '供内部服务按文件 ID 查询文件信息' },
        request: { source: 'body', type: StorageDto.StorageFileIdRequestDto },
        response: {
            type: StorageDto.StorageFileInfoResponseDto,
            description: '文件信息（fileId、fileName、fileKey、fileSize、bucket、source）'
        }
    })
    async httpBaseStorageFileResolver(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageFileIdInput
    ): Promise<StorageTypes.StorageFileInfoResult | undefined> {
        return this.dispatch('httpBaseStorageFileResolver', _authorization, _input)
    }

    /**检查对象是否存在**/
    @FeignPost('/object/exist/resolve', {
        operation: { summary: '供内部服务检查对象是否存在' },
        request: { source: 'body', type: StorageDto.StorageObjectKeyRequestDto },
        response: { type: StorageDto.StorageObjectExistResponseDto, description: '对象存在性' }
    })
    async httpBaseStorageObjectExistResolver(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageObjectKeyInput
    ): Promise<StorageTypes.StorageObjectExist> {
        return this.dispatch('httpBaseStorageObjectExistResolver', _authorization, _input)
    }

    /**下载对象内容，返回原始字节**/
    @FeignBinaryResponse()
    @FeignPost('/object/download', {
        operation: { summary: '供内部服务下载对象内容' },
        request: { source: 'body', type: StorageDto.StorageObjectKeyRequestDto },
        response: { envelope: false, contentType: 'application/octet-stream', description: '对象原始字节' }
    })
    async httpBaseStorageObjectDownload(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageObjectKeyInput
    ): Promise<Buffer> {
        return this.dispatch('httpBaseStorageObjectDownload', _authorization, _input)
    }

    /**删除对象，对象不存在时同样返回成功**/
    @FeignPost('/object/delete', {
        operation: { summary: '供内部服务删除对象' },
        request: { source: 'body', type: StorageDto.StorageObjectKeyRequestDto },
        response: { type: StorageDto.StorageObjectDeleteResponseDto, description: '删除结果' }
    })
    async httpBaseStorageObjectDelete(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageObjectKeyInput
    ): Promise<StorageTypes.StorageObjectDeleteResult> {
        return this.dispatch('httpBaseStorageObjectDelete', _authorization, _input)
    }

    /**按前缀列出对象和子目录**/
    @FeignPost('/object/column', {
        operation: { summary: '供内部服务按前缀列出对象和子目录' },
        request: { source: 'body', type: StorageDto.StorageListObjectRequestDto },
        response: { type: StorageDto.StorageListObjectResponseDto, description: '对象与子目录列表' }
    })
    async httpBaseStorageColumnObject(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageListObjectInput
    ): Promise<StorageTypes.StorageListObjectResult> {
        return this.dispatch('httpBaseStorageColumnObject', _authorization, _input)
    }

    /**生成对象下载的预签名地址**/
    @FeignPost('/presign/download', {
        operation: { summary: '供内部服务生成对象下载预签名地址' },
        request: { source: 'body', type: StorageDto.StoragePresignRequestDto },
        response: {
            type: StorageDto.StoragePresignDownloadResponseDto,
            description: '下载预签名地址与文件字段（fileId、fileName、fileKey、fileSize、bucket、source）'
        }
    })
    async httpBaseStoragePresignDownload(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StoragePresignInput
    ): Promise<StorageTypes.StoragePresignDownloadResult> {
        return this.dispatch('httpBaseStoragePresignDownload', _authorization, _input)
    }

    /**生成对象上传的预签名地址**/
    @FeignPost('/presign/upload', {
        operation: { summary: '供内部服务生成对象上传预签名地址' },
        request: { source: 'body', type: StorageDto.StoragePresignRequestDto },
        response: { type: StorageDto.StoragePresignResponseDto, description: '上传预签名地址' }
    })
    async httpBaseStoragePresignUpload(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StoragePresignInput
    ): Promise<StorageTypes.StoragePresignResult> {
        return this.dispatch('httpBaseStoragePresignUpload', _authorization, _input)
    }

    /**
     * 服务间上传对象：入参就是业务字段（目录、内容类型、来源服务、创建人），文件内容在入参对象里以 Buffer 提供。
     *
     * 请求体按二进制发送：文件字节为正文，元数据通过框架层自动编码后的请求头传输，调用方不接触任何 HTTP 细节；
     * 对象键生成、上传 Garage、写入 storage 文件表与签发临时下载地址全部由 Storage 服务实现。
     */
    @FeignBinaryRequest()
    @FeignPost('/object/upload', {
        operation: { summary: '供内部服务上传对象（二进制请求体）' },
        request: { source: 'body', type: StorageDto.StorageUploadObjectRequestDto },
        response: { type: StorageDto.StorageUploadObjectResponseDto, description: '上传结果：文件记录字段 + 临时下载地址' }
    })
    async httpBaseStorageUploadObject(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageUploadBufferInput
    ): Promise<StorageTypes.StorageUploadObjectResult> {
        return this.dispatch('httpBaseStorageUploadObject', _authorization, _input)
    }
}
