<script setup lang="ts">
import type { UiAlertToast } from '@colorffy/ui'
import type { AdminRole } from '#admin/shared/models/admin'
import { useToast } from '@colorffy/ui'
import { NuxtLink } from '#components'

/** Interfaces */
interface INavItem {
  id: string
  tooltipText: string
  name: string
  icon: string
  routeName: { name: string }
  badge?: number
}
interface INavGroup {
  id: string
  text: string
  items: INavItem[]
}

/** Composables */
const route = useRoute()
const router = useRouter()
const user = useCurrentUser()
const auth = useFirebaseAuth()!
const { organization } = useAppConfig().admin
const sidebarCollapse = useState<boolean>('sidebarCollapse', () => false)
const adminRole = useState<AdminRole | null>('adminRole', () => null)
const { count: reviewCount, refresh: refreshReviewCount } = useReviewQueueCount()

/** Data */
const toast = ref<InstanceType<typeof UiAlertToast> | null>(null)
const { onToastMessage } = useToast(toast)

/** Computed */
const isAdmin = computed(() => adminRole.value === 'admin')
const userName = computed(() => user.value?.displayName || 'User')
const userEmail = computed(() => user.value?.email || null)
const navGroups = computed<INavGroup[]>(() => [
  {
    id: 'content',
    text: 'Content',
    items: [
      {
        id: 'posts-link',
        tooltipText: 'Posts',
        name: 'Posts',
        icon: '&#xef42;',
        routeName: { name: 'posts' }
      },
      ...(isAdmin.value
        ? [{
            id: 'reviews-link',
            tooltipText: reviewCount.value ? `Reviews, ${reviewCount.value} waiting` : 'Reviews',
            name: 'Reviews',
            icon: '&#xe8b5;',
            routeName: { name: 'reviews' },
            badge: reviewCount.value
          }]
        : []),
      {
        id: 'post-ideas-link',
        tooltipText: 'Post ideas with AI',
        name: 'Post ideas',
        icon: '&#xe65f;',
        routeName: { name: 'ai-recommendations' }
      },
      {
        id: 'media-link',
        tooltipText: 'Media',
        name: 'Media',
        icon: '&#xe3f4;',
        routeName: { name: 'media' }
      },
      {
        id: 'tags-link',
        tooltipText: 'Tags',
        name: 'Tags',
        icon: '&#xe892;',
        routeName: { name: 'tags' }
      },
      {
        id: 'authors-link',
        tooltipText: 'Authors',
        name: 'Authors',
        icon: '&#xe7ef;',
        routeName: { name: 'authors' }
      }
    ]
  },
  ...(isAdmin.value
    ? [{
        id: 'settings',
        text: 'Settings',
        items: [
          {
            id: 'blog-settings-link',
            tooltipText: 'Blog name, branding and colors',
            name: 'Blog',
            icon: '&#xe8b8;',
            routeName: { name: 'settings' }
          },
          {
            id: 'admins-link',
            tooltipText: 'Admins',
            name: 'Admins',
            icon: '&#xef3d;',
            routeName: { name: 'admin-users' }
          }
        ]
      }]
    : [])
])

/** Watch */
watch([isAdmin, () => route.path], ([admin]) => {
  if (admin && import.meta.client)
    refreshReviewCount()
}, { immediate: true })

/** Methods */
function handleSignOut(): void {
  auth.signOut()
    .then(() => router.push({ name: 'auth-login' }))
    .catch((err) => {
      onToastMessage('danger', `Sign out failed: ${err.message || 'An error occurred while signing out. Please try again.'}`)
    })
}
</script>

<template>
  <UiSidebar
    v-model:open="sidebarCollapse"
    bordered
    :rail="sidebarCollapse"
  >
    <!-- Header -->
    <template #header>
      <IncludeAppLogo
        :width="192"
        :height="192"
        type="icon"
      />
      <UiSidebarDropdown
        :title="organization"
        subtitle="Blog Admin"
        :interactive="false"
      />
      <UiSidebarToggle
        :collapsed="sidebarCollapse"
        @toggle="sidebarCollapse = !sidebarCollapse"
      />
    </template>

    <!-- Body  -->
    <template #body>
      <!-- General -->
      <UiSidebarGroup class="mt-2">
        <UiSidebarLink
          id="dashboard-link"
          :as="NuxtLink"
          :to="{ name: 'index' }"
          text="Dashboard"
          icon="&#xe66b;"
          tooltip-text="Dashboard"
          tooltip-placement="right-start"
        />
      </UiSidebarGroup>

      <!-- Groups -->
      <UiSidebarGroup
        v-for="group in navGroups"
        :key="group.id"
        :text="group.text"
        :tooltip-text="group.text"
        collapsible
      >
        <UiSidebarLink
          v-for="link in group.items"
          :id="link.id"
          :key="link.id"
          :as="NuxtLink"
          :to="link.routeName"
          :text="link.name"
          :icon="link.icon"
          :tooltip-text="link.tooltipText"
          tooltip-placement="right-start"
          child
        >
          <template
            v-if="link.badge"
            #badge
          >
            <UiBadge
              :text="String(link.badge)"
              :max="99"
              variant="tonal"
              color="secondary"
              size="sm"
            />
          </template>
        </UiSidebarLink>
      </UiSidebarGroup>
    </template>

    <!-- Footer -->
    <template #footer>
      <UiSidebarDropdown
        v-if="user"
        :title="userName"
        :subtitle="userEmail"
        placement="right-end"
      >
        <template #leading>
          <UiAvatar
            :src="user.photoURL || undefined"
            :initials="getInitials(userName)"
            alt=""
            size="navbar"
          />
        </template>
        <UiButtonMenuItem
          item-text="Account"
          icon="&#xe853;"
          @click="router.push({ name: 'account' })"
        />
        <UiButtonMenuDivider />
        <UiButtonMenuItem
          item-text="Sign out"
          icon="&#xe879;"
          is-destructive
          @click="handleSignOut"
        />
      </UiSidebarDropdown>
    </template>

    <!-- Toast -->
    <UiAlertToast ref="toast" />
  </UiSidebar>
</template>
