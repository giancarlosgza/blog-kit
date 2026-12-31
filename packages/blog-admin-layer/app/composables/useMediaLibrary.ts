import type { IMediaDeleteResponse, IMediaFile, IMediaListResponse, MediaUsageMap } from '#admin/shared/models/media'
import { isMediaInUse } from '#admin/shared/utils/media'

/** Uploaded files with where each one is used, the current selection and deletion. */
export function useMediaLibrary() {
  /** Data */
  const apiFetch = useApiFetch()
  const files = ref<IMediaFile[]>([])
  const usage = ref<MediaUsageMap>({})
  const scannedAt = ref<number | null>(null)
  const isLoading = ref<boolean>(true)
  const isDeleting = ref<boolean>(false)
  const error = ref<string | null>(null)
  const selected = ref<string[]>([])

  /** Computed */
  const totalBytes = computed<number>(() => files.value.reduce((sum, file) => sum + file.size, 0))
  const unusedFiles = computed<IMediaFile[]>(() => keepUnused(files.value))
  const selectedFiles = computed<IMediaFile[]>(() => {
    const paths = new Set(selected.value)
    return files.value.filter(file => paths.has(file.path))
  })
  const selectedUnused = computed<IMediaFile[]>(() => keepUnused(selectedFiles.value))

  /** Methods */
  function keepUnused(list: IMediaFile[]): IMediaFile[] {
    return list.filter(file => !isMediaInUse(file.path, usage.value))
  }
  function toggleSelected(path: string): void {
    selected.value = selected.value.includes(path)
      ? selected.value.filter(item => item !== path)
      : [...selected.value, path]
  }
  async function fetchMedia(): Promise<void> {
    isLoading.value = true
    error.value = null
    try {
      const response = await apiFetch<IMediaListResponse>('/api/media')
      files.value = response.files
      usage.value = response.usage
      scannedAt.value = response.scannedAt
      const known = new Set(response.files.map(file => file.path))
      selected.value = selected.value.filter(path => known.has(path))
    } catch (err: unknown) {
      console.log('Failed to load media:', err)
      error.value = workflowErrorMessage(err, 'Failed to load media.')
    } finally {
      isLoading.value = false
    }
  }
  /** Deletes the files; the server keeps any that a post started using since the last scan. */
  async function deleteFiles(targets: IMediaFile[]): Promise<{ deletedCount: number, inUseCount: number }> {
    isDeleting.value = true
    try {
      const { deleted, skipped } = await apiFetch<IMediaDeleteResponse>('/api/media', { method: 'DELETE', body: { paths: targets.map(file => file.path) } })
      const removed = new Set(deleted)
      files.value = files.value.filter(file => !removed.has(file.path))
      selected.value = selected.value.filter(path => !removed.has(path))
      return { deletedCount: deleted.length, inUseCount: skipped.filter(item => item.reason === 'in-use').length }
    } finally {
      isDeleting.value = false
    }
  }

  return {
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
  }
}
