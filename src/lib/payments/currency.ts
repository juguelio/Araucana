import { z } from "zod";

export const collectionCurrency = z.enum(["ARS", "USD"]);
export type CollectionCurrency = z.infer<typeof collectionCurrency>;

type QuotedAmount = { currency: string; totalCents: number };
type ReceivedAmount = { currency?: string; amountCents?: number };

export function fullPaymentAmounts(quote: QuotedAmount, received: ReceivedAmount = {}) {
  const currency = received.currency ?? quote.currency;
  if (currency === quote.currency) {
    return { currency, amountCents: quote.totalCents, appliedCents: null };
  }
  if (!received.amountCents || !z.int32().positive().safeParse(received.amountCents).success) return null;
  return { currency, amountCents: received.amountCents, appliedCents: quote.totalCents };
}

export function appliedPaymentCents(quoteCurrency: string, payment: { currency?: string; amountCents: number; appliedCents?: number | null }) {
  return !payment.currency || payment.currency === quoteCurrency ? payment.amountCents : payment.appliedCents ?? null;
}
