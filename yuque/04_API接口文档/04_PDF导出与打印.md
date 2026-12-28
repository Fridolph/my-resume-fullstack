# F05 PDF 导出与打印接口

接口前缀为 `/api`。机器可读字段和错误状态见 [OpenAPI](../../docs/server/openapi.json)，业务设计见 [PDF 需求](../01_需求文档/05_PDF导出与打印.md)。

## 登录态下载

`POST /api/resume/:id/pdf` 以 Bearer 认证。`source=draft` 读取本人草稿，`source=published` 读取有效作者的已发布简历。`documentHash` 取预览所用的完整 document，按共享层 `canonicalResumeJson` 序列化并计算 SHA-256 小写十六进制摘要。临时 `pdfConfig` 仅用于本次渲染。

以下样例中的摘要是示意值。联调需以所读文档计算实际值。

```json
{
  "source": "draft",
  "documentHash": "0000000000000000000000000000000000000000000000000000000000000000"
}
```

| HTTP | 调用方处理 |
| --- | --- |
| 200 | `application/pdf`，按 `Content-Disposition` 下载，`Cache-Control: no-store` |
| 400 | 核对 ID、输入字段与 PDF 配置中的模块 ID |
| 401/404 | 恢复身份或重新选择有权读取的简历 |
| 409 | `Resume.Pdf:changed`，刷新预览后重新生成摘要 |
| 503 | Chromium 暂不可用、繁忙或超时，保留预览并提示重试 |

失败响应使用 JSON 包装。匿名访客使用 [分享下载接口](03_简历发布与分享.md)，其授权来自 token 与 `allowPdf`。

## 公共预设与单份配置

| 资源 | GET | PATCH |
| --- | --- | --- |
| `/api/resume/pdf-preset` | 本人工作区保存的预设 | 保存可复制的预设，清除与具体文档绑定的模块实例 ID |
| `/api/resume/:id/pdf-config` | 本人简历保存的配置 | 保存单份简历配置，校验模块实例引用 |

四个操作均使用 Bearer。读取成功的 `data` 为 `{ config }`，未保存时 `config` 为 `null`。写入需要 `Resume.Display:edit`，请求包含完整配置 `config` 和上次读到的 `expectedConfig`。首次保存传 `expectedConfig: null`。409 时保留当前输入，重新读取服务端配置后由用户核对。写配置保持正文 `revision`。字段详见 [共享配置 schema](../../packages/common/src/resume/pdf-config.ts)。
