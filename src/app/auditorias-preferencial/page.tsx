import { redirect } from "next/navigation";
import { resolverRotaPreferencialAuditorias } from "@/lib/auditorias-v2/rota-preferencial";

// Entrada para navegações iniciadas no cliente, sem confiar em permissões locais.
export const dynamic = "force-dynamic";

export default async function AuditoriasPreferencialPage() {
    redirect(await resolverRotaPreferencialAuditorias());
}
