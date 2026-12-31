import { createHash } from 'node:crypto'
import { canonicalResumeJson, resumeDocumentSchema, type ResumeOverview } from '@rs/common'

/**
 * 求职状态来自作者主动填写的字段。只比较工作经历，改主题、发布等不会提示履历更新。
 * 调用方仅保存摘要，不在本机持久化公司、岗位或履历详情。
 */
export function careerSummary(document: unknown): ResumeOverview['career'] {
  const parsed = resumeDocumentSchema.safeParse(document)
  if (!parsed.success) return null
  const sections = parsed.data.content.sections
  const profile = sections.find(section => section.type === 'profile')?.data
  const experiences = sections.flatMap(section => (section.type === 'experience' ? section.data.items : []))
  return {
    headline: profile?.headline.trim() || null,
    availability: profile?.availability?.trim() || null,
    experienceCount: experiences.length,
    experienceKey: createHash('sha256').update(canonicalResumeJson(experiences)).digest('hex'),
  }
}
