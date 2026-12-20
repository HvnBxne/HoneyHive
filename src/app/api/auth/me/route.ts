import { jsonPrivate } from "@/lib/api-response";
import { cloudAuthReady, publicUser, readSessionCookie, readSessionToken } from "@/lib/account-auth";
import { adminConfigured, resolveAdminSession, usernameIsAllowlisted } from "@/lib/admin-auth";
import { getStoredProfile, getStoredUserById } from "@/lib/account-store";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  const configured = adminConfigured();
  if (!cloudAuthReady()) {
    const admin = await resolveAdminSession(request).catch(() => ({ session: null, isAdmin: false, username: null }));
    if (admin.session?.isAdmin && admin.isAdmin) {
      return jsonPrivate({
        cloudEnabled: false,
        adminConfigured: configured,
        isAdmin: true,
        user: publicUser({ id: admin.session.uid, displayName: "Owner", username: admin.username ?? "owner", isAdmin: true }),
        profile: null,
      });
    }
    return jsonPrivate({ cloudEnabled: false, adminConfigured: configured, isAdmin: false, user: null, profile: null });
  }
  try {
    const session = readSessionToken(readSessionCookie(request));
    if (!session) return jsonPrivate({ cloudEnabled: true, adminConfigured: configured, isAdmin: false, user: null, profile: null });
    if (session.isAdmin) {
      return jsonPrivate({
        cloudEnabled: true,
        adminConfigured: configured,
        isAdmin: true,
        user: publicUser({ id: session.uid, displayName: "Owner", username: session.adminUser ?? "owner", isAdmin: true }),
        profile: null,
      });
    }
    const user = await getStoredUserById(session.uid);
    if (!user) return jsonPrivate({ cloudEnabled: true, adminConfigured: configured, isAdmin: false, user: null, profile: null });
    const isAdmin = usernameIsAllowlisted(user.username);
    const profile = await getStoredProfile(user.id);
    return jsonPrivate({
      cloudEnabled: true,
      adminConfigured: configured,
      isAdmin,
      user: publicUser({ ...user, isAdmin }),
      profile,
    });
  } catch {
    return jsonPrivate(
      { cloudEnabled: true, adminConfigured: configured, isAdmin: false, user: null, profile: null, error: "Could not load the signed-in account." },
      502,
    );
  }
}
