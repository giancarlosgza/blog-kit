<script setup lang="ts">
import type { IDialogDisplay } from '@colorffy/ui'
import type { IFormCheck } from '#admin/app/utils/form-checks'

/** Interfaces */
interface IProps {
  formId: string
  pendingFields?: IFormCheck[]
  /** Fields that don't stop a save, shown as a reminder. */
  missingFields?: string[]
  /** Leave it out on a create page. */
  changedCount?: number | null
  submitLabel?: string
  optionsLabel?: string
  isLoading?: boolean
  disabled?: boolean
}
interface IEmits {
  discard: []
}

/** Props */
const props = withDefaults(defineProps<IProps>(), {
  pendingFields: () => [],
  missingFields: () => [],
  changedCount: null,
  submitLabel: 'Save changes',
  optionsLabel: 'More options',
  isLoading: false,
  disabled: false
})

/** Emit */
const emit = defineEmits<IEmits>()

/** Constants */
// Tooltips close on click by default, so a tap on a phone would never show one
const TOOLTIP_HIDE_TRIGGERS = ['hover', 'focus']

/** Data */
const discardDialog = ref<IDialogDisplay | null>(null)

/** Composables */
const { isMobile } = useAppBreakpoints()

/** Computed */
const isCreating = computed(() => props.changedCount === null)
const hasChanges = computed(() => Boolean(props.changedCount))
const isBusy = computed(() => props.isLoading || props.disabled)
const title = computed(() => {
  const pending = props.pendingFields.length
  if (pending)
    return `${countFields(pending)} to complete`
  if (isCreating.value)
    return 'Ready to create'
  return hasChanges.value ? 'Unsaved changes' : 'No changes yet'
})
const detail = computed(() => (hasChanges.value && !props.pendingFields.length
  ? `${countFields(props.changedCount ?? 0)} edited`
  : ''))
const hint = computed(() => {
  if (props.pendingFields.length)
    return props.pendingFields.map(field => field.label).join(', ')
  return props.missingFields.length ? `Missing: ${props.missingFields.join(', ')}` : ''
})

/** Methods */
function countFields(count: number): string {
  return `${count} ${count === 1 ? 'field' : 'fields'}`
}
function onConfirmDiscard(): void {
  emit('discard')
  discardDialog.value?.closeDialog()
}
</script>

<template>
  <div class="form-save-bar">
    <!-- Status -->
    <div class="d-flex align-items-center gap-1">
      <div
        class="form-save-bar-status"
        role="status"
      >
        <strong>{{ title }}</strong>
        <span v-if="detail">{{ detail }}</span>
      </div>
      <UiButtonTooltip
        v-if="hint"
        :id="`${props.formId}-hint`"
        type="button"
        variant="text"
        size="sm"
        icon
        rounded
        :tooltip-text="hint"
        :aria-label="hint"
        :hide-triggers="TOOLTIP_HIDE_TRIGGERS"
      >
        <template #icon>
          <UiIconMaterial
            icon-code="&#xe88e;"
            class="text-warning"
          />
        </template>
      </UiButtonTooltip>
    </div>

    <!-- Actions -->
    <div class="form-save-bar-actions">
      <UiButton
        v-if="hasChanges"
        type="button"
        variant="text"
        text="Discard"
        rounded
        :disabled="isBusy"
        @click="discardDialog?.showDialog()"
      />
      <UiButtonGroup connected>
        <UiButton
          type="submit"
          :form="props.formId"
          variant="filled"
          :text="isCreating ? 'Create' : props.submitLabel"
          :rounded="!$slots.options"
          :loading="props.isLoading"
          :disabled="isBusy || (!isCreating && !hasChanges)"
        />
        <UiButtonMenu
          v-if="$slots.options"
          :id="`${props.formId}-options`"
          variant="filled"
          icon
          placement="top-end"
          :tooltip-text="props.optionsLabel"
          :aria-label="props.optionsLabel"
          :disabled="isBusy"
          :is-mobile="isMobile"
        >
          <template #icon>
            <UiIconMaterial icon-code="&#xe5cf;" />
          </template>
          <template #menu>
            <slot name="options" />
          </template>
        </UiButtonMenu>
      </UiButtonGroup>
    </div>

    <!-- Dialogs -->
    <UiConfirmModal
      ref="discardDialog"
      title="Discard changes?"
      message="Everything goes back to the last saved version."
      confirm-label="Yes, discard"
      cancel-label="Keep editing"
      @confirm="onConfirmDiscard"
    />
  </div>
</template>
