<script setup lang="ts">
import type { IRecommendationChip } from '#admin/app/composables/useRecommendationsAi'
import type { ISafetyRating } from '#admin/shared/models/gemini'
import type { IRecommendationItem, IRecommendationPin, IRecommendationRun, IRecommendationTurn, RecommendationKind } from '#admin/shared/models/recommendation'
import { getRecommendationTurns } from '#admin/app/utils/recommendation-turns'

/** Interfaces */
interface IProps {
  activeRun: IRecommendationRun | null
  isLoadingRuns: boolean
  isRunning: boolean
  isPending: boolean
  isHistoryOpen: boolean
  pendingPrompt: string
  chips: IRecommendationChip[]
  placeholder: string
  pinnedIds: string[]
  errorMessage: string | null
  safetyRatings: ISafetyRating[] | null
}
interface IEmits {
  toggleHistory: []
  newChat: []
  togglePin: [pin: IRecommendationPin]
  submit: [text: string, kind: RecommendationKind]
}

/** Props */
const props = defineProps<IProps>()

/** Emit */
const emit = defineEmits<IEmits>()

/** Models */
const draft = defineModel<string>('draft', { default: '' })

/** Composables */
const { models } = useGeminiAi()
const selectedModel = useGeminiModel()
const { formatDate } = useAdminDateFormat()
const { isMobile } = useAppBreakpoints()

/** Constants */
const RUN_LABELS = ['Reading your tags and posts', 'Looking at trends', 'Writing the ideas']

/** Data */
const thread = useTemplateRef<HTMLElement>('thread')

/** Computed */
const turns = computed<IRecommendationTurn[]>(() => getRecommendationTurns(props.activeRun))
const runTitle = computed(() => {
  if (!props.activeRun)
    return 'New chat'
  const text = props.activeRun.prompt.trim()
  return text.length > 90 ? `${text.slice(0, 90)}…` : text
})
const runCaption = computed(() => {
  const latest = turns.value.at(-1)
  if (!latest)
    return 'Ask Gemini and the answer is saved for next time'
  return `${formatDate(latest.createdAt)} · ${latest.model}`
})
const request = computed<string>(() => draft.value.trim() || (props.activeRun ? '' : props.chips[0]?.prompt ?? ''))
const canSubmit = computed<boolean>(() => !props.isRunning && !!request.value)

/** Methods */
function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}
function pinId(item: IRecommendationItem): string {
  return `item:${item.name}`
}
function isPinned(item: IRecommendationItem): boolean {
  return props.pinnedIds.includes(pinId(item))
}
function onTogglePin(item: IRecommendationItem): void {
  emit('togglePin', { id: pinId(item), label: item.name, meta: `${capitalize(item.kind)} · ${item.when}`, source: 'item' })
}
function onSubmit(): void {
  if (!canSubmit.value)
    return
  emit('submit', request.value, 'recommendations')
}
function onPickChip(chip: IRecommendationChip): void {
  draft.value = draft.value === chip.prompt ? '' : chip.prompt
}

/** Watch */
// Opens a chat on its last question, and follows each new one
watch([
  () => props.activeRun?.id,
  () => turns.value.length,
  () => props.isPending
], () => {
  const container = thread.value
  const question = [...(container?.querySelectorAll('.recommendation-turn') ?? [])].at(-1)
  if (!container || !question)
    return
  const inset = Number.parseFloat(getComputedStyle(container).paddingBlockStart)
  container.scrollTop += question.getBoundingClientRect().top - container.getBoundingClientRect().top - inset
}, { flush: 'post' })
</script>

<template>
  <UiCard
    variant="pane"
    class="recommendations-chat"
  >
    <template #header>
      <div class="recommendations-chat-header">
        <div class="recommendations-chat-title">
          <UiIconTile
            icon-code="&#xe65f;"
            color="accent"
            size="sm"
          />
          <div class="recommendations-chat-title-text">
            <p class="fs-sm fw-500 mb-0 text-truncate">
              {{ runTitle }}
            </p>
            <p class="caption text-muted mb-0 text-truncate">
              {{ runCaption }}
            </p>
          </div>
        </div>
        <UiButtonGroup class="gap-1 flex-nowrap">
          <UiButtonTooltip
            id="recommendations-history"
            :variant="isHistoryOpen ? 'tonal' : 'text'"
            :color="isHistoryOpen ? 'secondary' : undefined"
            size="sm"
            icon
            rounded
            class="recommendations-history-toggle"
            :class="{ 'text-neutral': !isHistoryOpen }"
            tooltip-text="Saved chats"
            aria-label="Toggle saved chats"
            :aria-expanded="isHistoryOpen"
            @click="emit('toggleHistory')"
          >
            <template #icon>
              <UiIconMaterial icon-code="&#xe889;" />
            </template>
          </UiButtonTooltip>
          <UiButtonTooltip
            id="recommendations-new-chat"
            variant="text"
            size="sm"
            icon
            rounded
            class="text-neutral"
            tooltip-text="New chat"
            aria-label="Start a new chat"
            @click="emit('newChat')"
          >
            <template #icon>
              <UiIconMaterial icon-code="&#xe145;" />
            </template>
          </UiButtonTooltip>
        </UiButtonGroup>
      </div>
    </template>

    <template #body>
      <div
        ref="thread"
        class="recommendations-thread"
      >
        <template
          v-for="(turn, turnIndex) in turns"
          :key="`turn-${turnIndex}`"
        >
          <p class="recommendation-turn">
            {{ turn.prompt }}
          </p>
          <p
            v-if="turn.response.summary"
            class="fs-sm text-muted lh-md mb-0"
          >
            {{ turn.response.summary }}
          </p>
          <UiListGroup
            v-if="turn.response.items.length"
            variant="flush"
            size="sm"
            is-undecorated
          >
            <UiListItem
              v-for="(item, itemIndex) in turn.response.items"
              :key="item.name"
              :title="item.name"
              :text="`${capitalize(item.kind)} · ${item.when}`"
              has-actions
            >
              <template #media>
                <UiIconTile
                  color="secondary"
                  size="sm"
                  class="font-code fs-3xs"
                >
                  {{ item.kind.slice(0, 2).toUpperCase() }}
                </UiIconTile>
              </template>
              <template #list-action>
                <UiButtonTooltip
                  :id="`pin-${turnIndex}-${itemIndex}`"
                  :variant="isPinned(item) ? 'tonal' : 'text'"
                  :color="isPinned(item) ? 'secondary' : undefined"
                  size="sm"
                  icon
                  rounded
                  :class="{ 'text-neutral': !isPinned(item) }"
                  :tooltip-text="isPinned(item) ? 'Unpin' : 'Pin to plan'"
                  :aria-label="isPinned(item) ? `Unpin ${item.name}` : `Pin ${item.name} to the plan`"
                  :aria-pressed="isPinned(item)"
                  @click="onTogglePin(item)"
                >
                  <template #icon>
                    <UiIconMaterial icon-code="&#xe6aa;" />
                  </template>
                </UiButtonTooltip>
              </template>
            </UiListItem>
          </UiListGroup>
          <p
            v-else-if="turn.kind === 'analysis'"
            class="caption text-muted mb-0"
          >
            This chat is an analysis. Its verdicts are in the Coverage tab.
          </p>
        </template>

        <UiEmpty
          v-if="!turns.length && !isLoadingRuns && !isPending"
          title="Ask what to publish next"
          subtitle="Gemini answers with dated ideas and every chat is saved, so you never pay for the same question twice."
          icon-code="&#xe65f;"
        />

        <!-- Pending run -->
        <template v-if="isPending">
          <p class="recommendation-turn">
            {{ pendingPrompt }}
          </p>
          <AppAiStatus
            :label="RUN_LABELS"
            loading
          />
        </template>

        <AppAiErrorAlert
          :message="errorMessage"
          :safety-ratings="safetyRatings"
        />

        <!-- Composer -->
        <div class="recommendations-composer">
          <div
            v-if="chips.length"
            class="recommendations-chips inline-scroll scroll-fade-inline-effect pb-0"
          >
            <UiChip
              v-for="chip in chips"
              :key="chip.label"
              :text="chip.label"
              color="secondary"
              :selected="draft === chip.prompt"
              @click="onPickChip(chip)"
            />
          </div>
          <div
            class="recommendations-prompt border beam-sweep"
            :class="{ 'beam-active': isRunning }"
          >
            <UiInputTextarea
              id="recommendations-prompt"
              v-model="draft"
              label="Ask Gemini"
              hide-label
              variant="transparent"
              form-class="form-transparent"
              :placeholder="placeholder"
              :rows="1"
              :maxlength="600"
              resize="none"
              class="mb-0"
              @keydown.enter.exact.prevent="onSubmit"
            />
            <div class="recommendations-prompt-bar">
              <UiButtonMenu
                id="recommendations-model"
                variant="text"
                custom-class="text-neutral"
                size="sm"
                rounded
                icon-trailing
                :text="selectedModel"
                tooltip-text="Select a Gemini model"
                aria-label="Select a Gemini model"
                :disabled="isRunning"
                :is-mobile="isMobile"
              >
                <template #icon>
                  <UiIconMaterial icon-code="&#xe5cf;" />
                </template>
                <template #menu>
                  <template
                    v-for="(group, groupIndex) in models"
                    :key="`group-${groupIndex}`"
                  >
                    <UiButtonMenuText :item-text="group.name" />
                    <UiButtonMenuItem
                      v-for="model in group.models"
                      :key="model.name"
                      :item-text="model.description"
                      icon="&#xf5f5;"
                      :custom-class="selectedModel === model.name ? 'active' : ''"
                      @click="selectedModel = model.name as typeof selectedModel"
                    />
                    <UiButtonMenuDivider v-if="groupIndex < models.length - 1" />
                  </template>
                </template>
              </UiButtonMenu>
              <UiButtonTooltip
                id="recommendations-run"
                variant="filled"
                color="accent"
                icon
                rounded
                :disabled="!canSubmit"
                tooltip-text="Run"
                aria-label="Run the recommendations"
                @click="onSubmit"
              >
                <template #icon>
                  <UiIconMaterial icon-code="&#xe5d8;" />
                </template>
              </UiButtonTooltip>
            </div>
          </div>
        </div>
      </div>
    </template>
  </UiCard>
</template>
