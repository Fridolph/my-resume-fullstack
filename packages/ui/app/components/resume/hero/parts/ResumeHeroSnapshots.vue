<script setup lang="ts">
import type { ResumeSectionBodyProps } from '../../../../types/resume-view-props'
import type { VNode } from 'vue'
import { useHero } from '#layers/ui/app/composables/useHero'

/**
 * hero · 照片条零件（pro）。
 *
 * `gallery` 在这里归位：它不再是"主视觉"（那是头像的职责），而是卡片末尾的照片墙。
 * 语义分开之后，编辑者填「头像」和填「照片」是两件事，不会再互相覆盖。
 *
 * 用户选定的有效非空照片按顺序展示，可横向滚动。
 *
 * 样式全部写在标签上：`@media (hover: hover)` 用 `hover:` 变体、
 * `prefers-reduced-motion` 用 `motion-reduce:`（含 `motion-reduce:hover:` 取消位移），
 * 所以本文件**没有 style 块**。
 */
const props = defineProps<ResumeSectionBodyProps>()
const { profile, gallery } = useHero(props)

const photos = computed(() => gallery.value.filter(shot => shot.url.trim()))
const broken = ref(new Set<string>())
watch(photos, () => {
  broken.value = new Set()
})

/** SSR 输出的图片可能在水合前已加载失败，挂载时也核对一次实际状态。 */
function checkImage(node: VNode, url: string) {
  const image = node.el as HTMLImageElement
  if (image.complete && !image.naturalWidth) broken.value.add(url)
}
</script>

<template>
  <section v-if="photos.length" class="mt-4 grid gap-2">
    <span class="resume-eyebrow">Snapshots</span>
    <div class="flex gap-[0.4rem] overflow-x-auto pb-[0.15rem]">
      <figure
        v-for="(shot, index) in photos"
        :key="`${shot.url}-${index}`"
        class="h-12 w-18 shrink-0 overflow-hidden rounded-[0.5rem] border border-[var(--resume-border)] transition-[transform,border-color] duration-[250ms] ease-[ease] hover:-translate-y-0.5 hover:border-[color-mix(in_srgb,var(--resume-primary)_45%,transparent)] motion-reduce:hover:translate-y-0 motion-reduce:transition-none"
      >
        <img
          v-if="!broken.has(shot.url)"
          :src="shot.url"
          :alt="shot.alt || `${profile.name} 的照片`"
          loading="lazy"
          class="h-full w-full object-cover"
          @error="broken.add(shot.url)"
          @vue:mounted="checkImage($event, shot.url)"
        />
        <span v-else class="grid h-full w-full place-items-center text-xs resume-muted">加载失败</span>
      </figure>
    </div>
  </section>
</template>
