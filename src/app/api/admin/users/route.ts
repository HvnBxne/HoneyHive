import { jsonPrivate } from "@/lib/api-response";
import { resolveAdminSession } from "@/lib/admin-auth";
import { cloudStoreEnabled, getStoredUser, listStoredUsernames, readStoredProfile } from "@/lib/account-store";
import { emptyProfile } from "@/lib/account-profile";
import { bookDisplayName } from "@/lib/sportsbooks";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function activeWithinDays(iso: string | null | undefined, days: number) {
  if (!iso) return false;
  const time = new Date(iso).getTime();
  return Number.isFinite(time) && Date.now() - time <= days * 86_400_000;
}

export async function GET(request: Request) {
  const admin = await resolveAdminSession(request);
  if (!admin.session) return jsonPrivate({ error: "Sign in as the owner to view accounts." }, 401);
  if (!admin.isAdmin) return jsonPrivate({ error: "This account cannot open the owner panel." }, 403);
  if (!cloudStoreEnabled()) {
    return jsonPrivate({
      cloudEnabled: false,
      totalAccounts: 0,
      activeLast7Days: 0,
      accountsWithSavedPicks: 0,
      users: [],
      error: "Cloud storage is not connected, so there is no account list yet.",
    });
  }
  try {
    const usernames = await listStoredUsernames();
    const users = [];
    for (const username of usernames) {
      const user = await getStoredUser(username);
      if (!user) continue;
      const storedProfile = await readStoredProfile(user.id);
      const profile = storedProfile ?? emptyProfile();
      const parlaysCount = profile.picks.filter((pick) => pick.market === "parlay").length;
      users.push({
        username: user.username,
        email: user.username.includes("@") ? user.username : null,
        displayName: user.displayName,
        createdAt: user.createdAt,
        lastLoginAt: user.lastLoginAt ?? null,
        lastSyncedAt: user.lastSyncedAt ?? storedProfile?.updatedAt ?? null,
        preferredSportsbook: bookDisplayName(profile.preferredSportsbook),
        savedPicksCount: profile.picks.length,
        parlaysCount,
        watchlistCount: profile.watchlist.length,
      });
    }
    users.sort((a, b) => (b.lastSyncedAt ?? b.lastLoginAt ?? b.createdAt).localeCompare(a.lastSyncedAt ?? a.lastLoginAt ?? a.createdAt));
    return jsonPrivate({
      cloudEnabled: true,
      totalAccounts: users.length,
      activeLast7Days: users.filter((user) => activeWithinDays(user.lastLoginAt, 7) || activeWithinDays(user.lastSyncedAt, 7)).length,
      accountsWithSavedPicks: users.filter((user) => user.savedPicksCount > 0).length,
      users,
    });
  } catch (err) {
    return jsonPrivate({ error: err instanceof Error ? err.message : "Could not load accounts." }, 502);
  }
}
