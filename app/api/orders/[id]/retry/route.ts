import { requireUser } from "@/src/auth/session";
import { withErrorHandling, type IdRouteContext } from "@/src/http/handlers";
import { getOrderService } from "@/src/services/OrderService";
import { orderIdSchema } from "@/src/validation/orderSchemas";

/** Admin retry of a FAILED order (the service enforces role and state). */
export const POST = withErrorHandling(async (_request: Request, { params }: IdRouteContext) => {
  const user = await requireUser();
  const orderId = orderIdSchema.parse((await params).id);
  const order = await getOrderService().retry(user, orderId);
  return Response.json({ order });
});
