import { requireUser } from "@/src/auth/session";
import { withErrorHandling } from "@/src/http/handlers";

export const GET = withErrorHandling(async () => {
  const user = await requireUser();
  return Response.json({ user });
});
