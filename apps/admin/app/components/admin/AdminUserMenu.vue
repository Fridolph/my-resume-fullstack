<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { createUserApi } from '#layers/settings/app/apis/user'

/**
 * 侧栏底部的用户区。
 *
 * 数据来自 `useAuthState` 的真实会话（登录时写 cookie，刷新后由 `/auth/info` 恢复）；
 * 未登录时退化为「去登录」入口，不再显示写死的 mock 用户 ——
 * 否则界面会替一个不存在的账号打勾（admin 接入真实登录前的老问题）。
 */
interface UserMenuProps {
  collapsed?: boolean
}

const props = withDefaults(defineProps<UserMenuProps>(), { collapsed: false })

const { session, user, isAuthed, signOut, syncProfileIdentity } = useAuthState()
const { getMe } = createUserApi()

watch(
  () => session.value?.userId,
  async (userId, _, onCleanup) => {
    if (import.meta.server || !userId || session.value?.avatar !== undefined) return
    let current = true
    onCleanup(() => {
      current = false
    })
    const profile = await getMe().catch(() => null)
    if (current && profile && session.value?.avatar === undefined) syncProfileIdentity(profile)
  },
  { immediate: true },
)

const displayName = computed(() => user.value?.name ?? '未登录')
const displayEmail = computed(() => user.value?.email || (isAuthed.value ? '' : '点击登录'))

/** 退出 = 本地清空 + 跳登录页：令牌在 cookie 里，没有服务端会话要注销 */
async function handleSignOut() {
  signOut()
  await navigateTo('/login')
}

const items = computed<DropdownMenuItem[][]>(() => [
  // 第一组：用户信息（自定义 label slot）
  [{ type: 'label', slot: 'user' }],
  // 第二组：账号相关
  [
    {
      label: '个人资料',
      icon: 'i-lucide-user-round',
      to: '/settings/user',
    },
    { label: '系统设置', icon: 'i-lucide-settings-2', to: '/settings' },
  ],
  // 第三组：登录 / 退出（按当前会话状态二选一）
  [
    isAuthed.value
      ? { label: '退出系统', icon: 'i-lucide-log-out', color: 'error' as const, onSelect: handleSignOut }
      : { label: '登录系统', icon: 'i-lucide-log-in', to: '/login' },
  ],
])
</script>

<template>
  <UDropdownMenu
    :items="items"
    :content="{ side: props.collapsed ? 'right' : 'top', align: 'start' }"
    :ui="{ content: 'min-w-60' }"
  >
    <UButton
      :avatar="
        user
          ? { src: user.avatar, text: user.initials, alt: user.name }
          : { icon: 'i-lucide-user-round', alt: '未登录' }
      "
      color="neutral"
      variant="ghost"
      block
      :square="props.collapsed"
      :trailing-icon="props.collapsed ? undefined : 'i-lucide-chevrons-up-down'"
      :ui="{
        base: 'justify-start px-2 py-1.5 data-[state=open]:bg-elevated',
        leadingAvatar: 'size-8 shrink-0 border-0 ring-0',
        trailingIcon: 'text-dimmed',
      }"
    >
      <span v-if="!props.collapsed" class="flex min-w-0 flex-col items-start text-left">
        <span class="w-full truncate text-sm font-medium text-highlighted">{{ displayName }}</span>
        <span v-if="displayEmail" class="w-full truncate text-xs text-muted">{{ displayEmail }}</span>
      </span>
    </UButton>

    <template #user-label>
      <div class="flex items-center gap-2 py-0.5">
        <UAvatar
          :src="user?.avatar"
          :text="user?.initials"
          icon="i-lucide-user-round"
          :alt="displayName"
          class="size-8 shrink-0 border-0 ring-0"
        />
        <div class="flex min-w-0 flex-col">
          <span class="truncate text-sm font-semibold text-highlighted">{{ displayName }}</span>
          <span v-if="displayEmail" class="truncate text-xs text-muted">{{ displayEmail }}</span>
          <div v-if="session?.roleKeys.length" class="mt-1.5 flex flex-wrap gap-1" role="group" aria-label="角色">
            <UBadge
              v-for="role in session.roleKeys"
              :key="role"
              :label="role"
              color="primary"
              variant="subtle"
              size="xs"
              class="max-w-full wrap-anywhere"
            />
          </div>
        </div>
      </div>
    </template>
  </UDropdownMenu>
</template>
