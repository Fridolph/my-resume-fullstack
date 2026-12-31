<script setup lang="ts">
import { normalizeApiError } from '@rs/common'
import { uploadFiles } from '~/apis/files'
import { createUserApi, type MyProfile, type ProfileUpdateInput } from '#layers/settings/app/apis/user'
import ProfileResumeBrand from '../../components/ProfileResumeBrand.vue'

/**
 * 个人资料。
 *
 * ## 为什么与简历配置分开
 *
 * 这一页改的是**账号本身**（用户名/邮箱/手机/头像），而打印预设改的是简历配置。
 * 混在一起会让"改个昵称"也要求配置权限，权限面就错了。
 *
 * ## 错误处理的分工
 *
 * - 客户端只做**体验**（必填、长度）
 * - 服务端才是**边界**：用户名 / 邮箱 / 手机都带 `@unique`，冲突由全局 Filter 把
 *   P2002 转成 409。当前响应没有可靠字段标识，显示表单级提示，不根据文案猜字段。
 */
definePageMeta({ middleware: ['auth'], title: '个人资料' })

const api = createUserApi()
const toast = useToast()
const { session, syncProfileIdentity, canUpdateAccount } = useAuthState()
const { hasPermission } = usePermission()

const {
  data: profile,
  error: readError,
  status: profileStatus,
  refresh,
} = await useAsyncData(
  () => `admin:user:me:${session.value?.userId}`,
  () => api.getMe(),
)

if (profile.value) syncProfileIdentity(profile.value)

/**
 * 仅在读取或普通保存成功时填充工作副本。
 * 头像响应独立更新基线中的头像，不能通过监听整份资料覆盖尚未保存的输入。
 */
function toProfileForm(value: MyProfile | null | undefined) {
  return {
    username: value?.username ?? '',
    nickname: value?.nickname ?? '',
    email: value?.email ?? '',
    phone: value?.phone ?? '',
  }
}

const form = reactive(toProfileForm(profile.value))
const reading = computed(() => profileStatus.value === 'pending')
const readErrorMessage = computed(() => (readError.value ? normalizeApiError(readError.value).message : ''))

const saving = ref(false)
/** 只有客户端明确知道的问题才落到字段；服务端通用冲突保留在表单级。 */
const fieldErrors = reactive<Record<string, string>>({})
const formError = shallowRef('')

/**
 * 首次读取失败后的显式恢复；没有成功基线前不允许资料或头像写入。
 * useAsyncData 将读取错误存入 error，refresh 返回并不代表请求成功。
 */
async function reloadProfile(): Promise<void> {
  if (saving.value || avatarUploading.value || reading.value) return
  await refresh()
  if (!readError.value && profile.value) {
    Object.assign(form, toProfileForm(profile.value))
    syncProfileIdentity(profile.value)
  }
}

function clearErrors(): void {
  formError.value = ''
  for (const key of Object.keys(fieldErrors)) {
    delete fieldErrors[key]
  }
}

/**
 * 展示保存失败，保留编辑内容。
 * 唯一冲突没有字段级契约，因此不能把邮箱/手机冲突误指到用户名。
 */
function mapServerError(problem: unknown): void {
  const normalized = normalizeApiError(problem)
  if (normalized.code === 409) {
    formError.value = '保存发生冲突，请检查用户名、邮箱或手机号是否已被占用；也可能是账号状态已变化。输入已保留。'
    return
  }

  toast.add({ title: '保存失败', description: normalized.message, color: 'error' })
}

async function save(): Promise<void> {
  if (!canUpdateAccount.value || saving.value || avatarUploading.value || reading.value) {
    return
  }
  clearErrors()
  const baseline = profile.value
  if (!baseline) {
    formError.value = '尚未读取到本人资料，请刷新后重试。'
    return
  }

  // 先规范化再比较，不能把读取时的 null 当成需要主动清空的更新。
  const username = form.username.trim().toLowerCase()
  const email = form.email.trim().toLowerCase()
  const nickname = form.nickname.trim() || null
  const phone = form.phone.trim() || null
  const input: ProfileUpdateInput = {}

  if (username !== (baseline.username ?? '').trim().toLowerCase()) {
    if (!username) fieldErrors.username = '暂不支持清空已有用户名'
    else input.username = username
  }
  if (email !== (baseline.email ?? '').trim().toLowerCase()) {
    if (!email) fieldErrors.email = '暂不支持清空已有邮箱'
    else input.email = email
  }
  if (nickname !== (baseline.nickname ?? null)) input.nickname = nickname
  if (phone !== (baseline.phone ?? null)) input.phone = phone

  if (Object.keys(fieldErrors).length > 0) return
  if (Object.keys(input).length === 0) {
    toast.add({ title: '没有需要保存的修改', color: 'info' })
    return
  }

  saving.value = true
  try {
    // PATCH 已返回完整安全投影；不再把随后一次 GET 失败误报成“保存失败”。
    const updated = await api.updateMe(input)
    profile.value = updated
    Object.assign(form, toProfileForm(updated))
    syncProfileIdentity(updated)
    toast.add({ title: '资料已保存', color: 'success' })
  } catch (problem) {
    mapServerError(problem)
  } finally {
    saving.value = false
  }
}

// ── 头像 ────────────────────────────────────────────────────────────
const avatarUploading = ref(false)
/** `UFileUpload` 的单选 v-model */
const avatarFiles = ref<File | null>(null)
const pendingAvatarUrl = shallowRef<string | null>(null)
const avatarSaveError = shallowRef('')

/**
 * 关联已上传的头像；失败保留地址供显式重试，不重复上传也不自动删除文件。
 * 只消费头像与更新时间，普通字段的已知基线和当前编辑都保持原值。
 */
async function persistAvatar(): Promise<void> {
  if (!canUpdateAccount.value || !pendingAvatarUrl.value || !profile.value) return
  try {
    const updated = await api.updateMe({ avatar: pendingAvatarUrl.value })
    profile.value = { ...profile.value, avatar: updated.avatar, updatedAt: updated.updatedAt }
    syncProfileIdentity(updated)
    pendingAvatarUrl.value = null
    avatarSaveError.value = ''
    toast.add({ title: '头像已更新', color: 'success' })
  } catch (problem) {
    avatarSaveError.value = normalizeApiError(problem).message
    toast.add({ title: '头像保存失败', description: avatarSaveError.value, color: 'error' })
  }
}

/**
 * 重试仅发送 avatar PATCH，沿用上传/关联互斥状态；普通输入仍允许继续编辑。
 */
async function retryAvatarSave(): Promise<void> {
  if (
    !canUpdateAccount.value ||
    avatarUploading.value ||
    saving.value ||
    reading.value ||
    !profile.value ||
    !pendingAvatarUrl.value
  )
    return
  avatarUploading.value = true
  try {
    await persistAvatar()
  } finally {
    avatarUploading.value = false
  }
}

/**
 * 选中即上传，成功后**直接把新地址写回账号**（替换原头像）。
 *
 * 上传走通用接口（`POST /api/upload/files` + `purpose=avatar`），
 * 它本来就是为了"不同用途传不同目录"设计的 —— 不为头像另开一个端点。
 */
async function onAvatarPicked(value: File | null | undefined): Promise<void> {
  const file = value
  if (!canUpdateAccount.value || !file || avatarUploading.value || saving.value || reading.value || !profile.value) {
    return
  }
  avatarUploading.value = true
  try {
    const [uploaded] = await uploadFiles(file, { purpose: 'avatar' })
    if (!uploaded) {
      throw new Error('上传没有返回文件')
    }
    // `originalFilePath` 是服务端返回的公开 URL（新旧命名的历史包袱，见 apis/files.ts）
    pendingAvatarUrl.value = uploaded.originalFilePath
    avatarSaveError.value = ''
    await persistAvatar()
  } catch (problem) {
    toast.add({ title: '头像上传失败', description: normalizeApiError(problem).message, color: 'error' })
  } finally {
    avatarUploading.value = false
    avatarFiles.value = null
  }
}

const displayName = computed(
  () => profile.value?.nickname || profile.value?.username || profile.value?.email || '未命名用户',
)
</script>

<template>
  <div class="flex max-w-2xl flex-col gap-6">
    <div>
      <h1 class="flex items-center gap-2 text-xl font-semibold tracking-tight text-highlighted">
        个人资料 <UBadge v-if="!canUpdateAccount" color="neutral" variant="subtle" label="只读" />
      </h1>
      <p class="mt-2 text-sm text-muted">头像、用户名、邮箱与手机号。用户名 / 邮箱 / 手机号在系统内唯一。</p>
    </div>

    <div v-if="readError" role="alert" class="rounded-lg border border-error/30 bg-error/5 p-4 text-sm text-error">
      <p class="font-medium">资料读取失败</p>
      <p class="mt-1">{{ readErrorMessage }}</p>
      <UButton
        class="mt-3"
        label="重新读取资料"
        color="neutral"
        variant="outline"
        :loading="reading"
        :disabled="reading || saving || avatarUploading"
        @click="reloadProfile"
      />
    </div>

    <UCard>
      <div class="flex flex-wrap items-center gap-4">
        <UAvatar :src="profile?.avatar ?? undefined" :alt="displayName" size="3xl" />
        <div class="flex min-w-0 flex-1 flex-col gap-2">
          <p class="truncate text-sm font-medium text-highlighted">{{ displayName }}</p>
          <UFileUpload
            v-model="avatarFiles"
            accept="image/png,image/jpeg"
            :disabled="!canUpdateAccount || avatarUploading || saving || reading || !profile"
            :loading="avatarUploading"
            label="点击或拖入图片以更换头像"
            hint="支持 PNG / JPEG"
            class="w-full max-w-sm"
            @update:model-value="onAvatarPicked"
          />
          <div v-if="pendingAvatarUrl && avatarSaveError" role="alert" class="space-y-2 text-sm text-error">
            <p>图片已上传，但头像尚未保存。可重试保存头像，无需重新上传。</p>
            <p>{{ avatarSaveError }}</p>
            <UButton
              label="重试保存头像"
              color="neutral"
              variant="outline"
              :loading="avatarUploading"
              :disabled="!canUpdateAccount || avatarUploading || saving || reading || !profile"
              @click="retryAvatarSave"
            />
          </div>
        </div>
      </div>
    </UCard>

    <UCard>
      <UForm :state="form" class="flex flex-col gap-4" @submit="save">
        <UFormField label="用户名" name="username" :error="fieldErrors.username" hint="3–32 位，中文/字母/数字/下划线">
          <UInput
            v-model="form.username"
            :disabled="!canUpdateAccount || saving || reading || !profile"
            placeholder="例如：yuying"
            class="w-full"
          />
        </UFormField>

        <UFormField label="昵称" name="nickname" :error="fieldErrors.nickname" hint="留空则显示用户名">
          <UInput
            v-model="form.nickname"
            :disabled="!canUpdateAccount || saving || reading || !profile"
            placeholder="例如：阿英"
            class="w-full"
          />
        </UFormField>

        <UFormField label="邮箱" name="email" :error="fieldErrors.email" hint="已有邮箱暂不支持清空">
          <UInput
            v-model="form.email"
            :disabled="!canUpdateAccount || saving || reading || !profile"
            type="email"
            placeholder="you@example.com"
            class="w-full"
          />
        </UFormField>

        <UFormField label="手机号" name="phone" :error="fieldErrors.phone">
          <UInput
            v-model="form.phone"
            :disabled="!canUpdateAccount || saving || reading || !profile"
            placeholder="例如：13800138000"
            class="w-full"
          />
        </UFormField>

        <p v-if="formError" role="alert" class="text-sm text-error">{{ formError }}</p>

        <div class="flex justify-end">
          <UButton
            type="submit"
            :loading="saving"
            :disabled="!canUpdateAccount || avatarUploading || reading || !profile"
            label="保存"
          />
        </div>
      </UForm>
    </UCard>

    <ProfileResumeBrand v-if="profile && canUpdateAccount && hasPermission('Resume.Display:edit')" />
  </div>
</template>
