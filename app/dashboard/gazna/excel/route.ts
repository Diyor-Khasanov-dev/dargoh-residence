import { permanentRedirect } from "next/navigation";
import { bankPath } from "@/lib/finance";

export function GET(request: Request) {
  permanentRedirect(`${bankPath}/excel${new URL(request.url).search}`);
}
