import type { BuyingVerdictCard, ErrorCode } from "../types.js";

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: ErrorCode;
  public readonly retryable: boolean;
  public readonly partialCard?: Partial<BuyingVerdictCard>;

  constructor(
    statusCode: number,
    code: ErrorCode,
    message: string,
    retryable: boolean,
    partialCard?: Partial<BuyingVerdictCard>
  ) {
    super(message);
    this.name = "AppError";
    this.statusCode = statusCode;
    this.code = code;
    this.retryable = retryable;
    this.partialCard = partialCard;
  }
}

export function formatErrorEnvelope(err: AppError): {
  ok: false;
  error: { code: ErrorCode; message: string; retryable: boolean };
  partial_card?: Partial<BuyingVerdictCard>;
} {
  const payload: {
    ok: false;
    error: { code: ErrorCode; message: string; retryable: boolean };
    partial_card?: Partial<BuyingVerdictCard>;
  } = {
    ok: false,
    error: {
      code: err.code,
      message: err.message,
      retryable: err.retryable
    }
  };
  if (err.partialCard) {
    payload.partial_card = err.partialCard;
  }
  return payload;
}
