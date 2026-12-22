const test = require('node:test')
const assert = require('node:assert/strict')
const { createHmac } = require('node:crypto')
const { signSendmockMetadata, verifySendmockMetadata } = require('../dist/src/utils')

const SECRET = 'sendmock-test-secret'
const OTHER_SECRET = 'another-sendmock-test-secret'
const BUSINESS_METADATA = { msgId: '123456', msgKeyId: 789, channel: 'sandbox' }
// 使用 Node.js crypto 独立计算签名，避免发送和接收共用同一实现而掩盖算法错误。
const BUSINESS_SIGNATURE = 'v1=XK1y_2d1hd-1JYTRlpE2gSXMhtJxSB5QZb27HswnaFc'
const NESTED_SIGNATURE = 'v1=_R-pmgB7OTazFxjytLh_5hr8QUWr7o7zdFvmgI0JH8Q'

test('公共签名工具生成与独立向量一致的 HMAC-SHA256，且不修改原 metadata', () => {
    const original = { ...BUSINESS_METADATA }
    const signed = signSendmockMetadata(original, SECRET)
    assert.equal(signed.signature, BUSINESS_SIGNATURE)
    assert.deepEqual(original, BUSINESS_METADATA)
    assert.notEqual(signed, original)
    const canonical = '{"channel":"sandbox","msgId":"123456","msgKeyId":789}'
    const independent = createHmac('sha256', SECRET).update(`sendmock.metadata.v1\n${canonical}`, 'utf8').digest('base64url')
    assert.equal(signed.signature, `v1=${independent}`)
    assert.equal(verifySendmockMetadata(signed, SECRET), true)
    assert.equal(verifySendmockMetadata(JSON.parse(JSON.stringify(signed)), SECRET), true)
})

test('公共签名工具覆盖嵌套对象和数组，键顺序不影响结果，已有 signature 会被替换', () => {
    const unsigned = {
        msgId: '消息-01',
        nested: { z: true, a: null },
        items: ['b', 'a'],
        futureChannelPayload: { templateId: 'welcome', buttons: [1, 2] }
    }
    const reordered = {
        futureChannelPayload: { buttons: [1, 2], templateId: 'welcome' },
        items: ['b', 'a'],
        nested: { a: null, z: true },
        msgId: '消息-01',
        signature: '旧签名'
    }
    const signed = signSendmockMetadata(unsigned, '测试-secret')
    assert.equal(signSendmockMetadata(reordered, '测试-secret').signature, signed.signature)
    assert.equal(verifySendmockMetadata(signed, '测试-secret'), true)
    const nestedOnly = { msgId: '消息-01', nested: { z: true, a: null }, items: ['b', 'a'] }
    assert.equal(signSendmockMetadata(nestedOnly, '测试-secret').signature, NESTED_SIGNATURE)
})

test('公共验签工具拒绝字段篡改、错误密钥、畸形签名和非 JSON 元数据', () => {
    const signed = signSendmockMetadata(BUSINESS_METADATA, SECRET)
    for (const changed of [
        { ...signed, msgId: '123457' },
        { ...signed, msgKeyId: '789' },
        { ...signed, channel: undefined },
        { ...signed, extra: true }
    ]) {
        assert.equal(verifySendmockMetadata(changed, SECRET), false)
    }
    assert.equal(verifySendmockMetadata(signed, OTHER_SECRET), false)
    assert.equal(verifySendmockMetadata(signed, ''), false)
    assert.equal(verifySendmockMetadata(signed, '   '), false)
    assert.equal(verifySendmockMetadata({ ...BUSINESS_METADATA }, SECRET), false)
    assert.equal(verifySendmockMetadata({ signature: 'v1=invalid' }, SECRET), false)
    assert.equal(verifySendmockMetadata({ ...signed, signature: signed.signature.replace('v1=', 'V1=') }, SECRET), false)
    assert.equal(verifySendmockMetadata({ ...signed, nested: { invalid: undefined } }, SECRET), false)
    assert.equal(verifySendmockMetadata(null, SECRET), false)
    assert.equal(verifySendmockMetadata([], SECRET), false)
    assert.equal(verifySendmockMetadata('metadata', SECRET), false)
    assert.equal(verifySendmockMetadata({ ...signed, bad: Number.NaN }, SECRET), false)
})

test('公共签名工具拒绝空密钥、空业务字段和不可序列化的值', () => {
    assert.throws(() => signSendmockMetadata(BUSINESS_METADATA, ''), /密钥不能为空/)
    assert.throws(() => signSendmockMetadata({ signature: 'old' }, SECRET), /待签名业务字段/)
    assert.throws(() => signSendmockMetadata({ msgId: '1', invalid: Number.NaN }, SECRET), /有限值/)
    assert.throws(() => signSendmockMetadata({ msgId: '1', invalid: undefined }, SECRET), /只接受 JSON/)
    assert.throws(() => signSendmockMetadata({ msgId: '1', invalid: new Date() }, SECRET), /只接受 JSON/)
    assert.throws(() => signSendmockMetadata([], SECRET), /JSON 对象/)
})
