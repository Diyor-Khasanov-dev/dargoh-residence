import { toUzsMinorUnits } from "./finance";
import type { Locale } from "./messages";
import { messages } from "./messages";
import { units, unitScale } from "./quantity";
import { supplyAmount } from "./supply";
import type { WarehouseInventoryRow } from "./warehouse-data";

export function inventoryUnitColumns(locale: Locale, showMoney: boolean, available = false) {
  const t = messages[locale];
  return units.map(unit => ({
    unit,
    headers: [
      (available ? t.inventoryAvailableUnit : t.excelTotalUnit).replace("{unit}", t[unit]),
      ...(showMoney ? (["UZS", "USD"] as const).map(currency =>
        t.excelUnitPrice.replace("{unit}", t[unit]).replace("{currency}", currency)) : []),
    ],
  }));
}

export function inventoryUnitValues(product: WarehouseInventoryRow) {
  const unit = product.unit ?? "pieces";
  const scale = unitScale(unit);
  const { purchase, purchasedQuantity } = product;
  let uzs: bigint | null = null;
  let usd: bigint | null = null;
  if (purchase && purchasedQuantity && purchasedQuantity > 0) {
    const total = supplyAmount(purchase);
    const divisor = BigInt(purchasedQuantity);
    const perUnit = (amount: bigint) => (amount * BigInt(scale) + divisor / BigInt(2)) / divisor;
    if (purchase.currency === "USD") {
      usd = perUnit(total);
      if (purchase.usdRate) uzs = perUnit(toUzsMinorUnits(total, purchase.usdRate));
    } else {
      uzs = perUnit(total);
    }
  }
  return { unit, quantity: product.quantity / scale, uzs, usd };
}
