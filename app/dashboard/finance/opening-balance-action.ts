"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { setOpeningBalances } from "@/lib/finance-data";
import { financePath, parseAmount, paymentMethods } from "@/lib/finance";
import { requireDirector } from "@/lib/worker-data";
import type { MessageKey } from "@/lib/messages";

export async function saveOpeningBalance(_state: { error?: MessageKey }, form: FormData): Promise<{ error?: MessageKey }> {
  await requireDirector();
  const amounts = { cash: "0", transfer: "0", other: "0" };
  for (const method of paymentMethods) {
    const raw = form.get(method);
    if (typeof raw !== "string") return { error: "checkFields" };
    const value = raw.trim();
    const amount = /^0+(?:[.,]0{1,2})?$/.test(value) ? BigInt(0) : parseAmount(value);
    if (amount === null) return { error: "invalidAmount" };
    amounts[method] = amount.toString();
  }
  await setOpeningBalances(amounts);
  revalidatePath(financePath);
  redirect(financePath);
}
