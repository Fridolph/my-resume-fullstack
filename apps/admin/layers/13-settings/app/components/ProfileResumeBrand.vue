<script setup lang="ts">
import { normalizeApiError, type ResumeDraftResponse } from '@rs/common'
import { createResumeApi } from '#layers/resume/app/apis/resume'

const api = createResumeApi()
const toast = useToast()
const form = reactive({ title: '', description: '' })
const saving = shallowRef(false)
const saveError = shallowRef('')

const {
  data: draft,
  status,
  refresh,
} = await useLazyAsyncData('admin:profile:default-resume-brand', async () => {
  try {
    return { resume: await api.getDefault() }
  } catch (error) {
    if (normalizeApiError(error).code === 404) return { resume: null }
    throw error
  }
})

const defaultTitle = computed(
  () => draft.value?.resume?.document.content.sections.find(section => section.type === 'profile')?.data.name || '简历',
)

function copyBrand(resume: ResumeDraftResponse | null | undefined) {
  form.title = resume?.document.display.brand.title ?? ''
  form.description = resume?.document.display.brand.description ?? ''
}

watch(draft, value => copyBrand(value?.resume), { immediate: true })

const dirty = computed(() => {
  const brand = draft.value?.resume?.document.display.brand
  return (
    form.title.trim() !== (brand?.title ?? '').trim() || form.description.trim() !== (brand?.description ?? '').trim()
  )
})

async function saveBrand() {
  const baseline = draft.value?.resume
  if (!baseline || !dirty.value || saving.value || status.value !== 'success') return

  saving.value = true
  saveError.value = ''
  try {
    const latest = await api.getDefault()
    const previousBrand = baseline.document.display.brand
    const currentBrand = latest.document.display.brand
    if (
      latest.resume.id !== baseline.resume.id ||
      previousBrand.title !== currentBrand.title ||
      previousBrand.description !== currentBrand.description
    ) {
      saveError.value = '默认简历或品牌已变更。请刷新个人资料页后重新编辑。'
      return
    }
    const { display } = await api.saveDisplay(latest.resume.id, {
      ...latest.document.display,
      brand: {
        ...currentBrand,
        title: form.title.trim() || undefined,
        description: form.description.trim() || undefined,
      },
    })
    draft.value = { resume: { ...latest, document: { ...latest.document, display } } }
    toast.add({ title: '简历品牌已保存', color: 'success' })
  } catch (error) {
    const problem = normalizeApiError(error)
    saveError.value = problem.code === 404 ? '当前没有已发布的默认简历。' : problem.message
  } finally {
    saving.value = false
  }
}
</script>

<template>
  <UCard>
    <template #header>
      <h2 class="text-base font-semibold text-highlighted">简历页头品牌</h2>
    </template>

    <p v-if="status === 'idle' || status === 'pending'" role="status" class="text-sm text-muted">正在读取默认简历…</p>
    <div v-else-if="status === 'error'" class="flex flex-wrap items-center gap-3">
      <p role="alert" class="text-sm text-error">品牌配置读取失败。</p>
      <UButton label="重新读取品牌" color="neutral" variant="outline" @click="refresh()" />
    </div>
    <div v-else-if="!draft?.resume" class="flex flex-wrap items-center gap-3">
      <p class="text-sm text-muted">发布一份简历并设为默认后，可配置公开页页头。</p>
      <UButton to="/resume" label="管理简历" color="neutral" variant="outline" />
    </div>
    <UForm v-else :state="form" class="space-y-4" @submit="saveBrand">
      <p class="text-sm text-muted">应用于默认简历「{{ draft.resume.resume.name }}」的公开页。</p>
      <UFormField name="title" label="品牌名称" help="留空显示简历姓名">
        <UInput v-model="form.title" class="w-full" :placeholder="defaultTitle" :disabled="saving" :maxlength="500" />
      </UFormField>
      <UFormField name="description" label="品牌副标题" help="留空显示「求职简历」">
        <UInput v-model="form.description" class="w-full" placeholder="求职简历" :disabled="saving" :maxlength="500" />
      </UFormField>
      <p v-if="saveError" role="alert" class="text-sm text-error">{{ saveError }}</p>
      <div class="flex justify-end">
        <UButton type="submit" label="保存品牌" :disabled="!dirty" :loading="saving" />
      </div>
    </UForm>
  </UCard>
</template>
