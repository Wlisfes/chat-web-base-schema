import { createHmac, timingSafeEqual } from 'node:crypto'

/** SendMock 业务元数据，供短信、邮件、WhatsApp 等通道共用。 */
export type SendmockMetadata = Record<string, unknown>

/** 带版本化 HMAC 签名的 SendMock 业务元数据。 */
export type SignedSendmockMetadata = SendmockMetadata & { signature: string }

const SIGNATURE_FIELD = 'signature'
const SIGNATURE_VERSION = 'v1'
const SIGNATURE_PATTERN = /^v1=([A-Za-z0-9_-]{43})$/
const SIGNING_DOMAIN = 'sendmock.metadata.v1\n'

function isJsonObject(value: unknown): value is SendmockMetadata {
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        return false
    }
    const prototype = Object.getPrototypeOf(value)
    return prototype === Object.prototype || prototype === null
}

/** 按固定规则序列化 JSON，键名排序并转义，避免不同字段顺序产生不同摘要。 */
function canonicalizeJson(value: unknown): string {
    if (value === null) {
        return 'null'
    }
    if (typeof value === 'string' || typeof value === 'boolean') {
        return JSON.stringify(value)
    }
    if (typeof value === 'number') {
        if (!Number.isFinite(value)) {
            throw new TypeError('签名元数据中的数字必须是有限值')
        }
        return JSON.stringify(value)
    }
    if (Array.isArray(value)) {
        return `[${value.map(item => canonicalizeJson(item)).join(',')}]`
    }
    if (isJsonObject(value)) {
        const entries = Object.keys(value)
            .sort()
            .map(key => `${JSON.stringify(key)}:${canonicalizeJson(value[key])}`)
        return `{${entries.join(',')}}`
    }
    throw new TypeError('签名元数据只接受 JSON 对象、数组和基本值')
}

function canonicalizeMetadata(metadata: SendmockMetadata): string {
    const entries = Object.keys(metadata)
        .filter(key => key !== SIGNATURE_FIELD)
        .sort()
        .map(key => `${JSON.stringify(key)}:${canonicalizeJson(metadata[key])}`)
    return `{${entries.join(',')}}`
}

function hasSignedFields(metadata: SendmockMetadata): boolean {
    return Object.keys(metadata).some(key => key !== SIGNATURE_FIELD)
}

function calculateSignature(canonicalMetadata: string, secret: string): string {
    return createHmac('sha256', secret)
        .update(SIGNING_DOMAIN + canonicalMetadata, 'utf8')
        .digest('base64url')
}

/**
 * 发送通道消息前给业务 metadata 增加签名，返回新对象，不修改调用方数据。
 * 签名覆盖除 signature 外的全部业务字段，已有 signature 会被替换。
 */
export function signSendmockMetadata(metadata: SendmockMetadata, secret: string): SignedSendmockMetadata {
    if (!isJsonObject(metadata)) {
        throw new TypeError('metadata 必须是 JSON 对象')
    }
    if (!hasSignedFields(metadata)) {
        throw new TypeError('metadata 至少需要一个待签名业务字段')
    }
    if (typeof secret !== 'string' || secret.length === 0) {
        throw new TypeError('metadata 签名密钥不能为空')
    }
    const signature = calculateSignature(canonicalizeMetadata(metadata), secret)
    return { ...metadata, [SIGNATURE_FIELD]: `${SIGNATURE_VERSION}=${signature}` }
}

/**
 * 校验回调原样回传的 metadata，字段被改动、签名格式不符、含非 JSON 值或密钥不匹配时返回 false。
 * 该方法只验证来源与完整性，业务字段是否适用于当前通道由调用方继续判断。
 */
export function verifySendmockMetadata(metadata: unknown, secret: string): metadata is SignedSendmockMetadata {
    if (typeof secret !== 'string' || secret.length === 0 || !isJsonObject(metadata) || !hasSignedFields(metadata)) {
        return false
    }
    const signature = metadata[SIGNATURE_FIELD]
    if (typeof signature !== 'string') {
        return false
    }
    const matched = SIGNATURE_PATTERN.exec(signature)
    if (!matched) {
        return false
    }
    try {
        const expected = Buffer.from(calculateSignature(canonicalizeMetadata(metadata), secret), 'base64url')
        const actual = Buffer.from(matched[1], 'base64url')
        return expected.length === actual.length && timingSafeEqual(expected, actual)
    } catch {
        return false
    }
}
