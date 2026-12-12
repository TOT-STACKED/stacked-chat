import type { Repo } from './repo.js';

/**
 * Display names for the people a screen already shows (who ticked an item, who sent an update), keyed by lower-cased
 * email. Only the emails asked for are returned, so this never reveals anyone else in the company. People without a
 * name are left out and the browser falls back to what it showed before. If the lookup fails the screen still loads.
 */
export async function namesFor(repo: Repo | undefined, orgId: string, emails: Iterable<string | null | undefined>): Promise<Record<string, string>> {
  const wanted = new Set<string>();
  for (const e of emails) if (e) wanted.add(e.toLowerCase());
  if (!repo || wanted.size === 0) return {};
  try {
    const out: Record<string, string> = {};
    for (const m of await repo.listMembers(orgId)) {
      const email = m.email.toLowerCase(); const name = m.display_name?.trim();
      if (name && wanted.has(email)) out[email] = name;
    }
    return out;
  } catch {
    return {};
  }
}

/** Every email named on a checklist run: who ticked each item and who finished it. */
export function runEmails(run: { ticks: Record<string, { by: string }>; completed_by: string | null }): string[] {
  return [...Object.values(run.ticks).map((t) => t.by), run.completed_by].filter((e): e is string => !!e);
}
