import { randomInt } from 'node:crypto'

/** GSM 03.38 基本字符集和扩展字符集；全部落在这里才是 GSM7。 */
const GSM7_CHARS = new Set(
    '@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞ\u001bÆæßÉ !"#$¤%&\'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà^{}\\[~]|€'
)

const GSM7_SINGLE = 160
const GSM7_MULTI = 153
const UCS2_SINGLE = 70
const UCS2_MULTI = 67

/** GSM 03.38 扩展字符。每个占 2 个 septet，不能按 1 个字符计。 */
const GSM7_EXTENDED = new Set('^{}\\[~]|€')

/** 短信编码：纯 GSM7 字符集为 GSM7，否则为 UCS2。 */
export type SmsEncoding = 'GSM7' | 'UCS2'

/** 按内容判断编码。含 GSM7 字符集以外的字符时使用 UCS2。 */
export function encodingResolve(content: string): SmsEncoding {
    for (const char of content) {
        if (!GSM7_CHARS.has(char)) {
            return 'UCS2'
        }
    }
    return 'GSM7'
}

/** 计算 GSM7 septet 数。基本字符 1 个，扩展字符 ^{}\[~]|€ 每个 2 个。 */
export function gsm7SeptetResolve(content: string): number {
    let septets = 0
    for (const char of content) {
        septets += GSM7_EXTENDED.has(char) ? 2 : 1
    }
    return septets
}

/** 按首段和后续段计算条数。空长度是 0 条，不超过首段是 1 条。 */
function segmentCount(length: number, single: number, multi: number): number {
    if (length <= 0) {
        return 0
    }
    if (length <= single) {
        return 1
    }
    return 1 + Math.ceil((length - single) / multi)
}

/**
 * 按短信内容或计费长度计算计费条数。
 * 传入内容时，GSM7 按 septet 计，扩展字符 ^{}\[~]|€ 每个 2 个；UCS2 按字符数计。
 * 传入数字时，该数字必须已经是 GSM7 septet 数或 UCS2 字符数。
 * GSM7 首段 160、后续 153；UCS2 首段 70、后续 67。空内容是 0 条。
 */
export function segmentsResolve(content: string, encoding?: SmsEncoding): number
export function segmentsResolve(contentLength: number, encoding: SmsEncoding): number
export function segmentsResolve(contentOrLength: string | number, encoding?: SmsEncoding): number {
    if (typeof contentOrLength === 'string') {
        const resolved = encoding === 'GSM7' || encoding === 'UCS2' ? encoding : encodingResolve(contentOrLength)
        const length = resolved === 'GSM7' ? gsm7SeptetResolve(contentOrLength) : Array.from(contentOrLength).length
        const single = resolved === 'GSM7' ? GSM7_SINGLE : UCS2_SINGLE
        const multi = resolved === 'GSM7' ? GSM7_MULTI : UCS2_MULTI
        return segmentCount(length, single, multi)
    }
    const length = Number.isFinite(contentOrLength) && contentOrLength > 0 ? Math.floor(contentOrLength) : 0
    const single = encoding === 'GSM7' ? GSM7_SINGLE : UCS2_SINGLE
    const multi = encoding === 'GSM7' ? GSM7_MULTI : UCS2_MULTI
    return segmentCount(length, single, multi)
}

/** 2024-01-01T00:00:00.000Z，避免时间戳占满 41 位后超出 19 位十进制。 */
const EPOCH = 1704067200000n
const WORKER_ID_BITS = 10n
const SEQUENCE_BITS = 12n
const MAX_SEQUENCE = (1n << SEQUENCE_BITS) - 1n
const workerId = BigInt(randomInt(0, 1 << Number(WORKER_ID_BITS)))

let sequence = 0n
let lastTimestamp = -1n

function currentTime(): bigint {
    return BigInt(Date.now())
}

function waitUntil(timestamp: bigint): bigint {
    let next = currentTime()
    while (next <= timestamp) next = currentTime()
    return next
}

const SNOWFLAKE_LENGTH = 21

/** 生成固定 21 位数字字符串。雪花部分不足时，在后面补随机数字。 */
export function snowflakeResolve(): string {
    let timestamp = currentTime()
    if (timestamp < lastTimestamp) timestamp = waitUntil(lastTimestamp)
    if (timestamp === lastTimestamp) {
        sequence = (sequence + 1n) & MAX_SEQUENCE
        if (sequence === 0n) timestamp = waitUntil(timestamp)
    } else {
        sequence = 0n
    }
    lastTimestamp = timestamp
    const elapsed = timestamp - EPOCH
    const id = ((elapsed << (WORKER_ID_BITS + SEQUENCE_BITS)) | (workerId << SEQUENCE_BITS) | sequence).toString()
    if (id.length > SNOWFLAKE_LENGTH) throw new Error('雪花 ID 超过 21 位')
    if (id.length === SNOWFLAKE_LENGTH) return id
    return id + randomDigits(SNOWFLAKE_LENGTH - id.length)
}

function randomDigits(count: number): string {
    return Array.from({ length: count }, () => randomInt(0, 10).toString()).join('')
}
