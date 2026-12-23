<script setup lang="ts">
import type { ResumeSectionBodyProps } from '../../../../types/resume-view-props'
import { resumeLinkSchema } from '@rs/common'
import type { VNode } from 'vue'
import { useHero } from '#layers/ui/app/composables/useHero'

/**
 * hero · 头像零件（standard / pro 共用）。
 *
 * 两档的**机制相同**：圆形翻牌（正面 `hero.frontImageUrl` / 背面 `hero.backImageUrl`），
 * 差异只在伴随动效 —— pro 多一层鼠标跟随光晕（`glow`）。
 * 所以它是零件而不是两个实现：同一份数据、同一段 3D，只有光晕与徽标不同。
 *
 * 徽标交给调用方（`#badge` 插槽）：pro 显示真实求职状态。
 *
 * 翻牌与外链各自独立：外链只接受 HTTP(S)，历史站内地址不会导航。
 *
 * 样式约定：布局 / 尺寸 / 颜色 / 圆角 / 过渡一律写在标签上（Tailwind）；
 * style 块 只留两段 media ——「父 hover 改子 transform」的翻牌与它的 reduced-motion 覆盖
 * （用 `group-hover:` + `motion-reduce:` 变体的优先级取决于生成顺序，不可靠）。
 */
const props = defineProps<ResumeSectionBodyProps>()

/** 徽标由调用方渲染，这里提供求职状态。 */
defineSlots<{ badge?: (props: { availability: string }) => unknown }>()

const { profile, avatarText, availability } = useHero(props)
const frontBroken = shallowRef(false)
const backBroken = shallowRef(false)
const flipped = shallowRef(false)
watch(
  () => profile.value.hero.frontImageUrl,
  () => {
    frontBroken.value = false
    flipped.value = false
  },
)
watch(
  () => profile.value.hero.backImageUrl,
  () => {
    backBroken.value = false
    flipped.value = false
  },
)
const front = computed(() => (frontBroken.value ? '' : profile.value.hero.frontImageUrl))
const back = computed(() => (backBroken.value ? '' : profile.value.hero.backImageUrl))
const canFlip = computed(() => Boolean(front.value && back.value && front.value !== back.value))
const externalLink = computed(() =>
  resumeLinkSchema.safeParse(profile.value.hero.linkUrl).success ? profile.value.hero.linkUrl : undefined,
)

function markBroken(side: 'front' | 'back') {
  if (side === 'front' ? front.value : !back.value) frontBroken.value = true
  else backBroken.value = true
}

function checkImage(node: VNode, side: 'front' | 'back') {
  const image = node.el as HTMLImageElement
  if (image.complete && !image.naturalWidth) markBroken(side)
}

const spotlight = ref({ x: 50, y: 30 })
const spotlightOn = ref(false)

/** 光晕跟随鼠标：位置换算成百分比，交给 radial-gradient 的圆心 */
function onGlowMove(event: MouseEvent) {
  const el = event.currentTarget as HTMLElement
  const rect = el.getBoundingClientRect()
  if (!rect.width || !rect.height) {
    return
  }

  spotlight.value = {
    x: ((event.clientX - rect.left) / rect.width) * 100,
    y: ((event.clientY - rect.top) / rect.height) * 100,
  }
}

const glowStyle = computed(() => ({
  background: `radial-gradient(circle at ${spotlight.value.x.toFixed(1)}% ${spotlight.value.y.toFixed(1)}%, color-mix(in srgb, var(--resume-primary) 40%, transparent), transparent 60%)`,
}))

const showGlow = computed(() => props.variant === 'pro')
</script>

<template>
  <div class="relative w-fit">
    <component
      :is="canFlip ? 'button' : 'div'"
      :type="canFlip ? 'button' : undefined"
      :aria-label="canFlip ? '切换头像正反面' : undefined"
      :aria-pressed="canFlip ? flipped : undefined"
      :class="
        canFlip
          ? 'cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'
          : ''
      "
      class="hero-avatar relative size-28 perspective-[900px]"
      @click="canFlip && (flipped = !flipped)"
      @mouseenter="spotlightOn = true"
      @mousemove="onGlowMove"
      @mouseleave="spotlightOn = false"
    >
      <div
        v-if="front || back"
        class="hero-avatar-inner relative size-full transition-[transform] duration-[850ms] ease-[cubic-bezier(0.4,0,0.2,1)] [transform-style:preserve-3d] motion-reduce:transition-none"
        :class="{ 'is-flipped': canFlip && flipped }"
      >
        <div
          class="absolute inset-0 overflow-hidden rounded-full border border-[color-mix(in_srgb,var(--resume-primary)_35%,transparent)] [backface-visibility:hidden]"
        >
          <img
            :src="front || back"
            :alt="`${profile.name} 头像`"
            class="h-full w-full object-cover"
            @error="markBroken('front')"
            @vue:mounted="checkImage($event, 'front')"
          />
        </div>
        <div
          class="absolute inset-0 overflow-hidden rounded-full border border-[color-mix(in_srgb,var(--resume-primary)_35%,transparent)] [backface-visibility:hidden] [transform:rotateY(180deg)]"
        >
          <img
            :src="back || front"
            :alt="`${profile.name} 头像（另一面）`"
            class="h-full w-full object-cover"
            @error="markBroken('back')"
            @vue:mounted="checkImage($event, 'back')"
          />
        </div>
      </div>

      <span
        v-else
        class="grid size-full place-items-center rounded-full text-3xl font-semibold text-white"
        :style="{ background: `linear-gradient(135deg, var(--resume-gradient-from), var(--resume-gradient-to))` }"
      >
        {{ avatarText }}
      </span>

      <span
        v-if="showGlow"
        class="hero-avatar-glow absolute inset-0 rounded-full opacity-0 transition-opacity duration-300 ease-[ease] pointer-events-none motion-reduce:hidden"
        :class="spotlightOn ? 'is-on' : ''"
        aria-hidden="true"
        :style="glowStyle"
      />
    </component>

    <slot name="badge" :availability="availability" />
    <a
      v-if="externalLink"
      :href="externalLink"
      target="_blank"
      rel="noopener noreferrer"
      class="mt-2 flex items-center justify-center gap-1 text-xs font-medium resume-accent hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
    >
      访问外链 <UIcon name="i-lucide-external-link" class="size-3" />
    </a>
  </div>
</template>

<style scoped>
/*
 * 只留 media：Tailwind 变体在这里表达不了「父 hover 改子元素 transform」与
 * 「reduced-motion 下取消它」的组合 —— `group-hover:` 加 `motion-reduce:` 的优先级
 * 取决于生成顺序，不可靠，所以交给媒体查询。
 */
@media (hover: hover) {
  .hero-avatar:hover .hero-avatar-inner {
    transform: rotateY(180deg);
  }

  .hero-avatar-glow.is-on {
    opacity: 0.9;
  }
}

.hero-avatar-inner.is-flipped {
  transform: rotateY(180deg);
}

@media (prefers-reduced-motion: reduce) {
  .hero-avatar:hover .hero-avatar-inner:not(.is-flipped) {
    transform: none;
  }
}
</style>
