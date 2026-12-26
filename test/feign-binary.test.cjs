const test = require('node:test')
const assert = require('node:assert/strict')
const {
    FeignBinaryRequest,
    FeignBody,
    FeignClient,
    FeignClientFactory,
    FeignHeader,
    FeignPost,
    FeignWebClient,
    getFeignMethodDefinitions
} = require('../dist/src/feign')
const { RAW_BODY_SYMBOL, runWithRequestContext } = require('../dist/src/utils/modules/request-context')

function config() {
    const values = {
        'gateway.feign.url': 'http://gateway.internal:5000',
        'gateway.feign.timeout': 5000,
        'gateway.feign.service_token': 'service-token'
    }
    return {
        get(key, fallback) {
            return Object.prototype.hasOwnProperty.call(values, key) ? values[key] : fallback
        }
    }
}

/** 测试用最小二进制上传声明：入参就是普通业务对象（含 Buffer 字段）。 */
class UploadClient {
    httpBaseMathUpload() {}
}
FeignClient({
    name: '测试服务',
    prefix: '/feign/test',
    baseUrlConfigKey: 'gateway.feign.url',
    timeoutConfigKey: 'gateway.feign.timeout'
})(UploadClient)
const uploadDescriptor = Object.getOwnPropertyDescriptor(UploadClient.prototype, 'httpBaseMathUpload')
FeignBinaryRequest()(UploadClient.prototype, 'httpBaseMathUpload')
FeignPost('/object/upload', { operation: { summary: '上传' }, response: { type: Boolean } })(
    UploadClient.prototype,
    'httpBaseMathUpload',
    uploadDescriptor
)
FeignHeader('authorization')(UploadClient.prototype, 'httpBaseMathUpload', 0)
FeignBody(['folder', 'fileName', 'contentType', 'createBy'], { required: ['fileName'] })(UploadClient.prototype, 'httpBaseMathUpload', 1)

test('binary request sends the Buffer field as raw body and encodes scalar meta fields into x-feign-* headers', async () => {
    const calls = []
    const factory = new FeignClientFactory(config(), async (url, init) => {
        calls.push({ url: String(url), init })
        return new Response(JSON.stringify({ data: true, code: 200, message: '成功' }), {
            status: 200,
            headers: { 'content-type': 'application/json' }
        })
    })
    const client = factory.create(UploadClient)
    await client.httpBaseMathUpload('Bearer token', {
        folder: 'sms/号码',
        fileName: '1000条号码文件.xlsx',
        buffer: Buffer.from('hello'),
        contentType: 'text/plain'
    })
    const { init } = calls[0]
    assert.equal(init.headers.get('content-type'), 'application/octet-stream')
    assert.equal(init.headers.get('x-feign-raw-body'), '1')
    // 业务字段自动编码进请求头：中文也必须可安全传输，调用方不需要手工 encodeURIComponent。
    assert.equal(init.headers.get('x-feign-folder'), encodeURIComponent('sms/号码'))
    assert.equal(init.headers.get('x-feign-filename'), encodeURIComponent('1000条号码文件.xlsx'))
    assert.equal(init.headers.get('x-feign-contenttype'), encodeURIComponent('text/plain'))
    assert.equal(init.headers.get('x-feign-missing'), null)
    assert.ok(init.body instanceof Uint8Array)
    assert.deepEqual(Buffer.from(init.body), Buffer.from('hello'))
})

test('server binary dispatch resolves the raw body and decoded header fields from the shared declaration', async () => {
    // 宿主服务只需要继承共享客户端并注入实现；FeignWebClient.dispatch 按共享声明（requestType=binary）
    // 从请求上下文取原始字节、从请求头解出业务字段，宿主无需覆写上传方法或复制路由元数据。
    const definitions = getFeignMethodDefinitions(UploadClient)
    assert.equal(definitions.get('httpBaseMathUpload').requestType, 'binary')
    assert.equal(definitions.get('httpBaseMathUpload').parameters.find(parameter => parameter.kind === 'body').fields[0], 'folder')
    const received = []
    const implementation = {
        httpBaseMathUpload: async (authorization, input) => {
            received.push({ authorization, input })
            return { size: input.buffer.length }
        }
    }
    const controller = Object.create(FeignWebClient.prototype)
    controller.implementation = implementation
    controller.constructor = UploadClient
    // 真实服务端：Nest 只按 @FeignHeader/@FeignBody 注入参数，body 参数是普通对象（raw 请求被跳过 JSON 解析后为 {}）；
    // 原始字节与 x-feign-* 请求头挂在请求上下文里的请求对象上，分发时要从那里取，而不是从 body 对象取。
    const request = {
        headers: {
            'x-feign-folder': encodeURIComponent('sms/sheet'),
            'x-feign-filename': encodeURIComponent('1000条号码文件.xlsx'),
            'x-feign-createby': encodeURIComponent('1024')
        }
    }
    request[RAW_BODY_SYMBOL] = Buffer.from('hello')
    const injectedBody = { marker: 'nestjs-injected' }
    await runWithRequestContext(
        'server-binary-request',
        () => FeignWebClient.prototype.dispatch.call(controller, 'httpBaseMathUpload', 'Bearer service-token', injectedBody),
        request
    )
    assert.equal(received[0].authorization, 'Bearer service-token')
    assert.equal(received[0].input.folder, 'sms/sheet')
    assert.equal(received[0].input.fileName, '1000条号码文件.xlsx')
    assert.equal(received[0].input.createBy, '1024')
    assert.deepEqual(received[0].input.buffer, Buffer.from('hello'))
})

test('required binary meta field is rejected on the client and on the server dispatch', async () => {
    const calls = []
    const factory = new FeignClientFactory(config(), async (url, init) => {
        calls.push({ url: String(url), init })
        return new Response('{}', { status: 200 })
    })
    const client = factory.create(UploadClient)
    // 调用端：fileName 是必填元数据，缺失或空白时直接拒绝发送。
    await assert.rejects(() => client.httpBaseMathUpload('Bearer token', { folder: 'sms/号码', buffer: Buffer.from('hello') }), /fileName/)
    await assert.rejects(() => client.httpBaseMathUpload('Bearer token', { fileName: '   ', buffer: Buffer.from('hello') }), /fileName/)
    assert.equal(calls.length, 0)

    // 服务端：绕过调用端直接请求（请求头没有 x-feign-filename）同样被分发层拒绝。
    const received = []
    const controller = Object.create(FeignWebClient.prototype)
    controller.implementation = {
        httpBaseMathUpload: async (authorization, input) => {
            received.push({ authorization, input })
            return { size: input.buffer.length }
        }
    }
    controller.constructor = UploadClient
    const request = { headers: { 'x-feign-folder': encodeURIComponent('sms/sheet') } }
    request[RAW_BODY_SYMBOL] = Buffer.from('hello')
    assert.throws(
        () =>
            runWithRequestContext(
                'server-missing-filename',
                () => FeignWebClient.prototype.dispatch.call(controller, 'httpBaseMathUpload', 'Bearer service-token', {}),
                request
            ),
        /fileName/
    )
    assert.equal(received.length, 0)
})

test('binary request rejects a body object without any Buffer or Uint8Array field', async () => {
    const factory = new FeignClientFactory(config(), async () => new Response('{}', { status: 200 }))
    const client = factory.create(UploadClient)
    await assert.rejects(() => client.httpBaseMathUpload('Bearer token', { folder: 'sms/sheet' }), /Buffer/)
})
