import assert from 'node:assert/strict'
import { existsSync, readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { isDeepStrictEqual } from 'node:util'
import ts from 'typescript'
import { RESUME_DAY_ISO_PATTERN, resumeDateSchema, UPLOAD_MAX_FILES, UPLOAD_PURPOSE_VALUES } from '@rs/common'
import { resumeListSchema } from '../src/resume/dto/resume-list.schema'
import { shareCreateSchema } from '../src/share/dto/share-create.schema'
import { shareUpdateSchema } from '../src/share/dto/share-update.schema'
import { updateUserSchema } from '../src/user/dto/user.schema'

const sourceDir = fileURLToPath(new URL('../src', import.meta.url))
const apiDocs = new URL('../../../yuque/04_API接口文档/', import.meta.url)
const httpMethods = new Set(['Get', 'Post', 'Put', 'Patch', 'Delete', 'Head', 'Options'])

function decorators(node) {
  return (ts.getDecorators(node) ?? []).map(decorator => decorator.expression).filter(ts.isCallExpression)
}

function pathArg(decorator) {
  const [first] = decorator.arguments
  if (!first) return ''
  assert(ts.isStringLiteral(first), `Use a static path in @${decorator.expression.getText()}`)
  return first.text
}

function controllerOperations() {
  const operations = new Map()
  for (const filename of ts.sys.readDirectory(
    sourceDir,
    ['.ts'],
    ['generated'],
    ['**/*.controller.ts', '*.controller.ts'],
  )) {
    const source = ts.createSourceFile(filename, readFileSync(filename, 'utf8'), ts.ScriptTarget.Latest, true)
    for (const controller of source.statements.filter(ts.isClassDeclaration)) {
      const classDecorators = decorators(controller)
      const route = classDecorators.find(decorator => decorator.expression.getText() === 'Controller')
      if (!route) continue
      for (const member of controller.members.filter(ts.isMethodDeclaration)) {
        const methodDecorators = decorators(member)
        const method = methodDecorators.find(decorator => httpMethods.has(decorator.expression.getText()))
        if (!method) continue
        const verb = method.expression.getText().toUpperCase()
        const path = ['', pathArg(route), pathArg(method)]
          .filter(Boolean)
          .join('/')
          .replace(/:([\w]+)/g, '{$1}')
        const key = `${verb} /${path}`
        const statusArg = methodDecorators.find(decorator => decorator.expression.getText() === 'HttpCode')
          ?.arguments[0]
        const explicitStatus = statusArg?.getText()
        const successStatus =
          explicitStatus === 'HttpStatus.OK' ? '200' : (explicitStatus ?? (verb === 'POST' ? '201' : '200'))
        assert(!operations.has(key), `Duplicate Controller route: ${key}`)
        assert.match(successStatus, /^2\d{2}$/, `Unsupported @HttpCode on ${key}`)
        operations.set(key, {
          publicRoute: [...classDecorators, ...methodDecorators].some(
            decorator => decorator.expression.getText() === 'Public',
          ),
          successStatus,
        })
      }
    }
  }
  return operations
}

function inspectTree(value, visitor) {
  if (!value || typeof value !== 'object') return
  visitor(value)
  for (const child of Object.values(value)) inspectTree(child, visitor)
}

export function checkOpenApi(spec, saved) {
  assert(
    isDeepStrictEqual(spec, saved),
    'Managed OpenAPI schemas or query fields have drifted. Run docs:resume and review the diff.',
  )
  const controllerRoutes = controllerOperations()
  assert(controllerRoutes.size > 0, 'No Controller routes found')
  assert.match(readFileSync(`${sourceDir}/main.ts`, 'utf8'), /\.setGlobalPrefix\('api'\)/)
  assert(spec.servers.every(server => new URL(server.url).pathname === '/api'))
  const operationIds = new Set()
  const specRoutes = []
  for (const [path, methods] of Object.entries(spec.paths)) {
    for (const [verb, operation] of Object.entries(methods)) {
      if (!httpMethods.has(verb[0].toUpperCase() + verb.slice(1))) continue
      const key = `${verb.toUpperCase()} ${path}`
      specRoutes.push(key)
      assert(
        operation.operationId && !operationIds.has(operation.operationId),
        `Missing or duplicate operationId: ${key}`,
      )
      operationIds.add(operation.operationId)
      const pathParameters = [...(methods.parameters ?? []), ...(operation.parameters ?? [])].filter(
        param => param.in === 'path',
      )
      assert.deepEqual(
        pathParameters.map(param => param.name).sort(),
        [...path.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort(),
        key,
      )
      assert(
        pathParameters.every(param => param.required === true),
        key,
      )
      const route = controllerRoutes.get(key)
      assert(route, `OpenAPI route absent from Controllers: ${key}`)
      assert.deepEqual(operation.security ?? spec.security, route.publicRoute ? [] : [{ bearerAuth: [] }], key)
      assert.deepEqual(
        Object.keys(operation.responses).filter(status => /^2\d{2}$/.test(status)),
        [route.successStatus],
        key,
      )
      if (!route.publicRoute) assert(operation.responses['401'], `Missing HTTP 401: ${key}`)
    }
  }
  assert.deepEqual(specRoutes.sort(), [...controllerRoutes.keys()].sort())
  const index = readFileSync(new URL('00_接口目录与交付约定.md', apiDocs), 'utf8')
  const indexedRoutes = [...index.matchAll(/^\| ([A-Z]+) `\/api([^`]+)` \|/gm)].map(
    ([, verb, path]) => `${verb} ${path.replace(/:(\w+)/g, '{$1}')}`,
  )
  assert.deepEqual(indexedRoutes.sort(), specRoutes)
  for (const file of readdirSync(apiDocs).filter(file => file.endsWith('.md'))) {
    const doc = readFileSync(new URL(file, apiDocs), 'utf8')
    for (const [, target] of doc.matchAll(/\]\((\.{1,2}\/[^) #]+|[^:/) #]+\.md)(?:#[^)]+)?\)/g)) {
      assert(existsSync(new URL(target, apiDocs)), `${file}: invalid link ${target}`)
    }
  }

  for (const operation of [spec.paths['/resume/{id}/pdf'].post, spec.paths['/share/{token}/pdf'].post]) {
    assert.deepEqual(operation.responses['200'].content, {
      'application/pdf': { schema: { type: 'string', format: 'binary' } },
    })
    assert(operation.responses['503'])
  }
  const upload = spec.paths['/upload/files'].post.requestBody.content['multipart/form-data'].schema
  assert.deepEqual(upload.required, ['files'])
  assert.equal(upload.properties.files.items.format, 'binary')
  assert.equal(upload.properties.files.maxItems, UPLOAD_MAX_FILES)
  assert.deepEqual(upload.properties.purpose.enum, UPLOAD_PURPOSE_VALUES)

  inspectTree(spec, value => {
    if (value.$ref) {
      assert.match(value.$ref, /^#\//)
      const resolved = value.$ref
        .slice(2)
        .split('/')
        .reduce((node, key) => node?.[key.replace(/~1/g, '/').replace(/~0/g, '~')], spec)
      assert(resolved, `Unresolved $ref: ${value.$ref}`)
    }
    assert(!Array.isArray(value.type) && value.type !== 'null', 'Use OpenAPI 3.0 nullable types')
  })
  for (const name of ['ResumeDocument', 'ResumeDraftInput']) {
    let dateFieldCount = 0
    inspectTree(spec.components.schemas[name], schema => {
      if (schema.properties?.mode?.enum?.includes('structured')) {
        assert.equal(schema.properties.start.pattern, RESUME_DAY_ISO_PATTERN.source)
        assert.equal(schema.properties.end.pattern, RESUME_DAY_ISO_PATTERN.source)
        dateFieldCount++
      }
    })
    assert(dateFieldCount > 0, `${name}: no structured date found`)
  }

  const me = spec.paths['/user/me'].patch.requestBody.content['application/json'].example
  const create = spec.paths['/resume/{id}/shares'].post.requestBody.content['application/json'].examples
  const update = spec.paths['/shares/{id}'].patch.requestBody.content['application/json'].example
  assert(updateUserSchema.safeParse(me).success)
  assert(!updateUserSchema.safeParse({ avatar: '/static/upload/avatar.jpg' }).success)
  assert(shareCreateSchema.safeParse(create.standard.value).success)
  assert(shareCreateSchema.safeParse(create.custom.value).success)
  assert(!shareCreateSchema.safeParse({ expiresIn: 'custom' }).success)
  assert(shareUpdateSchema.safeParse(update).success)
  assert(!shareUpdateSchema.safeParse({ expiresIn: '7d' }).success)
  assert.equal(resumeListSchema.parse({ page: '2', pageSize: '20', published: 'false' }).published, false)
  assert(!resumeListSchema.safeParse({ pageSize: '101' }).success)
  const currentDate = { mode: 'structured', start: '2026-08-01T00:00:00.000Z', end: null, isCurrent: true }
  assert(resumeDateSchema.safeParse(currentDate).success)
  assert(!resumeDateSchema.safeParse({ ...currentDate, start: '2026-08' }).success)
  console.log(
    `OpenAPI、Controller、语雀目录一致：${specRoutes.length} 条操作。引用、鉴权、成功状态、媒体类型及样例通过。`,
  )
}
