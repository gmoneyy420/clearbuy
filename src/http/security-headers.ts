import type { FastifyReply } from "fastify";

export const CSP_HEADER =
  "default-src 'self'; img-src 'self' data:; connect-src 'self'; frame-ancestors 'none'";

export function applySecurityHeaders(reply: FastifyReply, isApi: boolean): void {
  reply.header("Content-Security-Policy", CSP_HEADER);
  reply.header("Referrer-Policy", "no-referrer");
  reply.header("X-Content-Type-Options", "nosniff");
  if (isApi) {
    reply.header("Cache-Control", "no-store");
  }
}
