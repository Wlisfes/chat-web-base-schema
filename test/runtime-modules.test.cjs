const assert = require('node:assert/strict')
const test = require('node:test')

const { BadGatewayException, RequestMethod, ServiceUnavailableException, UnauthorizedException } = require('@nestjs/common')
const {
    GATEWAY_PRINCIPAL_HEADER,
    GATEWAY_STRIPPED_HEADERS,
    getGatewayPrincipalMaxAge,
    getGatewayPrincipalSecret,
    signGatewayPrincipal,
    TokenService,
    verifyGatewayPrincipal
} = require('../dist/src/runtime/auth')
const { AuthSessionService } = require('../dist/src/runtime/auth-session')
const { NacosLongPollingHttpAgent } = require('../dist/src/runtime/nacos/nacos-http-agent')
const { assertMysqlDatabaseIsolation, createMysqlOptions } = require('../dist/src/runtime/database')
const {
    fetchAppendFinanceBrandOptions,
    fetchAppendSkylineUserOptions,
    FeignClient,
    FeignClientCrmManager,
    FeignClientFactory,
    FeignClientFinanceManager,
    FeignClientSkylineManager,
    FeignClientStorageManager,
    FeignWebClient,
    getFeignClientOptions,
    resolveFeignServiceAuthorization
} = require('../dist/src/feign')
const { PATH_METADATA, METHOD_METADATA, ROUTE_ARGS_METADATA } = require('@nestjs/common/constants')
const { forRootNacosRuntimeOptions, NACOS_RUNTIME_OPTIONS, NacosModule, NacosService } = require('../dist/src/runtime/nacos')
const { REDIS_RUNTIME_OPTIONS, RedisModule, RedisService } = require('../dist/src/runtime/redis')
const { runWithRequestContext } = require('../dist/src/utils/modules/request-context')

test('Feign 公共入口仅导出正式 Manager 命名', () => {
    const feign = require('../dist/src/feign')
    assert.equal(feign.FeignClientAccountManager, undefined)
    assert.equal(typeof feign.FeignClientFinanceManager, 'function')
    assert.equal(typeof feign.FeignClientCrmManager, 'function')
    assert.equal(typeof feign.FeignClientSkylineManager, 'function')
    assert.equal(typeof feign.FeignClientStorageManager, 'function')
})

function config(initial = {}) {
    const values = { ...initial }
    return {
        get(key, fallback) {
            if (Object.prototype.hasOwnProperty.call(values, key)) return values[key]
            const resolved = key.split('.').reduce((current, segment) => {
                if (!current || typeof current !== 'object' || !Object.prototype.hasOwnProperty.call(current, segment)) return undefined
                return current[segment]
            }, values)
            return resolved === undefined ? fallback : resolved
        },
        set(key, value) {
            values[key] = value
        },
        values
    }
}

function nacosOptions(overrides = {}) {
    return {
        serverAddr: 'nacos.internal:8848',
        namespace: 'example-namespace',
        username: 'example-user',
        password: 'example-password',
        requestTimeout: 5000,
        configDataId: 'chat-web-example-service.yaml',
        configGroup: 'EXAMPLE_CONFIG_GROUP',
        registerEnabled: true,
        discoveryEnabled: true,
        discoveryRequired: false,
        configEnabled: true,
        configRequired: true,
        registerRequired: true,
        serviceName: 'chat-web-example-service',
        discoveryGroup: 'EXAMPLE_DISCOVERY_GROUP',
        registerIp: '10.0.0.8',
        registerPort: 3020,
        registerWeight: 1,
        ...overrides
    }
}

function minimalNacosOptions(overrides = {}) {
    return {
        serverAddr: 'nacos.internal:8848',
        namespace: 'example-namespace',
        serviceName: 'chat-web-minimal-service',
        registerPort: 3020,
        ...overrides
    }
}

function nacosRuntimeEnvironment(overrides = {}) {
    return {
        PORT: '3020',
        NACOS_SERVER: undefined,
        NACOS_NAMESPACE: undefined,
        NACOS_USERNAME: undefined,
        NACOS_PASSWORD: undefined,
        NACOS_REQUEST_TIMEOUT: undefined,
        NACOS_CONFIG_DATA_ID: undefined,
        NACOS_CONFIG_GROUP: undefined,
        NACOS_REGISTER_ENABLED: undefined,
        NACOS_DISCOVERY_ENABLED: undefined,
        NACOS_DISCOVERY_REQUIRED: undefined,
        NACOS_CONFIG_ENABLED: undefined,
        NACOS_CONFIG_REQUIRED: undefined,
        NACOS_REGISTER_REQUIRED: undefined,
        NACOS_SERVICE_NAME: 'chat-web-example-service',
        NACOS_REGISTER_IP: undefined,
        NACOS_GROUP: undefined,
        NACOS_REGISTER_PORT: undefined,
        NACOS_REGISTER_WEIGHT: undefined,
        ...overrides
    }
}

function nacosShadowConfig(overrides = {}) {
    return config({
        NACOS_SERVER: 'hidden.example:8848',
        NACOS_NAMESPACE: 'hidden-namespace',
        NACOS_USERNAME: 'hidden-user',
        NACOS_PASSWORD: 'hidden-password',
        NACOS_CONFIG_DATA_ID: 'hidden.yaml',
        NACOS_CONFIG_GROUP: 'HIDDEN_CONFIG_GROUP',
        NACOS_GROUP: 'HIDDEN_DISCOVERY_GROUP',
        NACOS_SERVICE_NAME: 'hidden-service',
        NACOS_REGISTER_ENABLED: true,
        NACOS_REGISTER_REQUIRED: false,
        NACOS_REGISTER_IP: '192.0.2.1',
        NACOS_REGISTER_PORT: 6553,
        'server.port': 6554,
        ...overrides
    })
}

function withPatchedNacosClients({ configContent = 'remoteOnly: applied', registrationError, instances = [], queryList } = {}) {
    const nacosConfigModule = require('nacos-config')
    const nacosNamingModule = require('nacos-naming')
    const originalConfigClient = nacosConfigModule.NacosConfigClient
    const originalNamingClient = nacosNamingModule.NacosNamingClient
    const records = {
        configClientOptions: [],
        configGetConfigCalls: [],
        configSubscribeCalls: [],
        namingClientOptions: [],
        registerInstanceCalls: [],
        deregisterInstanceCalls: [],
        getAllInstancesCalls: [],
        queryListCalls: [],
        subscribeCalls: [],
        unsubscribeCalls: [],
        readyCalls: 0,
        namingCloseCalls: 0
    }

    class FakeNacosConfigClient {
        constructor(options) {
            this.options = options
            records.configClientOptions.push(options)
        }

        async getConfig(dataId, group) {
            records.configGetConfigCalls.push({ dataId, group })
            return configContent
        }

        subscribe(subscription, listener) {
            records.configSubscribeCalls.push(subscription)
            this.listener = listener
        }

        unSubscribe() {}

        close() {}
    }

    class FakeNacosNamingClient {
        constructor(options) {
            this.options = options
            records.namingClientOptions.push(options)
            if (queryList !== undefined) {
                this._serverProxy = {
                    async queryList(serviceName, clusters, udpPort, healthyOnly) {
                        records.queryListCalls.push({ serviceName, clusters, udpPort, healthyOnly })
                        return typeof queryList === 'function' ? queryList() : queryList
                    }
                }
            }
        }

        async ready() {
            records.readyCalls += 1
        }

        async registerInstance(serviceName, instance, group) {
            records.registerInstanceCalls.push({ serviceName, instance, group })
            if (registrationError) {
                throw registrationError
            }
        }

        async deregisterInstance(serviceName, instance, group) {
            records.deregisterInstanceCalls.push({ serviceName, instance, group })
        }

        async getAllInstances(serviceName, group, clusters, subscribe) {
            records.getAllInstancesCalls.push({ serviceName, group, clusters, subscribe })
            return instances
        }

        subscribe(info, listener) {
            records.subscribeCalls.push(info)
            this.listener = listener
        }

        unSubscribe(info, listener) {
            records.unsubscribeCalls.push({ info, listener })
        }

        async _close() {
            records.namingCloseCalls += 1
        }
    }

    nacosConfigModule.NacosConfigClient = FakeNacosConfigClient
    nacosNamingModule.NacosNamingClient = FakeNacosNamingClient

    return {
        records,
        restore() {
            nacosConfigModule.NacosConfigClient = originalConfigClient
            nacosNamingModule.NacosNamingClient = originalNamingClient
        }
    }
}

/** 网关身份上下文测试使用的固定密钥。 */
const PRINCIPAL_SECRET = '0123456789abcdef0123456789abcdef'

test('网关签发的身份上下文可被业务服务验签还原', () => {
    const signed = signGatewayPrincipal(
        { uid: '2149446185344106496', number: '1234', name: '张三', sessionId: 'session-id' },
        PRINCIPAL_SECRET
    )
    assert.deepEqual(verifyGatewayPrincipal(signed, PRINCIPAL_SECRET, 60), {
        uid: '2149446185344106496',
        number: '1234',
        name: '张三',
        sessionId: 'session-id'
    })
})

test('身份上下文拒绝篡改、错误密钥和过期签发时间', () => {
    const principal = { uid: '2149446185344106496', number: '1234', name: '张三', sessionId: 'session-id' }
    const signed = signGatewayPrincipal(principal, PRINCIPAL_SECRET)
    const [payload, signature] = signed.split('.')

    assert.equal(verifyGatewayPrincipal(`${payload}x.${signature}`, PRINCIPAL_SECRET, 60), undefined)
    // 只改签名末位时，base64url 填充位可能解码成相同字节，必须改有效数据位。
    const tamperedSignature = `${signature[0] === 'A' ? 'B' : 'A'}${signature.slice(1)}`
    assert.equal(verifyGatewayPrincipal(`${payload}.${tamperedSignature}`, PRINCIPAL_SECRET, 60), undefined)
    assert.equal(verifyGatewayPrincipal(signed, 'abcdef0123456789abcdef0123456789', 60), undefined)
    assert.equal(verifyGatewayPrincipal(undefined, PRINCIPAL_SECRET, 60), undefined)
    assert.equal(verifyGatewayPrincipal('not-a-context', PRINCIPAL_SECRET, 60), undefined)

    // 超出有效期的上下文必须被拒绝，避免被抓取后重放。
    const expired = signGatewayPrincipal(principal, PRINCIPAL_SECRET, Math.floor(Date.now() / 1000) - 120)
    assert.equal(verifyGatewayPrincipal(expired, PRINCIPAL_SECRET, 60), undefined)

    // 明显超前的签发时间同样拒绝。
    const future = signGatewayPrincipal(principal, PRINCIPAL_SECRET, Math.floor(Date.now() / 1000) + 600)
    assert.equal(verifyGatewayPrincipal(future, PRINCIPAL_SECRET, 60), undefined)
})

test('身份上下文配置缺失或过短时拒绝启动', () => {
    assert.throws(() => getGatewayPrincipalSecret(config()), /gateway\.principal\.secret/)
    assert.throws(() => getGatewayPrincipalSecret(config({ gateway: { principal: { secret: 'short' } } })), /至少32位/)
    assert.equal(getGatewayPrincipalSecret(config({ gateway: { principal: { secret: PRINCIPAL_SECRET } } })), PRINCIPAL_SECRET)

    assert.equal(getGatewayPrincipalMaxAge(config()), 60)
    assert.equal(getGatewayPrincipalMaxAge(config({ gateway: { principal: { maxAgeSeconds: 120 } } })), 120)
    assert.throws(() => getGatewayPrincipalMaxAge(config({ gateway: { principal: { maxAgeSeconds: 1 } } })), /5-600/)
})

test('身份上下文拒绝缺少工号或姓名的主体', () => {
    assert.equal(
        verifyGatewayPrincipal(
            signGatewayPrincipal({ uid: '2149446185344106496', number: '', name: '张三', sessionId: 'session-id' }, PRINCIPAL_SECRET),
            PRINCIPAL_SECRET,
            60
        ),
        undefined
    )
    assert.equal(
        verifyGatewayPrincipal(
            signGatewayPrincipal({ uid: '2149446185344106496', number: '1234', name: '张', sessionId: 'session-id' }, PRINCIPAL_SECRET),
            PRINCIPAL_SECRET,
            60
        ),
        undefined
    )
})

test('网关必须剥离的入站头部覆盖身份上下文', () => {
    assert.equal(GATEWAY_PRINCIPAL_HEADER, 'x-gateway-principal')
    assert.equal(GATEWAY_STRIPPED_HEADERS.includes(GATEWAY_PRINCIPAL_HEADER), true)
})

test('Skyline 业务 Feign 客户端可被直接继承为服务端路由且不再暴露内省接口', async () => {
    class SkylineFeignController extends FeignClientSkylineManager {}
    const controller = new SkylineFeignController(
        {
            async httpBaseSkylineColumnUserResolver(authorization, input) {
                return { authorization, input }
            },
            async httpBaseSkylineUserResolver(authorization, input) {
                return { authorization, input }
            }
        },
        config({ gateway: { feign: { service_token: 'service-token' } } })
    )

    assert.equal(SkylineFeignController.prototype.introspect, undefined)
    assert.equal(SkylineFeignController.prototype.httpBaseCrmUserResolver, undefined)

    // 服务间路由带 /feign/<服务名> 前缀，网关不改写，因此不会与公开业务路由冲突。
    const httpBaseSkylineColumnUserResolver = SkylineFeignController.prototype.httpBaseSkylineColumnUserResolver
    assert.equal(Reflect.getMetadata(PATH_METADATA, httpBaseSkylineColumnUserResolver), '/feign/skyline/user/column/resolve')
    assert.equal(Reflect.getMetadata(METHOD_METADATA, httpBaseSkylineColumnUserResolver), RequestMethod.POST)
    assert.equal(Reflect.getMetadata('auth:is-public', httpBaseSkylineColumnUserResolver), true)
    assert.equal(
        Reflect.getMetadata(ROUTE_ARGS_METADATA, SkylineFeignController, 'httpBaseSkylineColumnUserResolver')['6:0'].data,
        'authorization'
    )
    assert.deepEqual(await controller.httpBaseSkylineColumnUserResolver('Bearer service-token', { uids: ['1'] }), {
        authorization: 'Bearer service-token',
        input: { uids: ['1'] }
    })

    const httpBaseSkylineUserResolver = SkylineFeignController.prototype.httpBaseSkylineUserResolver
    assert.equal(Reflect.getMetadata(PATH_METADATA, httpBaseSkylineUserResolver), '/feign/skyline/user/resolve')
    assert.equal(Reflect.getMetadata(METHOD_METADATA, httpBaseSkylineUserResolver), RequestMethod.POST)
    assert.equal(Reflect.getMetadata('auth:is-public', httpBaseSkylineUserResolver), true)
    assert.equal(
        Reflect.getMetadata(ROUTE_ARGS_METADATA, SkylineFeignController, 'httpBaseSkylineUserResolver')['6:0'].data,
        'authorization'
    )
    assert.equal(SkylineFeignController.prototype.httpBaseSkylineBatchUserResolver, undefined)
    assert.deepEqual(await controller.httpBaseSkylineUserResolver('Bearer service-token', { uid: '1' }), {
        authorization: 'Bearer service-token',
        input: { uid: '1' }
    })

    /** 业务 Feign 的 Authorization 位承载服务凭据，凭据不匹配必须拒绝。 */
    await assert.rejects(() => controller.httpBaseSkylineColumnUserResolver('Bearer user-token', { uids: ['1'] }), UnauthorizedException)
    await assert.rejects(() => controller.httpBaseSkylineUserResolver('Bearer user-token', { uid: '1' }), UnauthorizedException)
})

test('业务 Feign 调用端统一从 Nacos 读取服务凭据组装 Authorization', () => {
    assert.equal(
        resolveFeignServiceAuthorization(config({ gateway: { feign: { service_token: 'service-token' } } })),
        'Bearer service-token'
    )
    assert.equal(
        resolveFeignServiceAuthorization(config({ gateway: { feign: { service_token: 'Bearer service-token' } } })),
        'Bearer service-token'
    )
    assert.throws(() => resolveFeignServiceAuthorization(config()), ServiceUnavailableException)
})

test('账号操作人还原工具按字段去重、分批调用并保留缺失账号 uid', async () => {
    const calls = []
    const client = {
        async httpBaseSkylineColumnUserResolver(authorization, input) {
            calls.push({ authorization, uids: input.uids, fields: input.fields })
            return input.uids
                .filter(uid => uid !== 'missing')
                .map(uid => ({ uid, number: `N${uid}`, name: `U${uid}`, avatar: uid === '1' ? 'a.png' : '' }))
        }
    }
    const extra = Array.from({ length: 100 }, (_, index) => ({ createBy: String(index + 10), modifyBy: '' }))
    const source = [{ id: 1, createBy: '1', modifyBy: 'missing' }, { id: 2, createBy: '1', modifyBy: undefined }, ...extra]
    const first = source[0]
    const list = await fetchAppendSkylineUserOptions(client, config({ gateway: { feign: { service_token: 'service-token' } } }), source, [
        'createBy',
        'modifyBy'
    ])

    assert.equal(list, source)
    assert.equal(list[0], first)

    assert.equal(calls.length, 2)
    assert.equal(
        calls.every(call => call.authorization === 'Bearer service-token'),
        true
    )
    assert.equal(calls.flatMap(call => call.uids).length, 102)
    assert.deepEqual(list[0].createByOptions, { uid: '1', number: 'N1', name: 'U1', avatar: 'a.png' })
    assert.deepEqual(list[0].modifyByOptions, { uid: 'missing' })
    assert.equal(list[1].modifyByOptions, undefined)
    assert.deepEqual(list[2].createByOptions, { uid: '10', number: 'N10', name: 'U10' })
    assert.equal(calls[0].fields, undefined)
})

test('账号操作人还原工具把系统账号 0 固定还原为系统且不请求 Skyline', async () => {
    const calls = []
    const client = {
        async httpBaseSkylineColumnUserResolver(_authorization, input) {
            calls.push(input.uids)
            return input.uids.map(uid => ({ uid, name: `U${uid}` }))
        }
    }
    const list = await fetchAppendSkylineUserOptions(
        client,
        config({ gateway: { feign: { service_token: 'service-token' } } }),
        [
            { createBy: '0', modifyBy: '1' },
            { createBy: '0', modifyBy: '0' }
        ],
        ['createBy', 'modifyBy']
    )

    assert.deepEqual(calls, [['1']])
    assert.deepEqual(list[0].createByOptions, { uid: '0', name: '系统' })
    assert.deepEqual(list[0].modifyByOptions, { uid: '1', name: 'U1' })
    assert.deepEqual(list[1].modifyByOptions, { uid: '0', name: '系统' })

    const empty = await fetchAppendSkylineUserOptions(client, config(), [{ createBy: '0' }], ['createBy'])
    assert.equal(calls.length, 1)
    assert.deepEqual(empty[0].createByOptions, { uid: '0', name: '系统' })
})

test('账号操作人还原工具支持扩展返回字段', async () => {
    let received
    const client = {
        async httpBaseSkylineColumnUserResolver(_authorization, input) {
            received = input
            return [{ uid: '1', name: '张三', phone: '13800000000' }]
        }
    }
    const [item] = await fetchAppendSkylineUserOptions(
        client,
        config({ gateway: { feign: { service_token: 'service-token' } } }),
        [{ modifyBy: '1' }],
        ['modifyBy'],
        { fields: ['phone'] }
    )

    assert.deepEqual(received, { uids: ['1'], fields: ['phone'] })
    assert.deepEqual(item.modifyByOptions, { uid: '1', name: '张三', phone: '13800000000' })
})

test('品牌还原工具直接在原列表项上追加选项', async () => {
    const client = {
        async httpBaseFinanceColumnBrandResolver(_authorization, input) {
            return input.keyIds.filter(keyId => keyId !== 404).map(keyId => ({ keyId, name: `B${keyId}`, status: 'enable' }))
        }
    }
    const source = [{ brandKeyId: 1001 }, { brandKeyId: 404 }, { brandKeyId: null }]
    const first = source[0]
    const list = await fetchAppendFinanceBrandOptions(client, config({ gateway: { feign: { service_token: 'service-token' } } }), source, [
        'brandKeyId'
    ])

    assert.equal(list, source)
    assert.equal(list[0], first)
    assert.deepEqual(first.brandKeyIdOptions, { keyId: 1001, name: 'B1001', status: 'enable' })
    assert.deepEqual(source[1].brandKeyIdOptions, { keyId: 404 })
    assert.equal(source[2].brandKeyIdOptions, undefined)
})

test('存储 Feign 上传、获取文件信息、获取下载地址返回同一组文件字段', () => {
    const { StorageUploadObjectResponseDto, StorageFileInfoResponseDto, StoragePresignDownloadResponseDto } = require('../dist/src/feign')
    const fileFields = ['fileId', 'fileName', 'fileKey', 'fileSize', 'bucket', 'source']
    const upload = new StorageUploadObjectResponseDto()
    const info = new StorageFileInfoResponseDto()
    const download = new StoragePresignDownloadResponseDto()
    for (const field of fileFields) {
        assert.ok(field in upload, `StorageUploadObjectResponseDto 缺少 ${field}`)
        assert.ok(field in info, `StorageFileInfoResponseDto 缺少 ${field}`)
        assert.ok(field in download, `StoragePresignDownloadResponseDto 缺少 ${field}`)
    }
    assert.ok('fileUrl' in upload && 'checkUrl' in upload && 'expire' in upload)
    assert.ok('url' in download && 'checkUrl' in download && 'expire' in download && 'key' in download)
})

test('存储 Feign 客户端按文件 ID 查询文件信息并返回统一文件字段', async () => {
    let request
    const data = {
        fileId: '680b5a6e-6054-42ea-a3f7-e9032630471b',
        fileName: 'numbers.xlsx',
        fileKey: 'sms/sheet/680b5a6e-6054-42ea-a3f7-e9032630471b',
        fileSize: 2048,
        bucket: 'web',
        source: 'chat-web-sms-service'
    }
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async (url, init) => {
            request = { url: String(url), init }
            return new Response(JSON.stringify({ data, code: 200, message: '成功' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
    )
    const client = factory.create(FeignClientStorageManager)
    const result = await client.httpBaseStorageFileResolver('Bearer service-token', {
        fileId: '680b5a6e-6054-42ea-a3f7-e9032630471b'
    })
    assert.deepEqual(result, data)
    assert.equal(request.url, 'http://gateway.internal:5000/feign/storage/file/resolve')
    assert.equal(request.init.method, 'POST')
    assert.equal(request.init.body, JSON.stringify({ fileId: '680b5a6e-6054-42ea-a3f7-e9032630471b' }))
})

test('存储 Feign 客户端查询对象元数据时返回对象元数据与文件字段', async () => {
    let request
    const data = {
        key: 'sms/sheet/680b5a6e-6054-42ea-a3f7-e9032630471b',
        id: '680b5a6e-6054-42ea-a3f7-e9032630471b',
        size: 5,
        contentType: 'text/csv',
        etag: 'abc',
        lastModified: '2026-12-25 18:00:00',
        fileId: '680b5a6e-6054-42ea-a3f7-e9032630471b',
        fileName: 'numbers.xlsx',
        fileKey: 'sms/sheet/680b5a6e-6054-42ea-a3f7-e9032630471b',
        fileSize: 2048,
        bucket: 'web',
        source: 'chat-web-sms-service'
    }
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async (url, init) => {
            request = { url: String(url), init }
            return new Response(JSON.stringify({ data, code: 200, message: '成功' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
    )
    const result = await factory.create(FeignClientStorageManager).httpBaseStorageObjectResolver('Bearer service-token', {
        key: 'sms/sheet/680b5a6e-6054-42ea-a3f7-e9032630471b'
    })
    assert.deepEqual(result, data)
    assert.equal(request.url, 'http://gateway.internal:5000/feign/storage/object/resolve')
})

test('业务 Feign 客户端统一读取 Gateway 地址和超时并在启动时校验配置', () => {
    const missing = new FeignClientFactory(config(), async () => new Response())
    missing.create(FeignClientSkylineManager)
    assert.throws(() => missing.onApplicationBootstrap(), /Nacos 配置 gateway\.feign\.url/)

    const configured = new FeignClientFactory(
        config({
            gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 3000 } }
        }),
        async () => new Response()
    )
    configured.create(FeignClientSkylineManager)
    configured.create(FeignClientFinanceManager)
    configured.create(FeignClientStorageManager)
    assert.doesNotThrow(() => configured.onApplicationBootstrap())
    assert.equal(getFeignClientOptions(FeignClientFinanceManager).baseUrlConfigKey, 'gateway.feign.url')
    assert.equal(getFeignClientOptions(FeignClientCrmManager).baseUrlConfigKey, 'gateway.feign.url')
    assert.equal(getFeignClientOptions(FeignClientSkylineManager).baseUrlConfigKey, 'gateway.feign.url')
    assert.equal(getFeignClientOptions(FeignClientStorageManager).baseUrlConfigKey, 'gateway.feign.url')
    assert.equal(getFeignClientOptions(FeignClientSkylineManager).timeoutConfigKey, 'gateway.feign.timeout')
    assert.equal(getFeignClientOptions(FeignClientFinanceManager).timeoutConfigKey, 'gateway.feign.timeout')
    assert.equal(getFeignClientOptions(FeignClientStorageManager).timeoutConfigKey, 'gateway.feign.timeout')
})

test('Feign 二进制响应直接返回原始字节，不按 JSON 外壳解析', async () => {
    const schema = require('../dist/src/feign')
    const payload = Buffer.from('号码,13800138000\n')
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async () => new Response(payload, { status: 200, headers: { 'content-type': 'application/octet-stream' } })
    )
    const result = await factory.create(FeignClientStorageManager).httpBaseStorageObjectDownload('Bearer service-token', {
        key: 'sms/sheet/1.bin'
    })
    assert.ok(Buffer.isBuffer(result))
    assert.deepEqual(result, payload)
})

test('Feign 二进制响应失败时按 JSON 错误体抛出异常', async () => {
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async () =>
            new Response(JSON.stringify({ code: 404, message: '对象不存在' }), {
                status: 404,
                headers: { 'content-type': 'application/json' }
            })
    )
    await assert.rejects(
        () => factory.create(FeignClientStorageManager).httpBaseStorageObjectDownload('Bearer service-token', { key: 'sms/sheet/x' }),
        /对象不存在/
    )
})

test('提交到 Gateway 的 Storage Feign 接口保留 /feign/storage 前缀并传递对象键请求体', async () => {
    let request
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async (url, init) => {
            request = { url: String(url), init }
            return new Response(JSON.stringify({ data: { key: 'sms/sheet/1.bin', deleted: true }, code: 200, message: '成功' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
    )
    const service = factory.create(FeignClientStorageManager)
    const result = await service.httpBaseStorageObjectDelete('Bearer service-token', { key: 'sms/sheet/1.bin' })
    assert.equal(request.url, 'http://gateway.internal:5000/feign/storage/object/delete')
    assert.equal(request.init.method, 'POST')
    assert.equal(request.init.headers.get('authorization'), 'Bearer service-token')
    assert.equal(request.init.headers.get('content-type'), 'application/json')
    assert.equal(request.init.body, JSON.stringify({ key: 'sms/sheet/1.bin' }))
    assert.deepEqual(result, { key: 'sms/sheet/1.bin', deleted: true })
})

test('shared Feign finance client triggers server-owned currency exchange synchronization', async () => {
    let request
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async (url, init) => {
            request = { url: String(url), init }
            return new Response(
                JSON.stringify({
                    data: {
                        date: '2026-09-02',
                        count: 1,
                        list: [{ currency: 'CNY', rate: 7.2534, date: '2026-09-02' }]
                    },
                    code: 200,
                    message: '成功'
                }),
                { status: 200, headers: { 'content-type': 'application/json' } }
            )
        }
    )
    const service = factory.create(FeignClientFinanceManager)
    const result = await service.httpBaseFinanceSyncCurrencyExchange('Bearer finance-token')

    // 客户端访问 Gateway，保留目标服务的 Feign 路径前缀。
    assert.equal(request.url, 'http://gateway.internal:5000/feign/finance/currency/exchange/sync')
    assert.equal(request.init.method, 'POST')
    assert.equal(request.init.headers.get('authorization'), 'Bearer finance-token')
    assert.equal(request.init.body, undefined)
    assert.deepEqual(result, {
        date: '2026-09-02',
        count: 1,
        list: [{ currency: 'CNY', rate: 7.2534, date: '2026-09-02' }]
    })
})

test('财务 Feign 客户端触发供应商钱包余额同步：无请求体，返回统计数量', async () => {
    let request
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async (url, init) => {
            request = { url: String(url), init }
            const data = { total: 4, updated: 1, unchanged: 3, restored: 0, invalidUserKeyIds: [] }
            return new Response(JSON.stringify({ data, code: 200, message: '成功' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
    )
    const result = await factory.create(FeignClientFinanceManager).httpBaseFinanceSyncSrmUserWallet('Bearer finance-token')
    assert.equal(request.url, 'http://gateway.internal:5000/feign/finance/srm/user/wallet/sync')
    assert.equal(request.init.method, 'POST')
    assert.equal(request.init.body, undefined)
    assert.deepEqual(result, { total: 4, updated: 1, unchanged: 3, restored: 0, invalidUserKeyIds: [] })
})

test('财务 Feign 客户端保留 CRM 报价流程所需的价格与汇率查询', async () => {
    const requests = []
    const factory = new FeignClientFactory(
        config({ gateway: { feign: { url: 'http://gateway.internal:5000', timeout: 5000 } } }),
        async (url, init) => {
            requests.push({ url: String(url), method: init.method })
            return new Response(JSON.stringify({ data: [], code: 200, message: '成功' }), {
                status: 200,
                headers: { 'content-type': 'application/json' }
            })
        }
    )
    const service = factory.create(FeignClientFinanceManager)

    await service.httpBaseFinanceColumnFrozenSmsResolver('Bearer service-token', { countryKeyIds: [1, 2] })
    await service.httpBaseFinanceFrozenSmsResolver('Bearer service-token', { countryKeyId: 1 })
    await service.httpBaseFinanceCurrencyExchangeResolver('Bearer service-token', { currency: 'CNY' })
    await service.httpBaseFinanceColumnBrandResolver('Bearer service-token', { keyIds: [1001] })
    await service.httpBaseFinanceBrandResolver('Bearer service-token', { keyId: 1001 })

    assert.deepEqual(requests, [
        { url: 'http://gateway.internal:5000/feign/finance/frozen/sms/column/resolve', method: 'POST' },
        { url: 'http://gateway.internal:5000/feign/finance/frozen/sms/resolve', method: 'POST' },
        { url: 'http://gateway.internal:5000/feign/finance/currency/exchange/resolve', method: 'POST' },
        { url: 'http://gateway.internal:5000/feign/finance/brand/column/resolve', method: 'POST' },
        { url: 'http://gateway.internal:5000/feign/finance/brand/resolve', method: 'POST' }
    ])
})

test('shared token service signs and verifies account access tokens', () => {
    const values = {
        'security.jwt.secret': '0123456789abcdef0123456789abcdef',
        'security.jwt.issuer': 'chat-web-account-service',
        'security.jwt.audience': 'chat-web',
        'security.jwt.accessTokenTtlSeconds': 600
    }
    const service = new TokenService(config(values))
    const issued = service.issueAccessToken('123456789')

    assert.equal(service.verifyAccessToken(issued.accessToken).sub, '123456789')
    assert.equal(issued.tokenType, 'Bearer')
    assert.equal(issued.expiresIn, 600)
    assert.throws(
        () =>
            new TokenService(config({ ...values, 'security.jwt.secret': 'abcdef0123456789abcdef0123456789' })).verifyAccessToken(
                issued.accessToken
            ),
        /签名无效/
    )
})

test('shared token service rejects legacy JWT keys and missing Nacos fields', () => {
    const nacosJwt = {
        'security.jwt.secret': '0123456789abcdef0123456789abcdef',
        'security.jwt.issuer': 'chat-web-account-service',
        'security.jwt.audience': 'chat-web',
        'security.jwt.accessTokenTtlSeconds': 600
    }
    assert.throws(() => new TokenService(config({ JWT_SECRET: nacosJwt['security.jwt.secret'] })).issueAccessToken('1'), /Nacos 配置/)
    for (const field of Object.keys(nacosJwt)) {
        const values = { ...nacosJwt }
        delete values[field]
        assert.throws(() => new TokenService(config(values)).issueAccessToken('1'), /Nacos 配置/)
    }
})

test('shared token service accepts access token TTL above one day and keeps the 60 second minimum', () => {
    const values = {
        'security.jwt.secret': '0123456789abcdef0123456789abcdef',
        'security.jwt.issuer': 'chat-web-account-service',
        'security.jwt.audience': 'chat-web'
    }
    const thirtyDays = 30 * 86_400
    const issued = new TokenService(config({ ...values, 'security.jwt.accessTokenTtlSeconds': thirtyDays })).issueAccessToken('1')
    assert.equal(issued.expiresIn, thirtyDays)
    assert.equal(issued.claims.exp - issued.claims.iat, thirtyDays)
    for (const invalid of [59, 0, -1, 600.5, 'abc']) {
        assert.throws(
            () => new TokenService(config({ ...values, 'security.jwt.accessTokenTtlSeconds': invalid })).issueAccessToken('1'),
            /不小于60的整数/
        )
    }
})

test('shared auth session supports create, rotate and revoke', async () => {
    const values = new Map()
    const redis = {
        async get(key) {
            return values.get(key) ?? null
        },
        async setEx(key, _seconds, value) {
            values.set(key, value)
        },
        async rotate(oldKey, newKey, _seconds, value) {
            values.set(newKey, value)
            values.delete(oldKey)
        },
        async del(key) {
            values.delete(key)
        }
    }
    const service = new AuthSessionService(redis, config({ 'security.session.prefix': 'test:session' }))
    const first = { sub: '42', iss: 'issuer', aud: 'audience', iat: 1, exp: Math.floor(Date.now() / 1000) + 60, jti: 'first' }
    const second = { ...first, jti: 'second' }

    await service.create(first)
    await service.assertActive(first)
    await service.rotate(first.jti, second)
    await assert.rejects(() => service.assertActive(first), /会话已失效/)
    await service.assertActive(second)
    await service.revoke(second.jti)
    await assert.rejects(() => service.assertActive(second), /会话已失效/)
})

test('shared auth session rejects the legacy environment-style prefix', async () => {
    const redis = { async setEx() {} }
    const service = new AuthSessionService(redis, config({ AUTH_SESSION_PREFIX: 'legacy:session' }))
    await assert.rejects(
        () => service.create({ sub: '1', iss: 'issuer', aud: 'audience', iat: 1, exp: Math.floor(Date.now() / 1000) + 60, jti: 'one' }),
        /Nacos 配置 security\.session\.prefix/
    )
})

test('shared Redis reads the nested Nacos redis node and enforces the service index', () => {
    const service = new RedisService(
        config({
            redis: {
                host: '127.0.0.1',
                port: 6379,
                database: 0,
                tls: false,
                connectTimeoutMs: 5000,
                username: 'account',
                password: '123456'
            }
        }),
        { database: 0 }
    )
    const url = new URL(service.getConnectionUrl())
    assert.equal(url.hostname, '127.0.0.1')
    assert.equal(url.port, '6379')
    assert.equal(url.pathname, '/0')
    assert.equal(url.password, '123456')
    assert.throws(
        () =>
            new RedisService(config({ redis: { host: '127.0.0.1', port: 6379, database: 1, tls: false, connectTimeoutMs: 5000 } }), {
                database: 0
            }).getConnectionUrl(),
        /本服务分配的 index：0/
    )
})

test('shared Redis eval requires a script and the keys it accesses', async () => {
    const calls = []
    const service = new RedisService(config({ redis: { host: '127.0.0.1', port: 6379, database: 0 } }), { database: 0 })
    service.client = {
        async eval(script, options) {
            calls.push({ script, options })
            return 1
        }
    }
    assert.equal(await service.eval('return 1', ['chat-web-sms:quote:rate'], ['11:up:460', 30000]), 1)
    assert.deepEqual(calls, [{ script: 'return 1', options: { keys: ['chat-web-sms:quote:rate'], arguments: ['11:up:460', '30000'] } }])
    await assert.rejects(() => service.eval('   ', ['chat-web-sms:quote:rate']), /脚本不能为空/)
    await assert.rejects(() => service.eval('return 1', []), /至少要声明一个键/)
})

test('RedisModule injects its runtime options through forRoot', () => {
    const module = RedisModule.forRoot({ database: 1 })
    const provider = module.providers.find(candidate => candidate.provide === REDIS_RUNTIME_OPTIONS)
    assert.deepEqual(provider.useValue, { database: 1 })
})

test('shared Redis rejects missing required Nacos connection parameters', () => {
    for (const field of ['host', 'port', 'database']) {
        const redis = { host: '127.0.0.1', port: 6379, database: 0, tls: false, connectTimeoutMs: 5000 }
        delete redis[field]
        const service = new RedisService(config({ redis }), { database: 0 })
        assert.throws(() => service.getConnectionUrl(), /Redis 配置|Nacos Redis 配置/)
    }
    assert.doesNotThrow(() =>
        new RedisService(config({ redis: { host: '127.0.0.1', port: 6379, database: 0 } }), { database: 0 }).getConnectionUrl()
    )
    assert.throws(
        () =>
            new RedisService(config({ REDIS_HOST: 'redis.example', REDIS_PORT: 6379, REDIS_DATABASE: 0 }), {
                database: 0
            }).getConnectionUrl(),
        /缺少 Nacos Redis 配置节点/
    )
})

test('shared Redis readiness keeps the service boolean contract', async () => {
    const service = new RedisService(
        config({ redis: { host: 'redis.example', port: 6379, database: 0, tls: false, connectTimeoutMs: 5000 } }),
        { database: 0 }
    )
    service.client = {
        isReady: true,
        async ping() {
            return 'PONG'
        }
    }
    assert.equal(await service.ping(), true)
    service.client = {
        isReady: false,
        async ping() {
            throw new Error('should not ping a disconnected client')
        }
    }
    assert.equal(await service.ping(), false)
})

test('shared Nacos loadConfig and registerService use runtime options end-to-end', async () => {
    const reads = []
    const configServiceBase = nacosShadowConfig()
    const configService = {
        ...configServiceBase,
        get(key, fallback) {
            reads.push(key)
            return configServiceBase.get(key, fallback)
        }
    }
    const patched = withPatchedNacosClients({
        configContent: 'remoteOnly: applied\nloaded: true'
    })

    try {
        const service = new NacosService(
            configService,
            nacosOptions({
                configDataId: 'options.yaml',
                configGroup: 'OPTIONS_CONFIG_GROUP',
                serviceName: 'options-service',
                discoveryGroup: 'OPTIONS_DISCOVERY_GROUP',
                registerIp: '10.0.0.9',
                registerPort: 4020,
                registerWeight: 10
            })
        )

        await service.loadConfig()
        await service.registerService()

        assert.deepEqual(reads, [])
        assert.deepEqual(patched.records.configClientOptions, [
            {
                serverAddr: 'nacos.internal:8848',
                namespace: 'example-namespace',
                username: 'example-user',
                password: 'example-password',
                requestTimeout: 5000,
                httpAgent: NacosLongPollingHttpAgent
            }
        ])
        assert.deepEqual(patched.records.configGetConfigCalls, [{ dataId: 'options.yaml', group: 'OPTIONS_CONFIG_GROUP' }])
        assert.deepEqual(patched.records.configSubscribeCalls, [{ dataId: 'options.yaml', group: 'OPTIONS_CONFIG_GROUP' }])
        assert.equal(patched.records.namingClientOptions[0].serverList, 'nacos.internal:8848')
        assert.equal(patched.records.namingClientOptions[0].namespace, 'example-namespace')
        assert.equal(patched.records.namingClientOptions[0].username, 'example-user')
        assert.equal(patched.records.namingClientOptions[0].password, 'example-password')
        assert.equal(typeof patched.records.namingClientOptions[0].logger.log, 'function')
        assert.equal(typeof patched.records.namingClientOptions[0].logger.info, 'function')
        assert.equal(typeof patched.records.namingClientOptions[0].logger.debug, 'function')
        assert.deepEqual(patched.records.registerInstanceCalls, [
            {
                serviceName: 'options-service',
                instance: {
                    instanceId: '',
                    healthy: true,
                    enabled: true,
                    ephemeral: true,
                    ip: '10.0.0.9',
                    port: 4020,
                    weight: 10
                },
                group: 'OPTIONS_DISCOVERY_GROUP'
            }
        ])
        assert.equal(configService.values.loaded, true)
        assert.equal(configService.values.remoteOnly, 'applied')
        await service.onModuleDestroy()
        assert.deepEqual(patched.records.deregisterInstanceCalls, [
            {
                serviceName: 'options-service',
                instance: {
                    instanceId: '',
                    healthy: true,
                    enabled: true,
                    ephemeral: true,
                    ip: '10.0.0.9',
                    port: 4020,
                    weight: 10
                },
                group: 'OPTIONS_DISCOVERY_GROUP'
            }
        ])
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery resolves weighted instances and owns subscriptions', async () => {
    const instances = [
        { instanceId: 'heavy', ip: '10.0.0.10', port: 5010, weight: 3, healthy: true, enabled: true, metadata: {} },
        { instanceId: 'light', ip: '10.0.0.11', port: 5010, weight: 1, healthy: true, enabled: true, metadata: {} }
    ]
    const patched = withPatchedNacosClients({ configContent: 'gateway: {}', instances })

    try {
        const service = new NacosService(config(), nacosOptions({ registerEnabled: false }))
        await service.onModuleInit()

        const counts = { heavy: 0, light: 0 }
        for (let index = 0; index < 40; index += 1) {
            const target = await service.resolveService('chat-web-account-service', 'http://fallback:5010')
            counts[target.includes('10.0.0.10') ? 'heavy' : 'light'] += 1
        }

        assert.deepEqual(counts, { heavy: 30, light: 10 })
        assert.equal(service.getHealthyInstanceCount('chat-web-account-service'), 2)
        assert.equal(patched.records.getAllInstancesCalls.length, 41)
        assert.deepEqual(patched.records.getAllInstancesCalls[0], {
            serviceName: 'chat-web-account-service',
            group: 'EXAMPLE_DISCOVERY_GROUP',
            clusters: '',
            subscribe: false
        })
        assert.deepEqual(patched.records.subscribeCalls, [
            { serviceName: 'chat-web-account-service', groupName: 'EXAMPLE_DISCOVERY_GROUP' }
        ])
        assert.equal(service.getStatus().connected, true)
        await service.onModuleDestroy()
        assert.equal(patched.records.unsubscribeCalls.length, 1)
        assert.equal(patched.records.namingCloseCalls, 1)
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery treats a direct empty instance list as offline', async () => {
    const patched = withPatchedNacosClients({
        configContent: 'gateway: {}',
        instances: [{ instanceId: 'stale', ip: '10.0.0.12', port: 5010, weight: 1, healthy: true, enabled: true, metadata: {} }],
        queryList: JSON.stringify({ hosts: [] })
    })

    try {
        const service = new NacosService(config(), nacosOptions({ registerEnabled: false }))
        await service.onModuleInit()

        await assert.rejects(
            () => service.resolveService('chat-web-auth-service', 'http://chat-web-auth-service:5050'),
            /Nacos 服务 chat-web-auth-service 没有可用实例/
        )
        assert.equal(await service.getAllInstances('chat-web-auth-service', false).then(hosts => hosts.length), 0)
        assert.equal(service.getHealthyInstanceCount('chat-web-auth-service'), 0)
        assert.equal(patched.records.getAllInstancesCalls.length, 0)
        assert.deepEqual(patched.records.queryListCalls[0], {
            serviceName: 'EXAMPLE_DISCOVERY_GROUP@@chat-web-auth-service',
            clusters: '',
            udpPort: 0,
            healthyOnly: false
        })
        await service.onModuleDestroy()
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery keeps routing to remaining online instances', async () => {
    const patched = withPatchedNacosClients({
        configContent: 'gateway: {}',
        instances: [
            { instanceId: 'offline', ip: '10.0.0.12', port: 5050, weight: 1, healthy: true, enabled: true, metadata: {} },
            { instanceId: 'online', ip: '10.0.0.13', port: 5050, weight: 1, healthy: true, enabled: true, metadata: {} }
        ],
        queryList: JSON.stringify({
            hosts: [{ instanceId: 'online', ip: '10.0.0.13', port: 5050, weight: 1, healthy: true, enabled: true, metadata: {} }]
        })
    })

    try {
        const service = new NacosService(config(), nacosOptions({ registerEnabled: false }))
        await service.onModuleInit()
        assert.equal(await service.resolveService('chat-web-auth-service', 'http://chat-web-auth-service:5050'), 'http://10.0.0.13:5050')
        assert.equal(service.getHealthyInstanceCount('chat-web-auth-service'), 1)
        await service.onModuleDestroy()
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery treats string enabled=false as offline', async () => {
    const patched = withPatchedNacosClients({
        configContent: 'gateway: {}',
        queryList: JSON.stringify({
            hosts: [{ instanceId: 'disabled', ip: '10.0.0.12', port: 5050, weight: 1, healthy: true, enabled: 'false', metadata: {} }]
        })
    })

    try {
        const service = new NacosService(config(), nacosOptions({ registerEnabled: false }))
        await service.onModuleInit()
        await assert.rejects(
            () => service.resolveService('chat-web-auth-service', 'http://fallback:5050'),
            /Nacos 服务 chat-web-auth-service 没有可用实例/
        )
        assert.equal(service.getHealthyInstanceCount('chat-web-auth-service'), 0)
        await service.onModuleDestroy()
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery recovers after console online replaces an empty list', async () => {
    let payload = JSON.stringify({ hosts: [] })
    const patched = withPatchedNacosClients({
        configContent: 'gateway: {}',
        instances: [{ instanceId: 'stale', ip: '10.0.0.12', port: 5050, weight: 1, healthy: true, enabled: true, metadata: {} }],
        queryList: () => payload
    })

    try {
        const service = new NacosService(config(), nacosOptions({ registerEnabled: false }))
        await service.onModuleInit()
        await assert.rejects(
            () => service.resolveService('chat-web-auth-service', 'http://fallback:5050'),
            /Nacos 服务 chat-web-auth-service 没有可用实例/
        )
        payload = JSON.stringify({
            hosts: [{ instanceId: 'online', ip: '10.66.0.2', port: 5050, weight: 1, healthy: true, enabled: true, metadata: {} }]
        })
        assert.equal(await service.resolveService('chat-web-auth-service', 'http://fallback:5050'), 'http://10.66.0.2:5050')
        assert.equal(service.getHealthyInstanceCount('chat-web-auth-service'), 1)
        await service.onModuleDestroy()
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery rejects fallback when no healthy instance is available', async () => {
    const patched = withPatchedNacosClients({
        configContent: 'gateway: {}',
        instances: [{ instanceId: 'disabled', ip: '10.0.0.12', port: 5010, weight: 1, healthy: true, enabled: false, metadata: {} }]
    })

    try {
        const service = new NacosService(config(), nacosOptions({ registerEnabled: false }))
        await service.onModuleInit()

        await assert.rejects(
            () => service.resolveService('chat-web-account-service', 'http://fallback:5010'),
            /Nacos 服务 chat-web-account-service 没有可用实例/
        )
        assert.equal(service.getHealthyInstanceCount('chat-web-account-service'), 0)
        await service.onModuleDestroy()
    } finally {
        patched.restore()
    }
})

test('shared Nacos discovery disabled returns the supplied fallback without opening a naming client', async () => {
    const patched = withPatchedNacosClients({ configContent: 'remoteOnly: applied' })

    try {
        const service = new NacosService(config(), minimalNacosOptions({ discoveryEnabled: false, registerEnabled: false }))
        await service.onModuleInit()
        assert.equal(await service.resolveService('example-service', 'http://fallback:3020'), 'http://fallback:3020')
        assert.deepEqual(patched.records.namingClientOptions, [])
        assert.equal(service.getHealthyInstanceCount('example-service'), 0)
    } finally {
        patched.restore()
    }
})

test('shared Nacos registerService skips naming client construction when registration is disabled', async () => {
    const reads = []
    const configServiceBase = nacosShadowConfig({ NACOS_REGISTER_ENABLED: true })
    const configService = {
        ...configServiceBase,
        get(key, fallback) {
            reads.push(key)
            return configServiceBase.get(key, fallback)
        }
    }
    const patched = withPatchedNacosClients()

    try {
        const service = new NacosService(configService, nacosOptions({ registerEnabled: false }))

        await service.loadConfig()
        await service.registerService()

        assert.deepEqual(reads, [])
        assert.deepEqual(patched.records.namingClientOptions, [])
        assert.deepEqual(patched.records.registerInstanceCalls, [])
        assert.equal(patched.records.readyCalls, 0)
    } finally {
        patched.restore()
    }
})

test('shared Nacos registerService respects registerRequired after registration failures', async () => {
    const readsRequired = []
    const readsOptional = []
    const requiredBase = nacosShadowConfig({ NACOS_REGISTER_REQUIRED: false })
    const optionalBase = nacosShadowConfig({ NACOS_REGISTER_REQUIRED: true })
    const requiredConfigService = {
        ...requiredBase,
        get(key, fallback) {
            readsRequired.push(key)
            return requiredBase.get(key, fallback)
        }
    }
    const optionalConfigService = {
        ...optionalBase,
        get(key, fallback) {
            readsOptional.push(key)
            return optionalBase.get(key, fallback)
        }
    }
    const patched = withPatchedNacosClients({
        registrationError: new Error('simulated registration failure')
    })

    try {
        const requiredService = new NacosService(
            requiredConfigService,
            nacosOptions({ registerRequired: true, serviceName: 'required-service' })
        )
        const optionalService = new NacosService(
            optionalConfigService,
            nacosOptions({ registerRequired: false, serviceName: 'optional-service' })
        )

        await requiredService.loadConfig()
        await optionalService.loadConfig()

        assert.deepEqual(readsRequired, [])
        assert.deepEqual(readsOptional, [])
        await assert.rejects(() => requiredService.registerService(), /simulated registration failure/)
        await assert.doesNotReject(() => optionalService.registerService())
    } finally {
        patched.restore()
    }
})

test('shared Nacos runtime accepts requestTimeout, registerPort and registerWeight boundary values', () => {
    assert.doesNotThrow(() => new NacosService(config(), nacosOptions({ requestTimeout: 1 })))
    assert.doesNotThrow(() => new NacosService(config(), nacosOptions({ registerPort: 1 })))
    assert.doesNotThrow(() => new NacosService(config(), nacosOptions({ registerPort: 65535 })))
    assert.doesNotThrow(() => new NacosService(config(), nacosOptions({ registerWeight: 0.5 })))
    assert.doesNotThrow(() => new NacosService(config(), nacosOptions({ registerWeight: 10000 })))
})

test('shared Nacos runtime supplies documented defaults for optional options', () => {
    const service = new NacosService(config(), minimalNacosOptions())

    assert.deepEqual(service.options, {
        serverAddr: 'nacos.internal:8848',
        namespace: 'example-namespace',
        username: undefined,
        password: undefined,
        requestTimeout: 5000,
        configDataId: 'chat-web-minimal-service.yaml',
        configGroup: 'DEFAULT_GROUP',
        registerEnabled: true,
        discoveryEnabled: true,
        discoveryRequired: false,
        configEnabled: true,
        configRequired: true,
        registerRequired: false,
        serviceName: 'chat-web-minimal-service',
        discoveryGroup: 'DEFAULT_GROUP',
        registerIp: undefined,
        registerPort: 3020,
        registerWeight: 1
    })

    const customGroupService = new NacosService(config(), minimalNacosOptions({ configGroup: 'CUSTOM_GROUP' }))
    assert.equal(customGroupService.getDiscoveryGroup(), 'CUSTOM_GROUP')

    const registrationDisabledService = new NacosService(config(), minimalNacosOptions({ registerEnabled: false }))
    assert.equal(registrationDisabledService.options.discoveryEnabled, false)
})

test('shared Nacos behavior resolves exclusively from runtime options', () => {
    const reads = []
    const baseConfig = nacosShadowConfig()
    const configService = {
        ...baseConfig,
        get(key, fallback) {
            reads.push(key)
            return baseConfig.get(key, fallback)
        }
    }
    const service = new NacosService(
        configService,
        nacosOptions({
            configDataId: 'options.yaml',
            configGroup: 'OPTIONS_CONFIG_GROUP',
            serviceName: 'options-service',
            discoveryGroup: 'OPTIONS_DISCOVERY_GROUP',
            registerIp: '10.0.0.9',
            registerPort: 4020
        })
    )

    assert.deepEqual(service.getConfigSubscription(), {
        dataId: 'options.yaml',
        group: 'OPTIONS_CONFIG_GROUP'
    })
    assert.equal(service.getServiceName(), 'options-service')
    assert.equal(service.getDiscoveryGroup(), 'OPTIONS_DISCOVERY_GROUP')
    assert.equal(service.resolveRegisterIp(), '10.0.0.9')
    assert.equal(service.getRegisterPort(), 4020)
    assert.deepEqual(reads, [])
})

test('shared Nacos configuration always applies remote values', () => {
    const key = 'SHARED_RUNTIME_ENV_OVERRIDE'
    const previous = process.env[key]
    process.env[key] = 'environment'
    try {
        const configService = config()
        const service = new NacosService(configService, nacosOptions())
        service.applyRemoteConfig(`${key}: remote\nremoteOnly: applied`, '已加载', 'example.yaml', 'DEFAULT_GROUP', 'public')

        assert.equal(configService.get(key), 'remote')
        assert.equal(configService.get('remoteOnly'), 'applied')
    } finally {
        if (previous === undefined) delete process.env[key]
        else process.env[key] = previous
    }
})

test('shared Nacos runtime rejects invalid required option strings', () => {
    for (const property of ['serverAddr', 'namespace', 'serviceName']) {
        for (const value of [undefined, null, 1, {}, '', '   ']) {
            assert.throws(
                () => new NacosService(config(), nacosOptions({ [property]: value })),
                new RegExp(`NacosRuntimeOptions\\.${property}`)
            )
        }
    }
})

test('shared Nacos runtime rejects invalid provided optional strings', () => {
    for (const property of ['configDataId', 'configGroup', 'discoveryGroup']) {
        for (const value of [null, 1, {}, '', '   ']) {
            assert.throws(
                () => new NacosService(config(), minimalNacosOptions({ [property]: value })),
                new RegExp(`NacosRuntimeOptions\\.${property}`)
            )
        }
    }
})

test('shared Nacos runtime rejects invalid numeric options', () => {
    for (const requestTimeout of [0, -1, 1.5, Number.NaN]) {
        assert.throws(() => new NacosService(config(), nacosOptions({ requestTimeout })), /NacosRuntimeOptions\.requestTimeout/)
    }
    for (const registerPort of [0, 65536, 1.5, Number.NaN]) {
        assert.throws(() => new NacosService(config(), nacosOptions({ registerPort })), /NacosRuntimeOptions\.registerPort/)
    }
    for (const registerWeight of [0, -1, 10001, Number.NaN, Number.POSITIVE_INFINITY, '10']) {
        assert.throws(() => new NacosService(config(), nacosOptions({ registerWeight })), /NacosRuntimeOptions\.registerWeight/)
    }
})

test('shared Nacos runtime rejects non-boolean registration options', () => {
    assert.throws(() => new NacosService(config(), nacosOptions({ registerEnabled: 'true' })), /NacosRuntimeOptions\.registerEnabled/)
    assert.throws(() => new NacosService(config(), nacosOptions({ registerRequired: 'false' })), /NacosRuntimeOptions\.registerRequired/)
})

test('shared Nacos environment adapter only maps Nacos connection settings', () => {
    assert.deepEqual(
        forRootNacosRuntimeOptions(
            nacosRuntimeEnvironment({
                NACOS_SERVER: 'nacos.internal:8848',
                NACOS_NAMESPACE: 'example-namespace',
                NACOS_USERNAME: 'example-user',
                NACOS_PASSWORD: 'example-password',
                NACOS_CONFIG_DATA_ID: 'example.yaml',
                NACOS_CONFIG_GROUP: 'EXAMPLE_CONFIG',
                NACOS_REGISTER_IP: '10.66.0.2',
                NACOS_SERVICE_NAME: 'example-custom',
                NACOS_REGISTER_ENABLED: 'false',
                NACOS_REGISTER_PORT: '4020'
            })
        ),
        {
            serverAddr: 'nacos.internal:8848',
            namespace: 'example-namespace',
            username: 'example-user',
            password: 'example-password',
            configDataId: 'example.yaml',
            configGroup: 'EXAMPLE_CONFIG',
            registerIp: '10.66.0.2',
            serviceName: 'example-custom',
            registerPort: 3020,
            registerWeight: undefined
        }
    )
})

test('shared Nacos environment adapter maps NACOS_REGISTER_WEIGHT', () => {
    assert.equal(
        forRootNacosRuntimeOptions(
            nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos:8848', NACOS_NAMESPACE: 'example', NACOS_REGISTER_WEIGHT: '10000' })
        ).registerWeight,
        10000
    )
    assert.equal(
        forRootNacosRuntimeOptions(
            nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos:8848', NACOS_NAMESPACE: 'example', NACOS_REGISTER_WEIGHT: '1.5' })
        ).registerWeight,
        1.5
    )
    assert.equal(
        forRootNacosRuntimeOptions(nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos:8848', NACOS_NAMESPACE: 'example' })).registerWeight,
        undefined
    )
    for (const weight of ['0', '-1', '10001', 'abc', 'Infinity']) {
        assert.throws(
            () =>
                forRootNacosRuntimeOptions(
                    nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos:8848', NACOS_NAMESPACE: 'example', NACOS_REGISTER_WEIGHT: weight })
                ),
            /NACOS_REGISTER_WEIGHT/
        )
    }
})

test('shared Nacos environment adapter requires PORT, service name, server and namespace', () => {
    assert.deepEqual(
        forRootNacosRuntimeOptions({
            PORT: '3020',
            NACOS_SERVER: 'nacos:8848',
            NACOS_NAMESPACE: 'example',
            NACOS_SERVICE_NAME: 'chat-web-example-service'
        }),
        {
            serverAddr: 'nacos:8848',
            namespace: 'example',
            username: undefined,
            password: undefined,
            registerIp: undefined,
            configDataId: undefined,
            configGroup: undefined,
            serviceName: 'chat-web-example-service',
            registerPort: 3020,
            registerWeight: undefined
        }
    )
    assert.equal(
        forRootNacosRuntimeOptions(nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos:8848', NACOS_NAMESPACE: 'example', PORT: '4020' }))
            .registerPort,
        4020
    )
    assert.throws(() => forRootNacosRuntimeOptions(nacosRuntimeEnvironment({ NACOS_NAMESPACE: 'example' })), /NACOS_SERVER/)
    assert.throws(
        () =>
            forRootNacosRuntimeOptions(
                nacosRuntimeEnvironment({
                    PORT: undefined,
                    NACOS_SERVER: 'nacos:8848',
                    NACOS_NAMESPACE: 'example'
                })
            ),
        /PORT/
    )
    assert.equal(
        forRootNacosRuntimeOptions(
            nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos:8848', NACOS_NAMESPACE: 'example', NACOS_REGISTER_PORT: '65536' })
        ).registerPort,
        3020
    )
})

test('NacosModule receives the complete runtime contract from the environment adapter', () => {
    const options = forRootNacosRuntimeOptions(
        nacosRuntimeEnvironment({ NACOS_SERVER: 'nacos.internal:8848', NACOS_NAMESPACE: 'example-namespace' })
    )
    const module = NacosModule.forRoot(options)
    const provider = module.providers.find(candidate => candidate.provide === NACOS_RUNTIME_OPTIONS)
    assert.equal(provider.useValue, options)
})

test('NacosModule accepts an explicitly complete runtime contract', () => {
    const options = {
        serverAddr: 'nacos.internal:8848',
        namespace: 'example-namespace',
        serviceName: 'chat-web-example-service',
        registerPort: 3020
    }
    const module = NacosModule.forRoot(options)
    const provider = module.providers.find(candidate => candidate.provide === NACOS_RUNTIME_OPTIONS)
    assert.equal(provider.useValue, options)
})

test('shared MySQL options read connection parameters only from Nacos', () => {
    const options = createMysqlOptions(
        config({
            'database.example': {
                host: 'mysql',
                port: 3306,
                username: 'service',
                password: 'secret',
                database: 'example',
                charset: 'utf8mb4',
                timezone: '+08:00',
                logging: false,
                poolSize: 10,
                connectTimeout: 10000,
                retryAttempts: 5,
                retryDelay: 3000
            },
            EXAMPLE_MYSQL_HOST: '127.0.0.1',
            EXAMPLE_MYSQL_USERNAME: 'ignored'
        }),
        {
            configKey: 'database.example',
            entities: [],
            decimalNumbers: true
        }
    )

    assert.equal(options.host, 'mysql')
    assert.equal(options.username, 'service')
    assert.equal(options.synchronize, false)
    assert.equal(options.migrationsRun, false)
    assert.deepEqual(options.extra, { decimalNumbers: true })
})

test('shared MySQL options reject the legacy name field', () => {
    assert.throws(
        () =>
            createMysqlOptions(
                config({
                    'database.example': {
                        host: 'mysql',
                        port: 3306,
                        username: 'service',
                        password: 'secret',
                        name: 'example',
                        charset: 'utf8mb4',
                        timezone: '+08:00',
                        logging: false,
                        poolSize: 10,
                        connectTimeout: 10000,
                        retryAttempts: 5,
                        retryDelay: 3000
                    }
                }),
                { configKey: 'database.example', entities: [] }
            ),
        /database\.example\.database/
    )
})

test('shared MySQL options reject missing required Nacos connection parameters', () => {
    for (const field of ['host', 'port', 'username', 'password', 'database']) {
        const database = {
            host: 'mysql',
            port: 3306,
            username: 'service',
            password: 'secret',
            database: 'example',
            charset: 'utf8mb4',
            timezone: '+08:00',
            logging: false,
            poolSize: 10,
            connectTimeout: 10000,
            retryAttempts: 5,
            retryDelay: 3000
        }
        delete database[field]
        assert.throws(
            () => createMysqlOptions(config({ 'database.example': database }), { configKey: 'database.example', entities: [] }),
            /数据库配置/
        )
    }
})

test('shared MySQL options allow omitted optional connection tuning fields', () => {
    const options = createMysqlOptions(
        config({
            'database.example': {
                host: 'mysql',
                port: 3306,
                username: 'service',
                password: 'secret',
                database: 'example'
            }
        }),
        { configKey: 'database.example', entities: [] }
    )

    assert.equal(options.charset, undefined)
    assert.equal(options.timezone, undefined)
    assert.equal(options.logging, undefined)
    assert.equal(options.poolSize, undefined)
    assert.equal(options.connectTimeout, undefined)
    assert.equal(options.retryAttempts, undefined)
    assert.equal(options.retryDelay, undefined)
})

test('shared MySQL grant validation only permits the service database', () => {
    assert.doesNotThrow(() =>
        assertMysqlDatabaseIsolation(
            [
                'GRANT USAGE ON *.* TO `finance`@`%`',
                'GRANT SELECT, INSERT, UPDATE, DELETE, CREATE, ALTER, INDEX ON `chat-web-finance`.* TO `finance`@`%`'
            ],
            'chat-web-finance'
        )
    )
    assert.throws(
        () => assertMysqlDatabaseIsolation(['GRANT SELECT ON `chat-web-account`.* TO `finance`@`%`'], 'chat-web-finance'),
        /只能访问数据库/
    )
    assert.throws(() => assertMysqlDatabaseIsolation(['GRANT SELECT ON *.* TO `finance`@`%`'], 'chat-web-finance'), /全局权限/)
    assert.throws(() => assertMysqlDatabaseIsolation(['GRANT `shared_role`@`%` TO `finance`@`%`'], 'chat-web-finance'), /角色/)
})

test('Nacos 长轮询使用更长的客户端超时，普通配置请求保持原超时', async () => {
    const nacos = require('nacos')
    const original = nacos.HttpAgent.prototype.request
    const calls = []
    nacos.HttpAgent.prototype.request = async function (path, options) {
        calls.push({ path, timeout: options.timeout })
        return 'ok'
    }
    try {
        const { NacosLongPollingHttpAgent, NACOS_LONG_POLLING_RESPONSE_TIMEOUT } = require('../dist/src/runtime/nacos/nacos-http-agent')
        const agent = new NacosLongPollingHttpAgent({ configuration: { get() {} } })
        await agent.request('/v1/cs/configs/listener', { method: 'POST', timeout: 40000 })
        await agent.request('/v1/cs/configs', { method: 'GET', timeout: 5000 })
        assert.equal(NACOS_LONG_POLLING_RESPONSE_TIMEOUT, 180000)
        assert.deepEqual(calls, [
            { path: '/v1/cs/configs/listener', timeout: 180000 },
            { path: '/v1/cs/configs', timeout: 5000 }
        ])
    } finally {
        nacos.HttpAgent.prototype.request = original
    }
})
