<script setup lang="ts">
import {
  normalizeApiError,
  resumeEditSegments,
  toResumeContent,
  toResumeContentBySection,
  type ResumeDocument,
} from '@rs/common'
import { resumeDisplayMock } from '#layers/public-resume/app/mock/resume-display'
import { createResumeDraftApi } from '#layers/public-resume/app/apis/resume-draft'
import ResumePublicHeader from './ResumePublicHeader.vue'
import ResumePublicView from './ResumePublicView.vue'
import ResumeSettingsDrawer from './ResumeSettingsDrawer.vue'
import { PUBLIC_RESUME_DOCUMENT_KEY } from '#layers/public-resume/app/composables/usePublicResumeDocument'
import ResumeDisplayOptionsEditor from '#layers/ui/app/components/resume/ResumeDisplayOptionsEditor.vue'
import { useResumeDisplayOptions } from '#layers/ui/app/composables/useResumeDisplayOptions'

/**
 * 公开简历页的外壳：**主题变量注入 + 空态 / 失败态**，正文交给 `ResumePublicView`。
 *
 * `/` 与 `/resume/:id` 共用它 —— 两个页面只差"数据从哪来"，其余必须完全一致。
 *
 * ## 主题变量为什么注入到 `<body>`
 *
 * 简历主题是一组 CSS 变量。挂在本容器上只能影响容器内部，而**访客侧的弹层是 teleport 到
 * `<body>` 的**（登录弹窗、提示），它们解析不到容器上的变量，会出现"页面是深色、弹窗是浅色"。
 * 通过 `useHead({ bodyAttrs: { style } })` 挂到 body，容器内外一致。
 */
const props = defineProps<{
  document: ResumeDocument | null
  /** 这份简历的 id（就地编辑保存时要用；缺省则只读，不尝试落盘） */
  resumeId?: number | null
  revision?: number | null
  /** 空态原因：`no-default` = 作者还没设默认；`not-found` = 这份不存在 */
  emptyReason: 'no-default' | 'not-found' | null
  /** 真实故障（网络 / 5xx）：与"空态"分开呈现，前者可重试、后者是业务状态 */
  isError?: boolean
  loading?: boolean
}>()

const emit = defineEmits<{ retry: [] }>()
defineSlots<{
  'after-display-settings'?: () => unknown
  'before-content'?: () => unknown
}>()

/** 展示设置抽屉：只有拿到文档时才有内容可展示 */
const displayOpen = ref(false)

// ── 就地编辑（作者视角）──────────────────────────────────
// 旧公开页的能力：**不用跳去列表/工作台**，在当前页切到编辑模式即可拖拽排序、
// 上下移动、编辑内容、隐藏/显示模块。这里把它接回来。
//
// 公开内容对所有访客可读，修改入口还须等草稿接口确认当前身份可操作这一份简历。
const { isAuthed, user } = useAuthState()
const { canEditSections, canViewDisplay, canEditDisplay } = usePermission()
const canEdit = computed(() => canEditSections.value && ownedDisplayReady.value && Boolean(props.resumeId))
const showDisplay = computed(
  () => Boolean(props.document) && canViewDisplay.value && (!isAuthed.value || fieldsEditable.value),
)

/** 编辑模式：默认关（先看访客视角），由身份菜单里的开关切换 */
const editMode = ref(false)
const editable = computed(() => canEdit.value && editMode.value)

/** 模块内容编辑抽屉 */
const editorOpen = ref(false)
const editingId = ref<string | null>(null)

function openEditor(id: string) {
  editingId.value = id
  editorOpen.value = true
}

/** 当前编辑模块的字段表（web 自己维护一份，避免反向依赖 admin layer） */
const editingSegments = computed(() => {
  const section = props.document?.content.sections.find(item => item.id === editingId.value)
  return section ? (resumeEditSegments[section.type] ?? []) : []
})

/**
 * 公开页保存沿用当前文档的 revision。读取本人最新草稿只用于校验所有权、
 * 版本和最新展示配置，不能把新 revision 用在旧正文上。
 */
const draftApi = createResumeDraftApi()
let saveTimer: ReturnType<typeof setTimeout> | undefined
let documentGeneration = 0
const documentSaving = shallowRef(false)
const documentRevision = shallowRef<number | null>(props.revision ?? null)
const contentSaveState = shallowRef<'idle' | 'pending' | 'saved' | 'error'>('idle')
const contentSaveError = shallowRef('')
const contentConflict = shallowRef(false)

async function changeEditMode(enabled: boolean) {
  if (!enabled) {
    editMode.value = false
    return
  }
  const id = props.resumeId
  const expected = documentGeneration
  if (!id || !canEdit.value || documentRevision.value == null) return
  try {
    const current = await draftApi.read(String(id))
    if (expected !== documentGeneration) return
    if (current.revision !== documentRevision.value) {
      toast.add({ title: '简历已更新', description: '请刷新页面后再进入编辑模式。', color: 'warning' })
      return
    }
    editMode.value = true
  } catch {
    if (expected === documentGeneration) toast.add({ title: '无法编辑此简历', color: 'error' })
  }
}

async function persistDocument() {
  const doc = props.document
  const id = props.resumeId
  const revision = documentRevision.value
  if (!doc || !id || revision == null || !canEdit.value || contentConflict.value || documentSaving.value) return
  if (fieldsSaving.value || fieldsLoading.value || displaySaving.value) {
    schedulePersist()
    return
  }
  documentSaving.value = true
  const expected = documentGeneration
  const submitted = JSON.parse(JSON.stringify(doc)) as ResumeDocument
  contentSaveState.value = 'pending'
  contentSaveError.value = ''
  try {
    const current = await draftApi.read(String(id))
    if (expected !== documentGeneration) return
    if (current.revision !== revision) {
      contentConflict.value = true
      contentSaveState.value = 'error'
      contentSaveError.value = '简历已被其他窗口修改。本地输入已保留，请备份后刷新。'
      return
    }
    const saved = await draftApi.save(String(id), {
      expectedRevision: revision,
      document: { ...submitted, display: current.document.display },
    })
    if (expected !== documentGeneration) return
    documentRevision.value = saved.revision
    contentSaveState.value = 'saved'
  } catch (problem) {
    if (expected !== documentGeneration) return
    contentConflict.value = normalizeApiError(problem).code === 409
    contentSaveState.value = 'error'
    contentSaveError.value = contentConflict.value
      ? '简历已被其他窗口修改。本地输入已保留，请备份后刷新。'
      : '正文保存失败，本地输入已保留。'
  } finally {
    documentSaving.value = false
    if (
      expected === documentGeneration &&
      contentSaveState.value === 'saved' &&
      JSON.stringify(doc.content) !== JSON.stringify(submitted.content)
    ) {
      schedulePersist()
    }
  }
}

function schedulePersist() {
  if (!import.meta.client || !canEdit.value || !props.resumeId || contentConflict.value) return
  if (!editable.value && contentSaveState.value !== 'pending' && contentSaveState.value !== 'saved') return
  if (saveTimer) clearTimeout(saveTimer)
  contentSaveState.value = 'pending'
  saveTimer = setTimeout(() => void persistDocument(), 2500)
}

watch(
  () => [props.resumeId, props.document, user.value?.id, props.revision] as const,
  () => {
    documentGeneration++
    if (saveTimer) clearTimeout(saveTimer)
    documentRevision.value = props.revision ?? null
    editMode.value = false
    editorOpen.value = false
    displayOpen.value = false
    resetOpen.value = false
    contentSaveState.value = 'idle'
    contentSaveError.value = ''
    contentConflict.value = false
  },
)

/**
 * 服务端那份展示配置的快照（见 `persistDocument` 里的说明）。
 *
 * 正文保存使用最近确认的服务端展示基线，不能回写尚未保存的字段选择或访客偏好。
 */
const serverDisplay = ref<ResumeDocument['display'] | null>(null)

/**
 * 真正接上落盘：**内容变了才保存**。
 *
 * - 只监听 `content`：网页展示配置由独立 PATCH 保存；
 * - `documentReady` 用来跳过首帧：`props.document` 从 `null` 变成真实文档时也会触发一次 watch，
 *   那一次保存毫无意义（等于把刚读到的内容原样写回，还会白白占用一次 revision）。
 */
const documentReady = ref(false)

/**
 * **服务端**保存状态。
 *
 * 页头原来显示的是 display store 的 `saveState` —— 那是 localStorage 的写盘状态。
 * 于是"改了内容"时页头毫无反应（内容根本没写库），看起来像保存坏了。
 * 两个状态含义不同，必须分开：本机样式、服务端内容。
 */
const appearanceSaveState = ref<'idle' | 'pending' | 'saved' | 'error'>('idle')
const serverSaveState = computed(() => {
  const states = [contentSaveState.value, appearanceSaveState.value]
  if (states.includes('error')) return 'error'
  if (states.includes('pending')) return 'pending'
  return states.includes('saved') ? 'saved' : 'idle'
})

watch(
  () => props.document?.content,
  () => {
    if (!documentReady.value) return
    schedulePersist()
  },
  { deep: true },
)

onMounted(() => {
  // 等这一帧的渲染与 watch 都跑完，再允许保存
  void nextTick(() => {
    documentReady.value = true
  })
})

onBeforeUnmount(() => {
  documentGeneration++
  if (saveTimer) clearTimeout(saveTimer)
})

/**
 * 生效的展示配置 = **文档基线 + 本机覆盖**。
 *
 * 作者外观沿用独立 PATCH 自动保存，访客外观偏好留本机。
 * 六项字段规则仅在明确保存后应用；加载访客缓存和重置外观均保留作者 options。
 */
const {
  config: displayConfig,
  adopt,
  setEditable,
  applyDrop,
  toggleSection,
  saveState,
  loadLocal,
  setScope,
  reset: resetDisplayConfig,
  flushSave,
} = useResumeDisplay()

/**
 * 展示配置（主题/版式/背景/显隐）的落库。
 *
 * ## 为什么单独一条写路径
 *
 * 内容是内容、外观是外观：`PUT /resume/:id/draft` 用 `expectedRevision` 做乐观锁，
 * 若外观也走它，一个人改正文、另一个人调主题就会互相 409。
 * 所以外观走 `PATCH /resume/:id/display`，**不推进 revision**。
 *
 * ## 作者写库，访客只本机
 *
 * 作者调的是**作品的样子**，访客应该看到；访客调的是自己的偏好，只留在本机。
 * 持久化要求真实 Display:edit 权限且本人草稿读取成功，与正文编辑模式分开判断。
 */
let displayTimer: ReturnType<typeof setTimeout> | undefined
let displayGeneration = 0
const displaySaving = shallowRef(false)
const displayError = shallowRef('')
const fieldsAllowed = computed(() => isAuthed.value && canEditDisplay.value)
const {
  options: fieldOptions,
  loading: fieldsLoading,
  saving: fieldsSaving,
  error: fieldsError,
  conflict: fieldsConflict,
  dirty: fieldsDirty,
  editable: canAccessDraft,
  saved: fieldsSaved,
  ready: ownedDisplayReady,
  save: saveFields,
  reload: reloadFields,
  synchronize: synchronizeFields,
} = useResumeDisplayOptions({
  resource: () => ({
    id: props.resumeId ?? null,
    actorId: user.value?.id != null ? String(user.value.id) : null,
    allowed: fieldsAllowed.value || canEditSections.value,
    display: props.document?.display ?? null,
  }),
  read: async id => (await draftApi.read(String(id))).document.display,
  write: async (id, display) => {
    if (!fieldsAllowed.value) throw new Error('当前账号无展示修改权限')
    if (displayTimer) clearTimeout(displayTimer)
    return (await draftApi.saveDisplay(id, displayRequest(display.options))).display
  },
  persisted: display => {
    serverDisplay.value = JSON.parse(JSON.stringify(display))
    displayConfig.value.options = { ...display.options }
    if (props.document) props.document.display.options = { ...display.options }
  },
})
const fieldsEditable = computed(() => canAccessDraft.value && fieldsAllowed.value)

/**
 * 展示 store 是渲染投影，不携带 PDF 和模块 overrides；写入时保留完整基线。
 * 主题自动保存只带已保存 options，六项工作副本只有明确保存才提交。
 */
function displayRequest(options = serverDisplay.value!.options): ResumeDocument['display'] {
  const config = JSON.parse(JSON.stringify(displayConfig.value))
  return {
    ...serverDisplay.value!,
    ...config,
    sections: { ...config.sections, overrides: serverDisplay.value!.sections.overrides },
    options: { ...options },
  }
}

async function persistDisplay() {
  const id = props.resumeId
  if (!id || !fieldsEditable.value || !serverDisplay.value || displaySaving.value) return
  if (documentSaving.value || fieldsSaving.value || fieldsLoading.value) {
    displayTimer = setTimeout(() => void persistDisplay(), 1500)
    return
  }
  const expected = displayGeneration
  displaySaving.value = true
  displayError.value = ''
  try {
    const response = await draftApi.saveDisplay(id, displayRequest())
    if (expected !== displayGeneration) return
    serverDisplay.value = response.display
    synchronizeFields(response.display)
    appearanceSaveState.value = 'saved'
  } catch {
    if (expected !== displayGeneration) return
    displayError.value = '外观保存失败，本地设置已保留。请核对后重试。'
    appearanceSaveState.value = 'error'
  } finally {
    if (expected === displayGeneration) displaySaving.value = false
  }
}

watch(
  () => {
    const { options: ignoredOptions, ...appearance } = displayConfig.value
    void ignoredOptions
    return JSON.stringify(appearance)
  },
  () => {
    if (!documentReady.value || !fieldsEditable.value || !props.resumeId) return
    appearanceSaveState.value = 'pending'
    if (displayTimer) clearTimeout(displayTimer)
    displayTimer = setTimeout(() => void persistDisplay(), 1500)
  },
)

onBeforeUnmount(() => {
  displayGeneration++
  if (displayTimer) clearTimeout(displayTimer)
})

watch(
  () => [props.resumeId, user.value?.id, props.document] as const,
  () => {
    displayGeneration++
    if (displayTimer) clearTimeout(displayTimer)
    if (saveTimer) clearTimeout(saveTimer)
    displaySaving.value = false
    displayError.value = ''
    const display = props.document?.display
    if (!display) return
    serverDisplay.value = JSON.parse(JSON.stringify(display))
    adopt(JSON.parse(JSON.stringify(display)))
    setScope(props.resumeId ?? null)
    if (import.meta.client && !fieldsAllowed.value) loadLocal()
  },
  { immediate: true },
)

// 打开 store 的落盘闸门：它只在"编辑态"写 localStorage（见 `scheduleSave`），
// 不开的话设置面板的改动能改到内存、却存不下来 —— 实测表现为"点了三栏没反应、localStorage 也没有"。
// 公开页的语义是"访客可以调自己的观感，只存在本机"，所以这里恒为 true。
onMounted(() => {
  // 先定作用域再读缓存：否则读到的是"另一份简历"或全局那份
  setScope(props.resumeId ?? null)
  setEditable(true)
  // **只有访客读本机缓存**：作者看到的应当是库里的（作品）而不是上次本机调的残留
  if (!fieldsAllowed.value) loadLocal()
})
onBeforeUnmount(() => setEditable(false))

/**
 * 重置外观需要二次确认，丢弃当前外观调整，保留作者已经保存的六项字段规则。
 *
 * 作者重置后沿用外观自动保存，访客重置仅保存在本机。
 */
const resetOpen = ref(false)

function resetDisplay() {
  resetOpen.value = true
}

function confirmReset() {
  const options = { ...displayConfig.value.options }
  resetDisplayConfig()
  displayConfig.value.options = options
  // store 的 `reset()` 只是改内存；这里显式落盘，避免"重置后刷新又回来了"
  flushSave()
  resetOpen.value = false
  toast.add({ title: '已重置', description: '展示配置已恢复为默认。', color: 'success' })
}

const toast = useToast()

/**
 * 把当前文档交给展示设置面板（`provide` 而不是 props 一层层传）：
 * 「区块显隐」tab 需要**真实文档里的模块清单** —— 它此前读的是 legacy mock
 *（`useResumeContent()` 的 `sections: []`），所以那个 tab 永远是空的。
 */
provide(
  PUBLIC_RESUME_DOCUMENT_KEY,
  computed(() => props.document),
)

/** 主题变量用**生效配置**（不是文档原始值），否则本机调整看不出效果 */
const variables = useResumeThemeVariables(() => displayConfig.value ?? props.document?.display ?? resumeDisplayMock)

/** 内容也随文档走（本机覆盖只涉及展示，不动内容）。每个实例独立转换，避免同类型模块共享首个实例内容。 */
const content = computed(() => (props.document ? toResumeContent(props.document) : null))
const contentBySection = computed(() => {
  return props.document ? toResumeContentBySection(props.document) : new Map()
})

const brand = computed(() => {
  const configured = props.document?.display.brand
  const title = configured?.title?.trim() || content.value?.profile.name?.trim() || '简历'

  return {
    title,
    description: configured?.description?.trim() || (props.document ? '求职简历' : ''),
    logoText: configured?.logoText?.trim() || Array.from(title)[0],
    logoUrl: configured?.logoUrl,
  }
})

useHead({
  bodyAttrs: {
    style: computed(() =>
      Object.entries(variables.value)
        .map(([key, value]) => `${key}:${value}`)
        .join(';'),
    ),
  },
})
</script>

<template>
  <div class="min-h-screen" :style="variables">
    <!-- 页头常驻（访客也要有登录入口与品牌），空态与故障态同样保留 —— 否则整页没有任何出口 -->
    <ResumePublicHeader
      :brand="brand"
      :can-edit="canEdit"
      :show-display="showDisplay"
      :edit-mode="editMode"
      :save-label="
        serverSaveState === 'pending'
          ? '保存中…'
          : serverSaveState === 'saved'
            ? '已保存'
            : serverSaveState === 'error'
              ? '保存失败'
              : ''
      "
      @display="displayOpen = true"
      @update:edit-mode="changeEditMode"
      @reset="resetDisplay"
    >
      <template #after-display-settings>
        <slot name="after-display-settings" />
      </template>
    </ResumePublicHeader>

    <div
      v-if="contentSaveError"
      role="alert"
      class="content-max flex flex-wrap items-center gap-3 px-4 py-2 text-sm text-error"
    >
      <p>{{ contentSaveError }}</p>
      <UButton
        v-if="!contentConflict"
        label="重试保存正文"
        size="sm"
        color="neutral"
        variant="outline"
        :loading="documentSaving"
        @click="persistDocument"
      />
    </div>

    <template v-if="document && content">
      <slot name="before-content" />
      <ResumePublicView
        :document="document"
        :config="displayConfig"
        :content="content"
        :content-by-section="contentBySection"
        :editable="editable"
        @hide="toggleSection"
        @edit="openEditor"
      />
    </template>

    <!-- 加载中：公开页要在 SSR 就出内容，客户端首帧基本不会走到这里；留一个克制的占位 -->
    <div v-else-if="loading" class="grid min-h-screen place-items-center">
      <div class="text-center text-sm text-muted">
        <UIcon name="i-lucide-loader-circle" class="mx-auto size-6 animate-spin" />
        <p class="mt-3">正在读取简历…</p>
      </div>
    </div>

    <!-- 故障：网络 / 服务端问题，可重试 -->
    <div v-else-if="isError" class="grid min-h-screen place-items-center px-4">
      <UCard class="w-full max-w-md">
        <div class="space-y-3 text-center">
          <UIcon name="i-lucide-cloud-alert" class="mx-auto size-8 text-error" />
          <h1 class="text-lg font-semibold">暂时读不到这份简历</h1>
          <p class="text-sm text-muted">服务暂时不可用，请稍后重试。</p>
          <UButton icon="i-lucide-refresh-cw" label="重试" @click="emit('retry')" />
        </div>
      </UCard>
    </div>

    <!-- 空态：404 属预期内状态，不是故障 -->
    <div v-else class="grid min-h-screen place-items-center px-4">
      <UCard class="w-full max-w-md">
        <div class="space-y-3 text-center">
          <UIcon
            :name="emptyReason === 'no-default' ? 'i-lucide-star-off' : 'i-lucide-file-question'"
            class="mx-auto size-8 text-muted"
          />
          <template v-if="emptyReason === 'no-default'">
            <h1 class="text-lg font-semibold">还没有公开的简历</h1>
            <p class="text-sm text-muted">站点作者还没有提供可公开展示的简历，请稍后再来看看。</p>
            <UButton to="/my-resumes" icon="i-lucide-files" label="去我的简历" />
          </template>
          <template v-else>
            <h1 class="text-lg font-semibold">这份简历不存在</h1>
            <p class="text-sm text-muted">它可能已被删除，或者链接不完整。</p>
            <UButton to="/" icon="i-lucide-house" label="回到首页" />
          </template>
        </div>
      </UCard>
    </div>
    <!-- 重置展示配置的二次确认：这个动作不可撤销（配置不在库里，没有服务端副本可回退） -->
    <UModal v-model:open="resetOpen" title="重置展示配置？">
      <template #body>
        <p class="text-sm leading-6 text-muted">
          版式、主题、背景与模块显隐会恢复为默认，且<strong class="text-highlighted">不可撤销</strong>；
          简历内容不受影响。作者的重置会同步到服务端 —— 访客看到的样式也会跟着变。
        </p>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UButton color="neutral" variant="ghost" label="取消" @click="resetOpen = false" />
          <UButton color="error" label="确认重置" @click="confirmReset" />
        </div>
      </template>
    </UModal>

    <!-- 展示设置：**原来的完整抽屉**（布局与风格 / 主题与背景 / 区块显隐）。
         Owner 明确它属于公开页（访客也可能想调自己的观感），不在工作台。 -->
    <ResumeSettingsDrawer v-if="showDisplay" v-model:open="displayOpen">
      <template v-if="fieldsEditable" #fields>
        <ResumeDisplayOptionsEditor
          v-model="fieldOptions"
          :editable="fieldsEditable"
          :loading="fieldsLoading"
          :saving="fieldsSaving"
          :dirty="fieldsDirty"
          :error="fieldsError"
          :conflict="fieldsConflict"
          :saved="fieldsSaved"
          :disabled="displaySaving || documentSaving"
          :can-reload="fieldsAllowed && Boolean(resumeId)"
          @save="saveFields"
          @reload="reloadFields"
        />
        <div v-if="displayError && ownedDisplayReady" role="alert" class="mt-3 space-y-2 text-sm text-error">
          <p>{{ displayError }}</p>
          <UButton label="重试保存外观" :loading="displaySaving" :disabled="fieldsSaving" @click="persistDisplay" />
        </div>
      </template>
    </ResumeSettingsDrawer>

    <!-- 就地编辑：拖拽排序 / 上下移动 / 隐藏 由 `ResumePageContainer` + display store 处理；
         模块内容编辑走这个抽屉。全部留在当前页，不再跳列表。 -->
    <ResumeDocumentEditorDrawer
      v-if="document && canEdit"
      v-model:open="editorOpen"
      :document="document"
      :section-id="editingId"
      :segments="editingSegments"
    />
  </div>
</template>
