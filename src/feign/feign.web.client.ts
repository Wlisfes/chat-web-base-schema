import { Inject, ServiceUnavailableException, UnauthorizedException } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { timingSafeEqual } from 'node:crypto'
import { getActiveRequest, getRawBody } from '@/utils/modules/request-context'
import {
    assertFeignBinaryRequiredFields,
    decodeFeignBinaryMetaHeaders,
    getFeignClientOptions,
    getFeignMethodDefinitions
} from './feign.decorator'
import type * as FeignTypes from './feign.interface'

/**
 * Feign 服务端实现的最小委托基类。
 *
 * 共享客户端同时承担“调用端代理”和“服务端路由声明”两种职责。服务端 Controller
 * 继承客户端后只需在构造函数中传入真实实现，继承的方法会自动保留共享路由元数据，
 * 从而不再重复声明 Nest 路由装饰器或复制接口签名。
 */
export abstract class FeignWebClient<TImplementation extends object> {
    private readonly implementation?: TImplementation
    /** 由宿主服务的 ConfigModule 注入，用于读取 Nacos 中的服务间凭据。 */
    @Inject(ConfigService)
    private configService?: ConfigService

    protected constructor(implementation?: TImplementation, configService?: ConfigService) {
        this.implementation = implementation
        if (configService) this.configService = configService
    }

    /** 将共享客户端方法转发给服务端业务实现；调用端代理不会执行此方法。 */
    protected dispatch<TMethod extends keyof TImplementation>(
        method: TMethod,
        ...args: TImplementation[TMethod] extends (...parameters: infer TParameters) => unknown ? TParameters : never
    ): TImplementation[TMethod] extends (...parameters: any[]) => infer TResult ? TResult : never {
        if (!this.implementation) throw new Error(`${this.constructor.name} 必须由 FeignModule 注入或提供服务实现`)
        this.assertAuthorization(args)
        const handler = this.implementation[method]
        if (typeof handler !== 'function') throw new Error(`Feign 服务实现缺少 ${String(method)} 方法`)
        return handler.apply(this.implementation, this.resolveServerArgs(method, args)) as TImplementation[TMethod] extends (
            ...parameters: any[]
        ) => infer TResult
            ? TResult
            : never
    }

    /**
     * 把收到的服务端参数还原成业务实现需要的入参。
     *
     * 二进制请求体接口（requestType='binary'）的约定是：正文为原始字节，标量元数据放在 `x-feign-*` 请求头。
     * Nest 按 @FeignHeader/@FeignBody 注入后，body 参数只是一个普通对象；这里统一从请求上下文取原始字节作为
     * `buffer`，把请求头元数据解码成业务字段，再交给业务实现，宿主服务无需覆写共享声明方法。
     * 普通 JSON 接口原样返回参数，不受影响。
     */
    private resolveServerArgs(method: keyof TImplementation, args: unknown[]): unknown[] {
        const definition = this.findMethodDefinition(method as string | symbol)
        if (definition?.requestType !== 'binary') return args
        const bodyIndex = definition.parameters.find(parameter => parameter.kind === 'body')?.index
        if (bodyIndex === undefined || bodyIndex >= args.length) return args
        const body = args[bodyIndex]
        const input = body && typeof body === 'object' ? (body as Record<string, unknown>) : {}
        // 原始字节和 x-feign-* 请求头挂在请求上下文里的请求对象上，不在 Nest 注入的 body 对象里；
        // 找不到请求对象时退回 body 对象本身，兼容直接构造调用方手工塞入标记的场景。
        const request = getActiveRequest()
        const headers =
            request?.headers && typeof request.headers === 'object'
                ? (request.headers as Record<string, unknown>)
                : input.headers && typeof input.headers === 'object'
                  ? (input.headers as Record<string, unknown>)
                  : undefined
        const meta = decodeFeignBinaryMetaHeaders(headers, input, this.getBodyFields(definition))
        const rawBody = getRawBody(request ?? input)
        const resolvedInput = { ...input, ...meta, buffer: rawBody }
        assertFeignBinaryRequiredFields(resolvedInput, this.getRequiredBodyFields(definition))
        const resolved = [...args]
        resolved[bodyIndex] = resolvedInput
        return resolved
    }

    /**
     * 读取二进制请求体声明的业务字段名（@FeignBody 的字段列表）。
     *
     * Nest 会把请求头名统一转成小写，只有字段列表才能把 `x-feign-contenttype` 还原回 `contentType`，
     * 不依赖运行时反射的 DTO 类型元数据。
     */
    private getBodyFields(definition: FeignTypes.FeignMethodDefinition): string[] {
        const body = definition.parameters.find(parameter => parameter.kind === 'body')
        return body?.fields ?? []
    }

    /** 读取二进制请求体声明的必填业务字段名，缺失时由分发层校验拦截。 */
    private getRequiredBodyFields(definition: FeignTypes.FeignMethodDefinition): string[] {
        const body = definition.parameters.find(parameter => parameter.kind === 'body')
        return body?.required ?? []
    }

    /**
     * 沿继承链查找当前控制器方法的共享声明元数据。
     *
     * 服务端 Controller 是共享客户端的子类，方法定义登记在父类原型上；子类若覆写方法，
     * 同样要能找到父类的声明，才能按原始请求体类型做适配。
     */
    private findMethodDefinition(method: string | symbol): FeignTypes.FeignMethodDefinition | undefined {
        let current: Function | undefined = this.constructor
        while (current && current !== Function.prototype) {
            const definition = getFeignMethodDefinitions(current as FeignTypes.FeignClientConstructor).get(method)
            if (definition) return definition
            current = Object.getPrototypeOf(current)
        }
        return undefined
    }

    /**
     * 解析服务端收到的 Bearer 凭据。
     *
     * 常规 Feign 接口把 authorization 作为首个参数；二进制请求体接口以文件内容作为正文参数，
     * 调用端把 authorization 放在正文参数后的选项对象里（由共享客户端在 dispatch 时传入）。
     */
    private resolveAuthorization(args: unknown[]): unknown {
        const first = args[0]
        if (typeof first === 'string' && /^Bearer\s+\S+$/i.test(first)) return first
        const options = args[args.length - 1] as { authorization?: unknown } | undefined
        if (options && typeof options === 'object' && typeof options.authorization === 'string') return options.authorization
        return first
    }

    /** 校验服务端 Feign 请求携带的 Bearer 凭据，并按客户端配置校验服务间令牌。 */
    private assertAuthorization(args: unknown[]): void {
        const options = getFeignClientOptions(this.constructor as FeignTypes.FeignClientConstructor)
        if (!options) throw new Error(`${this.constructor.name} 缺少 FeignClient 配置`)

        const authorization = this.resolveAuthorization(args)
        const authorizationMatch = typeof authorization === 'string' ? authorization.match(/^Bearer\s+([^\s]+)$/i) : undefined
        if (!authorizationMatch) throw new UnauthorizedException('缺少有效的 Bearer 访问令牌')

        // 只有明确声明 serviceTokenKey 的服务端 Feign 接口才执行服务间凭据校验；
        // 用户令牌内省使用 Auth 独立内部协议，不属于业务 Feign 契约。
        if (!options.serviceTokenKey) return
        if (!this.configService) throw new Error(`${this.constructor.name} 未注入 ConfigService，无法校验服务间凭据`)

        const configured = this.configService.get<unknown>(options.serviceTokenKey)
        if (typeof configured !== 'string' || !configured.trim()) {
            throw new ServiceUnavailableException(`Nacos 配置 ${options.serviceTokenKey} 未配置服务间凭据`)
        }
        const configuredToken = configured.trim().replace(/^Bearer\s+/i, '')
        if (!configuredToken || !this.secureEquals(authorizationMatch[1], configuredToken)) {
            throw new UnauthorizedException('服务间 Bearer 凭据无效')
        }
    }

    /** 使用定时安全比较，避免直接字符串比较泄露令牌差异。 */
    private secureEquals(left: string, right: string): boolean {
        const leftBuffer = Buffer.from(left)
        const rightBuffer = Buffer.from(right)
        return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer)
    }
}
