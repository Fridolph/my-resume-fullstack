import { resumeAccess } from '@rs/common'
import { PERMISSIONS, rolePermissions } from '~/config/permissions'
import { useAuthState } from './useAuthState'

/**
 * 权限判断 —— **所有权限控制的唯一入口**。
 *
 * 三档语义（见 `config/permissions.ts`）：无 `view` → 不展示；有 `view` 无 `edit` → 展示但不可操作；
 * `view` + `edit` → 完整操作。所以每个能力**成对**导出 `canViewXxx` / `canEditXxx`。
 *
 * 登录身份的写权限只取真实会话。匿名访客的本机外观偏好不会授予登录账号写入权限。
 */
export function usePermission() {
  const { session, role } = useAuthState()

  const permissionKeys = computed<readonly string[]>(() => {
    const current = session.value
    if (!current) return rolePermissions('guest')
    const keys = current.permissionKeys ?? current.permissionList.flatMap(item => item.permissionPermitKeys ?? [])
    if (role.value === 'guest') {
      return keys.filter(key => key === PERMISSIONS.resumeView || key === PERMISSIONS.adminConsole)
    }
    // 后端用 Display:edit 管理整组外观。布局、主题的只读和本地开关属于 Web 的展示层。
    if (!keys.includes(PERMISSIONS.displayEdit)) return keys
    return [
      ...new Set([
        ...keys,
        PERMISSIONS.displayView,
        PERMISSIONS.themeView,
        PERMISSIONS.themeEdit,
        PERMISSIONS.themeCustomView,
        PERMISSIONS.sectionsView,
      ]),
    ]
  })

  /**
   * 明确禁止的接口路径（后端 `permissionForbidPaths`）。
   *
   * 两种用法：**隐藏入口**（连入口都不给）、**能进但操作被拒**（入口照常，调用被禁接口时提示无权限）。
   * 本轮只提供查询能力，拦截逻辑随后续需求再加。
   */
  const forbiddenPaths = computed(
    () => session.value?.permissionList?.flatMap(item => item.permissionForbidPaths ?? []) ?? [],
  )

  /** 传数组 = **全部**满足（AND）；与 `apps/admin/app/composables/usePermission.ts` 语义一致 */
  function hasPermission(keys: string | string[]) {
    if (Array.isArray(keys)) {
      return keys.every(key => permissionKeys.value.includes(key))
    }

    return permissionKeys.value.includes(keys)
  }

  /** **任一**满足（OR）—— 别改上面的 AND 语义（会静默改变 admin 端行为） */
  function hasAnyPermission(keys: string[]) {
    return keys.some(key => permissionKeys.value.includes(key))
  }

  /** 某个接口路径是否被明确禁止（含子路径） */
  function isPathForbidden(path: string) {
    return forbiddenPaths.value.some(item => path === item || path.startsWith(`${item}/`))
  }

  // ── 语义化便捷判断 ───────────────────────────────────────────────
  // 页面 / 组件用这些，不把权限键字符串散落到各处（键名是"与后端的契约"，只在 config 里维护）。
  const canViewDisplay = computed(() => hasPermission(PERMISSIONS.displayView))
  const canEditDisplay = computed(() => hasPermission(PERMISSIONS.displayEdit))
  const canViewTheme = computed(() => hasPermission(PERMISSIONS.themeView))
  const canEditTheme = computed(() => hasPermission(PERMISSIONS.themeEdit))
  const canViewCustomTheme = computed(() => hasPermission(PERMISSIONS.themeCustomView))
  /** 第三档：能点但可能被拒（`edit` 隐含 `interact`） */
  const canInteractCustomTheme = computed(() =>
    hasAnyPermission([PERMISSIONS.themeCustomInteract, PERMISSIONS.themeCustomEdit]),
  )
  const canEditCustomTheme = computed(() => hasPermission(PERMISSIONS.themeCustomEdit))
  const canViewSections = computed(() => hasPermission(PERMISSIONS.sectionsView))
  /** 第三档：能点但可能被拒（`edit` 隐含 `interact`） */
  const canInteractSections = computed(() => hasAnyPermission([PERMISSIONS.sectionsInteract, PERMISSIONS.sectionsEdit]))
  const canEditSections = computed(() => {
    const current = session.value
    return Boolean(
      current &&
      resumeAccess({
        roleKeys: current.roleKeys ?? current.permissionList.map(item => item.roleCode),
        permissionKeys: permissionKeys.value,
      }).edit,
    )
  })
  const canResetConfig = computed(() => hasPermission(PERMISSIONS.configDelete))
  const canViewAiChat = computed(() => hasAnyPermission([PERMISSIONS.aiChatView, PERMISSIONS.aiChatCreate]))
  const canUseAiChat = computed(() => hasPermission(PERMISSIONS.aiChatCreate))
  const canAccessAdmin = computed(() => hasPermission(PERMISSIONS.adminConsole))

  return {
    permissionKeys,
    forbiddenPaths,
    hasPermission,
    hasAnyPermission,
    isPathForbidden,
    canViewDisplay,
    canEditDisplay,
    canViewTheme,
    canEditTheme,
    canViewCustomTheme,
    canInteractCustomTheme,
    canEditCustomTheme,
    canViewSections,
    canInteractSections,
    canEditSections,
    canResetConfig,
    canViewAiChat,
    canUseAiChat,
    canAccessAdmin,
  }
}
