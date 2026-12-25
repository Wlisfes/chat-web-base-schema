import { BadRequestException, ExecutionContext, PayloadTooLargeException, createParamDecorator } from '@nestjs/common'

/** multipart 上传的文件对象，与 multer 内存存储模式解析出的字段一致。 */
export interface UploadedFileInfo {
    buffer: Buffer
    originalname?: string
    mimetype?: string
    size: number
}

/** 取单个上传文件时的校验规则。 */
export interface UploadedFileOptions {
    /** 最大字节数；不传不限制大小。 */
    maxSize?: number
    /** 超过大小上限时的错误文案；不传用通用文案。 */
    maxSizeMessage?: string
    /** 文件大小描述，用于拼接默认错误文案。 */
    maxSizeLabel?: string
    /** 空文件时的错误文案。 */
    emptyMessage?: string
}

/** 按字段名从请求中取文件，multipart 解析后可能挂在 file 或 files 上。 */
function readUploadedFile(context: ExecutionContext, field: string): UploadedFileInfo | undefined {
    const request = context.switchToHttp().getRequest<{ file?: UploadedFileInfo; files?: unknown }>()
    if (request.file) {
        return request.file
    }
    const files = request.files
    if (Array.isArray(files)) {
        return files[0] as UploadedFileInfo | undefined
    }
    if (files && typeof files === 'object') {
        const fieldFiles = (files as Record<string, unknown>)[field]
        return Array.isArray(fieldFiles) ? (fieldFiles[0] as UploadedFileInfo | undefined) : undefined
    }
    return undefined
}

/**
 * 取 multipart 上传的单个文件并完成通用校验：必须非空，且不超过大小上限。
 * 与 FileInterceptor 配合使用，放在拦截器之后；校验失败直接抛业务异常。
 *
 * @example
 * @UseInterceptors(FileInterceptor('file', { limits: { fileSize: 100 * 1024 * 1024 } }))
 * upload(@UploadedFile({ maxSize: 100 * 1024 * 1024, maxSizeLabel: '100MB' }) file: UploadedFileInfo)
 */
export const UploadedFile = createParamDecorator(
    (data: UploadedFileOptions | string | undefined, context: ExecutionContext): UploadedFileInfo => {
        const options: UploadedFileOptions = typeof data === 'string' ? {} : (data ?? {})
        const field = typeof data === 'string' ? data : 'file'
        const file = readUploadedFile(context, field)
        if (!file?.buffer?.length) {
            throw new BadRequestException(options.emptyMessage ?? '上传文件不能为空')
        }
        if (options.maxSize !== undefined && file.size > options.maxSize) {
            throw new PayloadTooLargeException(options.maxSizeMessage ?? `文件不能超过${options.maxSizeLabel ?? options.maxSize}字节`)
        }
        return file
    }
)
