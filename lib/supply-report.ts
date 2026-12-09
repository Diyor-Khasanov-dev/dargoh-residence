import { toUzsMinorUnits } from "./finance";
import { unitScale } from "./quantity";
import { supplyAmount, supplyMeasurements, type SupplyExpense } from "./supply";

export const supplyReportUnits = ["kg", "meter", "liter", "cubicMeter", "pieces"] as const;

export function supplyReportAmounts(entry: SupplyExpense) {
  const total = supplyAmount(entry);
  const usd = entry.currency === "USD" ? total : null;
  const uzs = usd === null ? total : entry.usdRate ? toUzsMinorUnits(usd, entry.usdRate) : null;
  return { uzs, usd };
}

export function supplyReportRow(entry: SupplyExpense, showMoney: boolean) {
  const quantities = supplyMeasurements(entry);
  const amounts = showMoney ? supplyReportAmounts(entry) : null;
  const measurements = supplyReportUnits.map(unit => {
    const quantity = quantities[unit] ?? null;
    const scale = unitScale(unit);
    const unitPrice = (amount: bigint | null) => {
      if (amount === null || quantity === null || quantity <= 0) return null;
      const divisor = BigInt(quantity);
      return (amount * BigInt(scale) + divisor / BigInt(2)) / divisor;
    };
    return { unit, quantity, uzs: unitPrice(amounts?.uzs ?? null), usd: unitPrice(amounts?.usd ?? null) };
  });
  return { amounts, measurements };
}
