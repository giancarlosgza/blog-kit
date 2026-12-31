import type { IFormCheck } from '#admin/app/utils/form-checks'

/** Tracks the fields a form still needs; their errors only show after a save attempt. */
export function useFormChecks(getChecks: () => IFormCheck[]) {
  /** Data */
  const hasTried = ref<boolean>(false)

  /** Computed */
  const pendingFields = computed(() => getChecks().filter(check => !check.isValid))
  const errors = computed<Record<string, string[]>>(() => hasTried.value
    ? Object.fromEntries(pendingFields.value.map(check => [check.id, [check.message]]))
    : {})

  /** Methods */
  function focusField(id: string) {
    const field = document.getElementById(id)
    // Centered so the sticky navbar and save bar never cover it
    field?.scrollIntoView({ block: 'center' })
    field?.focus({ preventScroll: true })
  }
  function validate(): boolean {
    const [firstPending] = pendingFields.value
    if (!firstPending)
      return true

    hasTried.value = true
    focusField(firstPending.id)
    return false
  }

  return {
    pendingFields,
    errors,
    validate
  }
}
