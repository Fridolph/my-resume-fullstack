/**
 * 从管理清单进入预览、编辑或 PDF 时保留返回入口。
 * 只接受固定来源，不允许查询串指定外部返回地址或授予权限。
 */
export function useResumeOrigin() {
  const route = useRoute()
  const { access } = useAuthState()
  const origin = computed(() => {
    if (route.query.from === 'managed' && access.value.manageAll) return 'managed'
    if (route.query.from === 'published' && access.value.browsePublished) return 'published'
    return 'mine'
  })
  const listPath = computed(() => ({ managed: '/manage-resumes', published: '/shares', mine: '/resume' })[origin.value])
  const suffix = computed(() => (origin.value === 'mine' ? '' : '?from=' + origin.value))
  return { listPath, suffix }
}
