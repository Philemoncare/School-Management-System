import { BadRequestException } from '@nestjs/common';

/**
 * SchoolMA platform billing is Ghana-Cedi only.
 *
 * Every amount is stored and calculated as an integer number of pesewas
 * (1 GHS = 100 pesewas). Decimal columns on the legacy tables are mirrors of
 * the integer value and must never be used for arithmetic.
 */
export const PLATFORM_CURRENCY = 'GHS';
export const PESEWAS_PER_CEDI = 100;

export type MoneyInput = number | string | { toString(): string } | null | undefined;

export function assertGhsCurrency(
  currency: string | null | undefined,
  context = 'Platform billing',
): void {
  const code = String(currency || PLATFORM_CURRENCY).toUpperCase();
  if (code !== PLATFORM_CURRENCY) {
    throw new BadRequestException(
      `${context} must be charged in GHS. Received ${code || 'no currency'}.`,
    );
  }
}

export function toPesewas(amount: MoneyInput): number {
  const value = Number(amount ?? 0);
  if (!Number.isFinite(value)) {
    throw new BadRequestException('Invalid monetary amount.');
  }
  return Math.round(value * PESEWAS_PER_CEDI);
}

export function fromPesewas(pesewas: number | null | undefined): number {
  return Math.round(Number(pesewas ?? 0)) / PESEWAS_PER_CEDI;
}

/** Canonical GH₵100.00 display used by API messages and receipts. */
export function formatGhs(pesewas: number | null | undefined): string {
  return `GH₵${fromPesewas(pesewas).toLocaleString('en-US', {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  })}`;
}

/**
 * Resolves the canonical pesewa value for a row that may predate the integer
 * column (or was written by an older module). Prefers the integer column.
 */
export function resolvePesewas(
  pesewas: number | null | undefined,
  legacyAmount: MoneyInput,
): number {
  if (Number.isFinite(Number(pesewas)) && Number(pesewas) > 0) {
    return Math.round(Number(pesewas));
  }
  return toPesewas(legacyAmount);
}
