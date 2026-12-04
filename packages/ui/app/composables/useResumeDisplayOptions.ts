import { computed, onMounted, onBeforeUnmount, ref, shallowRef, watch } from 'vue'
import { normalizeApiError, type ResumeDocument } from '@rs/common'

type Display = ResumeDocument['display']

/**
 * 六项字段规则的编辑周期；身份和接口由宿主提供，组件不推断角色或端点。
 * 每次身份/资源变化使旧响应失效；失败保留工作副本，冲突等待明确重读。
 */
export function useResumeDisplayOptions(input: {
  resource: () => { id: number | null; actorId: string | null; allowed: boolean; display: Display | null }
  read: (id: number) => Promise<Display>
  write: (id: number, display: Display) => Promise<Display>
  persisted: (display: Display) => void
}) {
  const baseline = ref<Display | null>(null)
  const options = ref<Display['options'] | null>(null)
  const loading = shallowRef(false)
  const saving = shallowRef(false)
  const error = shallowRef('')
  const conflict = shallowRef(false)
  const ready = shallowRef(false)
  const saved = shallowRef(false)
  let generation = 0
  const dirty = computed(
    () => baseline.value !== null && JSON.stringify(options.value) !== JSON.stringify(baseline.value.options),
  )
  const editable = computed(() => ready.value && input.resource().allowed)

  /**
   * 同步已知服务端结果；正文保存成功时也可调用，但不覆盖尚未保存的六项选择。
   */
  function synchronize(display: Display) {
    const preserveInput = dirty.value && options.value !== null
    baseline.value = JSON.parse(JSON.stringify(display)) as Display
    if (!preserveInput) options.value = { ...display.options }
  }

  /**
   * 显式重读只替换本功能的工作副本，不重新加载宿主正在编辑的正文。
   * 所有权由本人草稿接口验证；失败时保持只读或保留原输入。
   */
  async function reload() {
    const resource = input.resource()
    if (!resource.id || !resource.actorId || !resource.allowed || saving.value || loading.value) return
    const expected = generation
    loading.value = true
    error.value = ''
    try {
      const display = await input.read(resource.id)
      if (expected !== generation) return
      baseline.value = JSON.parse(JSON.stringify(display)) as Display
      options.value = { ...display.options }
      ready.value = true
      conflict.value = false
      saved.value = false
      input.persisted(display)
    } catch (problem) {
      if (expected === generation) {
        const normalized = normalizeApiError(problem)
        if (normalized.code === 401 || normalized.code === 403 || normalized.code === 404) ready.value = false
        error.value = normalized.message
      }
    } finally {
      if (expected === generation) loading.value = false
    }
  }

  /**
   * 仅显式提交六项选择，其他展示字段来自已读取基线。
   * 409 不自动重试；资源切换后的成功或失败均不写入新页面状态。
   */
  async function save() {
    const resource = input.resource()
    if (
      !resource.id ||
      !editable.value ||
      !baseline.value ||
      !options.value ||
      !dirty.value ||
      saving.value ||
      loading.value ||
      conflict.value
    )
      return
    const expected = generation
    const submitted = { ...options.value }
    saving.value = true
    error.value = ''
    saved.value = false
    try {
      const display = await input.write(resource.id, {
        ...JSON.parse(JSON.stringify(baseline.value)),
        options: submitted,
      })
      if (expected !== generation) return
      baseline.value = JSON.parse(JSON.stringify(display)) as Display
      options.value = { ...display.options }
      saved.value = true
      input.persisted(display)
    } catch (problem) {
      if (expected !== generation) return
      const normalized = normalizeApiError(problem)
      conflict.value = normalized.code === 409
      if (normalized.code === 401 || normalized.code === 403 || normalized.code === 404) ready.value = false
      error.value = conflict.value
        ? '展示配置已变化，当前选择已保留。请先核对选择，再重新读取后设置。'
        : normalized.message
    } finally {
      if (expected === generation) saving.value = false
    }
  }

  onMounted(() => {
    watch(
      () => {
        const resource = input.resource()
        return JSON.stringify([resource.id, resource.actorId, resource.allowed, Boolean(resource.display)])
      },
      () => {
        generation++
        baseline.value = null
        options.value = input.resource().display ? { ...input.resource().display!.options } : null
        loading.value = false
        saving.value = false
        ready.value = false
        conflict.value = false
        saved.value = false
        error.value = ''
        void reload()
      },
      { immediate: true },
    )
  })
  onBeforeUnmount(() => generation++)

  return { options, loading, saving, error, conflict, ready, dirty, editable, saved, save, reload, synchronize }
}
