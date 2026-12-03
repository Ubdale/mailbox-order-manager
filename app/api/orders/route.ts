import { requireUser } from "@/src/auth/session";
import { parseJsonBody, parseQuery, withErrorHandling } from "@/src/http/handlers";
import { getOrderService } from "@/src/services/OrderService";
import {
  createOrderSchema,
  idempotencyKeySchema,
  listOrdersQuerySchema,
} from "@/src/validation/orderSchemas";

/** Customers get their own orders; admins get all, filterable by status/provider. */
export const GET = withErrorHandling(async (request: Request) => {
  const user = await requireUser();
  const query = parseQuery(request, listOrdersQuerySchema);
  const page = await getOrderService().list(user, query);
  return Response.json(page);
});

/** 201 for a new order, 200 when the Idempotency-Key was already used. */
export const POST = withErrorHandling(async (request: Request) => {
  const user = await requireUser();
  const idempotencyKey = idempotencyKeySchema.parse(request.headers.get("idempotency-key") ?? undefined);
  const input = await parseJsonBody(request, createOrderSchema);
  const { order, created } = await getOrderService().create(user, input, idempotencyKey);
  return Response.json({ order }, { status: created ? 201 : 200 });
});
