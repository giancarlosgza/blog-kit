/** Creating a document whose ID is already taken. */
export class ContentExistsError extends Error {
  constructor(kind: 'post' | 'tag') {
    super(kind === 'post' ? 'A post with this slug already exists.' : 'A tag with this name already exists.')
    this.name = 'ContentExistsError'
  }
}
