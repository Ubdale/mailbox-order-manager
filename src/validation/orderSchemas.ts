import { z } from "zod";
import { ORDER_STATUSES, PROVIDERS } from "@/src/domain/types";

const DOMAIN_REGEX = /^(?!-)[a-z0-9-]{1,63}(?<!-)(\.(?!-)[a-z0-9-]{1,63}(?<!-))+$/;

export const createOrderSchema = z.object({
  domain: z
    .string()
    .trim()
    .toLowerCase()
    .max(253)
    .regex(DOMAIN_REGEX, "Must be a valid domain, e.g. example.com"),
  provider: z.enum(PROVIDERS),
  mailboxCount: z.coerce.number().int().min(1).max(50),
});
export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const idempotencyKeySchema = z
  .string({ error: "Idempotency-Key header is required" })
  .trim()
  .min(1, "Idempotency-Key header is required")
  .max(255);

export const orderIdSchema = z.uuid({ error: "Invalid order id" });

export const listOrdersQuerySchema = z.object({
  status: z.enum(ORDER_STATUSES).optional(),
  provider: z.enum(PROVIDERS).optional(),
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});
export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;

export const loginSchema = z.object({
  // Normalize first, then validate the format.
  email: z.string().trim().toLowerCase().pipe(z.email()),
  password: z.string().min(1).max(200),
});
export type LoginInput = z.infer<typeof loginSchema>;

export const signupSchema = z.object({
  email: z.string().trim().toLowerCase().max(254).pipe(z.email()),
  password: z.string().min(8, "Password must be at least 8 characters").max(200),
});
export type SignupInput = z.infer<typeof signupSchema>;
