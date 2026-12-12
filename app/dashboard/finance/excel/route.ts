import { exportLedger } from "../export";

export function GET(request: Request) {
  return exportLedger(request);
}
