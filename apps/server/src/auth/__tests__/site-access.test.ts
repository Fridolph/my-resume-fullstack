import { type ExecutionContext } from '@nestjs/common'
import { Reflector } from '@nestjs/core'
import { describe, expect, it } from 'vitest'
import { ResumeCatalogController } from '../../resume/resume-catalog.controller'
import { UserController } from '../../user/user.controller'
import { UploadController } from '../../upload/upload.controller'
import { ShareController } from '../../share/share.controller'
import { CaslGuard } from '../casl.guard'
import { ALL_PERMISSION_KEYS, ROLE_PERMISSION_PRESETS } from '../permission-keys'
import { AuthService } from '../auth.service'

const guard = new CaslGuard(new Reflector())
function check(handler: Function, roleKeys: string[], permissionKeys: readonly string[]) {
  return guard.canActivate({
    getHandler: () => handler,
    switchToHttp: () => ({ getRequest: () => ({ user: { roleKeys, permissionKeys } }) }),
  } as ExecutionContext)
}

describe('只读体验账号', () => {
  it('角色误配时只收紧已有授权，不从预设补回已撤销的权限', async () => {
    const identity = {
      id: 'viewer',
      sessionVersion: 2,
      roles: ['guest', 'admin'].map(key => ({
        role: {
          key,
          permissions: [
            { permission: { key: 'Resume.Profile:view' } },
            { permission: { key: 'AiTalk.Chat:create' } },
            { permission: { key: 'Resume.Display:edit' } },
          ],
        },
      })),
    }
    const auth = new AuthService({} as never, { user: { findFirst: async () => identity } } as never)
    const restored = await auth.restoreUser('viewer', 2)
    expect(restored.roleKeys).toEqual(['guest'])
    expect(restored.permissionKeys).toEqual(['Resume.Profile:view'])
  })

  it('本人资料、改密和上传在执行副作用前拒绝 guest，保留普通用户能力', () => {
    for (const handler of [
      UserController.prototype.updateMe,
      UserController.prototype.update,
      UserController.prototype.changePassword,
      UploadController.prototype.upload,
    ]) {
      expect(() => check(handler, ['guest'], ALL_PERMISSION_KEYS)).toThrow()
      expect(check(handler, ['user'], ROLE_PERMISSION_PRESETS.user)).toBe(true)
    }
  })

  it('只读角色无法取得分享凭证或者变更分享授权', () => {
    const share = ShareController.prototype
    for (const handler of [share.list, share.detail, share.create, share.revoke, share.revokeById, share.update]) {
      expect(() => check(handler, ['guest'], ALL_PERMISSION_KEYS)).toThrow()
      expect(check(handler, ['super_admin'], ALL_PERMISSION_KEYS)).toBe(true)
      expect(check(handler, ['admin'], ROLE_PERMISSION_PRESETS.admin)).toBe(true)
      expect(() => check(handler, ['admin'], [])).toThrow()
    }
  })
})

it('发布清单要求管理身份、后台入口和浏览授权同时满足', () => {
  const handler = ResumeCatalogController.prototype.listPublished
  for (const role of ['admin', 'super_admin']) {
    expect(check(handler, [role], ROLE_PERMISSION_PRESETS.admin)).toBe(true)
    for (const key of ['Admin.Console:view', 'Resume.Profile:view']) {
      expect(() =>
        check(
          handler,
          [role],
          ALL_PERMISSION_KEYS.filter(permission => permission !== key),
        ),
      ).toThrow()
    }
  }
  for (const role of ['guest', 'user']) expect(() => check(handler, [role], ALL_PERMISSION_KEYS)).toThrow()
})

it('全站管理只对具备控制台与编辑权限的超管开放', () => {
  const handler = ResumeCatalogController.prototype.listManaged
  expect(check(handler, ['super_admin'], ALL_PERMISSION_KEYS)).toBe(true)
  for (const role of ['admin', 'guest', 'user']) expect(() => check(handler, [role], ALL_PERMISSION_KEYS)).toThrow()
  for (const required of ['Admin.Console:view', 'Resume.Sections:edit']) {
    expect(() =>
      check(
        handler,
        ['super_admin'],
        ALL_PERMISSION_KEYS.filter(key => key !== required),
      ),
    ).toThrow()
  }
})
