import { buildResumeDocument } from '@rs/common'
import { expect, it } from 'vitest'
import { careerSummary } from '../resume-overview'

it('求职状态来自作者，工作经历的变化独立于样式设置和最近保存时间', () => {
  const doc = buildResumeDocument({
    content: { sections: [{ type: 'profile', data: { name: '测试', availability: '  开放沟通  ' } }] },
  })
  const initial = careerSummary(doc)
  expect(initial?.availability).toBe('开放沟通')
  expect(initial?.experienceCount).toBe(0)
  doc.display.style.id = 'pro'
  expect(careerSummary(doc)?.experienceKey).toBe(initial?.experienceKey)
  const experience = doc.content.sections.find(section => section.type === 'experience')
  if (!experience) throw new Error('缺少工作经历模块')
  experience.data.items.push({
    id: 'example-experience',
    company: '示例公司',
    role: '研发',
    date: { mode: 'structured', start: '2026-08-01T00:00:00.000Z', end: null, isCurrent: true },
    achievements: [],
    tech: [],
  })
  const changed = careerSummary(doc)
  expect(changed?.experienceCount).toBe(1)
  expect(changed?.experienceKey).not.toBe(initial?.experienceKey)
  expect(JSON.stringify(changed)).not.toContain('示例公司')
})
it('没有求职状态时不根据简历更新时间推断；旧数据不可解析不影响统计', () => {
  const doc = buildResumeDocument({ content: { sections: [{ type: 'profile', data: { name: '测试' } }] } })
  expect(careerSummary(doc)?.availability).toBeNull()
  expect(careerSummary({})).toBeNull()
})
