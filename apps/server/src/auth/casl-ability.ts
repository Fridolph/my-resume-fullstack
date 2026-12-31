import { Ability, type RawRuleOf } from '@casl/ability'
import { resumeAccess } from '@rs/common'
import type { AuthUser } from '../common/http-context'
import { PERMISSION_KEYS } from './permission-keys'

export type CaslOperation =
  | ['create', 'Settings.Users']
  | ['edit', 'Account.Profile']
  | ['create', 'Upload.File']
  | ['manage', 'Share.Link']
  | ['view', 'Resume.Publications']
  | ['manage', 'Resume.All']

type AppAbility = Ability<CaslOperation>

/** 用 JWT Strategy 已从数据库恢复的身份建立本次请求的授权规则。 */
export function createAbilityForUser(user: AuthUser): AppAbility {
  const rules: RawRuleOf<AppAbility>[] = []

  // 体验角色独占，不能借错误混配的角色或权限打开任意写入口。
  if (user.roleKeys.includes('guest')) return new Ability<CaslOperation>(rules)
  const superAdmin = user.roleKeys.includes('super_admin')
  if (superAdmin || user.roleKeys.some(key => key === 'admin' || key === 'user')) {
    rules.push({ action: 'edit', subject: 'Account.Profile' }, { action: 'create', subject: 'Upload.File' })
  }
  // 分享管理接口直接返回访问凭证，读列表与变更授权使用同一门槛。
  const access = resumeAccess(user)
  if (access.manageAll) rules.push({ action: 'manage', subject: 'Resume.All' })
  if (access.browsePublished) rules.push({ action: 'view', subject: 'Resume.Publications' })
  if (access.edit) {
    rules.push({ action: 'manage', subject: 'Share.Link' })
  }

  // 角色和权限同时匹配才能创号。两者从请求身份读取，与请求体里的目标角色无关。
  if (superAdmin && user.permissionKeys.includes(PERMISSION_KEYS.SETTINGS_USERS_CREATE)) {
    rules.push({ action: 'create', subject: 'Settings.Users' })
  }

  return new Ability<CaslOperation>(rules)
}
