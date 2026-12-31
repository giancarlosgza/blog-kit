import type { IMediaFilters } from '#admin/app/utils/media-filters'
import type { IMediaFile, MediaUsageMap } from '#admin/shared/models/media'
import { applyMediaFilters, countMediaByFolder, emptyMediaFilters, hasActiveMediaFilters, mergeMediaFiltersQuery, parseMediaFilters } from '#admin/app/utils/media-filters'
import { isMediaInUse } from '#admin/shared/utils/media'

/** Media filters kept in the URL query, and the files they leave. */
export function useMediaFilters(files: Ref<IMediaFile[]>, usage: Ref<MediaUsageMap>) {
  /** Data */
  const route = useRoute()
  const router = useRouter()

  /** Computed */
  const filters = computed<IMediaFilters>(() => parseMediaFilters(route.query))
  const hasFilterActive = computed<boolean>(() => hasActiveMediaFilters(filters.value))
  const folderCounts = computed(() => countMediaByFolder(files.value))
  const filteredFiles = computed<IMediaFile[]>(() => applyMediaFilters(files.value, filters.value, usage.value))
  const folderFiles = computed<IMediaFile[]>(() => filters.value.folder ? files.value.filter(file => file.folder === filters.value.folder) : files.value)
  const usedCount = computed<number>(() => folderFiles.value.filter(file => isMediaInUse(file.path, usage.value)).length)
  const unusedCount = computed<number>(() => folderFiles.value.length - usedCount.value)
  const search = filterModel('q')
  const folder = filterModel('folder')
  const usageFilter = filterModel('usage')
  const sort = filterModel('sort')
  const view = filterModel('view')

  /** Methods */
  function filterModel<K extends keyof IMediaFilters>(key: K) {
    return computed<IMediaFilters[K]>({
      get: () => filters.value[key],
      set: value => setFilters({ ...filters.value, [key]: value })
    })
  }
  function setFilters(next: IMediaFilters): void {
    router.replace({ query: mergeMediaFiltersQuery(route.query, next) })
  }
  function clearFilters(): void {
    setFilters(emptyMediaFilters(filters.value.view))
  }

  return {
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
  }
}
