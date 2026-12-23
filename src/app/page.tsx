import { AuthMapApp } from "@/components/authmap-app";
import { readHistory } from "@/lib/scanner/history";

export const dynamic = "force-dynamic";

export default async function HomePage() {
  const initialHistory = await readHistory();
  return <AuthMapApp initialHistory={initialHistory} />;
}
