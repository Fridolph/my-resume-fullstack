import type { resumeAccess } from '@rs/common'
import type { AdminBrandConfig, AdminNavigationItem } from '../types/admin'

export const adminBrand: AdminBrandConfig = {
  name: 'Admin Studio',
  mark: 'A',
  href: '/',
}

/**
 * 桌面和移动侧栏共用这一份导航。切换账号时重新计算，不修改上个会话的菜单。
 * 页面仍需声明 permission 中间件，保护收藏夹和直接访问。
 */
export function buildAdminNavigation(
  access: ReturnType<typeof resumeAccess>,
  canEditPreset: boolean,
  canUpdateAccount: boolean,
): AdminNavigationItem[] {
  return [
    {
      label: '工作台',
      icon: 'i-lucide-layout-dashboard',
      to: '/',
    },
    {
      // 业务域入口：my-resume 的简历编辑域（layers/11-resume）
      label: '我的简历',
      icon: 'i-lucide-file-text',
      to: '/resume',
    },
    ...(access.manageAll ? [{ label: '全站简历管理', icon: 'i-lucide-folders', to: '/manage-resumes' }] : []),
    ...(access.browsePublished ? [{ label: '发布管理', icon: 'i-lucide-globe', to: '/shares' }] : []),
    ...(access.audit ? [{ label: '审计', icon: 'i-lucide-scroll-text', to: '/audit' }] : []),
    {
      // 设置里的子项：个人资料改的是账号本身，打印预设改的是简历配置 ——
      // 混在一起会让"改个昵称"也要求配置权限，权限面就错了。
      label: '系统设置',
      icon: 'i-lucide-settings-2',
      children: [
        { label: '个人资料', to: '/settings/user' },
        ...(canEditPreset ? [{ label: 'PDF 与打印预设', to: '/settings/print-config' }] : []),
      ],
    },
    {
      label: 'Comps',
      icon: 'i-lucide-component',
      children: [
        { label: 'Overlay / Modal (shared)', to: '/comps/overlay' },
        { label: 'Full screen gallery (shared)', to: '/comps/full-screen-modal' },
        { label: 'Icon', to: '/comps/icon' },
        { label: 'Breakpoints', to: '/comps/breakpoints' },
        { label: 'Loaders', to: '/comps/loaders' },
        ...(canUpdateAccount ? [{ label: 'Upload', to: '/comps/upload' }] : []),
        { label: 'Sort list', to: '/comps/sort-list' },
        { label: 'Sortable bar', to: '/comps/sortable-bar' },
        { label: 'Permission wrapper', to: '/comps/permission-wrapper' },
      ],
    },
    {
      // 保留可运行的功能示例；没有业务实现的模板占位页不列入导航。
      label: 'Demos',
      icon: 'i-lucide-flask-conical',
      children: [
        { label: 'PDF review', to: '/demos/pdf-review' },
        { label: 'Plugins', to: '/demos/plugins' },
        { label: 'Utils', to: '/demos/utils' },
        { label: 'Request / errors', to: '/demos/request' },
        { label: 'Resume config layout', to: '/demos/resume-config-layout' },
        { label: 'Resume layout editor', to: '/demos/layout-editor' },
        { label: 'Resume options tabs', to: '/demos/options-tabs' },
        { label: 'Resume compare modal', to: '/demos/compare-modal' },
        { label: 'Hobby gallery', to: '/demos/hobby-modal' },
      ],
    },
  ]
}

export const adminExternalNavigation: AdminNavigationItem[] = [
  { label: 'Help center', icon: 'i-lucide-circle-help', to: '/help' },
  { label: 'Release notes', icon: 'i-lucide-megaphone', to: '/release-notes' },
]
