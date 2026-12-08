"use client";

import { useActionState, type ReactNode } from "react";
import { messages, type Locale, type MessageKey } from "@/lib/messages";
import type { OperationImportState } from "@/lib/operation-workbook";

export function ExcelImport({ locale, template, help, submit, children }: {
  locale: Locale;
  template: string;
  help: MessageKey;
  submit: (previous: OperationImportState, form: FormData) => Promise<OperationImportState>;
  children?: ReactNode;
}) {
  const t = messages[locale];
  const [state, action, pending] = useActionState(submit, {});

  return (
    <form action={action} className="account-panel worker-form" aria-busy={pending}>
      <div className="setting-row">
        <label htmlFor="excel-workbook">{t.excelFile}</label>
        <div className="field">
          <input id="excel-workbook" type="file" name="workbook" accept=".xlsx" required aria-describedby="excel-help" />
          <p id="excel-help" className="field-help">{t[help]}</p>
          <a className="text-link" href={template}>{t.excelTemplate}</a>
        </div>
      </div>
      {children}
      {state.error && <p className="form-error worker-form-error" role="alert">{t[state.error]}{state.line ? ` ${state.line}.` : ""}</p>}
      {state.count !== undefined && <p className="form-success worker-form-error" role="status">{t.excelImported}{` ${state.count}`}</p>}
      <div className="account-actions">
        <button type="submit" className="button-primary" disabled={pending}>{pending ? t.saving : t.excelImport}</button>
      </div>
    </form>
  );
}
