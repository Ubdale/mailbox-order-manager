import { requireUser } from "@/src/auth/session";
import { withErrorHandling, type IdRouteContext } from "@/src/http/handlers";
import { getOrderService } from "@/src/services/OrderService";
import { orderIdSchema } from "@/src/validation/orderSchemas";

export const GET = withErrorHandling(async (_request: Request, { params }: IdRouteContext) => {
  const user = await requireUser();
  const orderId = orderIdSchema.parse((await params).id);
  const detail = await getOrderService().getDetail(user, orderId);
  return Response.json(detail);
});
