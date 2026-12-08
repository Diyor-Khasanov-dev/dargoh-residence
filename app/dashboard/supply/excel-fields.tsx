"use client";

import { useState } from "react";
import { Dropdown } from "@/app/ui/dropdown";
import { messages, type Locale } from "@/lib/messages";

export function SupplyExcelFields({ locale, recipients }: { locale: Locale; recipients: { value: string; label: string }[] }) {
  const t = messages[locale];
  const [recipient, setRecipient] = useState("");
  return <>
    <div className="setting-row">
      <label htmlFor="excel-recipient">{t.supplyRecipient}</label>
      <Dropdown id="excel-recipient" name="recipient" required value={recipient} options={recipients}
        disabled={!recipients.length} placeholder={t.supplyRecipient} onChange={setRecipient} />
    </div>
    <div className="setting-row">
      <label htmlFor="excel-invoices">{t.excelInvoices}</label>
      <input id="excel-invoices" name="invoices" type="file" accept="image/jpeg,image/png,image/webp" required multiple />
    </div>
  </>;
}
