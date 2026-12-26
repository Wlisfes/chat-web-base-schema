import { BadRequestException, Body, Get, Headers, Post, Query, Req, applyDecorators } from '@nestjs/common'
import { PATH_METADATA } from '@nestjs/common/constants'
import { Public } from '../runtime/auth/auth.decorator'
import { ApiServiceDecorator } from '../decorator/api-service.decorator'
import { PreserveHttpStatus } from '../filters/modules/preserve-http-status.decorator'
import type { ApiServiceDecoratorOptions } from '../decorator/api-service.decorator'
import type * as FeignTypes from './feign.interface'

/** 按客户端构造函数保存服务级配置，使用 WeakMap 避免影响客户端生命周期。 */
const clientDefinitions = new WeakMap<Function, FeignTypes.FeignClientOptions>()
/** 按客户端原型保存方法级请求定义和参数绑定元数据。 */
const methodDefinitions = new WeakMap<object, Map<string | symbol, FeignTypes.FeignMethodDefinition>>()

/** 获取或初始化某个 Feign 方法的元数据对象。 */
function methodDefinition(target: object, propertyKey: string | symbol): FeignTypes.FeignMethodDefinition {
    let definitions = methodDefinitions.get(target)
    if (!definitions) {
        definitions = new Map()
        methodDefinitions.set(target, definitions)
    }
    let definition = definitions.get(propertyKey)
    if (!definition) {
        definition = { method: 'GET', path: '', parameters: [] }
        definitions.set(propertyKey, definition)
    }
    return definition
}

/** 记录 HTTP 方法和服务端相对路径，并将同一声明同步为 Nest 路由。 */
function request(method: FeignTypes.FeignHttpMethod, path: string, api?: ApiServiceDecoratorOptions): MethodDecorator {
    return (target, propertyKey, descriptor) => {
        const definition = methodDefinition(target, propertyKey)
        definition.method = method
        definition.path = path

        // Feign 方法声明本身也是服务端路由声明。客户端代理不会读取这些 Nest 元数据，
        // 但 Controller 继承客户端后可以直接复用路由、公开访问和统一响应处理规则。
        const route = method === 'GET' ? Get(path) : Post(path)
        const serverDecorator = api ? ApiServiceDecorator(route, api) : route
        applyDecorators(Public(), PreserveHttpStatus(), serverDecorator)(target, propertyKey, descriptor)
    }
}

/** 为方法参数记录 HTTP 请求位置和参数名称。 */
function parameter(kind: FeignTypes.FeignParameterKind, name?: string): ParameterDecorator {
    return (target, propertyKey, parameterIndex) => {
        if (propertyKey === undefined) throw new Error('Feign 参数装饰器只能用于方法')
        const definition = methodDefinition(target, propertyKey)
        definition.parameters = definition.parameters.filter(item => item.index !== parameterIndex)
        definition.parameters.push({ index: parameterIndex, kind, name })

        // 同一份参数绑定同时服务于 Feign 客户端请求组装和 Nest Controller 入参注入。
        if (kind === 'header') Headers(name)(target, propertyKey, parameterIndex)
        if (kind === 'query') (name ? Query(name) : Query())(target, propertyKey, parameterIndex)
        if (kind === 'body') Body()(target, propertyKey, parameterIndex)
    }
}

/** 声明 Feign 客户端的服务名称、路径前缀、地址配置键和超时配置。 */
export function FeignClient(options: FeignTypes.FeignClientOptions): ClassDecorator {
    return target => {
        const prefix = normalizeClientPrefix(options.prefix, target.name)
        const definitions = methodDefinitions.get(target.prototype)
        if (prefix && definitions) {
            for (const [propertyKey, definition] of definitions) {
                if (!definition.path.startsWith('/')) {
                    throw new Error(`Feign 接口 ${target.name}.${String(propertyKey)} 的路径必须以 / 开头`)
                }
                const descriptor = Object.getOwnPropertyDescriptor(target.prototype, propertyKey)
                if (!descriptor?.value) throw new Error(`Feign 接口 ${target.name}.${String(propertyKey)} 缺少方法定义`)
                if (definition.path !== prefix && !definition.path.startsWith(`${prefix}/`)) definition.path = `${prefix}${definition.path}`
                // 方法装饰器已经写入了 Nest 的其他路由和 Swagger 元数据，这里只覆盖路径元数据，
                // 避免重新应用路由装饰器时丢失接口文档定义。
                Reflect.defineMetadata(PATH_METADATA, definition.path, descriptor.value)
            }
        }
        clientDefinitions.set(target, { ...options, prefix: prefix || undefined })
    }
}

/** 校验并规范化 Feign 客户端的公共路径前缀。 */
function normalizeClientPrefix(prefix: string | undefined, clientName: string): string {
    if (prefix === undefined) return ''
    const normalized = prefix.trim()
    if (!normalized) throw new Error(`Feign 客户端 ${clientName} 的路径前缀不能为空`)
    const withSlash = normalized.startsWith('/') ? normalized : `/${normalized}`
    if (withSlash.includes('?') || withSlash.includes('#')) throw new Error(`Feign 客户端 ${clientName} 的路径前缀不能包含查询参数或锚点`)
    return withSlash === '/' ? '' : withSlash.replace(/\/+$/, '')
}

/** 将方法声明为 GET 请求。 */
export function FeignGet(path: string, api?: ApiServiceDecoratorOptions): MethodDecorator {
    return request('GET', path, withDefaultBearerAuth(api))
}

/** 将方法声明为 POST 请求。 */
export function FeignPost(path: string, api?: ApiServiceDecoratorOptions): MethodDecorator {
    return request('POST', path, withDefaultBearerAuth(api))
}

/**
 * Feign 接口默认需要携带 Bearer Token。
 *
 * 这里只对 FeignGet/FeignPost 生效，不改变普通 ApiServiceDecorator 的默认行为；
 * 调用方仍可显式传入 bearerAuth: false 标记公开的 Feign 接口。
 */
function withDefaultBearerAuth(api?: ApiServiceDecoratorOptions): ApiServiceDecoratorOptions | undefined {
    if (!api) return undefined
    return {
        ...api,
        bearerAuth: api.bearerAuth ?? true
    }
}

/** 将方法参数绑定到 URL 查询字符串。 */
export function FeignQuery(name?: string): ParameterDecorator {
    return parameter('query', name)
}

/**
 * 将方法参数绑定到 JSON 请求体。
 *
 * `fields` 用于二进制请求体接口：列出入参里通过 `x-feign-*` 请求头传输的标量字段名，
 * 服务端据此把请求头还原回业务字段（保留 `contentType` 这类大小写混合的字段名）。
 */
export function FeignBody(fields?: readonly string[], options?: { required?: readonly string[] }): ParameterDecorator {
    const decorator = parameter('body')
    return (target, propertyKey, parameterIndex) => {
        decorator(target, propertyKey, parameterIndex)
        if (propertyKey === undefined) return
        const definition = methodDefinitions.get(target)?.get(propertyKey)
        const item = definition?.parameters.find(parameter => parameter.index === parameterIndex)
        if (!item) return
        if (fields?.length) item.fields = [...fields]
        if (options?.required?.length) item.required = [...options.required]
    }
}

/**
 * 校验二进制请求体接口的必填元数据字段。
 *
 * 调用端发送前校验，避免缺字段时发到上游才失败；服务端在还原入参后也校验一遍，
 * 防止绕过客户端直接请求。必填字段必须是非空字符串，缺失或只有空白时抛出 BadRequestException。
 */
export function assertFeignBinaryRequiredFields(input: unknown, required: readonly string[] = []): void {
    if (!required.length) return
    const values = input && typeof input === 'object' ? (input as Record<string, unknown>) : {}
    for (const field of required) {
        const value = values[field]
        if (typeof value !== 'string' || !value.trim()) {
            throw new BadRequestException(`Feign 二进制请求体缺少必填字段 ${field}`)
        }
    }
}

/** 将方法参数绑定到 HTTP 请求头。 */
export function FeignHeader(name: string): ParameterDecorator {
    return parameter('header', name)
}

/**
 * 将方法参数绑定为服务端原始请求对象（二进制请求体场景）。
 *
 * 客户端请求组装时忽略该参数，真实请求体由 FeignBinaryRequest 方法把 Buffer 原样发送；
 * 服务端请求上下文中间件在 bodyParser 之前收集原始字节并挂在请求对象上，
 * 由实现方法用 `getRawBody(request)` 读取字节。客户端调用时该位置可用 `undefined` 占位。
 */
export function FeignRawBody(): ParameterDecorator {
    return (target, propertyKey, parameterIndex) => {
        if (propertyKey === undefined) throw new Error('Feign 参数装饰器只能用于方法')
        const definition = methodDefinition(target, propertyKey)
        definition.parameters = definition.parameters.filter(item => item.index !== parameterIndex)
        definition.parameters.push({ index: parameterIndex, kind: 'rawBody' })
        Req()(target, propertyKey, parameterIndex)
    }
}

/**
 * 将私有请求头标记为服务间二进制请求体。
 *
 * 与 `FeignBinaryResponse` 对称：请求体为原始字节时，客户端自动携带该标记头；
 * 服务端请求上下文中间件据此跳过 JSON 解析，由 `getRawBody(request)` 读取原始字节。
 * 正常 JSON 请求不会携带该头，因此不影响已有 Feign 接口的入参校验。
 */
export const FEIGN_RAW_BODY_HEADER = 'x-feign-raw-body'
export const FEIGN_RAW_BODY_HEADER_VALUE = '1'

/** 二进制请求体接口自动携带的元数据请求头：请求头里是编码后的元数据字段值。 */
export const FEIGN_BINARY_HEADER_PREFIX = 'x-feign-'

/**
 * 将 Feign 二进制字段名转换为框架自动携带的请求头名称。
 *
 * `folder` → `x-feign-folder`；请求头只承载字符串等标量元数据，Buffer 等正文内容走请求体。
 */
export function getFeignBinaryHeaderName(field: string): string {
    return `${FEIGN_BINARY_HEADER_PREFIX}${field.trim().toLowerCase()}`
}

/** 判断字段是否为二进制请求体应该自动放入请求头的元数据（仅标量字段，Buffer 与数组对象走正文）。 */
export function isFeignBinaryMetaField(value: unknown): boolean {
    if (value === undefined || value === null) return false
    const type = typeof value
    if (type === 'string' || type === 'number' || type === 'boolean') return true
    return false
}

/** 将请求头里的文本参数做 URL 编码，保证中文等非 ASCII 字符能通过 HTTP 头传输。 */
export function encodeFeignHeaderValue(value?: string): string | undefined {
    if (value === undefined || value === null) return undefined
    return encodeURIComponent(value)
}

/** 解码请求头里的 URL 编码文本；非法编码按原值返回。 */
export function decodeFeignHeaderValue(value?: string): string | undefined {
    if (value === undefined || value === null) return undefined
    try {
        return decodeURIComponent(value)
    } catch {
        return value
    }
}

/**
 * 从二进制请求体接口的 `x-feign-*` 请求头解码业务元数据。
 *
 * 调用端把二进制入参里的标量字段自动编码进请求头，服务端在分发前用本函数还原成普通业务入参；
 * 入参里已带值的字段不覆盖，请求头缺失或解码为空时跳过，避免调用端显式传值被旧请求头干扰。
 * `fields` 是业务字段名列表，按“小写请求头名 → 业务字段名”映射还原大小写（如 contentType ← x-feign-contenttype）。
 */
export function decodeFeignBinaryMetaHeaders(
    headers: Record<string, unknown> | undefined,
    input: Record<string, unknown>,
    fields: readonly string[] = []
): Record<string, string> {
    const meta: Record<string, string> = {}
    if (!headers) return meta
    const names = new Map<string, string>()
    for (const field of fields) names.set(getFeignBinaryHeaderName(field), field)
    for (const [key, raw] of Object.entries(headers)) {
        const lower = key.toLowerCase()
        if (!lower.startsWith(FEIGN_BINARY_HEADER_PREFIX)) continue
        if (names.has(lower)) {
            const field = names.get(lower) as string
            if (input[field] !== undefined) continue
            const value = Array.isArray(raw) ? raw[0] : raw
            if (typeof value !== 'string') continue
            const decoded = decodeFeignHeaderValue(value)
            if (decoded !== undefined && decoded !== '') meta[field] = decoded
        }
    }
    return meta
}

/** 二进制请求体接口：从入参对象中取出 Buffer，作为待发送的正文。 */
export function extractFeignBinaryBody(input: unknown): Buffer | Uint8Array | undefined {
    if (Buffer.isBuffer(input)) return input
    if (input instanceof Uint8Array) return input
    if (!input || typeof input !== 'object') return undefined
    for (const value of Object.values(input as Record<string, unknown>)) {
        if (Buffer.isBuffer(value)) return value
        if (value instanceof Uint8Array) return value
    }
    return undefined
}

/**
 * 将 Feign 方法声明为二进制响应。
 *
 * 调用端收到内容不按 JSON 解析，直接返回原始字节；服务端需用 @Res() 输出原始流，
 * 并保持 HttpStatus.Ok。该方法必须与 FeignGet/FeignPost 一起使用。
 */
export function FeignBinaryResponse(): MethodDecorator {
    return (target, propertyKey) => {
        methodDefinition(target, propertyKey).responseType = 'binary'
    }
}

/**
 * 将 Feign 方法声明为二进制请求体。
 *
 * 调用端把 Body 参数（Buffer / Uint8Array）原样作为请求体发送，不做 JSON 序列化；
 * 非二进制 Body 参数仍按 JSON 序列化。服务端可用 `@Body() body: Buffer` 配合原始解析接收。
 */
export function FeignBinaryRequest(): MethodDecorator {
    return (target, propertyKey) => {
        methodDefinition(target, propertyKey).requestType = 'binary'
    }
}

/** 获取客户端级 Feign 配置。 */
export function getFeignClientOptions<TClient extends object>(
    client: FeignTypes.FeignClientConstructor<TClient>
): FeignTypes.FeignClientOptions | undefined {
    let current: Function | undefined = client
    while (current && current !== Function.prototype) {
        const options = clientDefinitions.get(current)
        if (options) return options
        current = Object.getPrototypeOf(current)
    }
    return undefined
}

/** 获取客户端所有方法的 Feign 元数据定义。 */
export function getFeignMethodDefinitions<TClient extends object>(
    client: FeignTypes.FeignClientConstructor<TClient>
): ReadonlyMap<string | symbol, FeignTypes.FeignMethodDefinition> {
    return methodDefinitions.get(client.prototype) ?? new Map()
}
