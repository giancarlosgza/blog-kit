/** Revoke one connected app: the user who approved it, or an admin. Its tokens stop working at once. */
export default defineEventHandler(async (event): Promise<{ ok: true }> => {
  requireMcp(event)
  assertSameOrigin(event, true)
  const { uid, role } = await requireStaff(event)

  const id = getRouterParam(event, 'id')?.trim()
  if (!id || id.includes('/'))
    throw createError({ statusCode: 400, statusMessage: 'Missing or invalid id' })

  const store = oauthStore()
  const grant = await store.getGrant(id)
  // Same answer for "not yours" and "not there", so ids cannot be probed
  if (!grant || (grant.uid !== uid && role !== 'admin'))
    throw createError({ statusCode: 404, statusMessage: 'Connection not found' })

  await store.revokeGrant(id, Date.now())
  console.log(`[oauth] ${uid} revoked grant ${id} (${grant.clientHost})`)
  return { ok: true }
})
