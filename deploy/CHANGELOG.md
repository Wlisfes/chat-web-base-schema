# Deployment changelog

## 2026-12-26 — 修复 Storage 文件表 file_key 唯一索引超长导致建表失败

- Affected consumers: storage 服务升级到新版本共享包。
- Change: `tb_storage_file.file_key` 由 `varchar(1024)` 改为 `varchar(512)`。InnoDB 在 utf8mb4 下索引键上限 3072 字节，`1024 × 4 = 4096` 超出，首次执行建表迁移报 `Specified key was too long; max key length is 3072 bytes`。实体 `TbStorageFile.fileKey` 长度、`TbStorageFileDto` 校验、`tb_storage_file.sql` 与迁移 SQL 同步改为 512；对象键/前缀 DTO 的长度上限同步为 512，目录前缀（还需拼 `/UUID`）上限为 475。
- Machine-side operations: 无；storage 服务需升级到新版本共享包后重新部署。
- Verification: `yarn verify`；storage 服务 `yarn build` / `yarn test`。
- Rollback: 回退共享包版本；已建表时 `ALTER TABLE tb_storage_file MODIFY COLUMN file_key varchar(512)` 不受影响。

## 2026-12-26 — Storage 响应时间字段统一为 yyyy-MM-dd HH:mm:ss

- Affected consumers: storage 与 sms 服务升级到新版本共享包。
- Change: `StorageObjectResponseDto.lastModified` 与 `StoragePresignResponseDto.expiresAt` 的 Swagger 描述与示例改为 `yyyy-MM-dd HH:mm:ss`（由 Storage 服务格式化返回，共享声明不变）。
- Machine-side operations: 无。
- Verification: `yarn verify`；storage 与 sms 服务升级后运行 `yarn test`。

## 2026-12-26 — Feign 支持二进制请求体，新增 Storage 上传对象声明接口

- Affected consumers: storage 与 sms 服务升级到新版本共享包。
- Change: Feign 新增 `requestType: 'binary'` 与 `@FeignBinaryRequest()` 装饰器；声明为二进制的接口，入参仍是普通业务对象（含 Buffer 字段），客户端自动把 Buffer 字段作为 HTTP 原始字节发送（不 Base64、不 JSON），入参里的标量元数据字段自动 URL 编码后放入 `x-feign-<字段>` 请求头，调用方不接触请求头、不手工编码。新增 `requestContextMiddleware` 在 bodyParser 之前按 `x-feign-raw-body` 标记头收集原始字节（`getRawBody`）并跳过 JSON 解析。导出 `encodeFeignHeaderValue` / `decodeFeignHeaderValue` 供服务端解码；二进制元数据请求头约定为 `x-feign-<小写字段名>`。
- Change: `FeignClientStorageManager` 只保留 Feign 声明：新增 `httpBaseStorageUploadObject(authorization, { folder, buffer, contentType, source, createBy })`（`POST /feign/storage/object/upload`，二进制请求体；不再传 `fileName`，文件名由 Storage 按内容类型生成），移除 `uploadStorageBuffer` 封装方法；raw body 读取、请求头解码与 `createBy` 摘要回退都在 Storage 服务 `FeignController` / `FeignService`。返回 `StorageUploadObjectResponseDto`（fileId、fileName、fileKey、fileSize、fileUrl、bucket、source）。请求 DTO 新增 `StorageUploadObjectRequestDto`，`StorageUploadBufferInput` 去掉 `fileName`。
- Machine-side operations: 无；storage 服务需升级到包含 `StorageService.uploadObject` 与 `POST /feign/storage/object/upload` 的版本。
- Verification: `yarn verify`；storage 与 sms 服务升级后运行 `yarn test`。
- Rollback: 回退共享包版本与两服务代码；旧链路预签名直传仍保留（`presign/upload` 接口未删）。

## 2026-12-26 — Feign 支持二进制响应，object/download 改为返回原始字节

- Affected consumers: storage 与 sms 服务升级到新版本共享包。
- Change: Feign 方法元数据新增 `responseType: 'binary'` 与 `@FeignBinaryResponse()` 装饰器，二进制方法跳过统一 JSON 外壳解析，直接返回 Buffer，失败时仍按 JSON 错误体抛异常；Storage Feign 接口 `httpBaseStorageObjectDownload` 改为二进制响应并返回 Promise<Buffer>，服务端用 `@Res()` 输出原始字节，不再 Base64 中转。
- Machine-side operations: 无。
- Verification: `yarn verify`；storage 与 sms 服务升级后运行 `yarn test`。
- Rollback: 回退共享包版本，storage 服务 `object/download` 恢复返回 `contentBase64`，sms 预览处还原解码。

## 2026-12-26 — uploadStorageBuffer 入参 directory 更名为 folder

- Affected consumers: storage 与 sms 服务升级到新版本共享包。
- Change: `StorageUploadBufferInput.directory` 更名为 `folder`，对象键仍按「目录/随机 UUID」生成。
- Machine-side operations: 无。
- Verification: `yarn verify`；storage 与 sms 服务升级后运行 `yarn test`。
- Rollback: 回退共享包版本并同步还原调用方入参名。

## 2026-12-26 — Storage 文件表新增来源服务字段

- Affected consumers: 升级到包含 `source` 字段的共享包版本的 storage 服务；已有 storage 库需执行增量 SQL。
- Change: `tb_storage_file` 新增 `source` 字段（记录文件由哪个服务的接口存入）与 `source/create_time` 索引；`StoragePresignRequestDto` 新增可选 `fileName`、`fileSize`、`source`，`uploadStorageBuffer` 自动传 `fileSize` 并透传 `fileName`、`source`。
- Machine-side operations: 在 storage 测试库执行 `src/schema/chat-web-storage-mysql/sql/changes/20261226010000__tb_storage_file__add_source.sql`。
- Verification: `yarn verify`；storage 服务升级包版本后运行 `yarn test`。
- Rollback: 回退共享包版本；新增字段可空，不影响旧数据读写。

## 2026-12-26 — 新增 Storage 存储文件表 Schema

- Affected consumers: 升级到包含 `chat-web-storage-mysql` 导出与 `TbStorageFile` 实体的共享包版本的 storage 服务（本地开发库需执行 `tb_storage_file` 建表 SQL）。
- Change: 新增 `tb_storage_file` 表（file_id、file_name、file_key、file_size、bucket、create_by、create_time 等字段），随包发布 `src/schema/chat-web-storage-mysql/modules/tb_storage_file.ts` 实体、DTO 与建表/增量 SQL；`validate-schema` 增加 storage 表校验。
- Machine-side operations: 在 storage 测试库执行 `src/schema/chat-web-storage-mysql/sql/changes/20261226004000__tb_storage_file__create.sql`；Nacos `chat-web-storage-service*.yaml` 需要新增 `database.chat-web-storage` 连接配置。
- Verification: `yarn verify`；storage 服务升级包版本后运行 `yarn test` 并访问 `/health/ready` 确认数据库连接。
- Rollback: 将消费服务回退到上一版共享包；表为新增表，不影响旧数据结构。

## 2026-12-03 — 修正短信计费条数

- Affected consumers: services that upgrade to the shared package release containing `segmentsResolve` and `gsm7SeptetResolve`.
- Change: billing segments now use the first-segment rule. GSM7 is 160 then 153 septets, UCS2 is 70 then 67 characters. Empty content is 0. GSM7 extended characters ^{}\\[~]|€ count as 2 septets. Pass message content to `segmentsResolve`; a numeric length must already be septets or UCS2 characters.
- Machine-side operations: publish the package and upgrade consumers. No database or configuration change.
- Verification: `yarn verify`.
- Rollback: pin consumers to the previous package version.



## 2026-10-30 — 雪花 ID 固定为 21 位

- Affected consumers: services that upgrade to the shared package release containing `snowflakeResolve`.
- Change: `snowflakeResolve` now always returns 21 digits. Missing digits are random numbers appended after the snowflake value.
- Machine-side operations: publish the package and upgrade consumers. No database change; `varchar(36)` still fits.
- Verification: `yarn build && node --test test/snowflake.test.cjs`.
- Rollback: pin consumers to the previous package version.


## 2026-10-30 — 抽出数字字符串雪花 ID

- Affected consumers: services that upgrade to the shared package release containing `snowflakeResolve`.
- Change: moved the numeric snowflake ID generator to `@wlisfes/chat-web-base-schema/utils`. It stays unique inside one process. Worker IDs are still random, so different processes can collide.
- Machine-side operations: publish the package and upgrade consumers. No database or configuration change.
- Verification: `yarn build && node --test test/snowflake.test.cjs`.
- Rollback: pin consumers to the previous package version.


## 2026-10-30 — 抽出短信编码和计费条数计算

- Affected consumers: services that upgrade to the shared package release containing `encodingResolve` and `segmentsResolve`.
- Change: added GSM 03.38 encoding detection and segment calculation to `@wlisfes/chat-web-base-schema/utils`. GSM7 is 160/153 characters and UCS2 is 70/67 characters.
- Machine-side operations: publish the package and upgrade consumers. No database or configuration change.
- Verification: `yarn build && node --test test/sms-encoding.test.cjs`.
- Rollback: pin consumers to the previous package version.


## 2026-09-21 — Account 组织 key_id 重排到 1024000 号段

- Affected consumers: `chat-web-account-service` after upgrading to the shared package release containing this migration.
- Change: added immutable migration `20260921090000__tb_account_organization__reseed_key_id.sql`. Existing organization IDs and all organization references are shifted by `1024000`, and `tb_account_organization` uses `AUTO_INCREMENT = 1124000`.
- Machine-side operations: publish the tested package, upgrade Account, and let its schema applicator apply or verify the migration. The current shared database has already applied and recorded this migration.
- Verification: confirm organization count is unchanged, `key_id` is in the new range, `AUTO_INCREMENT` is `1124000`, and parent, closure, membership and role data-scope references have no orphans.
- Rollback: before application, restore the previous complete Account image and package. After application, use a separately reviewed SQL migration to subtract `1024000`; do not edit the applied migration file.

## 2026-09-14 — 支持通过环境变量指定 Nacos 注册 IP

- Affected consumers: explicitly upgraded Account for本地 WireGuard 联调；共享包本身不部署容器。
- Change: `forRootNacosRuntimeOptions()` now reads optional `NACOS_REGISTER_IP` and passes it to the shared Nacos registration lifecycle. Omitted values retain automatic non-loopback IPv4 selection.
- Machine-side operations: after the WireGuard tunnel is established, set local Account `NACOS_REGISTER_IP=10.66.0.2`; do not set `AllowedIPs=0.0.0.0/0`, and keep `10.66.0.0/24` outside the Clash TUN proxy.
- Verification: confirm Nacos shows the local instance as `10.66.0.2:5010`, then test ECS connectivity with `nc -vz 10.66.0.2 5010`.
- Rollback: remove `NACOS_REGISTER_IP` from the local `.env` and restart Account; the service returns to automatic local IPv4 selection.

## 2026-09-02 — 统一财务汇率日期列名

- Affected consumers: Finance after upgrading to the shared package release containing this schema change; this library deploys no container.
- Change: renamed the physical `tb_finance_currency_exchange.rate_date` column to `date` in the canonical SQL and added the immutable migration `20260902090000__tb_finance_currency_exchange__rename_rate_date_to_date.sql`. The TypeORM property `rateDate` remains as the compatibility-facing camelCase field.
- Machine-side operations: publish the tested package, upgrade Finance, and let its schema applicator run the new migration before restarting the service. Do not edit the already-applied `20260818193000__tb_finance_schema__create.sql` file.
- Verification: run `yarn verify` here, then Finance build/tests and a schema check confirming the `date` column, unique key and lookup index.
- Rollback: pin Finance to the previous image only before applying this migration; after applying it, restore the column with a separately reviewed SQL change rather than relying on an image rollback.

## 2026-08-31 — Nacos-first Redis runtime configuration

- Affected consumers: CRM and Finance after upgrading to `@wlisfes/chat-web-base-schema@1.4.19`; the library itself deploys no container.
- Change: added `RedisModule.forRoot({ database })` with injected service-isolated Redis index; `RedisService` now waits for Nacos configuration and reads the nested `redis` node (`host`, `port`, `database`, `tls`, `connectTimeoutMs`, and optional credentials/URL). Legacy `REDIS_*` keys remain emergency overrides.
- Machine-side operations: publish the package, then update only the explicitly selected consumers and their service-local Nacos Data IDs. Do not copy Redis credentials into repository files or deployment logs.
- Verification: run `yarn verify`; upgraded consumers must run their repository build, tests and Redis index checks.
- Rollback: pin consumers to the previous released package and restore the prior service images; Nacos data and Redis contents are not rolled back.

## 2026-08-30 — 统一 Nacos 服务发现运行时

- Affected machines: Gateway after it upgrades to the released shared package; this library does not deploy a container.
- Associated version: unreleased change after `@wlisfes/chat-web-base-schema@1.4.16` (the release workflow will assign the next available patch version).
- Change: moved the shared Nacos naming client, discovery subscription lifecycle, health status, fallback resolution and smooth weighted selection into `NacosService`. Gateway no longer needs a second Nacos client implementation.
- Change: hardened shared Nacos subscription and shutdown lifecycle; concurrent discovery lookups are de-duplicated, externally registered listeners are cleaned up, and both `_close()` (the Node SDK API) and `close()` wrappers are supported.
- Machine-side operations: none until this package is published and Gateway explicitly upgrades to the new version. Existing Nacos Data IDs, groups, namespaces, routes and service registration values remain unchanged.
- Verification: run `yarn verify`; after the package is available, run Gateway format/type/build/tests and verify `/health/ready` plus each configured `/api/{service}` route.
- Rollback: keep Gateway on the previous complete Git SHA and `@wlisfes/chat-web-base-schema@1.4.16`; no Nacos data or business database rollback is required.

## 2026-08-30 — Nacos 注册实例权重

- Affected machines: explicitly upgraded consumer services; this library does not deploy a container.
- Associated version: unreleased change after `@wlisfes/chat-web-base-schema@1.4.15`.
- Change: added optional `registerWeight` to the shared Nacos runtime contract. `forRootNacosRuntimeOptions()` reads `NACOS_REGISTER_WEIGHT` as a positive finite number and the registration and deregistration requests carry the configured weight; the default remains `1`.
- Machine-side operations: none before the package is published and explicitly selected consumers upgrade. Local services may set `NACOS_REGISTER_WEIGHT=10` in their uncommitted `.env` when the new package version is available.
- Verification: run `yarn verify`; upgraded consumers must run their repository build and tests.
- Rollback: keep consumers on the previous package version and restore the previous complete Git SHA.

## 2026-08-29 — Simplified Nacos module bootstrap

- Affected machines: explicitly upgraded consumer services; this library does not deploy a container.
- Associated version: unreleased change after `@wlisfes/chat-web-base-schema@1.4.15`.
- Change: renamed `createNacosRuntimeOptions` to `forRootNacosRuntimeOptions` and changed it to accept `process.env` directly. The adapter now derives `serviceName` from `NACOS_SERVICE_NAME` and the default registration port from `PORT`, removing repetitive field-by-field mapping at each module call site.
- Machine-side operations: none before the shared package is published and the explicitly selected consumers upgrade. Existing Nacos values and service ports are unchanged.
- Verification: run `yarn verify`; upgraded consumers must run their repository build and tests.
- Rollback: keep consumers on `@wlisfes/chat-web-base-schema@1.4.15` and restore the previous `createNacosRuntimeOptions` call sites.

## 2026-08-28 — Unambiguous Nacos registration port mapping

- Affected machines: Company and Home consumers after upgrading; this library does not deploy a container.
- Associated version: unreleased change after `@wlisfes/chat-web-base-schema@1.4.13`.
- Change: removed the duplicate `PORT` property from `NacosRuntimeOptionsInput`. Consumers now pass `process.env.PORT` through `registerPort`; the optional `NACOS_REGISTER_PORT` remains an explicit registration-only override.
- Machine-side operations: none. Existing consumer `.env` files continue to define `PORT`, `NACOS_SERVER` and `NACOS_NAMESPACE`.
- Verification: run `yarn verify`; upgraded consumers must run their repository verification and post-deployment health checks.
- Rollback: pin consumers to `@wlisfes/chat-web-base-schema@1.4.13` and redeploy the previous complete Git SHA.

## 2026-08-28 — Explicit Nacos environment mapping

- Affected machines: Company and Home consumers after upgrading; this library does not deploy a container.
- Associated version: unreleased change after `@wlisfes/chat-web-base-schema@1.4.12`.
- Change: removed the implicit `process.env` fallback from `createNacosRuntimeOptions`; consumers pass one flat typed object before passing the result to `NacosModule.forRoot()`. Only `NACOS_SERVER` and `NACOS_NAMESPACE` are mandatory environment mappings; all other environment fields remain optional.
- Machine-side operations: none before consumers upgrade. Keep each service's required Nacos connection values in its machine-specific `.env`.
- Verification: run `yarn verify`; upgraded consumers must run their repository verification and post-deployment health checks on both machines.
- Rollback: pin consumers to `@wlisfes/chat-web-base-schema@1.4.12` and redeploy each machine's previous complete Git SHA.

## 2026-08-26 — Shared Nacos environment adapter

- Affected machines: Company and Home consumers after upgrading; this library does not deploy a container.
- Associated version: the exact `@wlisfes/chat-web-base-schema` version produced by this release.
- Change: added and exported `createNacosRuntimeOptions` to convert flattened `NACOS_*` environment variables into the complete typed runtime contract. Only the server and namespace lack defaults; each consumer supplies its intrinsic service name and registration port, while optional values retain shared defaults.
- Machine-side operations: verify that every consumer `.env` explicitly contains the machine-specific `NACOS_SERVER` and `NACOS_NAMESPACE`. No database, Redis, Runner, deploy-directory, port or external-network changes are required.
- Verification: run `yarn verify`; consumers run their repository tests and Compose validation with a placeholder `IMAGE`, then verify the registered instance after deployment.
- Rollback: redeploy each consumer's previous complete Git SHA pinned to its prior exact package version. Nacos data and infrastructure containers do not need rollback.

## 2026-08-26 — Unreleased explicit Nacos runtime options

- Affected machines: Company and Home consumers after they explicitly upgrade to the future package release.
- Associated version: unreleased change after `@wlisfes/chat-web-base-schema@1.4.6`; this change does not publish or bump a version.
- Change: `NacosModule.forRoot()` now receives the complete flat bootstrap, subscription and registration contract. Only `serverAddr`, `namespace`, `serviceName` and `registerPort` are required; subscription groups, Data ID, timeouts and registration behavior have documented defaults. Every exported option includes IDE-visible JSDoc for its purpose and default. The shared runtime no longer reads `NACOS_*` or `server.port` from `ConfigService`.
- Machine-side operations: none in this library repository. Consumer services must update their module call sites before upgrading and continue to deploy the same complete Git SHA image to Company and Home.
- Verification: run `yarn verify` in this repository. For each future consumer migration, run that repository's verification command and its post-deployment health endpoint checks on both machines.
- Rollback: before a package release, revert the Nacos runtime commit. After adoption, pin consumers to the previous known-good package version and redeploy each consumer's previous complete Git SHA to both machines.
