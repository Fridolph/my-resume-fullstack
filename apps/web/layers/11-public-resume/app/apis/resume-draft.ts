import type {
  CreateResumeDto,
  ResumeSummaryPage,
  SaveResumeDraftDto,
  ResumeDraftResponse,
  ResumeDocument,
} from '@rs/common'

export function createResumeDraftApi() {
  const { $api } = useNuxtApp()
  return {
    /** 默认展示的简历草稿（首页用它决定直接展示哪一份）；没设默认时 404 */
    findDefault: () => $api<ResumeDraftResponse>('/resume/default', { silent: true, retry: 0 }),
    /** 本人未删除的简历列表（工作台的入口用它）；**服务端分页** */
    /**
     * 本人简历列表（**服务端分页 + 搜索 + 筛选 + 排序**）。
     *
     * 分页/查询都在服务端执行（见后端 `resume-list.schema.ts`）：
     * 前端只传参数、不切片 —— 在前端切 `total` 会让页码与真实总数脱节。
     */
    list: (
      query: {
        page?: number
        pageSize?: number
        /** 按名称模糊搜索（不区分大小写）；空白视为不传 */
        q?: string
        /** true 只看已发布 / false 只看未发布 / 不传 = 全部 */
        published?: boolean
        sort?: 'updatedAt' | 'createdAt' | 'name'
        order?: 'asc' | 'desc'
      } = {},
    ) => $api<ResumeSummaryPage>('/resume', { query, silent: true, retry: 0 }),
    create: (input: CreateResumeDto) =>
      $api<ResumeDraftResponse>('/resume', { method: 'POST', body: input, silent: true, retry: 0 }),
    read: (id: string) =>
      $api<ResumeDraftResponse>(`/resume/${encodeURIComponent(id)}/draft`, { silent: true, retry: 0 }),
    /**
     * 发布 / 取消发布。
     *
     * 未发布的简历**公开链接读不到**（`GET /resume/public/:id` 返回 404）。
     * 幂等：重复发布不刷新首次发布时间（否则「点两次」会让发布日变成今天）。
     */
    setPublished: (id: number, published: boolean) =>
      $api<{ id: number; publishedAt: string | null }>(`/resume/${id}/publish`, {
        method: 'PATCH',
        body: { published },
        silent: true,
        retry: 0,
      }),
    /** 设为默认展示（公开页 `/` 展示的就是它）；返回哪一份成了默认 */
    setIndexing: (id: number, indexable: boolean) =>
      $api<{ id: number; indexable: boolean }>(`/resume/${id}/indexing`, {
        method: 'PATCH',
        body: { indexable },
        silent: true,
        retry: 0,
      }),
    setDefault: (id: number) =>
      $api<{ id: number }>(`/resume/${id}/default`, { method: 'PATCH', silent: true, retry: 0 }),
    /** 重命名（只改名字，不碰内容与展示配置） */
    rename: (id: number, name: string) =>
      $api<{ id: number; name: string }>(`/resume/${id}`, {
        method: 'PATCH',
        body: { name },
        silent: true,
        retry: 0,
      }),
    remove: (id: string) =>
      $api<{ id: number }>(`/resume/${encodeURIComponent(id)}`, { method: 'DELETE', silent: true, retry: 0 }),
    /** 只保存展示配置（主题/版式/背景/显隐）；不推进 revision */
    saveDisplay: (id: number, display: ResumeDocument['display']) =>
      $api<{ display: ResumeDocument['display'] }>(`/resume/${id}/display`, {
        method: 'PATCH',
        body: { display },
        silent: true,
        retry: 0,
      }),
    save: (id: string, input: SaveResumeDraftDto) =>
      $api<ResumeDraftResponse>(`/resume/${encodeURIComponent(id)}/draft`, {
        method: 'PUT',
        body: input,
        silent: true,
        retry: 0,
      }),
  }
}
