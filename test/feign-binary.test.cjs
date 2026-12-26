const test = require('node:test')
const assert = require('node:assert/strict')
const { FeignBinaryRequest, FeignBody, FeignClient, FeignClientFactory, FeignHeader, FeignPost } = require('../dist/src/feign')

function config() {
    const values = { 'gateway.feign.url': 'http://gateway.internal:5000', 'gateway.feign.timeout': 5000 }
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
FeignBody()(UploadClient.prototype, 'httpBaseMathUpload', 1)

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
        buffer: Buffer.from('hello'),
        contentType: 'text/plain'
    })
    const { init } = calls[0]
    assert.equal(init.headers.get('content-type'), 'application/octet-stream')
    assert.equal(init.headers.get('x-feign-raw-body'), '1')
    // 业务字段自动编码进请求头：中文也必须可安全传输，调用方不需要手工 encodeURIComponent。
    assert.equal(init.headers.get('x-feign-folder'), encodeURIComponent('sms/号码'))
    assert.equal(init.headers.get('x-feign-contenttype'), encodeURIComponent('text/plain'))
    assert.equal(init.headers.get('x-feign-missing'), null)
    assert.ok(init.body instanceof Uint8Array)
    assert.deepEqual(Buffer.from(init.body), Buffer.from('hello'))
})

test('binary request rejects a body object without any Buffer or Uint8Array field', async () => {
    const factory = new FeignClientFactory(config(), async () => new Response('{}', { status: 200 }))
    const client = factory.create(UploadClient)
    await assert.rejects(() => client.httpBaseMathUpload('Bearer token', { folder: 'sms/sheet' }), /Buffer/)
})
