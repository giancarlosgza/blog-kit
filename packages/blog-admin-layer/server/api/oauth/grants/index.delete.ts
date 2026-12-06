/** Revoke every connected app (admins only): the emergency stop short of turning the feature off. */
export default defineEventHandler(async (event): Promise<{ revoked: number }> => {
  requireMcp(event)
  assertSameOrigin(event, true)
  const { uid } = await requireAdmin(event)

  const store = oauthStore()
  const grants = await store.listGrants()
  const now = Date.now()
  await Promise.all(grants.map(grant => store.revokeGrant(grant.id, now)))
  console.log(`[oauth] ${uid} revoked all ${grants.length} grants`)
  return { revoked: grants.length }
})
