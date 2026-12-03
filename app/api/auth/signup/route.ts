import { startSession } from "@/src/auth/session";
import { parseJsonBody, withErrorHandling } from "@/src/http/handlers";
import { getAuthService } from "@/src/services/AuthService";
import { signupSchema } from "@/src/validation/orderSchemas";

/** Registers a customer account and logs it in. 201 on success, 400 if the email is taken. */
export const POST = withErrorHandling(async (request: Request) => {
  const input = await parseJsonBody(request, signupSchema);
  const user = await getAuthService().signup(input);
  await startSession(user);
  return Response.json({ user }, { status: 201 });
});
