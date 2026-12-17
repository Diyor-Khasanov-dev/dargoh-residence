const uuid = "[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
const financeEntryPattern = new RegExp(`^${uuid}(?::installment:[0-9]{1,12}(?::transfer)?)?$`);

export function isFinanceEntryId(value: string) {
  return financeEntryPattern.test(value);
}
