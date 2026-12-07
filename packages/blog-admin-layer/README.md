# @giancarlosgza/blog-admin-layer

Nuxt 4 layer for the admin of a Firebase blog: post editor (Tiptap) with drafts, review workflow,
scheduling and publishing, media library, authors, tags, series, settings, admin users, Plausible
analytics, Gemini AI tools (titles, excerpts, tags, SEO, rewrites, content recommendations) and an
optional MCP server so AI agents can draft posts for review.
It runs as its own SSR app (e.g. `blog-admin.example.com`) next to the public blog, against the
same Firebase project. The Firestore schema is in [`docs/schema.md`](https://github.com/giancarlosgza/blog-kit/blob/main/docs/schema.md).

## Use it

```bash
npm install @giancarlosgza/blog-admin-layer
```

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  extends: ['@giancarlosgza/blog-admin-layer'],
  css: ['@/assets/css/material-symbols.generated.css'],
  site: { url: process.env.NUXT_SITE_URL, name: 'My Blog Admin' },
  pwa: { manifest: { name: 'My Blog Admin', short_name: 'Admin' }, workbox: { cacheId: 'my-blog-admin' } }
})
```

```json
// package.json
"scripts": {
  "prebuild": "blog-admin-subset-icons",
  "predev": "blog-admin-subset-icons"
}
```

Environment (see `playground/admin/.env.example`):
- `NUXT_PUBLIC_VUEFIRE_CONFIG_*`: Firebase web config; `GOOGLE_APPLICATION_CREDENTIALS`: service account.
- `NUXT_SITE_URL`: the admin's own origin, read at runtime through the site config (`NUXT_PUBLIC_SITE_URL`
  also works). It must match the deployed URL, because `/api/ai/generate` rejects other origins.
- `NUXT_BLOG_URL`: the public blog URL, including its base path when the blog is embedded
  (`NUXT_PUBLIC_BLOG_URL` also works).
- Optional: `NUXT_GEMINI_KEY` (AI tools), `NUXT_PLAUSIBLE_TOKEN` + `NUXT_PUBLIC_PLAUSIBLE_*` (analytics),
  `NUXT_MCP_ENABLED` (the [MCP server](#mcp-server-ai-drafting)).

Public files the site provides: `favicon.ico`, `logo-wordmark.svg`, `icon-pwa.png`, `avatar.png` and the
PWA icons (optionally generated with `pwa: { pwaAssets: { config: true } }` and a `pwa-assets.config.ts`).

## Customize

- **Brand:** `admin.*` in the site's `app/app.config.ts` (names, default post color, login texts, legal
  links, AI prompt context and recommendation chips). Every key is documented in this package's `app/app.config.ts`.
- **Login page:** the layer's `/auth/login` is a neutral card (Google and email/password sign-in, the
  blog name and `admin.login.staffNotice`). For your own design, add `app/pages/auth/login.vue` to the
  site: it replaces the layer's page and keeps the sign-in logic through `useAdminSignIn()`:

  ```vue
  <script setup lang="ts">
  definePageMeta({ layout: 'auth' })
  const { user, error, loading, redirectTo, signInWithGoogle, signInWithEmail, signOut } = useAdminSignIn()
  </script>
  ```

  It signs in with Firebase Auth and returns to `?redirect=`; the `auth` middleware, the staff check
  (`admins/{uid}.role`) and the session cookie stay in the layer.
- **Models and helpers:** add `@giancarlosgza/blog-core` to the site's own dependencies when site code
  imports its types (e.g. `WidgetDescriptor`) or calls its auto-imported helpers; with pnpm a layer's
  dependencies are not visible to the site.
- **Widgets:** editors can insert the widgets the site registers: descriptors as plain data in
  `admin.widgets` (app config), and/or a `blogWidgetRegistry` plugin (`{ descriptors, preview? }`), the
  only place for a `preview` function. With neither, "Insert widget" is hidden. The MCP server only
  knows the `admin.widgets` ones, because a plugin does not exist on the server.
- **Styles:** the layer loads `@colorffy/css` and the admin styles first, so site tokens in the same
  cascade layers override the defaults: `@layer base.tokens { :root { ... } }` for the Colorffy
  defaults (`--cffy-*`). Start the site's first stylesheet with the full layer order
  (`@layer reset, abstracts, base, components, layout, utilities, media-queries, overrides, pages;`):
  in dev the site's styles can load before the layer's.

Firestore and Storage rules, indexes and the scheduled-publish Cloud Function are in
[`@giancarlosgza/blog-firebase`](https://github.com/giancarlosgza/blog-kit/tree/main/packages/blog-firebase); deploy them from the admin repo.

Inside the layer, files import each other through the `#admin/...` alias. Shared models and helpers come
from `@giancarlosgza/blog-core`; its helpers are auto-imported in app and server code.

## MCP server (AI drafting)

The admin can serve a remote [MCP](https://modelcontextprotocol.io) endpoint so an AI agent, such as
a Claude scheduled task, reads posts and creates drafts without a browser session. A person still
reviews and publishes: no tool can publish, schedule, unpublish or delete, change a live post, touch
settings or users, or change, replace or delete a file. Adding new images to the agent's own drafts
is a separate, opt-in feature (see [Agent image uploads](#agent-image-uploads)). It is off by default.

Enable it:

1. Set `NUXT_MCP_ENABLED=true`. `NUXT_SITE_URL` must be the deployed HTTPS URL: it is the OAuth issuer
   and the base of the connector URL (plain HTTP is accepted in dev only).
2. Deploy the rules and indexes from `@giancarlosgza/blog-firebase` (server-only `oauth*` collections
   and their TTL policy).
3. In Claude, open [Customize > Connectors](https://claude.ai/customize/connectors), choose **Add**,
   then **Add custom connector**, and paste `https://<admin>/api/mcp` (Settings shows the URL to copy).
   Claude sends you to the admin to sign in and approve; only `admin` and `editor` users can.
   Claude Code: `claude mcp add --transport http blog https://<admin>/api/mcp`.

Tools:

| Tool | Scope | What it does |
| :--- | :--- | :--- |
| `list_posts` | `posts:read` | Slug, title, summary, status, tags, series and dates; filter by status or tag, paged. |
| `get_post` | `posts:read` | Metadata and the HTML body (working draft, or the published body), plus a `revision`. |
| `list_tags`, `list_series` | `posts:read` | The tags and series a draft may use. |
| `list_widgets` | `posts:read` | The widgets in `admin.widgets`, with their props and an example placeholder. |
| `list_media` | `posts:read` | Images in the `covers/`, `posts/` and `seo/` folders of the media library (never `authors/` or `logos/`): URL, size, type, date and the posts that use each; filter by folder, name or unused, paged. |
| `get_media` | `posts:read` | One of those images as an image block, so the agent can see it before choosing it and write alt text. JPEG, PNG, WebP or GIF up to 1 MB. |
| `create_draft` | `posts:write` | A new hidden draft authored by the approving user, optionally with a cover (`coverUrl` + `coverAlt`) and a social image (`ogImageUrl`) from `list_media`. Fails if the slug exists. |
| `update_draft` | `posts:write` | Changes a draft the user authored while it is `draft` or `changes` and not live; an empty string clears an optional field, and `coverUrl: ""` removes the cover and its alt text. Needs the `revision` from `get_post` as `ifUpdatedAt`, so a person's edits are never overwritten. |
| `submit_for_review` | `posts:write` | Sends such a draft to the review queue. |
| `upload_image` | `media:write` | Only with `NUXT_MCP_UPLOADS=true`: adds a new image to the media library for such a draft, as its cover or for its body. See [Agent image uploads](#agent-image-uploads). |

Bodies go through the publish sanitizer, and widget placeholders are checked against `admin.widgets`.
Images come from the media library (including any the agent added with `upload_image`):

- A cover or social image must be an `https://` Storage URL for the project's bucket, pointing into
  `covers/`, `posts/` or `seo/`, and the file must exist. The listing's URL is stored, not the one
  the agent sent, and a cover needs alt text (at most 160 characters). Anything else is refused and
  nothing is written. One image may be the cover of several posts.
- A body `<img>` must point into those same folders, or at the blog itself; other images are
  removed and reported back to the agent.

Each connection can create 20 drafts a day and view 60 images an hour with `get_media`. The media
listing and its usage scan are cached in memory for a minute.

How access works:

- **OAuth 2.1** with the admin as its own authorization server and the normal Firebase login as the
  sign-in step. Clients identify themselves with a Client ID Metadata Document (no registration
  endpoint); PKCE S256 is required. Discovery lives at `/.well-known/oauth-protected-resource` and
  `/.well-known/oauth-authorization-server`, the endpoints at `/oauth/authorize`, `/oauth/token` and
  `/oauth/revoke`.
- **Tokens:** access tokens last 1 hour, refresh tokens 60 days from their last use and rotate on every
  use (a replayed one revokes the connection). Only SHA-256 hashes are stored, in `oauthGrants`,
  `oauthTokens` and `oauthCodes`. A token only works for this admin's `/api/mcp`.
- **Role check on every call:** the user behind a token must still be `admin` or `editor`; removing
  them from Admins cuts their connections off.
- **Revoking:** each user sees and disconnects their apps under **Account > Connected Apps**; admins
  see everyone's in **Settings**, with **Disconnect all apps**. Setting `NUXT_MCP_ENABLED=false`
  turns every MCP and OAuth route into a 404.

Optional settings (comma-separated):

- `NUXT_MCP_ALLOWED_CLIENT_HOSTS`: hosts whose client metadata documents are accepted. Default
  `claude.ai,claude.com`; `*` accepts any host.
- `NUXT_MCP_ALLOWED_ORIGINS`: extra browser origins allowed to call `/api/mcp`. Calls without an
  `Origin` header (Claude's servers) are always accepted.
- `NUXT_MCP_UPLOADS`: `true` lets agents add images to their own drafts (scope `media:write`).
- `NUXT_MCP_ALLOWED_IMAGE_HOSTS`: hosts `upload_image` may import an image URL from, such as
  `images.unsplash.com`. Exact names only; empty (the default) allows image bytes only.

Network: Claude calls the endpoint and the OAuth endpoints from `160.79.104.0/21` and
`153.61.208.0/20`. A firewall, CDN or WAF in front of the admin must let them through. Rate limits are
kept in memory, which fits the single Node process the admin runs as.

### Agent image uploads

Off by default. With `NUXT_MCP_UPLOADS=true` the server offers the `media:write` scope (consent text:
"Add images to its own drafts") and registers `upload_image`. The scope is granted only when a client
asks for it and the user approves it; existing connections keep the scopes they have, and gain it only
by connecting again and approving it. Connected Apps marks a connection that holds it with **Adds
images**. A connection without it gets 403 `insufficient_scope`. With uploads off the scope is neither
advertised nor granted, and the tool does not exist.

`upload_image` takes `slug`, `use` (`cover` or `body`), exactly one of `data` (base64 bytes) or `url`,
`alt` (required, at most 160 characters) and `credit` (author or source and licence, at most 300
characters; required with `url`):

1. The draft must pass the same check as `update_draft` (the agent's own, `draft` or `changes`, not
   live), and the daily caps must allow it, before anything is fetched or stored.
2. `data` is bounded by the endpoint's 1 MiB request limit (about 700 KB of image). `url` imports from
   the hosts in `NUXT_MCP_ALLOWED_IMAGE_HOSTS` only (exact host names, comma-separated; empty, the
   default, turns URL import off). The fetch is HTTPS only, on the default port, refuses hosts that
   resolve to private or reserved addresses (checked in the socket's own DNS lookup), does not follow
   redirects, gives up after 10 seconds and refuses files over 5 MB. It is the same fetcher the OAuth
   client metadata documents use.
3. Only JPEG, PNG and WebP are accepted, decided by the file's first bytes (never the declared type
   or name); SVG, GIF and anything else are refused. The image is decoded with `sharp` (images over
   40 megapixels are refused before decoding), turned upright, fitted within 1920 px without enlarging
   and re-encoded as WebP with no metadata, so EXIF and location data are dropped.
4. It is stored as `covers/{slug}/{name}-{timestamp}.webp` or `posts/{slug}/{name}-{timestamp}.webp`
   (the editor's layout), never over an existing file, with a download token (the same tokenized URL
   as editor uploads) and the custom metadata `uploadedBy` (user ID), `grantId`, `via: mcp`, and
   `sourceUrl` and `credit` when given. Like editor uploads, the file can be opened by its URL before
   the post is published.
5. With `use: "cover"` the draft's `imageURL`, `imagePath` and `imageAlt` are set; with `use: "body"`
   the agent places the returned URL with `update_draft`.
6. The post's history gets an `image_added` entry naming the use, the file, the source host and the
   credit, so the reviewer sees where the image came from.

Each connection can add 10 images a day and each draft 5 a day (in memory, like the other limits).
No tool deletes, replaces or moves a file, or writes to `authors/`, `logos/` or `seo/`: an image the
agent added and nobody uses shows up as unused in the media library, where a person can remove it.
`sharp` ships prebuilt binaries as optional platform packages, so it installs without build scripts
and is loaded only when an image is added.
