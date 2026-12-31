/** 入口与直达路由都依赖真实的 AI 使用权限。功能开放前页面仅显示提示。 */
export default defineNuxtRouteMiddleware(() => {
  const { canUseAiChat } = usePermission()
  if (!canUseAiChat.value) return navigateTo('/')
})
