import { startSession } from "@/src/auth/session";
import { parseJsonBody, withErrorHandling } from "@/src/http/handlers";
import { getAuthService } from "@/src/services/AuthService";
import { loginSchema } from "@/src/validation/orderSchemas";

export const POST = withErrorHandling(async (request: Request) => {
  const credentials = await parseJsonBody(request, loginSchema);
  const user = await getAuthService().login(credentials);
  await startSession(user);
  return Response.json({ user });
});
