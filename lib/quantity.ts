export const units = ["kg", "liter", "cubicMeter", "meter", "pieces"] as const;
export type Unit = typeof units[number];

export function unitScale(unit: Unit) {
  return unit === "pieces" ? 1 : 1000;
}

export function parseQuantity(value: string, unit: Unit, allowZero = false) {
  const match = /^(\d{1,7})(?:[.,](\d{1,3}))?$/.exec(value.trim());
  if (!match || (unit === "pieces" && match[2])) return null;
  const scale = unitScale(unit);
  const number = Number(match[1]) * scale + Number((match[2] ?? "").padEnd(3, "0"));
  return number >= (allowZero ? 0 : 1) && number <= 1_000_000 * scale ? number : null;
}

export function quantityField(value: number, unit: Unit = "pieces") {
  return String(value / unitScale(unit));
}

export function formatQuantity(value: number, unit: Unit, locale: string) {
  return new Intl.NumberFormat(locale, { maximumFractionDigits: 3 }).format(value / unitScale(unit));
}

export type EnteredQuantity = { unit: Unit; quantity: number; factor: string };

export function stockQuantity(quantity: number, unit: Unit, stockUnit: Unit, factor: string, targetUnit: string):
  { quantity: number; entered?: EnteredQuantity } | { error: "unitMismatch" | "invalidConversion" } {
  if (factor && targetUnit !== stockUnit) return { error: "unitMismatch" };
  if (unit === stockUnit) return { quantity };
  if (!factor) return { error: "unitMismatch" };

  const match = /^(\d{1,7})(?:[.,](\d{1,6}))?$/.exec(factor.trim());
  if (!match) return { error: "invalidConversion" };
  const multiplier = BigInt(match[1] + (match[2] ?? "").padEnd(6, "0"));
  const numerator = BigInt(quantity) * multiplier * BigInt(unitScale(stockUnit));
  const divisor = BigInt(unitScale(unit)) * BigInt(1_000_000);
  const result = numerator / divisor;
  if (result <= BigInt(0) || numerator % divisor !== BigInt(0) || result > BigInt(1_000_000 * unitScale(stockUnit))) {
    return { error: "invalidConversion" };
  }
  return { quantity: Number(result), entered: { unit, quantity, factor: factor.trim().replace(",", ".") } };
}

export function reverseStockQuantity(quantity: number, unit: Unit, stockUnit: Unit, factor: string) {
  const match = /^(\d{1,7})(?:[.,](\d{1,6}))?$/.exec(factor.trim());
  if (!match) return null;
  const multiplier = BigInt(match[1] + (match[2] ?? "").padEnd(6, "0"));
  if (multiplier === BigInt(0)) return null;
  const numerator = BigInt(quantity) * BigInt(unitScale(unit)) * BigInt(1_000_000);
  const divisor = BigInt(unitScale(stockUnit)) * multiplier;
  const result = numerator / divisor;
  return result > BigInt(0) && numerator % divisor === BigInt(0) && result <= BigInt(1_000_000 * unitScale(unit))
    ? Number(result) : null;
}
