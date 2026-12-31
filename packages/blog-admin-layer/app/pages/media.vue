<script setup lang="ts">
import type { UiAlertToast } from '@colorffy/ui'
import type AppMediaDeleteDialog from '#admin/app/components/app/media/MediaDeleteDialog.vue'
import type AppMediaDetailSheet from '#admin/app/components/app/media/MediaDetailSheet.vue'
import type AppMediaUploadDialog from '#admin/app/components/app/media/MediaUploadDialog.vue'
import type { AdminRole } from '#admin/shared/models/admin'
import type { IMediaFile } from '#admin/shared/models/media'
import { useToast } from '@colorffy/ui'
import { formatBytes } from '#admin/shared/utils/media'

/** Head */
const { blogName } = useAppConfig().admin
const route = useRoute()
const siteUrl = useAdminSiteUrl()

definePageMeta({
  pageTitle: 'Media',
  middleware: ['auth']
})
useSeoMeta({
  title: 'Media',
  description: `Browse and clean up ${blogName} images.`,
  ogTitle: 'Media',
  ogDescription: `Browse and clean up ${blogName} images.`,
  ogUrl: siteUrl ? `${siteUrl}${route.path}` : undefined,
  twitterTitle: 'Media',
  twitterDescription: `Browse and clean up ${blogName} images.`,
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
const adminRole = useState<AdminRole | null>('adminRole', () => null)
const activeFile = ref<IMediaFile | null>(null)
const pendingDelete = ref<IMediaFile[]>([])
const detailSheet = useTemplateRef<InstanceType<typeof AppMediaDetailSheet>>('detailSheet')
const deleteDialog = useTemplateRef<InstanceType<typeof AppMediaDeleteDialog>>('deleteDialog')
const uploadDialog = useTemplateRef<InstanceType<typeof AppMediaUploadDialog>>('uploadDialog')

/** Composables */
const toast = ref<InstanceType<typeof UiAlertToast> | null>(null)
const { onToastMessage } = useToast(toast)
const { formatDate } = useAdminDateFormat()
const {
  files,
  usage,
  scannedAt,
  isLoading,
  isDeleting,
  error,
  selected,
  totalBytes,
  unusedFiles,
  selectedFiles,
  selectedUnused,
  keepUnused,
  toggleSelected,
  fetchMedia,
  deleteFiles
} = useMediaLibrary()
const {
  hasFilterActive,
  folderCounts,
  filteredFiles,
  usedCount,
  unusedCount,
  search,
  folder,
  usageFilter,
  sort,
  view,
  clearFilters
} = useMediaFilters(files, usage)

/** Computed */
const isAdmin = computed<boolean>(() => adminRole.value === 'admin')
const hasNoFiles = computed<boolean>(() => !isLoading.value && !error.value && !files.value.length)
const hasLoadError = computed<boolean>(() => !isLoading.value && !!error.value && !files.value.length)
const hasNoMatches = computed<boolean>(() => !isLoading.value && files.value.length > 0 && !filteredFiles.value.length)
const activeUsages = computed(() => activeFile.value ? usage.value[activeFile.value.path] ?? [] : [])
const headerSubtitle = computed<string>(() => !files.value.length && (isLoading.value || error.value)
  ? 'Images uploaded to the blog'
  : `${files.value.length} ${files.value.length === 1 ? 'file' : 'files'} · ${formatBytes(totalBytes.value)}`)
const scanSummary = computed<string>(() => {
  const scanned = scannedAt.value ? ` · usage scanned ${formatDate(scannedAt.value)}` : ''
  return `${unusedCount.value} unused ${unusedCount.value === 1 ? 'file' : 'files'}${scanned}`
})

/** Lifecycle */
onMounted(() => fetchMedia())

/** Methods */
function openFile(file: IMediaFile): void {
  activeFile.value = file
  detailSheet.value?.showDialog()
}
function openUpload(): void {
  uploadDialog.value?.showDialog(folder.value)
}
function askDelete(targets: IMediaFile[]): void {
  pendingDelete.value = keepUnused(targets)
  if (pendingDelete.value.length)
    deleteDialog.value?.showDialog()
}
function askDeleteFile(file: IMediaFile): void {
  detailSheet.value?.closeDialog()
  askDelete([file])
}
async function copyText(text: string, message: string): Promise<void> {
  try {
    await navigator.clipboard.writeText(text)
    onToastMessage('success', message)
  } catch (err: unknown) {
    console.log('Clipboard copy failed:', err)
    onToastMessage('danger', 'Could not copy to the clipboard.')
  }
}
function copySelectedUrls(): void {
  const urls = selectedFiles.value.map(file => file.url).filter(Boolean)
  if (!urls.length) {
    onToastMessage('warning', 'The selected files have no download URLs.')
    return
  }
  copyText(urls.join('\n'), `Copied ${urls.length} ${urls.length === 1 ? 'URL' : 'URLs'}`)
}
async function onUploaded(): Promise<void> {
  onToastMessage('success', 'Image uploaded')
  await fetchMedia()
}
async function confirmDelete(): Promise<void> {
  if (!pendingDelete.value.length)
    return

  try {
    const { deletedCount, inUseCount } = await deleteFiles(pendingDelete.value)
    deleteDialog.value?.closeDialog()
    pendingDelete.value = []
    const note = inUseCount ? ` · ${inUseCount} now in use, kept` : ''
    onToastMessage(inUseCount ? 'warning' : 'success', `Deleted ${deletedCount} ${deletedCount === 1 ? 'file' : 'files'}${note}`)
    if (inUseCount)
      await fetchMedia()
  } catch (err: unknown) {
    console.log('Failed to delete media:', err)
    deleteDialog.value?.closeDialog()
    onToastMessage('danger', workflowErrorMessage(err, 'Failed to delete files.'))
    await fetchMedia()
  }
}
</script>

<template>
  <div class="container-fluid mb-5">
    <!-- Header -->
    <UiHeaderContent
      title="Media"
      :subtitle="headerSubtitle"
      hide-actions-when-narrow
      view-transition-name="selected-headline"
    >
      <template #actions>
        <UiButtonGroup connected>
          <UiButton
            v-if="isAdmin"
            variant="tonal"
            color="danger"
            :text="`Delete unused (${unusedFiles.length})`"
            :disabled="!unusedFiles.length || isLoading"
            @click="askDelete(unusedFiles)"
          >
            <template #icon>
              <UiIconMaterial icon-code="&#xe872;" />
            </template>
          </UiButton>
          <UiButton
            variant="filled"
            text="Upload"
            @click="openUpload"
          >
            <template #icon>
              <UiIconMaterial icon-code="&#xe2c6;" />
            </template>
          </UiButton>
        </UiButtonGroup>
      </template>
    </UiHeaderContent>

    <!-- Error -->
    <UiAlert
      v-if="error && !hasLoadError"
      type="tonal"
      variant="danger"
      size="sm"
      :message="error"
      class="mb-3"
    />
    <div
      v-if="hasLoadError"
      class="mt-section mt-section-xl"
    >
      <UiEmpty
        title="Couldn’t load media"
        :subtitle="error ?? undefined"
        icon-code="&#xe000;"
      >
        <template #action>
          <UiButtonGroup class="justify-content-center">
            <UiButton
              variant="tonal"
              color="primary"
              text="Try again"
              class="btn-cta"
              @click="fetchMedia"
            >
              <template #icon>
                <UiIconMaterial icon-code="&#xe863;" />
              </template>
            </UiButton>
          </UiButtonGroup>
        </template>
      </UiEmpty>
    </div>

    <!-- Empty state -->
    <div
      v-else-if="hasNoFiles"
      class="mt-section mt-section-xl"
    >
      <UiEmpty
        title="No media yet"
        subtitle="Images uploaded from posts, authors and branding show up here."
        icon-code="&#xe3f4;"
      >
        <template #action>
          <UiButtonGroup class="justify-content-center">
            <UiButton
              variant="tonal"
              color="primary"
              text="Upload image"
              class="btn-cta"
              @click="openUpload"
            >
              <template #icon>
                <UiIconMaterial icon-code="&#xe2c6;" />
              </template>
            </UiButton>
          </UiButtonGroup>
        </template>
      </UiEmpty>
    </div>

    <!-- Library -->
    <div
      v-else
      class="media-layout"
    >
      <AppMediaFolders
        v-model:folder="folder"
        :counts="folderCounts"
      />

      <UiCard
        variant="pane"
        class="media-content"
      >
        <template #body>
          <div class="d-grid gap-3">
            <AppMediaToolbar
              v-model:search-query-keyword="search"
              v-model:usage-query-keyword="usageFilter"
              v-model:sort-by-query-keyword="sort"
              v-model:view-query-keyword="view"
              :used-count="usedCount"
              :unused-count="unusedCount"
              :has-filter-active="hasFilterActive"
              @clear-all="clearFilters"
            />
            <div class="d-flex align-items-center justify-content-between gap-2">
              <UiBaseSkeleton
                v-if="isLoading && !files.length"
                size="sm"
                width="14rem"
              />
              <p
                v-else
                class="fs-3xs text-muted mb-0"
              >
                {{ scanSummary }}
              </p>
              <UiButtonTooltip
                variant="text"
                icon
                rounded
                size="sm"
                custom-class="text-neutral"
                tooltip-text="Rescan usage"
                aria-label="Reload files and rescan usage"
                :loading="isLoading"
                :disabled="isLoading"
                @click="fetchMedia"
              >
                <template #icon>
                  <UiIconMaterial icon-code="&#xe863;" />
                </template>
              </UiButtonTooltip>
            </div>

            <UiEmpty
              v-if="hasNoMatches"
              title="No files match these filters"
              subtitle="Try another search or folder, or clear the filters to see every file."
              icon-code="&#xe3f4;"
            >
              <template #action>
                <UiButtonGroup class="justify-content-center">
                  <UiButton
                    variant="tonal"
                    color="primary"
                    text="Clear filters"
                    class="btn-cta"
                    @click="clearFilters"
                  >
                    <template #icon>
                      <UiIconMaterial icon-code="&#xe0b8;" />
                    </template>
                  </UiButton>
                </UiButtonGroup>
              </template>
            </UiEmpty>
            <AppMediaTable
              v-else-if="view === 'list'"
              v-model:selected="selected"
              :files="filteredFiles"
              :usage="usage"
              :is-loading="isLoading"
              @open="openFile"
            />
            <AppMediaGrid
              v-else
              :files="filteredFiles"
              :usage="usage"
              :selected="selected"
              :is-loading="isLoading"
              @open="openFile"
              @toggle="toggleSelected"
            />
          </div>
        </template>
      </UiCard>
    </div>

    <!-- Selection -->
    <AppMediaSelectionBar
      :count="selected.length"
      :deletable-count="selectedUnused.length"
      :can-delete="isAdmin"
      @copy="copySelectedUrls"
      @delete="askDelete(selectedUnused)"
      @clear="selected = []"
    />

    <!-- FAB -->
    <div class="fab-group">
      <UiButton
        v-if="!selected.length"
        variant="gradient"
        custom-class="btn-fab fab-mobile"
        aria-label="Upload image"
        @click="openUpload"
      >
        <template #icon>
          <UiIconMaterial icon-code="&#xe2c6;" />
        </template>
      </UiButton>
      <UiButton
        v-else-if="isAdmin"
        variant="filled"
        color="danger"
        custom-class="btn-fab fab-mobile"
        :aria-label="selectedUnused.length ? `Delete ${selectedUnused.length} selected ${selectedUnused.length === 1 ? 'file' : 'files'}` : 'Every selected file is in use'"
        :disabled="!selectedUnused.length"
        @click="askDelete(selectedUnused)"
      >
        <template #icon>
          <UiIconMaterial icon-code="&#xe872;" />
        </template>
      </UiButton>
    </div>

    <!-- Dialogs -->
    <AppMediaDetailSheet
      ref="detailSheet"
      :file="activeFile"
      :usages="activeUsages"
      :can-delete="isAdmin"
      :is-deleting="isDeleting"
      @copy="copyText($event, 'URL copied')"
      @delete="askDeleteFile"
    />
    <AppMediaDeleteDialog
      ref="deleteDialog"
      :files="pendingDelete"
      :is-loading="isDeleting"
      @confirm="confirmDelete"
    />
    <AppMediaUploadDialog
      ref="uploadDialog"
      @uploaded="onUploaded"
    />

    <!-- Toast -->
    <UiAlertToast ref="toast" />
  </div>
</template>
