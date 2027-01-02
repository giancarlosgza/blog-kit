<script setup lang="ts">
import type { IBlogLink } from '#blog-site/app/app.config'
import { NuxtLink } from '#components'

/** Composables */
const brand = useAppConfig().blog
const { blogName, blogDescription } = useBlogBrand()
const appVersion = useAppVersion()
const { blogPath } = useBlogPath()
const { t } = useBlogLabels()

/** State */
const showCookiesBanner = useState<boolean>('show-cookies-banner', () => false)

/** Computed */
const footerLinks = computed((): IBlogLink[] => brand.footerLinks)
const currentYear = computed(() => new Date().toLocaleDateString('en-US', { year: 'numeric', timeZone: brand.timeZone }))

/** Methods */
function openCookiesBanner(): void {
  showCookiesBanner.value = true
}
function handleCookiesBannerKeydown(event: KeyboardEvent): void {
  if (event.key === 'Enter' || event.key === ' ') {
    event.preventDefault()
    openCookiesBanner()
  }
}
</script>

<template>
  <UiFooter :aria-label="t('siteFooter')">
    <!-- Brand -->
    <template #brand>
      <p class="subtitle-1 fw-600 mb-1">
        {{ blogName }}
      </p>
      <p
        v-if="blogDescription"
        class="subtitle-2 text-muted mb-0"
      >
        {{ blogDescription }}
      </p>
    </template>

    <!-- Links -->
    <nav :aria-label="t('footer')">
      <UiFooterGroup :title="t('blog')">
        <UiFooterItem
          :as="NuxtLink"
          :to="{ name: 'blog' }"
          :text="t('articles')"
        />
        <UiFooterItem
          :href="blogPath('/rss.xml')"
          :text="t('rss')"
        />
        <template
          v-for="link in footerLinks"
          :key="link.text"
        >
          <UiFooterItem
            v-if="link.to"
            :as="NuxtLink"
            :to="link.to"
            :text="link.text"
          />
          <UiFooterItem
            v-else
            :href="link.href"
            :text="link.text"
          />
        </template>
      </UiFooterGroup>
    </nav>

    <!-- Bottom -->
    <template #bottom>
      <nav
        class="d-flex flex-wrap gap-3"
        :aria-label="t('legalInformation')"
      >
        <UiFooterItem
          v-if="brand.legal.cookiesUrl"
          :href="brand.legal.cookiesUrl"
          :text="t('cookies')"
        />
        <UiFooterItem
          :text="t('cookieSettings')"
          role="button"
          tabindex="0"
          :aria-label="t('manageCookieSettings')"
          @click="openCookiesBanner"
          @keydown="handleCookiesBannerKeydown"
        />
      </nav>
      <p class="caption text-muted mb-0">
        &copy;{{ currentYear }} {{ blogName }} v{{ appVersion }}
      </p>
    </template>
  </UiFooter>
</template>
