import type { IOAuthGrantsResponse } from '#admin/shared/models/oauth'

/**
 * Connected apps: the caller's own, or everyone's with `?scope=all` (admins only). Answers 404
 * when the MCP server is off, which is how the pages know to hide the section.
 */
export default defineEventHandler(async (event): Promise<IOAuthGrantsResponse> => {
  const settings = requireMcp(event)
  const wantsAll = getQuery(event).scope === 'all'
  const { uid } = wantsAll ? await requireAdmin(event) : await requireStaff(event)

  const grants = await oauthStore().listGrants(wantsAll ? undefined : uid)

  // Names for the admin list, one read per distinct user
  const names = new Map<string, string>()
  if (wantsAll) {
    const db = workflowDb()
    await Promise.all([...new Set(grants.map(grant => grant.uid))].map(async (id) => {
      names.set(id, (await resolveActor(db, id)).name)
    }))
  }

  return {
    connectorUrl: settings.resource,
    grants: grants.map(grant => ({
      id: grant.id,
      uid: grant.uid,
      ...(names.has(grant.uid) ? { userName: names.get(grant.uid) } : {}),
      clientHost: grant.clientHost,
      ...(grant.clientName ? { clientName: grant.clientName } : {}),
      scopes: grant.scopes,
      createdAt: grant.createdAt,
      lastUsedAt: grant.lastUsedAt ?? null
    }))
  }
})
