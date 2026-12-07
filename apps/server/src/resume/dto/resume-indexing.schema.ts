import { z } from 'zod'

/** 独立业务设置：拒绝字符串、空值和额外字段，避免隐式开启收录。 */
export const resumeIndexingSchema = z.strictObject({ indexable: z.boolean() })
export type ResumeIndexingDto = z.infer<typeof resumeIndexingSchema>
