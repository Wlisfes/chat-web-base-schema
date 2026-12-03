const test = require('node:test')
const assert = require('node:assert/strict')
const { encodingResolve, gsm7SeptetResolve, segmentsResolve } = require('../dist/src/utils')

test('纯 GSM7 字符判断为 GSM7，中文和 emoji 判断为 UCS2', () => {
    assert.equal(encodingResolve('Hello 123'), 'GSM7')
    assert.equal(encodingResolve('{}^\\€'), 'GSM7')
    assert.equal(encodingResolve('你好'), 'UCS2')
    assert.equal(encodingResolve('Hello 😊'), 'UCS2')
})

test('计费条数按首段加后续段计算，空内容是 0 条', () => {
    assert.equal(segmentsResolve(0, 'GSM7'), 0)
    assert.equal(segmentsResolve('', 'GSM7'), 0)
    assert.equal(segmentsResolve(0, 'UCS2'), 0)
    assert.equal(segmentsResolve(160, 'GSM7'), 1)
    assert.equal(segmentsResolve(161, 'GSM7'), 2)
    assert.equal(segmentsResolve(306, 'GSM7'), 2)
    assert.equal(segmentsResolve(307, 'GSM7'), 2)
    assert.equal(segmentsResolve(313, 'GSM7'), 2)
    assert.equal(segmentsResolve(314, 'GSM7'), 3)
    assert.equal(segmentsResolve(70, 'UCS2'), 1)
    assert.equal(segmentsResolve(71, 'UCS2'), 2)
    assert.equal(segmentsResolve(134, 'UCS2'), 2)
    assert.equal(segmentsResolve(135, 'UCS2'), 2)
    assert.equal(segmentsResolve(137, 'UCS2'), 2)
    assert.equal(segmentsResolve(138, 'UCS2'), 3)
})

test('307 个 GSM7 基本字符是 2 条，135 个 UCS2 字符是 2 条', () => {
    assert.equal(segmentsResolve('a'.repeat(307)), 2)
    assert.equal(segmentsResolve('a'.repeat(307), 'GSM7'), 2)
    assert.equal(segmentsResolve('你'.repeat(135)), 2)
    assert.equal(segmentsResolve('你'.repeat(135), 'UCS2'), 2)
})

test('一个 GSM7 扩展字符按 2 个 septet 计', () => {
    for (const char of ['^', '{', '}', '\\', '[', '~', ']', '|', '€']) {
        assert.equal(gsm7SeptetResolve(char), 2, char)
        assert.equal(segmentsResolve(char), 1)
    }
    assert.equal(gsm7SeptetResolve('a'), 1)
    assert.equal(segmentsResolve('a'.repeat(160)), 1)
    assert.equal(segmentsResolve('a'.repeat(159) + '€'), 2)
    assert.equal(segmentsResolve('€'.repeat(80)), 1)
    assert.equal(segmentsResolve('€'.repeat(81)), 2)
})
