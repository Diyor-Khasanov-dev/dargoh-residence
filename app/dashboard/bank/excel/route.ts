import { exportLedger } from "../../finance/export";

export function GET(request: Request) {
  return exportLedger(request, true);
}
