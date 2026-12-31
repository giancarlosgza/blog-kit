<script setup lang="ts">
import type { RankedRow } from '#admin/app/utils/stats'
import { deltaTone, formatDelta } from '#admin/shared/utils/post-analytics'
import { NuxtLink } from '#components'

/** Composables */
const { data, isLoading, errorMessage, refresh } = useTopPosts()

/** Computed */
const rows = computed<RankedRow[]>(() => (data.value?.posts ?? []).map(post => ({
  id: post.slug,
  label: post.title,
  count: post.views,
  to: `/posts/${post.slug}`,
  thumb: { imageURL: post.imageURL, color: post.color },
  delta: formatDelta(post.change),
  tone: deltaTone(post.change)
})))
</script>

<template>
  <AppStatsRankedCard
    :title="topTitle(rows.length, 'posts')"
    unit="Views"
    :rows="rows"
    has-thumbs
    :is-loading="isLoading"
    :error-message="errorMessage"
    empty-title="No post views yet"
    empty-subtitle="Published posts show up here once readers visit them."
    @retry="refresh()"
  >
    <template #footer>
      <div class="d-flex mt-2">
        <UiButton
          variant="text"
          size="sm"
          text="View all posts"
          icon-trailing
          :as="NuxtLink"
          to="/posts"
        >
          <template #icon>
            <UiIconMaterial icon-code="&#xe5cc;" />
          </template>
        </UiButton>
      </div>
    </template>
  </AppStatsRankedCard>
</template>
