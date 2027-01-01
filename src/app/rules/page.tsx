import { HouseRulesPokerApp } from "@/components/house-rules-poker-app";
import { getServerSession } from "@/lib/auth/server";

export default async function RulesPage() {
  const session = await getServerSession();
  const initialUser = session
    ? {
        id: session.user.id,
        email: session.user.email,
        name: session.user.name,
      }
    : null;

  return <HouseRulesPokerApp initialUser={initialUser} initialTab="rules" />;
}
