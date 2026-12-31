import { readFileSync } from 'node:fs'
import { z } from 'zod'
import {
  createResumeSchema,
  displaySchema,
  renameResumeSchema,
  RESUME_DAY_ISO_PATTERN,
  resumeDateSchema,
  resumeDocumentSchema,
  resumeDraftInputSchema,
  resumePdfConfigSchema,
  resumePdfConfigUpdateSchema,
  resumePdfExportSchema,
  resumeSummarySchema,
  publishedResumeSchema,
  managedResumeSchema,
  resumeOverviewSchema,
  saveResumeDraftSchema,
} from '@rs/common'
import { auditQuerySchema } from '../src/audit/dto/audit-query.schema'
import { loginSchema } from '../src/auth/dto/login.schema'
import { resumeIndexingSchema } from '../src/resume/dto/resume-indexing.schema'
import {
  managedResumeListSchema,
  publishedResumeListSchema,
  resumeListSchema,
} from '../src/resume/dto/resume-list.schema'
import { resumePublishSchema } from '../src/resume/dto/resume-publish.schema'
import { shareCreateSchema } from '../src/share/dto/share-create.schema'
import { shareListQuerySchema } from '../src/share/dto/share-list.schema'
import { shareTokenSchema } from '../src/share/dto/share-token.schema'
import { shareUpdateSchema } from '../src/share/dto/share-update.schema'
import {
  changePasswordSchema,
  changeUserRolesSchema,
  createUserSchema,
  listUserSchema,
  updateUserSchema,
} from '../src/user/dto/user.schema'
import { checkOpenApi } from './openapi-check.mjs'

const source = readFileSync(new URL('../../../docs/server/openapi.json', import.meta.url), 'utf8')
const spec = JSON.parse(source)
const { schemas } = spec.components
const ref = name => ({ $ref: `#/components/schemas/${name}` })
const structuredDay = resumeDateSchema.options.find(option => option.shape.mode.value === 'structured').shape.start

function describeSchema(schema, io = 'input') {
  return z.toJSONSchema(schema, {
    target: 'openapi-3.0',
    io,
    override({ zodSchema, jsonSchema }) {
      if (zodSchema === structuredDay) {
        jsonSchema.pattern = RESUME_DAY_ISO_PATTERN.source
        jsonSchema.description = '有效日历日，ISO 8601 UTC 零点。运行时同时校验日期顺序与 isCurrent。'
      }
    },
  })
}

schemas.LoginRequest = describeSchema(loginSchema)
schemas.LoginRequest.properties.password.format = 'password'
schemas.CreateUserRequest = {
  ...describeSchema(createUserSchema),
  anyOf: [{ required: ['username'] }, { required: ['email'] }],
}
schemas.CreateUserRequest.properties.password.format = 'password'
schemas.UpdateUserRequest = { ...describeSchema(updateUserSchema), minProperties: 1 }
for (const name of ['CreateUserRequest', 'UpdateUserRequest']) {
  Object.assign(schemas[name].properties.email, { format: 'email' })
  Object.assign(schemas[name].properties.avatar, { format: 'uri', pattern: '^[Hh][Tt][Tt][Pp][Ss]?://' })
}
schemas.ChangePasswordRequest = describeSchema(changePasswordSchema)
for (const field of Object.values(schemas.ChangePasswordRequest.properties)) field.format = 'password'
schemas.ChangeUserRolesRequest = describeSchema(changeUserRolesSchema)
schemas.ResumeDocument = {
  ...describeSchema(resumeDocumentSchema),
  description: '完整 V1 简历，UTF-8 JSON 不超过 100 KiB。运行时校验实例 ID、模块顺序、各类引用及跨字段约束。',
}
schemas.ResumeDraftInput = {
  ...describeSchema(resumeDraftInputSchema),
  description: '至少提供一个模块且恰有一个 profile。display 与 schemaVersion 可省略，服务端补齐空模块与默认字段。',
}
schemas.CreateResume = describeSchema(createResumeSchema)
schemas.CreateResume.properties.document = ref('ResumeDraftInput')
schemas.SaveResumeDraft = describeSchema(saveResumeDraftSchema)
schemas.SaveResumeDraft.properties.document = ref('ResumeDocument')
schemas.ResumeOverview = describeSchema(resumeOverviewSchema, 'output')
schemas.ManagedResume = describeSchema(managedResumeSchema, 'output')
schemas.ManagedResume.properties.updatedAt.format = 'date-time'
schemas.ManagedResume.properties.publishedAt.format = 'date-time'
schemas.PublishedResume = describeSchema(publishedResumeSchema, 'output')
schemas.PublishedResume.properties.updatedAt.format = 'date-time'
schemas.ResumeSummary = describeSchema(resumeSummarySchema, 'output')
schemas.ResumeSummary.properties.updatedAt.format = 'date-time'
schemas.ResumeSummary.properties.publishedAt.format = 'date-time'
schemas.RenameResume = describeSchema(renameResumeSchema)
schemas.ResumeDisplay = describeSchema(displaySchema)
schemas.ResumePdfExport = describeSchema(resumePdfExportSchema)
schemas.ResumePdfConfig = describeSchema(resumePdfConfigSchema)
schemas.ResumePdfConfigUpdate = describeSchema(resumePdfConfigUpdateSchema)
schemas.ResumePdfExport.properties.pdfConfig = ref('ResumePdfConfig')
schemas.ResumePdfConfigUpdate.properties.config = ref('ResumePdfConfig')
schemas.ResumePublish = describeSchema(resumePublishSchema)
schemas.ResumeIndexing = describeSchema(resumeIndexingSchema)
schemas.ShareCreate = {
  ...describeSchema(shareCreateSchema),
  oneOf: [
    { properties: { expiresIn: { enum: ['custom'] } }, required: ['customDays'] },
    { properties: { expiresIn: { not: { enum: ['custom'] } } } },
  ],
}
schemas.ShareCreate.properties.allowPdf.default = true
schemas.ShareUpdate = { ...describeSchema(shareUpdateSchema), minProperties: 1 }
schemas.ShareToken = describeSchema(shareTokenSchema)
schemas.AuditLogRow.properties.action = describeSchema(auditQuerySchema.shape.action)

function syncQuery(path, querySchema, overrides = {}) {
  const operation = spec.paths[path].get
  const previous = new Map(operation.parameters?.map(parameter => [parameter.name, parameter]))
  operation.parameters = Object.entries(querySchema.shape).map(([name, field]) => {
    const { description } = previous.get(name) ?? {}
    return {
      name,
      in: 'query',
      ...(description ? { description } : {}),
      ...(field.isOptional() ? {} : { required: true }),
      schema: { ...(overrides[name] ?? describeSchema(field)) },
    }
  })
}

syncQuery('/user', listUserSchema)
syncQuery('/resume', resumeListSchema, {
  page: { ...describeSchema(resumeListSchema.shape.page), default: 1 },
  pageSize: { ...describeSchema(resumeListSchema.shape.pageSize), default: 20 },
  sort: { ...describeSchema(resumeListSchema.shape.sort), default: 'updatedAt' },
  order: { ...describeSchema(resumeListSchema.shape.order), default: 'desc' },
})
syncQuery('/resume/managed', managedResumeListSchema, {
  page: { ...describeSchema(resumeListSchema.shape.page), default: 1 },
  pageSize: { ...describeSchema(resumeListSchema.shape.pageSize), default: 20 },
})
syncQuery('/resume/published', publishedResumeListSchema, {
  page: { ...describeSchema(resumeListSchema.shape.page), default: 1 },
  pageSize: { ...describeSchema(resumeListSchema.shape.pageSize), default: 20 },
})
syncQuery('/shares', shareListQuerySchema)
const auditTime = { type: 'string', format: 'date-time' }
syncQuery('/audit-logs', auditQuerySchema, {
  page: { ...describeSchema(auditQuerySchema.shape.page), default: 1 },
  pageSize: { ...describeSchema(auditQuerySchema.shape.pageSize), default: 20 },
  from: auditTime,
  to: auditTime,
})

if (process.argv.includes('--check')) checkOpenApi(spec, JSON.parse(source))
else process.stdout.write(JSON.stringify(spec, null, 2) + '\n')
