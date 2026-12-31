import type {
  ManagedResumePage,
  PublishedResumePage,
  ResumeOverview,
  ResumePdfConfig,
  ResumeDocument,
  CreateResumeDto,
  ResumeDraftResponse,
  ResumeSummaryPage,
  SaveResumeDraftDto,
} from '@rs/common'

/**
 * 简历主体的读写接口（admin 侧）。
 *
 * 本人清单、超管清单与发布清单分别只读取必要的摘要，详情和编辑复用按 ID 授权的草稿接口。
 *
 * `silent: true` + `retry: 0`：失败要落到**页面自己的错误区**（400 的字段问题需要用户逐条改；
 * 保存冲突 409 需要就地提示"另一个窗口改过"），重复提交也没有意义。401 由调用方按需跳登录。
 */
export function createResumeApi() {
  const { $api } = useNuxtApp()

  return {
    overview: () => $api<ResumeOverview>('/resume/overview', { silent: true, retry: 0 }),
    published: (query: { page: number; pageSize: number; q?: string }) =>
      $api<PublishedResumePage>('/resume/published', { query, silent: true, retry: 0 }),
    managed: (query: { page: number; pageSize: number; q?: string; published?: boolean }) =>
      $api<ManagedResumePage>('/resume/managed', { query, silent: true, retry: 0 }),
    getDefault: () => $api<ResumeDraftResponse>('/resume/default', { silent: true, retry: 0 }),
    saveDisplay: (id: number, display: ResumeDocument['display']) =>
      $api<{ display: ResumeDocument['display'] }>(`/resume/${id}/display`, {
        method: 'PATCH',
        body: { display },
        silent: true,
        retry: 0,
      }),
    /** 导出获准访问的草稿，服务端再次校验归属与文档摘要。 */
    exportPdf: (id: number, documentHash: string, pdfConfig?: ResumePdfConfig) =>
      $api<Blob, 'blob'>(`/resume/${id}/pdf`, {
        method: 'POST',
        body: { source: 'draft', documentHash, pdfConfig },
        responseType: 'blob',
        silent: true,
        retry: 0,
      }),
    /**
     * 本人简历列表（**服务端分页 + 搜索 + 筛选 + 排序**）。
     * 参数与 web 端同一套（后端 `resume-list.schema.ts` 是唯一契约源）。
     */
    list: (
      query: {
        page?: number
        pageSize?: number
        q?: string
        published?: boolean
        sort?: 'updatedAt' | 'createdAt' | 'name'
        order?: 'asc' | 'desc'
      } = {},
    ) => $api<ResumeSummaryPage>('/resume', { query, silent: true, retry: 0 }),

    create: (input: CreateResumeDto) =>
      $api<ResumeDraftResponse>('/resume', { method: 'POST', body: input, silent: true, retry: 0 }),

    /** 发布和设默认分开调用，避免默认操作意外公开草稿。 */
    setPublished: (id: number, published: boolean) =>
      $api<{ id: number; publishedAt: string | null }>(`/resume/${id}/publish`, {
        method: 'PATCH',
        body: { published },
        silent: true,
        retry: 0,
      }),
    setIndexing: (id: number, indexable: boolean) =>
      $api<{ id: number; indexable: boolean }>(`/resume/${id}/indexing`, {
        method: 'PATCH',
        body: { indexable },
        silent: true,
        retry: 0,
      }),
    setDefault: (id: number) =>
      $api<{ id: number }>(`/resume/${id}/default`, { method: 'PATCH', silent: true, retry: 0 }),
    getDraft: (id: number) => $api<ResumeDraftResponse>(`/resume/${id}/draft`, { silent: true, retry: 0 }),

    /**
     * 保存整份文档。
     *
     * `expectedRevision` 必须带 —— 后端按它做条件更新，跨窗口并发时返回 409 而不是互相覆盖；
     * 这不是可选项，调用方不能"省掉版本号直接写"。
     */
    saveDraft: (id: number, input: SaveResumeDraftDto) =>
      $api<ResumeDraftResponse>(`/resume/${id}/draft`, { method: 'PUT', body: input, silent: true, retry: 0 }),

    rename: (id: number, name: string) =>
      $api<{ id: number; name: string }>(`/resume/${id}`, { method: 'PATCH', body: { name }, silent: true, retry: 0 }),

    remove: (id: number) => $api<{ id: number }>(`/resume/${id}`, { method: 'DELETE', silent: true, retry: 0 }),
  }
}
