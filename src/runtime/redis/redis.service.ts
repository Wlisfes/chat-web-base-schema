import { Inject, Injectable, Logger, OnApplicationBootstrap, OnApplicationShutdown, Optional } from '@nestjs/common'
import { ConfigService } from '@nestjs/config'
import { createClient, RedisClientType } from 'redis'
import { NacosService } from '../nacos/nacos.service'
import { REDIS_RUNTIME_OPTIONS, RedisConfig, RedisRuntimeOptions } from './redis.interface'

const DEFAULT_REDIS_CONFIG_KEY = 'redis'

function optionalString(value: unknown): string | undefined {
    return typeof value === 'string' && value.trim() ? value.trim() : undefined
}

function requiredString(name: string, value: unknown): string {
    const normalized = optionalString(value)
    if (!normalized) {
        throw new Error(`${name} 必须是非空字符串`)
    }
    return normalized
}

function optionalCredential(name: string, value: unknown): string | undefined {
    if (value === undefined || value === null || value === '') return undefined
    if (typeof value !== 'string') throw new Error(`${name} 必须是字符串`)
    return value.trim() || undefined
}

function parseInteger(name: string, value: unknown, minimum: number, maximum: number): number {
    if (value === undefined || value === null || value === '') {
        throw new Error(`${name} 必须配置`)
    }
    const configured = Number(value)
    if (!Number.isInteger(configured) || configured < minimum || configured > maximum) {
        throw new Error(`${name} 必须是 ${minimum}-${maximum} 之间的整数`)
    }
    return configured
}

function parseOptionalBoolean(name: string, value: unknown): boolean | undefined {
    if (value === undefined || value === null || value === '') {
        return undefined
    }
    if (typeof value === 'boolean') return value
    if (value === 'true') return true
    if (value === 'false') return false
    throw new Error(`${name} 必须是布尔值`)
}

function normalizeRuntimeOptions(options: RedisRuntimeOptions | undefined): RedisRuntimeOptions | undefined {
    if (options === undefined) return undefined
    if (!options || typeof options !== 'object') {
        throw new Error('RedisRuntimeOptions 必须是对象')
    }
    const database = parseInteger('RedisRuntimeOptions.database', options.database, 0, 15)
    const configKey =
        options.configKey === undefined ? DEFAULT_REDIS_CONFIG_KEY : requiredString('RedisRuntimeOptions.configKey', options.configKey)
    return { database, configKey }
}

@Injectable()
export class RedisService implements OnApplicationBootstrap, OnApplicationShutdown {
    private readonly logger = new Logger(RedisService.name)
    private readonly options?: RedisRuntimeOptions
    private client?: RedisClientType

    constructor(
        private readonly configService: ConfigService,
        @Optional() @Inject(REDIS_RUNTIME_OPTIONS) options?: RedisRuntimeOptions,
        @Optional() private readonly nacosService?: NacosService
    ) {
        this.options = normalizeRuntimeOptions(options)
    }

    async onApplicationBootstrap(): Promise<void> {
        await this.nacosService?.loadConfig()
        const connectionUrl = this.getConnectionUrl()
        const parsedConnectionUrl = new URL(connectionUrl)
        const connectTimeout = this.getConnectTimeout()
        this.logger.log(
            'Redis连接配置已解析：source=nacos, ' +
                `authenticated=${Boolean(parsedConnectionUrl.password)}, tls=${parsedConnectionUrl.protocol === 'rediss:'}, ` +
                `database=${parsedConnectionUrl.pathname.slice(1) || '0'}`
        )
        const client = createClient({
            url: connectionUrl,
            socket: {
                ...(connectTimeout === undefined ? {} : { connectTimeout }),
                reconnectStrategy: retries => Math.min(retries * 200, 3000)
            }
        })
        client.on('error', error => this.logger.error(`Redis连接错误：${error instanceof Error ? error.message : String(error)}`))
        this.client = client
        await client.connect()
        await client.ping()
        this.logger.log('Redis连接已就绪')
    }

    async onApplicationShutdown(): Promise<void> {
        if (this.client?.isOpen) {
            await this.client.quit()
        }
    }

    async ping(): Promise<boolean> {
        const client = this.client
        return Boolean(client?.isReady && (await client.ping()) === 'PONG')
    }

    async get(key: string): Promise<string | null> {
        return this.normalizeValue(await this.getClient().get(key))
    }

    async getDel(key: string): Promise<string | null> {
        return this.normalizeValue(await this.getClient().getDel(key))
    }

    /** 写入字符串，不设置过期时间。 */
    async set(key: string, value: string): Promise<void> {
        await this.getClient().set(key, value)
    }

    async setEx(key: string, seconds: number, value: string): Promise<void> {
        await this.getClient().setEx(key, seconds, value)
    }

    async del(key: string): Promise<void> {
        await this.getClient().del(key)
    }

    /** 读取哈希中的一个字段；不存在时返回 null。 */
    async hGet(key: string, field: string): Promise<string | null> {
        return this.normalizeValue(await this.getClient().hGet(key, field))
    }

    /** 一次读取同一个哈希中的多个字段；不存在的字段返回 null。 */
    async hMGet(key: string, fields: string[]): Promise<Array<string | null>> {
        if (fields.length === 0) return []
        const values = await this.getClient().hmGet(key, fields)
        return values.map(value => this.normalizeValue(value))
    }

    /** 读取整个哈希；不存在时返回空对象。 */
    async hGetAll(key: string): Promise<Record<string, string>> {
        return { ...(await this.getClient().hGetAll(key)) } as Record<string, string>
    }

    /** 按 MATCH 扫描键，一次取回全部结果。 */
    async scan(match: string): Promise<string[]> {
        const keys: string[] = []
        for await (const batch of this.getClient().scanIterator({ MATCH: match, COUNT: 500 })) {
            if (Array.isArray(batch)) keys.push(...batch.map(key => String(key)))
            else keys.push(String(batch))
        }
        return keys
    }

    /** 一次往返读取多个哈希；不存在的键返回空对象。 */
    async hGetAllMany(keys: string[]): Promise<Array<Record<string, string>>> {
        if (keys.length === 0) return []
        if (keys.length === 1) return [await this.hGetAll(keys[0])]
        const multi = this.getClient().multi()
        for (const key of keys) multi.hGetAll(key)
        const replies = await multi.exec()
        return (replies ?? []).map(reply => ({ ...((reply ?? {}) as unknown as Record<string, string>) }))
    }

    /** 写入哈希字段，不设置过期时间。 */
    async hSet(key: string, field: string, value: string): Promise<void> {
        await this.getClient().hSet(key, field, value)
    }

    /** 一次写入多个哈希字段，不设置过期时间。值会转成字符串。 */
    async hMSet(key: string, fields: Record<string, string | number>): Promise<void> {
        const entries = Object.entries(fields)
        if (entries.length === 0) throw new Error('Redis hMSet 至少要写入一个字段')
        const normalized = Object.fromEntries(entries.map(([field, value]) => [field, String(value)]))
        await this.getClient().hSet(key, normalized)
    }

    /** 原子增减哈希里的整数字段，返回增减后的值。扣费用负数。 */
    async hIncrBy(key: string, field: string, increment: number): Promise<number> {
        if (!Number.isSafeInteger(increment)) throw new Error('Redis hIncrBy 增量必须是安全整数')
        return this.getClient().hIncrBy(key, field, increment)
    }

    /** 删除哈希字段。 */
    async hDel(key: string, field: string): Promise<void> {
        await this.getClient().hDel(key, field)
    }

    /**
     * 在 Redis 服务端执行 Lua 脚本，读写同一批键时不会被其他命令插入。
     * keys 必须覆盖脚本访问的全部键，ARGV 只放值，不能把键名放进 arguments。
     */
    async eval(script: string, keys: string[], args: Array<string | number> = []): Promise<unknown> {
        if (!script.trim()) {
            throw new Error('Redis eval 脚本不能为空')
        }
        if (keys.length === 0) {
            throw new Error('Redis eval 至少要声明一个键')
        }
        return this.getClient().eval(script, { keys, arguments: args.map(value => String(value)) })
    }

    async rotate(oldKey: string, newKey: string, seconds: number, value: string): Promise<void> {
        await this.getClient().multi().setEx(newKey, seconds, value).del(oldKey).exec()
    }

    private getClient(): RedisClientType {
        if (!this.client) {
            throw new Error('Redis 客户端尚未完成应用启动初始化')
        }
        return this.client
    }

    private getConnectionUrl(): string {
        const configured = this.getRedisConfig()
        const expectedDatabase = this.options?.database
        const database = this.resolveDatabase(configured.database, expectedDatabase)
        const host = requiredString('Redis 配置 host', configured.host)
        const port = parseInteger('Redis 配置 port', configured.port, 1, 65_535)
        const username = optionalCredential('Redis 配置 username', configured.username)
        const password = optionalCredential('Redis 配置 password', configured.password)
        const credentials = password
            ? `${username ? `${encodeURIComponent(username)}:` : ':'}${encodeURIComponent(password)}@`
            : username
              ? `${encodeURIComponent(username)}@`
              : ''
        const tls = parseOptionalBoolean('Redis 配置 tls', configured.tls)
        const protocol = tls ? 'rediss' : 'redis'
        return `${protocol}://${credentials}${host}:${port}/${database}`
    }

    private getRedisConfig(): RedisConfig {
        const key = this.options?.configKey ?? DEFAULT_REDIS_CONFIG_KEY
        const configured = this.configService.get<unknown>(key)
        if (configured === undefined || configured === null) {
            throw new Error(`缺少 Nacos Redis 配置节点：${key}`)
        }
        if (typeof configured !== 'object' || Array.isArray(configured)) {
            throw new Error(`Redis 配置 ${key} 必须是 YAML 对象`)
        }
        return configured as RedisConfig
    }

    private resolveDatabase(value: unknown, expectedDatabase: number | undefined): number {
        const configured = parseInteger('Redis 配置 database', value, 0, 15)
        if (expectedDatabase !== undefined && configured !== expectedDatabase) {
            throw new Error(`Redis 配置 database 必须使用本服务分配的 index：${expectedDatabase}`)
        }
        return expectedDatabase ?? configured
    }

    private getConnectTimeout(): number | undefined {
        const configured = this.getRedisConfig().connectTimeoutMs
        return configured === undefined || configured === null || configured === ''
            ? undefined
            : parseInteger('Redis 配置 connectTimeoutMs', configured, 100, 60_000)
    }

    private normalizeValue(value: string | Buffer | null): string | null {
        return Buffer.isBuffer(value) ? value.toString('utf8') : value
    }
}
