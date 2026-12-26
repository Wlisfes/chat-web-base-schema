import { BadGatewayException } from '@nestjs/common'
import { randomUUID } from 'node:crypto'
import { ConfigService } from '@nestjs/config'
import { FeignBinaryResponse, FeignBody, FeignClient, FeignHeader, FeignPost } from '../feign.decorator'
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

    /**
     * 上传对象（推荐统一入口）：按目录生成对象键后申请预签名地址，把内容直传 Garage，再签一次临时下载地址。
     *
     * 控制面走 Feign（仅几百字节 JSON），文件原文由调用方一次性 PUT 到 Garage，
     * 不经网关与存储服务中转，避免 Base64 体积膨胀和逐跳内存复制。
     * 对象键为「folder/随机 UUID」，文件 ID 即该 UUID；文件名不进入对象键。
     * fileUrl 是临时下载签名地址，只用于即时返回前端，不要落库。
     * 直传失败时抛 BadGatewayException；对象未写入，无需清理。
     */
    public async uploadStorageBuffer(
        authorization: string,
        input: StorageTypes.StorageUploadBufferInput
    ): Promise<StorageTypes.StorageUploadedObject> {
        const folder = input.folder?.trim().replace(/^\/+|\/+$/g, '')
        const fileId = randomUUID()
        const key = folder ? `${folder}/${fileId}` : fileId
        const presigned = await this.httpBaseStoragePresignUpload(authorization, {
            key,
            contentType: input.contentType,
            expiresIn: input.expiresIn,
            fileName: input.fileName,
            fileSize: input.buffer.byteLength,
            source: input.source
        })
        const upload = await fetch(presigned.url, {
            method: presigned.method,
            headers: presigned.headers,
            // fetch 的 BodyInit 不含 Buffer，包装为 Uint8Array 以同时满足 DOM 与 undici 类型。
            body: new Uint8Array(input.buffer)
        })
        if (!upload.ok) {
            throw new BadGatewayException(`对象直传 Garage 失败：HTTP ${upload.status}`)
        }
        const download = await this.httpBaseStoragePresignDownload(authorization, { key: presigned.key })
        return {
            id: fileId,
            key: presigned.key,
            size: input.buffer.byteLength,
            contentType: input.contentType ?? 'application/octet-stream',
            etag: upload.headers.get('etag')?.replace(/^"|"$/g, '') ?? '',
            lastModified: new Date().toISOString(),
            fileUrl: download.url,
            fileUrlExpiresAt: download.expiresAt
        }
    }

    /**查询对象元数据**/
    @FeignPost('/object/resolve', {
        operation: { summary: '供内部服务查询对象元数据' },
        request: { source: 'body', type: StorageDto.StorageObjectKeyRequestDto },
        response: { type: StorageDto.StorageObjectResponseDto, description: '对象元数据' }
    })
    async httpBaseStorageObjectResolver(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StorageObjectKeyInput
    ): Promise<StorageTypes.StorageObject> {
        return this.dispatch('httpBaseStorageObjectResolver', _authorization, _input)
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
        response: { type: StorageDto.StoragePresignResponseDto, description: '下载预签名地址' }
    })
    async httpBaseStoragePresignDownload(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: StorageTypes.StoragePresignInput
    ): Promise<StorageTypes.StoragePresignResult> {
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
}
