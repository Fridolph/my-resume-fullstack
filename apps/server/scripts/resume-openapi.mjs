import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  resumeDocumentSchema,
  resumeSummarySchema,
  resumeDraftInputSchema,
  resumePdfExportSchema,
  resumePdfConfigSchema,
  resumePdfConfigUpdateSchema,
} from '@rs/common'

const spec = JSON.parse(readFileSync(new URL('../../../docs/server/openapi.json', import.meta.url), 'utf8'))
const indexingSpec = process.argv.includes('--indexing-only') ? structuredClone(spec) : null
const ref = name => ({ $ref: `#/components/schemas/${name}` })
const responseRef = name => ({ $ref: `#/components/responses/${name}` })
const jsonContent = schema => ({ 'application/json': { schema } })
const documentSchema = z.toJSONSchema(resumeDocumentSchema, { target: 'openapi-3.0' })
documentSchema.description =
  '完整 V1 简历；UTF-8 JSON 不超过 100 KiB。ID 全局唯一，恰有一份 profile，order 完整无重复；显隐、栏位、能力组与图表维度引用必须有效。跨字段约束由运行时 Zod 进一步校验。'
spec.components.schemas.ResumeDocument = documentSchema
const draftInputSchema = z.toJSONSchema(resumeDraftInputSchema, { target: 'openapi-3.0' })
draftInputSchema.description =
  '创建输入的稀疏文档：content.sections 至少 1 项且恰含一个 profile 模块，display 可整体省略；' +
  '服务端补全缺失字段与六类空模块，并固定写入 schemaVersion=1（输入里的同名值被忽略）。' +
  '该形状是完整文档的超集，旧客户端提交完整文档同样兼容。'
spec.components.schemas.ResumeDraftInput = draftInputSchema
spec.components.schemas.CreateResume = {
  type: 'object',
  additionalProperties: false,
  required: ['name', 'locale', 'document'],
  properties: {
    name: { type: 'string', minLength: 1, maxLength: 80 },
    locale: { type: 'string', minLength: 1, maxLength: 20, pattern: '^[A-Za-z0-9-]+$' },
    document: ref('ResumeDraftInput'),
  },
}
spec.components.schemas.SaveResumeDraft = {
  type: 'object',
  additionalProperties: false,
  required: ['expectedRevision', 'document'],
  properties: {
    expectedRevision: { type: 'integer', minimum: 1, maximum: 2147483646 },
    document: ref('ResumeDocument'),
  },
}
spec.components.schemas.ResumeDraft = {
  type: 'object',
  required: ['resume', 'revision', 'updatedAt', 'document'],
  properties: {
    resume: {
      type: 'object',
      required: ['id', 'name', 'locale', 'indexable'],
      properties: {
        id: { type: 'integer' },
        name: { type: 'string' },
        locale: { type: 'string' },
        indexable: { type: 'boolean', default: false },
      },
    },
    revision: { type: 'integer', minimum: 1 },
    updatedAt: { type: 'string', format: 'date-time' },
    document: ref('ResumeDocument'),
  },
}
spec.components.schemas.ResumeSummary = z.toJSONSchema(resumeSummarySchema, { target: 'openapi-3.0' })
spec.components.schemas.RenameResume = {
  type: 'object',
  description: '只收 name：id / locale / document 各有各的接口，混进同一个 PATCH 会让改名变成一次隐式的整体覆盖。',
  additionalProperties: false,
  required: ['name'],
  properties: { name: { type: 'string', minLength: 1, maxLength: 80 } },
}
spec.components.schemas.ResumeRenamed = {
  type: 'object',
  required: ['id', 'name'],
  properties: { id: { type: 'integer' }, name: { type: 'string' } },
}
spec.components.schemas.ResumeDeleted = {
  type: 'object',
  required: ['id'],
  properties: { id: { type: 'integer' } },
}
spec.components.responses.ResumeDraftSuccess = {
  description: '本人草稿与服务端 revision',
  content: jsonContent({ allOf: [ref('ApiSuccess'), { type: 'object', properties: { data: ref('ResumeDraft') } }] }),
}
spec.components.responses.ResumeSummaryListSuccess = {
  description: '本人未删除的简历分页列表（支持筛选与排序，不含正文）',
  content: jsonContent({
    allOf: [
      ref('ApiSuccess'),
      {
        type: 'object',
        properties: {
          data: {
            type: 'object',
            required: ['items', 'total', 'page', 'pageSize'],
            properties: {
              items: { type: 'array', items: ref('ResumeSummary') },
              total: { type: 'integer' },
              page: { type: 'integer' },
              pageSize: { type: 'integer' },
            },
          },
        },
      },
    ],
  }),
}
spec.components.responses.ResumeRenamedSuccess = {
  description: '重命名后的简历主键与名称',
  content: jsonContent({ allOf: [ref('ApiSuccess'), { type: 'object', properties: { data: ref('ResumeRenamed') } }] }),
}
spec.components.responses.ResumeDeletedSuccess = {
  description: '已删除的简历主键（重复删除返回 404，不静默成功）',
  content: jsonContent({ allOf: [ref('ApiSuccess'), { type: 'object', properties: { data: ref('ResumeDeleted') } }] }),
}
for (const [name, code, errorCode, description] of [
  ['ResumeForbidden', 403, 'Resume.Draft:editForbidden', '需 admin/super_admin 角色及 Resume.Sections:edit 权限'],
  ['ResumeNotFound', 404, 'Resume.Draft:notFound', '他人、已删除或不存在的简历统一返回 404'],
  ['ResumeDraftConflict', 409, 'Resume.Draft:conflict', 'revision 已变化；保留输入并备份后主动重新读取'],
])
  spec.components.responses[name] = {
    description,
    content: {
      'application/json': { schema: ref('ApiError'), example: { code, data: null, errorCode, message: description } },
    },
  }
const errors = { 400: responseRef('ValidationError'), 401: responseRef('UnauthorizedError') }
/** `/resume/{id}` 系列共用的路径参数。URL 天然是字符串，服务端按「纯数字字符串」校验后转成整数。 */
const resumeIdParam = {
  name: 'id',
  in: 'path',
  required: true,
  schema: { type: 'integer', minimum: 1, maximum: 2147483647 },
}
spec.tags = [
  ...spec.tags.filter(tag => tag.name !== 'Resume'),
  {
    name: 'Resume',
    description: '本人简历的列表、草稿读写、重命名与删除；另有 `/resume/public*` 为访客可读的公开内容',
  },
]
spec.paths['/resume'] = {
  get: {
    tags: ['Resume'],
    summary: '列出本人未删除的简历',
    operationId: 'listResumes',
    responses: {
      200: responseRef('ResumeSummaryListSuccess'),
      401: responseRef('UnauthorizedError'),
    },
  },
  post: {
    tags: ['Resume'],
    summary: '创建本人简历及唯一草稿',
    operationId: 'createResume',
    requestBody: { required: true, content: jsonContent(ref('CreateResume')) },
    responses: { 201: responseRef('ResumeDraftSuccess'), ...errors, 403: responseRef('ResumeForbidden') },
  },
}
/**
 * 公开读取（**无需 token**）。
 *
 * ⚠️ 文档里的 `security: []` 是显式声明"匿名可访问"：本项目默认全局鉴权，只有 `@Public()`
 * 路由才放开，所以在文档上标出来，避免读者以为漏写了 401。
 */
spec.paths['/resume/public'] = {
  get: {
    tags: ['Resume'],
    summary: '公开读取「默认展示」的简历（首页 / 的数据源，匿名可读）',
    description:
      '作者标为「默认展示」（★）的那一份。尚未设置默认时返回 404 —— 刻意不隐式挑一份（否则"展示哪一份"不可预期）。',
    operationId: 'getPublishedDefaultResume',
    security: [],
    responses: {
      200: responseRef('ResumeDraftSuccess'),
      404: responseRef('ResumeNotFound'),
    },
  },
}
spec.paths['/resume/public/{id}'] = {
  parameters: [resumeIdParam],
  get: {
    tags: ['Resume'],
    summary: '公开读取指定 id 的简历（/resume/:id 的数据源，匿名可读）',
    description:
      '只按「账号是否仍然有效」过滤，不做所有权校验 —— 这正是公开的含义。\n\n⚠️ 本轮没有「已发布」字段：只要 id 已知，任何简历（含半成品）都能被读到。',
    operationId: 'getPublishedResume',
    security: [],
    responses: {
      200: responseRef('ResumeDraftSuccess'),
      404: responseRef('ResumeNotFound'),
    },
  },
}
spec.paths['/resume/{id}/draft'] = {
  parameters: [resumeIdParam],
  get: {
    tags: ['Resume'],
    summary: '读取本人完整草稿',
    operationId: 'getResumeDraft',
    responses: {
      200: responseRef('ResumeDraftSuccess'),
      401: responseRef('UnauthorizedError'),
      404: responseRef('ResumeNotFound'),
    },
  },
  put: {
    tags: ['Resume'],
    summary: '按 revision 原子保存本人草稿',
    operationId: 'saveResumeDraft',
    requestBody: { required: true, content: jsonContent(ref('SaveResumeDraft')) },
    responses: {
      200: responseRef('ResumeDraftSuccess'),
      ...errors,
      403: responseRef('ResumeForbidden'),
      404: responseRef('ResumeNotFound'),
      409: responseRef('ResumeDraftConflict'),
    },
  },
}
spec.paths['/resume/{id}'] = {
  parameters: [resumeIdParam],
  patch: {
    tags: ['Resume'],
    summary: '重命名本人简历（只改内部名称，不动正文）',
    operationId: 'renameResume',
    requestBody: { required: true, content: jsonContent(ref('RenameResume')) },
    responses: {
      200: responseRef('ResumeRenamedSuccess'),
      ...errors,
      403: responseRef('ResumeForbidden'),
      404: responseRef('ResumeNotFound'),
    },
  },
  delete: {
    tags: ['Resume'],
    summary: '删除本人简历（重复删除返回 404）',
    operationId: 'deleteResume',
    responses: {
      200: responseRef('ResumeDeletedSuccess'),
      ...errors,
      403: responseRef('ResumeForbidden'),
      404: responseRef('ResumeNotFound'),
    },
  },
}
spec.components.schemas.ResumePdfExport = z.toJSONSchema(resumePdfExportSchema, { target: 'openapi-3.0' })
spec.paths['/resume/{id}/pdf'] = {
  post: {
    tags: ['Resume'],
    summary: '下载与预览摘要一致的简历 PDF',
    operationId: 'downloadResumePdf',
    security: [{ bearerAuth: [] }],
    description:
      'source=published 要求登录且目标已发布；draft 限本人。documentHash 是完整 document 的 canonicalResumeJson UTF-8 SHA-256，小写十六进制。内容或 display 变化返回 409；当前发布开关不代表历史发布快照。',
    parameters: [resumeIdParam],
    requestBody: { required: true, content: jsonContent(ref('ResumePdfExport')) },
    responses: {
      200: {
        description: '直接下载 PDF，不包 JSON 成功壳，Cache-Control: no-store',
        headers: {
          'Content-Disposition': { schema: { type: 'string' }, example: 'attachment; filename="resume-106.pdf"' },
        },
        content: { 'application/pdf': { schema: { type: 'string', format: 'binary' } } },
      },
      ...errors,
      404: responseRef('ResumeNotFound'),
      409: { description: '文档摘要不一致，请刷新预览后重新下载', content: jsonContent(ref('ApiError')) },
      503: { description: 'Chromium 不可用、繁忙或超时，可稍后重试', content: jsonContent(ref('ApiError')) },
    },
  },
}
spec.components.schemas.ResumePdfConfig = z.toJSONSchema(resumePdfConfigSchema, { target: 'openapi-3.0' })
spec.components.schemas.ResumePdfConfigUpdate = z.toJSONSchema(resumePdfConfigUpdateSchema, { target: 'openapi-3.0' })
for (const [path, isPreset] of [
  ['/resume/pdf-preset', true],
  ['/resume/{id}/pdf-config', false],
]) {
  const response = {
    description: '配置（未保存为 null）',
    content: jsonContent({
      type: 'object',
      properties: {
        code: { type: 'integer', enum: [200] },
        message: { type: 'string' },
        data: {
          type: 'object',
          required: ['config'],
          properties: { config: { allOf: [ref('ResumePdfConfig')], nullable: true } },
        },
      },
    }),
  }
  const shared = {
    tags: ['Resume'],
    security: [{ bearerAuth: [] }],
    ...(isPreset ? {} : { parameters: [resumeIdParam] }),
  }
  spec.paths[path] = {
    get: {
      ...shared,
      summary: isPreset ? '读取本人公共 PDF 预设' : '读取本人简历 PDF 配置',
      operationId: isPreset ? 'getResumePdfPreset' : 'getResumePdfConfig',
      responses: { 200: response, ...errors, 404: responseRef('ResumeNotFound') },
    },
    patch: {
      ...shared,
      summary: isPreset ? '保存本人公共 PDF 预设（复制使用）' : '保存本人简历 PDF 配置',
      operationId: isPreset ? 'saveResumePdfPreset' : 'saveResumePdfConfig',
      description:
        '要求 Resume.Display:edit；expectedConfig 为此前保存值，初次为 null；并发变化返回409；不修改正文revision。预设剔除模块实例ID。',
      requestBody: { required: true, content: jsonContent(ref('ResumePdfConfigUpdate')) },
      responses: {
        200: response,
        ...errors,
        403: responseRef('ResumeForbidden'),
        404: responseRef('ResumeNotFound'),
        409: { description: '配置或文档已变化，需重新读取', content: jsonContent(ref('ApiError')) },
      },
    },
  }
}
spec.paths['/resume/{id}/indexing'] = {
  patch: {
    tags: ['Resume'],
    summary: '设置本人简历的搜索引擎收录意图',
    description:
      '需要管理员角色及 Resume.Sections:edit。仅改 indexable，同事务审计，不改变正文 revision、发布、默认或分享；收录不代表公开访问权限。',
    security: [{ bearerAuth: [] }],
    parameters: [{ name: 'id', in: 'path', required: true, schema: { type: 'integer', minimum: 1 } }],
    requestBody: {
      required: true,
      content: jsonContent({
        type: 'object',
        additionalProperties: false,
        required: ['indexable'],
        properties: { indexable: { type: 'boolean' } },
      }),
    },
    responses: {
      200: {
        description: '设置成功',
        content: jsonContent({
          allOf: [
            ref('ApiSuccess'),
            {
              type: 'object',
              properties: {
                data: {
                  type: 'object',
                  required: ['id', 'indexable'],
                  properties: { id: { type: 'integer' }, indexable: { type: 'boolean' } },
                },
              },
            },
          ],
        }),
      },
      ...errors,
      403: responseRef('ResumeForbidden'),
      404: responseRef('ResumeNotFound'),
    },
  },
}
if (indexingSpec) {
  for (const name of ['ResumeDraft', 'ResumeSummary'])
    indexingSpec.components.schemas[name] = spec.components.schemas[name]
  indexingSpec.components.responses.ResumeSummaryListSuccess = spec.components.responses.ResumeSummaryListSuccess
  indexingSpec.paths['/resume/{id}/indexing'] = spec.paths['/resume/{id}/indexing']
}
process.stdout.write(JSON.stringify(indexingSpec ?? spec, null, 2) + '\n')
