import { FeignBody, FeignClient, FeignHeader, FeignPost } from '../feign.decorator'
import { FeignWebClient } from '../feign.web.client'
import * as SmsDto from './feign-sms.dto'
import type * as SmsTypes from './feign-sms.interface'
import { ConfigService } from '@nestjs/config'

/**
 * SMS 服务业务 Feign 客户端。
 *
 * 请求通过 Gateway 访问 SMS 服务的 `/feign/sms` 服务间入口；Gateway 地址和超时读取
 * Nacos `gateway.feign.url` 与 `gateway.feign.timeout`，服务端在分发实现方法前校验 `gateway.feign.service_token`。
 */
@FeignClient({
    name: 'SMS服务',
    prefix: '/feign/sms',
    serviceTokenKey: 'gateway.feign.service_token',
    baseUrlConfigKey: 'gateway.feign.url',
    timeoutConfigKey: 'gateway.feign.timeout'
})
export class FeignClientSmsManager extends FeignWebClient<SmsTypes.FeignClientSmsImplementation> {
    constructor(service?: SmsTypes.FeignClientSmsImplementation, configService?: ConfigService) {
        super(service, configService)
    }

    /**按客户主键统计短信应用数量**/
    @FeignPost('/app/count/resolve', {
        operation: { summary: '供内部服务按客户主键统计短信应用数量' },
        request: { source: 'body', type: SmsDto.SmsAppCountResolverRequestDto },
        response: { type: SmsDto.SmsAppCountResponseDto, description: '客户短信应用数量' }
    })
    async httpBaseSmsAppCountResolver(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: SmsTypes.SmsAppCountResolverInput
    ): Promise<SmsTypes.SmsAppCount> {
        return this.dispatch('httpBaseSmsAppCountResolver', _authorization, _input)
    }

    /**按短信应用主键批量获取短信应用摘要**/
    @FeignPost('/app/column/resolve', {
        operation: { summary: '供内部服务按短信应用主键批量获取短信应用摘要' },
        request: { source: 'body', type: SmsDto.SmsColumnAppResolverRequestDto },
        response: { type: SmsDto.SmsAppSummaryResponseDto, isArray: true, description: '短信应用摘要列表' }
    })
    async httpBaseSmsColumnAppResolver(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: SmsTypes.SmsColumnAppResolverInput
    ): Promise<SmsTypes.SmsAppSummary[]> {
        return this.dispatch('httpBaseSmsColumnAppResolver', _authorization, _input)
    }

    /**扫描进入发送窗口的待发送任务并推入短信任务队列**/
    @FeignPost('/task/enqueue', {
        operation: { summary: '供内部服务扫描并推送进入发送窗口的短信任务' },
        request: { source: 'body', type: SmsDto.SmsTaskEnqueueRequestDto },
        response: { type: SmsDto.SmsTaskEnqueueResponseDto, description: '短信任务入队结果' }
    })
    async httpBaseSmsTaskEnqueue(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: SmsTypes.SmsTaskEnqueueInput
    ): Promise<SmsTypes.SmsTaskEnqueueResult> {
        return this.dispatch('httpBaseSmsTaskEnqueue', _authorization, _input)
    }

    /**把到点的报价改为已生效或已失效，并刷新发送侧报价缓存**/
    @FeignPost('/quote/activate', {
        operation: { summary: '供内部服务刷新短信报价状态并重建报价缓存' },
        request: { source: 'body', type: SmsDto.SmsQuoteActivateRequestDto },
        response: { type: SmsDto.SmsQuoteActivateResponseDto, description: '短信报价状态刷新结果' }
    })
    async httpBaseSmsQuoteActivate(
        @FeignHeader('authorization') _authorization: string,
        @FeignBody() _input: SmsTypes.SmsQuoteActivateInput
    ): Promise<SmsTypes.SmsQuoteActivateResult> {
        return this.dispatch('httpBaseSmsQuoteActivate', _authorization, _input)
    }
}
