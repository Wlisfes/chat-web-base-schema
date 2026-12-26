import { randomUUID } from 'node:crypto'
import { AsyncLocalStorage } from 'node:async_hooks'
import type { IncomingMessage, ServerResponse } from 'node:http'
import type { RequestHandler } from 'express'

const REQUEST_ID_PATTERN = /^[A-Za-z0-9._:-]{1,128}$/
/** 原始请求体在请求对象上的暂存键。 */
export const RAW_BODY_SYMBOL = Symbol('chat-web-raw-body')

interface RequestContextCarrier {
    executionMethod?: string
    /** 请求头；二进制 Feign 服务端据此还原 x-feign-* 元数据。 */
    headers?: Record<string, unknown>
    /** 原始请求体；由 requestContextMiddleware 在 bodyParser 之前挂到请求对象上。 */
    [RAW_BODY_SYMBOL]?: Buffer
}

interface RequestContextStore {
    requestId: string
    executionMethod?: string
    request?: RequestContextCarrier
}

const requestStorage = new AsyncLocalStorage<RequestContextStore>()

/**
 * 收集原始请求体，供二进制接收路由（如 Feign 二进制上传）读取。
 *
 * 必须在 bodyParser 之前注册；普通 JSON 请求把内容暂存后继续交给后续中间件解析，
 * 标记为 raw 的路由直接消费原始字节并跳过 JSON 解析，避免 100KB 默认上限与编码问题。
 */
export const requestContextMiddleware: RequestHandler = (request, response, next) => {
    const requestId = resolveRequestId(request.header('x-request-id'))

    request.headers['x-request-id'] = requestId
    response.setHeader('x-request-id', requestId)
    const carrier = request as RequestContextCarrier & {
        headers: Record<string, unknown>
        [RAW_BODY_SYMBOL]?: Buffer
        _body?: unknown
    }
    const store: RequestContextStore = { requestId, request: carrier }
    // 下游统一在 run 内调用：流事件回调（data/end）不继承 AsyncLocalStorage 上下文，
    // 如果在回调里直接 next()，后续 handler 会拿不到请求上下文（Feign 二进制还原、executionMethod 都会失效）。
    const proceed = () => requestStorage.run(store, next)
    requestStorage.run(store, () => {
        if (carrier.headers['x-feign-raw-body'] === '1') {
            collectRawBody(request, response, raw => {
                carrier[RAW_BODY_SYMBOL] = raw
                // body-parser 检查 req._body 为真时跳过解析，避免它再次读取已被消费的流而挂起。
                carrier._body = true
                proceed()
            })
            return
        }
        proceed()
    })
}

/** 读取原始请求体；标记为 raw 的路由未消费流时由本函数收集，超限时回写 413。 */
function collectRawBody(request: IncomingMessage, response: ServerResponse, done: (raw: Buffer) => void): void {
    const chunks: Buffer[] = []
    let size = 0
    request.on('data', (chunk: Buffer | string) => {
        const buffer = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk)
        size += buffer.length
        if (size > MAX_RAW_BODY_BYTES) {
            response.statusCode = 413
            response.setHeader('content-type', 'application/json; charset=utf-8')
            response.end(JSON.stringify({ code: 413, message: '请求体超过上限', data: null }))
            request.destroy()
            return
        }
        chunks.push(buffer)
    })
    request.on('end', () => done(Buffer.concat(chunks)))
    request.on('error', () => done(Buffer.alloc(0)))
}

/** 原始请求体大小上限，覆盖号码文件等大文件服务间上传。 */
const MAX_RAW_BODY_BYTES = 128 * 1024 * 1024

/** 读取中间件收集到的原始请求体；没有时返回空 Buffer。 */
export function getRawBody(request: unknown): Buffer {
    const carrier = request as { [RAW_BODY_SYMBOL]?: Buffer }
    return carrier?.[RAW_BODY_SYMBOL] ?? Buffer.alloc(0)
}

/**
 * 读取当前请求上下文里的原始请求对象。
 *
 * 二进制 Feign 接口的服务端实现只拿到 Nest 按 @FeignBody 注入的普通对象，原始字节与
 * `x-feign-*` 请求头都挂在请求对象上；这里暴露请求对象供共享分发逻辑还原入参。
 */
export function getActiveRequest(): Record<string, unknown> | undefined {
    return requestStorage.getStore()?.request as Record<string, unknown> | undefined
}

export function getActiveRequestId(): string | undefined {
    return requestStorage.getStore()?.requestId
}

export function getActiveExecutionMethod(): string | undefined {
    const store = requestStorage.getStore()
    return store?.executionMethod ?? store?.request?.executionMethod
}

export function setActiveExecutionMethod(executionMethod: string): void {
    const store = requestStorage.getStore()
    if (!store) return

    store.executionMethod = executionMethod
    if (store.request) store.request.executionMethod = executionMethod
}

/** 在指定请求上下文内执行回调；传入 request 后可在回调内用 getActiveRequest 取到请求对象。 */
export function runWithRequestContext<T>(requestId: string, callback: () => T, request?: RequestContextCarrier): T {
    return requestStorage.run({ requestId: resolveRequestId(requestId), request }, callback)
}

export function resolveRequestId(value: unknown): string {
    const candidate = Array.isArray(value) ? value[0] : value
    return typeof candidate === 'string' && REQUEST_ID_PATTERN.test(candidate) ? candidate : randomUUID()
}
