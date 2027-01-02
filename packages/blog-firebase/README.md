# @giancarlosgza/blog-firebase

The Firebase side of the blog packages: Firestore and Storage security rules, Firestore indexes and the
scheduled-publish Cloud Function. Install it in the repo that deploys the Firebase project (usually the
admin), so rules, indexes and functions upgrade with the layers.

The data contract is described in [`docs/schema.md`](https://github.com/giancarlosgza/blog-kit/blob/main/docs/schema.md).

## Rules and indexes

```bash
npm install -D @giancarlosgza/blog-firebase
```

Point `firebase.json` at the package files:

```json
{
  "firestore": {
    "rules": "node_modules/@giancarlosgza/blog-firebase/firestore.rules",
    "indexes": "node_modules/@giancarlosgza/blog-firebase/firestore.indexes.json"
  },
  "storage": {
    "rules": "node_modules/@giancarlosgza/blog-firebase/storage.rules"
  }
}
```

Staff access comes from `admins/{uid}.role` (`admin` or `editor`) in Firestore; the Storage rules read
it too. To customize the rules, copy the files into the repo instead.

The rules deny every client read and write on `oauthGrants`, `oauthTokens` and `oauthCodes`: the
admin's MCP server keeps its connections, hashed tokens and one-time codes there through the Admin SDK.
`firestore.indexes.json` also sets a TTL policy on their `expiresAt` field, so expired records are
deleted by Firestore; deploy the indexes (`firebase deploy --only firestore`) when you enable the MCP server.

That Firestore read from the Storage rules is a cross-service call, which Firebase only allows once the
Storage service agent may read Firestore. Run the first Storage rules deploy interactively and accept the
prompt (`--non-interactive` skips it), or click **Fix issue** on the Storage rules banner in the console.
Without it, every upload is denied, staff included.

## Scheduled publishing

Publishes posts whose `status` is `scheduled` once `publishAt` has passed, with the same steps as the
admin's publish route (sanitized body into `postContents`, status, history event). It runs hourly.

In the functions codebase, add this package as a regular dependency next to `firebase-admin` and
`firebase-functions` (Cloud Build skips devDependencies):

```js
// functions/index.js
const { createPublishScheduledPosts } = require('@giancarlosgza/blog-firebase')

exports.publishScheduledPosts = createPublishScheduledPosts({ region: 'us-central1' })
```

Any `onSchedule` option (`schedule`, `region`, `timeZone`, `memory`...) can be passed. The Admin SDK is
initialized on the first run when the codebase has not done it. `publishDuePosts(db, now)` and
`publishScheduledPost(db, slug, now)` are exported for custom triggers and tests.

## Moving post reviews

Older versions kept the review notes on `posts/{slug}`, which anyone can read once the post is published.
`movePostReviews(db)` moves them to the staff-only `postReviews/{slug}` and returns the slugs it moved. Run it
once, after deploying the rules and the admin; running it again is safe.

Save the script in the `functions/` folder: the package imports `firebase-functions`, which is only installed
there, so it fails from the admin root.

```js
// functions/move-reviews.mjs
import { movePostReviews } from '@giancarlosgza/blog-firebase'
import { initializeApp } from 'firebase-admin/app'
import { getFirestore } from 'firebase-admin/firestore'

initializeApp()
console.log(await movePostReviews(getFirestore()))
```

Run it from `functions/` with credentials for the project, then delete it so it isn't deployed with the functions:

```bash
cd functions
GOOGLE_APPLICATION_CREDENTIALS=../service-account.json node move-reviews.mjs
```

In PowerShell, set the variable first: `$env:GOOGLE_APPLICATION_CREDENTIALS = '../service-account.json'`.

## Development

`pnpm test:rules` (from the repo root) runs the rules tests on the Firestore and Storage emulators.
It needs the Firebase CLI and Java.
