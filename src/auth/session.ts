import { getIronSession, type IronSession, type SessionOptions } from "iron-session";
import { cookies } from "next/headers";
import type { User } from "@/src/domain/types";
import { ForbiddenError, UnauthorizedError } from "@/src/errors";
import { getAuthService } from "@/src/services/AuthService";

/** Only the user id is stored; role and email are re-read from the DB on each request. */
export interface SessionData {
  userId: string;
}

function sessionOptions(): SessionOptions {
  const password = process.env.SESSION_SECRET;
  if (!password || password.length < 32) {
    throw new Error("SESSION_SECRET must be set to at least 32 characters");
  }
  return {
    password,
    cookieName: "mailbox_session",
    ttl: 60 * 60 * 8, // 8 hours
    cookieOptions: {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      path: "/",
    },
  };
}

export async function getSession(): Promise<IronSession<SessionData>> {
  return getIronSession<SessionData>(await cookies(), sessionOptions());
}

/** The logged-in user, or null. */
export async function getCurrentUser(): Promise<User | null> {
  const session = await getSession();
  const userId = session.userId;
  if (!userId) return null;
  return getAuthService().getUser(userId);
}

export async function requireUser(): Promise<User> {
  const user = await getCurrentUser();
  if (!user) throw new UnauthorizedError("You must be logged in");
  return user;
}

export async function requireAdmin(): Promise<User> {
  const user = await requireUser();
  if (user.role !== "admin") throw new ForbiddenError("Admins only");
  return user;
}

export async function startSession(user: User): Promise<void> {
  const session = await getSession();
  session.userId = user.id;
  await session.save();
}

export async function endSession(): Promise<void> {
  const session = await getSession();
  session.destroy();
}
