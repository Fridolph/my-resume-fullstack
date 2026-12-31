/** 只根据已恢复的身份计算入口资格。行级归属和账号有效性仍在服务端查询中校验。 */
export function resumeAccess(identity?: { roleKeys: readonly string[]; permissionKeys: readonly string[] } | null) {
  const roles = identity?.roleKeys ?? []
  const permissions = identity?.permissionKeys ?? []
  const guest = roles.includes('guest')
  const superAdmin = !guest && roles.includes('super_admin')
  const manager = superAdmin || (!guest && roles.includes('admin'))
  const edit = manager && permissions.includes('Resume.Sections:edit')
  const consoleView = permissions.includes('Admin.Console:view')
  return {
    edit,
    manageAll: superAdmin && consoleView && edit,
    browsePublished: manager && consoleView && permissions.includes('Resume.Profile:view'),
    audit: superAdmin && permissions.includes('Audit.Log:view'),
  }
}
