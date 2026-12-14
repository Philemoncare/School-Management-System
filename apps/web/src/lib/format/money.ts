/**
 * Platform subscription money helpers.
 *
 * SchoolMA bills platform subscriptions in Ghana Cedis only. Amounts are
 * transported as integer pesewas (1 GHS = 100 pesewas) so no floating point
 * rounding can change what a school is charged. These helpers mirror the API's
 * `common/utils/money.ts`.
 */

export const PLATFORM_CURRENCY = 'GHS';

export function toPesewas(amount: number | string | null | undefined): number {
  const value = Number(amount ?? 0);
  if (!Number.isFinite(value)) return 0;
  return Math.round(value * 100);
}

export function fromPesewas(pesewas: number | string | null | undefined): number {
  const value = Number(pesewas ?? 0);
  if (!Number.isFinite(value)) return 0;
  return value / 100;
}

/** Format integer pesewas as `GH₵1,234.00`. */
export function formatGhsPesewas(pesewas: number | string | null | undefined): string {
  return formatGhs(fromPesewas(pesewas));
}

/** Format a major-unit GHS amount as `GH₵1,234.00`. */
export function formatGhs(amount: number | string | null | undefined): string {
  const value = Number(amount ?? 0);
  const safe = Number.isFinite(value) ? value : 0;
  const formatted = safe.toLocaleString('en-GH', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  });
  return `GH₵${formatted}`;
}

/**
 * Serialise a form input ("1200.50") into integer pesewas for API calls.
 * Returns null when the input is not a valid non-negative amount.
 */
export function parseGhsInputToPesewas(input: string | number | null | undefined): number | null {
  if (input === null || input === undefined || input === '') return null;
  const cleaned = String(input).replace(/[^0-9.]/g, '');
  if (!cleaned || (cleaned.match(/\./g) || []).length > 1) return null;
  const value = Number(cleaned);
  if (!Number.isFinite(value) || value < 0) return null;
  return Math.round(value * 100);
}

export const INTERVAL_LABELS: Record<string, string> = {
  MONTHLY: '/month',
  QUARTERLY: '/quarter',
  SEMI_ANNUAL: '/6 months',
  ANNUAL: '/year',
  YEARLY: '/year',
};
