import type { NavigationMenuItem } from '@nuxt/ui'

export type SettingsNavigationItem = NavigationMenuItem & {
  children?: SettingsNavigationItem[]
}

/**
 * 系统设置二级导航（桌面侧栏 / 移动端快捷入口）。
 * `type: 'label'` 为分组标题；普通项用 `to` 指向子页面。
 */
export const settingsNavigation: SettingsNavigationItem[] = [
  { type: 'label', label: '账号' },
  { label: '个人资料', icon: 'i-lucide-user-round', to: '/settings/user' },

  { type: 'label', label: '简历' },
  { label: 'PDF 与打印预设', icon: 'i-lucide-printer', to: '/settings/print-config' },
]
