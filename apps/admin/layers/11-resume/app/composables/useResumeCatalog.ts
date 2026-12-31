import { useQuery } from '@pinia/colada'
import { useDebounceFn } from '@vueuse/core'
import type { ManagedResumePage, PublishedResumePage } from '@rs/common'
import { queryKeys } from '~/lib/query-keys'
import { createResumeApi } from '../apis/resume'
import type { ResumeListPublished } from './useResumeList'

/**
 * 两个清单共用翻页和搜索。公开清单没有发布状态筛选，也不返回账号信息。
 * 数据范围与账号都进入缓存键，写操作沿用本人列表的失效前缀。
 */
export function useResumeCatalog(mode: 'managed' | 'published') {
  const api = createResumeApi()
  const { session, access } = useAuthState()
  const page = ref(1)
  const pageSize = ref(10)
  const q = ref('')
  const keyword = ref('')
  const published = ref<ResumeListPublished>('all')

  function search() {
    if (keyword.value === q.value.trim()) return
    keyword.value = q.value.trim()
    page.value = 1
  }
  const delayedSearch = useDebounceFn(search, 500)
  watch(q, () => void delayedSearch())
  watch([published, pageSize], () => {
    page.value = 1
  })

  function clear() {
    q.value = ''
    published.value = 'all'
    search()
  }

  const { data, status, error, refetch } = useQuery({
    enabled: () => (mode === 'managed' ? access.value.manageAll : access.value.browsePublished),
    key: () => [
      ...queryKeys.resume.list(),
      mode,
      session.value?.userId ?? '',
      keyword.value,
      published.value,
      page.value,
      pageSize.value,
    ],
    query: async (): Promise<ManagedResumePage | PublishedResumePage> => {
      const query = { page: page.value, pageSize: pageSize.value, q: keyword.value || undefined }
      if (mode === 'published') return api.published(query)
      return api.managed({
        ...query,
        published: published.value === 'all' ? undefined : published.value === 'published',
      })
    },
  })

  watch(data, result => {
    if (result && result.page === page.value) {
      page.value = Math.min(page.value, Math.max(1, Math.ceil(result.total / result.pageSize)))
    }
  })

  return { data, status, error, refetch, page, pageSize, q, published, search, clear }
}
