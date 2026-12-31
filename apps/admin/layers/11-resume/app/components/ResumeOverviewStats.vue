<script setup lang="ts">
import type { ResumeOverview } from '@rs/common'

const props = defineProps<{ overview: ResumeOverview; browsePublished: boolean }>()
const styles = computed(() =>
  [
    { label: '极简', count: props.overview.styles.minimal, color: 'bg-sky-500' },
    { label: '标准', count: props.overview.styles.standard, color: 'bg-primary' },
    { label: '精致', count: props.overview.styles.pro, color: 'bg-violet-500' },
    { label: '其他', count: props.overview.styles.other, color: 'bg-neutral-400' },
  ].filter(item => item.label !== '其他' || item.count > 0),
)
</script>

<template>
  <section class="grid min-w-0 gap-4 md:grid-cols-2" aria-label="简历与发布概览">
    <UCard>
      <div class="flex items-center justify-between gap-3">
        <h3 class="inline-flex items-center gap-2 text-sm font-medium text-muted">
          <UIcon name="i-lucide-files" class="size-4" />简历总数
        </h3>
        <UButton
          :to="overview.scope === 'site' ? '/manage-resumes' : '/resume'"
          color="neutral"
          variant="link"
          size="sm"
          class="p-0"
          trailing-icon="i-lucide-arrow-up-right"
          :label="overview.scope === 'site' ? '全站简历管理' : '我的简历'"
        />
      </div>
      <p class="mt-3 text-3xl font-semibold tracking-tight text-highlighted tabular-nums">
        {{ overview.total }} <span class="text-sm font-normal text-muted">份</span>
      </p>
      <div aria-hidden="true" class="mt-4 flex h-2 overflow-hidden rounded-full bg-elevated">
        <span
          v-for="style in styles"
          :key="style.label"
          :class="style.color"
          :style="{ width: (overview.total ? (style.count / overview.total) * 100 : 0) + '%' }"
        />
      </div>
      <ul class="mt-3 flex flex-wrap gap-x-5 gap-y-2 text-sm">
        <li v-for="style in styles" :key="style.label" class="flex items-center gap-1.5">
          <span class="size-2 rounded-full" :class="style.color" aria-hidden="true" />
          <span class="text-muted">{{ style.label }}</span>
          <span class="font-medium tabular-nums">{{ style.count }}</span>
        </li>
      </ul>
    </UCard>
    <UCard>
      <div class="flex items-center justify-between gap-3">
        <h3 class="inline-flex items-center gap-2 text-sm font-medium text-muted">
          <UIcon name="i-lucide-globe" class="size-4" />已发布
        </h3>
        <UButton
          v-if="browsePublished"
          to="/shares"
          color="neutral"
          variant="link"
          size="sm"
          class="p-0"
          trailing-icon="i-lucide-arrow-up-right"
          label="发布管理"
        />
      </div>
      <p class="mt-3 text-3xl font-semibold tracking-tight text-highlighted tabular-nums">
        {{ overview.published }} <span class="text-sm font-normal text-muted">份</span>
      </p>
      <div aria-hidden="true" class="mt-4 h-2 overflow-hidden rounded-full bg-elevated">
        <div
          class="h-full rounded-full bg-success"
          :style="{ width: (overview.total ? (overview.published / overview.total) * 100 : 0) + '%' }"
        />
      </div>
      <div class="mt-3 flex flex-wrap items-center gap-x-5 gap-y-2 text-sm">
        <span class="flex items-center gap-1.5">
          <span class="size-2 rounded-full bg-success" aria-hidden="true" />
          <span class="text-muted">已发布</span>
          <span class="font-medium tabular-nums">{{ overview.published }}</span>
        </span>
        <span class="flex items-center gap-1.5">
          <span class="size-2 rounded-full bg-neutral-400" aria-hidden="true" />
          <span class="text-muted">未发布</span>
          <span class="font-medium tabular-nums">{{ overview.total - overview.published }}</span>
        </span>
      </div>
    </UCard>
  </section>
</template>
