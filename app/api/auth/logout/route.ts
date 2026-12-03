import { endSession } from "@/src/auth/session";
import { withErrorHandling } from "@/src/http/handlers";

export const POST = withErrorHandling(async () => {
  await endSession();
  return new Response(null, { status: 204 });
});
