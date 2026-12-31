import type { IAuthor, ISeries, ITag } from '@giancarlosgza/blog-core'
import type { IPostEditorForm } from './usePostEditor'

/** The post editor form: loads the post with its options, tracks changes and saves the draft. */
export function usePostForm(slug: MaybeRefOrGetter<string>) {
  /** Data */
  const { defaultColor } = useAppConfig().admin
  const form = ref<IPostEditorForm>(emptyPostForm(defaultColor))
  const body = ref<string>('')
  const error = ref<Error | null>(null)
  const hasLoaded = ref<boolean>(false)

  /** Composables */
  const { meta, draftHtml, isLoading, isSaving, load, saveMeta, saveDraft, applyWorkflow } = usePostEditor(slug)
  const { documents: authors, fetchDocs: fetchAuthors } = useFirebaseCollection<IAuthor>({
    collectionPath: 'authors',
    orderByField: null,
    docsLimit: 100
  })
  const { documents: tags, fetchDocs: fetchTags } = useFirebaseCollection<ITag>({
    collectionPath: 'tags',
    orderByField: 'name',
    orderDirection: 'asc',
    docsLimit: 200
  })
  const { documents: series, fetchDocs: fetchSeries } = useFirebaseCollection<ISeries>({
    collectionPath: 'series',
    orderByField: 'name',
    orderDirection: 'asc',
    docsLimit: 200
  })
  const { createSeries } = providePostSeries()
  providePostAi(form, body, tags)
  const { pendingFields, validate } = useFormChecks(() => getPostSaveChecks(form.value))
  const { changedCount, takeSnapshot, markSaved, discardChanges } = useFormChanges(
    () => ({ ...form.value, body: body.value }),
    ({ body: savedBody, ...savedForm }) => {
      form.value = savedForm
      body.value = savedBody
    }
  )

  /** Computed */
  const selectedAuthor = computed(() => authors.value.find(author => author.id === form.value.authorId) ?? null)
  const isFetching = computed(() => isLoading.value || !hasLoaded.value)
  const missingFields = computed(() => getPostMissingFields(form.value))

  /** Methods */
  async function loadPost(): Promise<void> {
    try {
      await Promise.all([load(), fetchAuthors(), fetchTags(), fetchSeries()])
      if (meta.value)
        form.value = postFormFields(meta.value, authors.value, defaultColor)
      body.value = draftHtml.value
      markSaved()
    } catch (err: unknown) {
      error.value = new Error(err instanceof Error ? err.message : 'Failed to load post')
      console.log('Failed to load post:', err)
    } finally {
      hasLoaded.value = true
    }
  }
  async function persistDraft(): Promise<void> {
    const snapshot = takeSnapshot()
    const title = form.value.title.trim()
    const seo = postSeoPayload(form.value)
    const seriesPayload = postSeriesPayload(form.value, series.value)
    const featured = postFeaturedPayload(form.value)
    const authorFields = postAuthorFields(form.value, selectedAuthor.value)
    const tagNames = [...form.value.tags]

    if (seriesPayload.create)
      await createSeries(seriesPayload.create)
    await saveMeta({
      title: form.value.title,
      shortText: form.value.shortText,
      ...authorFields,
      imageURL: form.value.imageURL,
      imageAlt: form.value.imageAlt.trim() || title,
      color: form.value.color,
      tags: tagNames,
      ...seo.fields,
      ...seriesPayload.fields,
      ...featured.fields
    }, [...postCoverRemovals(meta.value, form.value.imageURL), ...seo.removed, ...seriesPayload.removed, ...featured.removed])
    await saveDraft(snapshot.body)

    if (snapshot.isNewSeries) {
      const savedSeries = { isNewSeries: false, seriesSlug: seriesPayload.fields.seriesSlug ?? '', newSeriesName: '', newSeriesDescription: '' }
      Object.assign(form.value, savedSeries)
      markSaved({ ...snapshot, ...savedSeries })
      await fetchSeries()
      return
    }
    markSaved(snapshot)
  }

  return {
    meta,
    form,
    body,
    authors,
    tags,
    series,
    error,
    isFetching,
    isSaving,
    pendingFields,
    missingFields,
    changedCount,
    validate,
    loadPost,
    persistDraft,
    applyWorkflow,
    discardChanges
  }
}
