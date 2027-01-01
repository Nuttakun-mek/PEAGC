/**
 * Like `logDbError`, without `details` and `hint`. For payments and bank statement lines those
 * quote the row that failed ("Key (…, slip_transaction_ref)=(…) already exists", "Failing row
 * contains (…)"), which means names, amounts and bank references in the server log.
 */
export function logPaymentError(context: string, error: { code?: string | null; message?: string | null } | null | undefined) {
  if (!error) return;
  console.error(`[payments] ${context}:`, error.code ?? "-", error.message ?? "");
}
