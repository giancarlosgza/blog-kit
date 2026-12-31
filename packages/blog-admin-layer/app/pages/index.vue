<script setup lang="ts">
import type { BrandIcon } from '#admin/app/utils/brand-icons'
import type { DateRangePeriod } from '#admin/shared/types/stats/date-range'
import { getBrandIcon, getBrandIconClass } from '#admin/app/utils/brand-icons'

/** Interfaces */
interface ExternalToolLink {
  name: string
  purpose: string
  url: string
  icon: BrandIcon | 'blog'
}
interface DateRangeOption {
  label: string
  value: DateRangePeriod
}

/** Head */
const runtimeConfig = useRuntimeConfig()
const { blogName } = useAppConfig().admin
const { blogUrl } = useBlogUrl()
const route = useRoute()
const siteUrl = useAdminSiteUrl()

definePageMeta({
  pageTitle: 'Dashboard',
  middleware: ['auth']
})
useSeoMeta({
  title: 'Dashboard',
  description: `${blogName} admin dashboard.`,
  ogTitle: 'Dashboard',
  ogDescription: `${blogName} admin dashboard.`,
  ogUrl: siteUrl ? `${siteUrl}${route.path}` : undefined,
  twitterTitle: 'Dashboard',
  twitterDescription: `${blogName} admin dashboard.`,
  twitterCard: 'summary'
})
useHead({
  link: [
    {
      rel: 'canonical',
      href: siteUrl ? `${siteUrl}${route.path}` : route.path
    }
  ]
})

/** Data */
const currentPeriod = ref<DateRangePeriod>('30d')
const {
  isLoading,
  error,
  breakdownStats,
  browserBreakdown,
  referrerBreakdown,
  aggregateStats,
  timeStats,
  realtimeStats,
  channelBreakdown,
  countryBreakdown,
  referralLandingBreakdown,
  refresh: refreshStats
} = useAnalyticsStats(currentPeriod)

// Console links from env
const firebaseProjectId = String(runtimeConfig.public.vuefire?.config?.projectId || '')
const blogHostname = (() => {
  try {
    return new URL(blogUrl).hostname
  } catch {
    return ''
  }
})()
const plausibleSiteId = String(runtimeConfig.public.plausibleSiteId || '')
const plausibleOrigin = (() => {
  try {
    return new URL(String(runtimeConfig.public.plausibleBaseUrlV2 || runtimeConfig.public.plausibleBaseUrl)).origin
  } catch {
    return ''
  }
})()
const externalTools: ExternalToolLink[] = [
  {
    name: blogName,
    url: blogUrl,
    purpose: 'Public blog',
    icon: 'blog'
  },
  ...(firebaseProjectId
    ? [{
        name: 'Firebase Console',
        url: `https://console.firebase.google.com/u/0/project/${firebaseProjectId}/overview`,
        purpose: 'Backend',
        icon: 'firebase' as const
      }]
    : []),
  ...(blogHostname
    ? [{
        name: 'Search Console',
        url: `https://search.google.com/search-console?resource_id=sc-domain:${blogHostname}`,
        purpose: 'Search',
        icon: 'google' as const
      }]
    : []),
  ...(plausibleOrigin && plausibleSiteId
    ? [{
        name: 'Plausible Analytics',
        purpose: 'Traffic',
        url: `${plausibleOrigin}/${encodeURIComponent(plausibleSiteId)}`,
        icon: 'plausible' as const
      }]
    : [])
]

const dateRange = ref<DateRangeOption[]>([
  {
    label: 'Today',
    value: 'day'
  },
  {
    label: 'Last 7 days',
    value: '7d'
  },
  {
    label: 'Last 30 days',
    value: '30d'
  },
  {
    label: 'This month',
    value: 'month'
  },
  {
    label: 'Last 6 months',
    value: '6mo'
  },
  {
    label: 'Last 12 months',
    value: '12mo'
  },
  {
    label: 'All time',
    value: 'all'
  }
])

/** Computed */
const periodLabel = computed(() => dateRange.value.find(option => option.value === currentPeriod.value)?.label.toLowerCase())
const visitorPoints = computed(() => toVisitorPoints(timeStats.value ?? []))
const pageRows = computed(() => toPageRows(breakdownStats.value, blogUrl))
const referrerRows = computed(() => toReferrerRows(referrerBreakdown.value))
const landingRows = computed(() => toLandingRows(referralLandingBreakdown.value))
const countryRows = computed(() => toCountryRows(countryBreakdown.value))
const channelShares = computed(() => channelBreakdown.value.map(({ channel, visitors }) => ({
  name: channel || 'Direct / Unknown',
  count: toCount(visitors)
})))
const browserShares = computed(() => browserBreakdown.value.map(({ browser, visitors }) => ({
  name: browser || 'Unknown',
  count: toCount(visitors)
})))
</script>

<template>
  <div>
    <div class="container-fluid">
      <!-- Header -->
      <UiHeaderContent
        title="Dashboard"
        subtitle="Write boldly. Publish beautifully."
        view-transition-name="selected-headline"
      >
        <template #actions>
          <UiButtonGroup class="align-items-center">
            <UiInputCombobox
              id="date-range-select"
              v-model="currentPeriod"
              label="Date range"
              hide-label
              placeholder="Select a date range"
              option-label="label"
              option-value="value"
              :options="dateRange"
              size="sm"
              class="mb-0"
            />
            <UiButton
              text="Refresh"
              variant="filled"
              color="primary"
              rounded
              @click="refreshStats()"
            >
              <template #icon>
                <UiIconMaterial icon-code="&#xe5d5;" />
              </template>
            </UiButton>
          </UiButtonGroup>
        </template>
      </UiHeaderContent>

      <!-- Error -->
      <UiAlert
        v-if="error"
        :message="error ?? 'Something went wrong'"
        type="tonal"
        variant="danger"
        size="sm"
        custom-class="alert-contrast"
      />

      <!-- Overview -->
      <section>
        <UiSubheadingContent
          as="h2"
          title="Overview"
          :subtitle="`Traffic on ${blogHostname || blogName}, ${periodLabel}`"
        />
        <AppStatsAggregateCards
          :stats="aggregateStats"
          :realtime="realtimeStats"
          :period="currentPeriod"
          :is-loading="isLoading"
        />
        <AppStatsTimeChart
          :points="visitorPoints"
          :is-loading="isLoading"
        />
      </section>

      <!-- Content -->
      <section class="mt-section mt-section-lg">
        <UiSubheadingContent
          as="h2"
          title="Content"
          subtitle="What people open the most"
        >
          <template #actions>
            <div class="d-grid d-md-flex align-items-center gap-2">
              <span class="fs-3xs text-muted">Top posts</span>
              <AppStatsRangeChips />
            </div>
          </template>
        </UiSubheadingContent>
        <div class="d-grid grid-repeat-cols-md-2 gap-3">
          <AppStatsRankedCard
            :title="topTitle(pageRows.length, 'pages')"
            :rows="pageRows"
            :is-loading="isLoading"
            empty-title="No page data"
            empty-subtitle="Pages show up here once visitors explore the site."
          />
          <AppStatsTopPostsCard />
        </div>
      </section>

      <!-- Acquisition -->
      <section class="mt-section mt-section-lg">
        <UiSubheadingContent
          as="h2"
          title="Acquisition"
          subtitle="How visitors find the site"
        />
        <div class="d-grid grid-repeat-cols-md-2 grid-repeat-cols-xl-3 gap-3">
          <AppStatsShareCard
            title="Traffic channels"
            :items="channelShares"
            :limit="7"
            :is-loading="isLoading"
            is-tall
            empty-title="No traffic channel data"
          />
          <AppStatsRankedCard
            :title="topTitle(referrerRows.length, 'referrers')"
            :rows="referrerRows"
            :is-loading="isLoading"
            empty-title="No referrer data"
            empty-subtitle="Referrers show up here once other sites send visitors."
          />
          <AppStatsRankedCard
            title="Landing pages"
            :rows="landingRows"
            :is-loading="isLoading"
            empty-title="No landing pages"
            empty-subtitle="The first page of each visit shows up here."
          />
        </div>
      </section>

      <!-- Audience -->
      <section class="mt-section mt-section-lg">
        <UiSubheadingContent
          as="h2"
          title="Audience"
          subtitle="Who they are"
        />
        <div class="d-grid grid-repeat-cols-md-2 grid-repeat-cols-xl-3 gap-3">
          <AppStatsRankedCard
            :title="topTitle(countryRows.length, 'countries')"
            :rows="countryRows"
            :is-loading="isLoading"
            is-wide
            class="grid-span-col-xl-2"
            empty-title="No country data"
            empty-subtitle="Countries show up here once visitors arrive."
          />
          <AppStatsShareCard
            title="Browsers"
            :items="browserShares"
            :is-loading="isLoading"
            empty-title="No browser data"
          />
        </div>
      </section>

      <!-- Integrations -->
      <section class="mt-section mt-section-lg mb-5">
        <UiSubheadingContent
          as="h2"
          title="Integrations"
          subtitle="Open the tools behind the site"
        />
        <div class="d-grid grid-repeat-cols-2 grid-repeat-cols-md-4 gap-3">
          <UiCard
            v-for="tool in externalTools"
            :key="tool.name"
            variant="pane"
            :href="tool.url"
            class="h-100"
          >
            <template #body>
              <IncludeAppLogo
                v-if="tool.icon === 'blog'"
                type="icon"
                :width="32"
                :height="32"
                class="mb-3"
              />
              <UiIconSvg
                v-else
                :content="getBrandIcon(tool.icon)"
                :class="getBrandIconClass(tool.icon)"
                class="mb-3"
              />
              <p class="fs-3xs fw-600 mb-0">
                {{ tool.name }}
              </p>
              <p class="fs-3xs text-muted mb-0">
                {{ tool.purpose }}
              </p>
            </template>
          </UiCard>
        </div>
      </section>
    </div>
  </div>
</template>
