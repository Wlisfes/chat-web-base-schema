# chat-web-base-schema

Shared TypeORM MySQL table definitions, DTO validation metadata, Swagger
descriptions and opt-in NestJS runtime modules for chat-web microservices.

This package only describes existing tables. Databases and tables are created by
external SQL deployment scripts. It does not contain a DataSource or migrations.

## Skyline MySQL

Import the account, menu, role and organization table definitions from the Skyline schema subpath:

```ts
import { TbSkylineUser, TbSkylineUserDto } from '@wlisfes/chat-web-base-schema/chat-web-skyline-mysql'
```

## Task MySQL

Import the scheduled task table definitions owned by `chat-web-task-service` from the Task schema subpath:

```ts
import { TbTaskCron, TbTaskExecution } from '@wlisfes/chat-web-base-schema/chat-web-task-mysql'
```

The Task schema only stores scheduling definitions and execution state. Business
data such as exchange rates or SMS records stays in the owning service database.

## SMS MySQL

Import the SMS application and quote table definitions owned by `chat-web-sms-service` from the SMS schema subpath:

```ts
import {
    TbSmsApp,
    TbSmsMessage,
    TbSmsNumberFile,
    TbSmsNumberFileInvalid,
    TbSmsQuote,
    TbSmsQuoteDraft,
    TbSmsTask
} from '@wlisfes/chat-web-base-schema/chat-web-sms-mysql'
```

`chat-web-sms-service` registers these entities in TypeORM and applies `sql/changes` outside the service. Customer number files live in `tb_sms_number_file`; invalid samples live in `tb_sms_number_file_invalid`.

CRM customers are referenced by `userKeyId`; SMS reads customer data through the CRM Feign client.

Applications consuming this package must keep TypeORM `synchronize` and
`migrationsRun` disabled.

Internal users are owned by the Skyline schema and external customers by the CRM
schema. Finance only owns brands, currencies, exchange rates, countries and
pricing; it must reference users and customers through Feign instead of
defining duplicate tables.

Each table module has a canonical create script with the same filename under
its service's `sql` directory. Later changes are stored as immutable scripts in
`sql/changes` and executed by the external SQL deployment process.

Run all package checks before publishing:

```bash
yarn verify
```

See [Schema conventions](docs/schema-conventions.md) before adding another table.

## Shared runtime modules

Infrastructure code is exposed through isolated package subpaths so consumers
only load the dependencies they use:

- `@wlisfes/chat-web-base-schema/redis`
- `@wlisfes/chat-web-base-schema/nacos`
- `@wlisfes/chat-web-base-schema/auth`
- `@wlisfes/chat-web-base-schema/database`
- `@wlisfes/chat-web-base-schema/logging`
- `@wlisfes/chat-web-base-schema/observability`

See [Shared runtime modules](docs/runtime-modules.md) for registration and
extension examples. Business authentication, permissions, database entities
and gateway routing remain in their owning services.

## Shared HTTP response handling

All NestJS services should register the shared response interceptor and the
filter matching their transport. See [统一响应与异常处理](docs/http-response.md)
for the response contract and registration examples.

## Shared service utilities

Services import reusable pagination DTOs, tree validation/building, UID helpers
and HTTP request context middleware from the existing utility subpath:

```ts
import { PageDto, buildTree, generateUid } from '@wlisfes/chat-web-base-schema/utils'
import { requestContextMiddleware } from '@wlisfes/chat-web-base-schema/request-context'
import { ReadableConsoleLogger, createRequestLoggingMiddleware } from '@wlisfes/chat-web-base-schema/logging'
```

These helpers must not be copied into a service-level `src/common` directory.

### SendMock 业务元数据签名

短信、邮件和 WhatsApp 等发送通道统一从工具子路径导入发送端签名与回调验签方法，不再在业务服务中各自维护算法实现：

```ts
import { signSendmockMetadata, verifySendmockMetadata } from '@wlisfes/chat-web-base-schema/utils'

const metadata = signSendmockMetadata({ msgId: '123456', msgKeyId: 789, channel: 'sandbox' }, metadataSecret)
const isTrusted = verifySendmockMetadata(receivedMetadata, metadataSecret)
```

签名与验签使用相同密钥和版本化规则，覆盖除顶层 `signature` 外的全部 JSON 业务字段。发送端传入的 metadata 不包含 JSON 可序列化业务字段时抛出错误；验签遇到字段篡改、错误密钥或非法值时返回 `false`。共享方法只验证来源与完整性，不代替各通道的字段校验和业务幂等处理。

分页接口统一使用 `PageDto`（`page`、`size`）作为请求 DTO，默认第 1 页、每页
50 条，单次最多 100 条；响应数据统一返回 `page`、`size`、`total` 和 `list`。
`SizePageDto` 仅作为已发布版本的兼容别名，新接口应优先使用 `PageDto`。

HTTP 服务统一将 `ReadableConsoleLogger` 传给 `NestFactory.create`。它在本地保留
带缩进的彩色请求 JSON，在 `NODE_ENV=production` 时输出适合 Dozzle 的单行彩色
请求 JSON。`createRequestLoggingMiddleware` 只接收服务名称，并默认过滤健康检查、
浏览器探测、favicon 和接口文档等无业务价值路径。请求上下文仍会通过共享 Feign
客户端自动转发 `x-request-id`，请求日志统一以 `logId` 展示该值。
