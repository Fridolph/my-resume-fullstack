<script setup lang="ts">
import type { ResumeOverview, ResumeSummary } from '@rs/common'
import { formatResumeTime } from '../utils/resume-time'

const props = defineProps<{
  actorId: string
  latest: ResumeSummary
  career: ResumeOverview['career']
  detailPath: string
}>()

const change = ref<'first' | 'updated' | 'same' | 'unavailable' | null>(null)
const messages = {
  first: '本机首次查看，暂无对比记录',
  updated: '工作经历较上次查看有更新',
  same: '工作经历较上次查看无变化',
  unavailable: '本机未保存对比记录',
}

/** 只比较同一账号、同一份简历的工作经历摘要。无存储权限时仍可查看求职资料。 */
onMounted(() => {
  watch(
    [() => props.actorId, () => props.latest.id, () => props.career?.experienceKey],
    ([actor, id, digest]) => {
      change.value = null
      if (!actor || !digest) return
      const key = 'admin:experience:' + actor + ':' + id
      try {
        const previous = localStorage.getItem(key)
        localStorage.setItem(key, digest)
        change.value = previous === null ? 'first' : previous === digest ? 'same' : 'updated'
      } catch {
        change.value = 'unavailable'
      }
    },
    { immediate: true },
  )
})
</script>

<template>
  <UCard class="min-w-0">
    <h3 class="flex items-center gap-2 font-semibold text-highlighted">
      <UIcon name="i-lucide-briefcase-business" class="size-5 text-primary" />求职与履历
    </h3>
    <div class="mt-4 rounded-lg bg-muted/60 p-4">
      <p class="text-xs text-muted">最近更新的简历</p>
      <NuxtLink :to="detailPath" class="mt-1 block wrap-anywhere font-medium text-highlighted hover:text-primary">
        {{ latest.name }}
      </NuxtLink>
      <time class="mt-1 block text-xs text-muted" :datetime="latest.updatedAt">{{
        formatResumeTime(latest.updatedAt)
      }}</time>
    </div>
    <template v-if="career">
      <dl class="mt-4 space-y-3 text-sm">
        <div class="flex items-start justify-between gap-4">
          <dt class="shrink-0 text-muted">职业方向</dt>
          <dd class="text-right wrap-anywhere">{{ career.headline || '未填写' }}</dd>
        </div>
        <div class="flex items-start justify-between gap-4">
          <dt class="shrink-0 text-muted">求职状态</dt>
          <dd class="text-right wrap-anywhere">{{ career.availability || '未填写' }}</dd>
        </div>
        <div class="flex items-start justify-between gap-4">
          <dt class="shrink-0 text-muted">工作经历</dt>
          <dd>{{ career.experienceCount }} 段</dd>
        </div>
      </dl>
      <p
        v-if="change"
        class="mt-4 flex items-center gap-1.5 border-t border-default pt-4 text-xs"
        :class="change === 'updated' ? 'text-success' : 'text-muted'"
        role="status"
      >
        <UIcon :name="change === 'updated' ? 'i-lucide-circle-check' : 'i-lucide-history'" class="size-4 shrink-0" />
        {{ messages[change] }}
      </p>
    </template>
    <p v-else class="mt-4 text-sm text-muted">这份简历暂无可用的求职资料。</p>
  </UCard>
</template>
