import { Ability, type RawRuleOf } from '@casl/ability'
import type { AuthUser } from '../common/http-context'
import { PERMISSION_KEYS } from './permission-keys'

export type CaslOperation = ['create', 'Settings.Users']

type AppAbility = Ability<CaslOperation>

/** 用 JWT Strategy 已从数据库恢复的身份建立本次请求的授权规则。 */
export function createAbilityForUser(user: AuthUser): AppAbility {
  const rules: RawRuleOf<AppAbility>[] = []

  // 角色和权限同时匹配才能创号。两者从请求身份读取，与请求体里的目标角色无关。
  if (user.roleKeys.includes('super_admin') && user.permissionKeys.includes(PERMISSION_KEYS.SETTINGS_USERS_CREATE)) {
    rules.push({ action: 'create', subject: 'Settings.Users' })
  }

  return new Ability<CaslOperation>(rules)
}
