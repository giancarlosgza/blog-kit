# Firestore Database Schema - Colorffy Blog

Collections and documents of the **Colorffy Blog** project (`colorffy-blog`). The data is written by
the admin (`@giancarlosgza/blog-admin-layer`); the blog only reads it. Rules and indexes ship in
`@giancarlosgza/blog-firebase`; the TypeScript models in `@giancarlosgza/blog-core` (`packages/blog-core/src/models/`).

**Dates**: older documents store Unix-ms numbers, blog-admin writes Firestore `Timestamp`s.
Readers must accept both (`useDateValue().normalizeDateValue` handles Date, Timestamp,
`{ seconds }`, seconds or ms numbers and ISO strings).

The database has 10 content collections, plus 3 server-only OAuth collections when the admin's MCP server is enabled.

---

## 1. `admins`
Staff access records for blog-admin, keyed by Firebase Auth UID.

* **Document ID**: Firebase Auth UID

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `role` | `'admin' \| 'editor'` | Access level. `admin` = full access (settings, users); `editor` = content only (posts, authors, tags). |
| `isAdmin` | `boolean` | Kept in sync with `role === 'admin'`. |
| `name` / `displayName` | `string` | Denormalized identity for the admin Users page. |
| `email` | `string` | Denormalized email. |
| `createdAt` | `Timestamp` | Creation time. |

The old `isEnabled` / `IsEnabled` flag is replaced by `role`: a user is staff only when the doc exists and `role` is `admin` or `editor`.

---

## 2. `authors`
Profile details for blog authors.

* **Document ID**: Firebase Auth UID of the author.

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `name` | `string` | Display name. |
| `slug` | `string` | URL slug of the public author page (`/authors/{slug}`) and sitemap entry. |
| `description` | `string` | Short bio. |
| `photoURL` | `string` | Profile photo URL. |
| `profileLink` | `string` | External social or personal link. |
| `username` | `string` | *Legacy*. Handle shown as the profile link text; not managed by blog-admin. |
| `createdAt` / `updatedAt` | `Timestamp` | Creation and last update time. |

---

## 3. `posts`
Post metadata (listing cards, SEO, filters).

* **Document ID**: URL slug of the post (e.g. `creating-accessible-texts-for-websites`)

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `title` | `string` | Post title. |
| `shortText` | `string` | Summary, used as the meta description unless `seoDescription` is set. |
| `isPublished` | `boolean` | Whether the post is public. |
| `createdAt` | `number` \| `Timestamp` | Creation time; sort key for the listings. |
| `updatedAt` | `number` \| `Timestamp` | Last update time. |
| `authorUuid` | `string` | UID of the author (`authors/{uid}`). |
| `authorName` | `string` | Denormalized author name. |
| `authorPhotoURL` | `string` | Denormalized author photo, so cards need no author read. |
| `authorSlug` | `string` | Denormalized author slug for linking to `/authors/{slug}`. |
| `author` | `string` | *Legacy* author display name on older documents. |
| `color` | `string` | Accent color of the post (list icon, article highlight). |
| `imageURL` | `string` | Public URL of the cover image. |
| `imagePath` | `string` | Cloud Storage path of the cover image. |
| `imageAlt` | `string` | Cover image alt text. |
| `tags` | `string[]` | Tag names (IDs of `tags` docs, e.g. `["CSS", "Design"]`). |
| `seoTitle` | `string` | *Optional*. Search/social title override; falls back to `title`. |
| `seoDescription` | `string` | *Optional*. Meta description override; falls back to `shortText`, then a body excerpt. |
| `ogImageURL` | `string` | *Optional*. Social share image; falls back to the cover (`imageURL`), then the generated OG image. |
| `canonicalURL` | `string` | *Optional*. Absolute canonical URL for republished content; defaults to the post URL. |
| `noindex` | `boolean` | *Optional*. Hides the post from search engines (`robots: noindex,follow`) and the sitemap while keeping it public. |
| `seriesSlug` | `string` | *Optional*. ID of the `series/{slug}` doc the post belongs to. |
| `seriesOrder` | `number` | *Optional*. 1-based part number within the series. |
| `featured` | `boolean` | *Optional*. Shown in the home hero (published posts only, max 3). |
| `featuredOrder` | `number` | *Optional*. Hero order among featured posts, lower first; ties fall back to newest first. |
| `status` | `'draft' \| 'review' \| 'changes' \| 'scheduled' \| 'published'` | Editorial workflow state. Missing on legacy docs, where it is derived from `isPublished`. Only the server routes and the scheduler change it. |
| `publishAt` | `Timestamp` | *Optional*. When a `scheduled` post goes live. |

### Subcollection: `posts/{slug}/events`
Workflow history, written by the server only (admin routes, the MCP server and the scheduler).

* **Document ID**: auto ID

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `type` | `string` | `created`, `submitted`, `withdrawn`, `changes_requested`, `resolved`, `resubmitted`, `approved`, `scheduled`, `published`, `unpublished` or `image_added` (an AI agent added an image to the draft over MCP; the note names the use, the file, the source host and the credit). |
| `from` / `to` | `string` | *Optional*. Status before and after. |
| `note` | `string` | *Optional*. The submitter's or reviewer's note; drafts created by an AI agent say so here, and `image_added` events say where the image came from. |
| `reasons` | `string[]` | *Optional*. Quick reasons of a change request. |
| `actor` | `map` | `{ uid, name }`; `{ uid: 'system', name: 'Scheduler' }` for scheduled publishes. |
| `at` | `Timestamp` | When it happened. |

---

## 4. `postContents`
Published HTML body, split from `posts` to keep metadata queries small.

* **Document ID**: Same slug as the `posts` document.

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `contents` | `string` | HTML body, sanitized on publish (`sanitizePostHtml` from `@giancarlosgza/blog-core/sanitize`). |
| `updatedAt` | `number` \| `Timestamp` | Last publish time. |

---

## 5. `postDrafts`
Working copy of the body while editing in blog-admin. **Staff only** in the rules; the public blog never reads it.

* **Document ID**: Same slug as the `posts` document.

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `contents` | `string` | Draft HTML body. |
| `updatedAt` | `number` \| `Timestamp` | Last draft save. |

---

## 6. `postReviews`
The current review cycle of a post. **Staff only**: a published post's own document is public, so its review notes live here. Written by the server only, and removed when the post is published, withdrawn, unpublished or deleted.

* **Document ID**: Same slug as the `posts` document.

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `round` | `number` | 1 on the first submit, +1 on every resubmit after changes were requested. |
| `submittedAt` | `Timestamp` | When it was submitted. |
| `submittedBy` | `map` | `{ uid, name }`. |
| `note` | `string` | *Optional*. The submitter's note, then the reviewer's change request. |
| `requestedAt` / `requestedBy` | `Timestamp` / `map` | *Optional*. When changes were requested, and by whom. |
| `reasons` | `string[]` | *Optional*. Quick reasons of the change request. |
| `resolved` | `boolean` | *Optional*. The author marked the change request as addressed. |

---

## 7. `tags`
Tag catalogue used by the tag chips, `/tags/[tag]` and the sitemap.

* **Document ID**: Tag display name (e.g. `CSS`), the same value stored in `posts.tags`.

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `name` | `string` | Display name. |
| `slug` | `string` | URL-safe slug. |
| `count` | `number` | Number of posts using the tag (chips are ordered by it). |
| `createdAt` / `updatedAt` | `Timestamp` | Creation and last update time. |

---

## 8. `series`
Ordered sets of posts, shown on `/series/[slug]` and in the series block of each part.

* **Document ID**: URL slug (e.g. `color-basics`), the value stored in `posts.seriesSlug`.

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `name` | `string` | Display name. |
| `slug` | `string` | Same as the document ID. |
| `description` | `string` | *Optional*. Shown on the series page and as its meta description. |
| `createdAt` / `updatedAt` | `Timestamp` | Creation and last update time. |

---

## 9. `settings`
Site-wide configuration.

### Document: `general`

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `blogName` | `string` | Blog name (navbar, footer, home title). |
| `blogDescription` | `string` | Meta description (footer, home). |
| `blogKeywords` | `string` | Comma-separated meta keywords. |
| `blogURL` | `string` | Base URL of the blog. |
| `logoURL` | `string` | Logo URL. |
| `primaryColor` | `string` | Brand primary color. |
| `backgroundColor` | `string` | Default background color. |

---

## 10. `ai_recommendations`
Saved chats of the admin's AI recommendations page. **Staff only**.

* **Document ID**: auto ID

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `kind` | `string` | Run type (e.g. `recommendations`, `analysis`). |
| `prompt` | `string` | The first question of the chat. |
| `model` | `string` | Gemini model used. |
| `response` | `map` | The answer: `summary`, `items`, `months`, `verdicts`, `gapTags`, `trendTags`. |
| `turns` | `array` | Follow-up messages, oldest first: `kind`, `prompt`, `model`, `response`, `createdAt`. Missing until the first one. |
| `pinned` | `array` | Items the staff pinned from the result. |
| `createdAt` | `Timestamp` | Creation time. |

---

## OAuth collections (MCP server)
Written and read only by the admin's server (Admin SDK) when its MCP server is enabled; the rules
deny every client. Tokens and codes are stored as SHA-256 hashes, never in plain text. A Firestore
TTL policy on `expiresAt` (in `firestore.indexes.json`) deletes expired documents.

### `oauthGrants`
One approved connection: a staff user who let an app (e.g. Claude) in. Revoking it ends its tokens.

* **Document ID**: auto ID

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `uid` | `string` | Staff user who approved (`admins/{uid}`). |
| `clientId` | `string` | URL of the app's client metadata document. |
| `clientHost` | `string` | Host of that URL; what the admin shows as the app. |
| `clientName` | `string` | *Optional*. Name the app gives itself. |
| `scopes` | `string[]` | `posts:read`, `posts:write`. |
| `resource` | `string` | The MCP endpoint the tokens are valid for. |
| `createdAt` | `Timestamp` | When it was approved. |
| `lastUsedAt` | `Timestamp` | *Optional*. Last tool call or refresh (written at most every 5 minutes). |
| `revokedAt` | `Timestamp` | *Optional*. Set when revoked. |
| `expiresAt` | `Timestamp` | 60 days after the last refresh; TTL field. |

### `oauthTokens`
Access tokens (1 hour) and refresh tokens (60 days, rotated on every use).

* **Document ID**: SHA-256 hash of the token

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `type` | `'access' \| 'refresh'` | Token kind. |
| `grantId` | `string` | The `oauthGrants` doc it belongs to. |
| `uid`, `clientId`, `scopes`, `resource` | | Copied from the grant, so a tool call needs one read. |
| `rotatedAt` | `Timestamp` | *Optional*. Refresh tokens only: when it was exchanged; a later replay revokes the grant. |
| `expiresAt` | `Timestamp` | Expiry; TTL field. |

### `oauthCodes`
Single-use authorization codes (60 seconds), bound to the PKCE challenge.

* **Document ID**: SHA-256 hash of the code

| Field Name | Type | Description |
| :--- | :--- | :--- |
| `clientId`, `clientHost`, `clientName` | `string` | The app that asked. |
| `redirectUri` | `string` | Where the code was sent; must match at the token endpoint. |
| `codeChallenge` | `string` | PKCE S256 challenge. |
| `resource` | `string` | The MCP endpoint the request was for. |
| `uid` | `string` | Staff user who approved. |
| `scopes` | `string[]` | Approved scopes. |
| `usedAt` | `Timestamp` | *Optional*. Set when redeemed. |
| `grantId` | `string` | *Optional*. The grant the code produced; a second use revokes it. |
| `expiresAt` | `Timestamp` | Expiry; TTL field. |

---

## Security rules (summary)
Source: `packages/blog-firebase/firestore.rules`. Staff = authenticated user whose `admins/{uid}` doc has `role` `admin` or `editor`; admin = `role == 'admin'`.

| Collection | Read | Write |
| :--- | :--- | :--- |
| `posts` | Public when `isPublished == true`; staff always | Staff; editors cannot change the workflow fields (`isPublished`, `status`, `publishAt`, `review`) |
| `postContents` | Public only when the parent `posts/{slug}` is published; staff always | Admin |
| `postDrafts` | Staff | Staff |
| `postReviews` | Staff | Nobody (server only) |
| `authors` | Public | Staff |
| `tags` | Public | Staff |
| `series` | Public | Staff |
| `settings` | Public | Admin |
| `posts/{slug}/events` | Staff | Nobody (server only) |
| `ai_recommendations` | Staff | Staff |
| `admins` | `get`: staff or the user's own doc; `list`: admin | Admin |
| `oauthGrants`, `oauthTokens`, `oauthCodes` | Nobody (server only) | Nobody (server only) |
