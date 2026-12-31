/** Compares a form with its last saved version. `read` returns the editable fields, `restore` puts them back. */
export function useFormChanges<T extends object>(read: () => T, restore: (saved: T) => void) {
  /** Data */
  const saved = shallowRef<T>(copy(read()))

  /** Computed */
  const changedCount = computed(() => countChangedFields(saved.value, read()))

  /** Methods */
  function copy(value: T): T {
    return JSON.parse(JSON.stringify(value)) as T
  }
  function takeSnapshot(): T {
    return copy(read())
  }
  /** Pass the snapshot taken before an async save, so edits made meanwhile stay unsaved. */
  function markSaved(snapshot: T = takeSnapshot()): void {
    saved.value = snapshot
  }
  function discardChanges(): void {
    restore(copy(saved.value))
  }

  return {
    changedCount,
    takeSnapshot,
    markSaved,
    discardChanges
  }
}
