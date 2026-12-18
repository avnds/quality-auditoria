import { requirePermissionV2 } from "@/lib/auditorias-v2/autorizacao-servidor";
import ExecucaoAuditoriaV2 from "../_motor/ExecucaoAuditoriaV2";
import AcessoAlternativoNegado from "../_motor/AcessoAlternativoNegado";

export default async function ExecutarAuditoriaAlternativaPage() {
    const auth = await requirePermissionV2("auditorias.executar");
    return auth.autorizado ? <ExecucaoAuditoriaV2 web={process.env.QUALITY_RUNTIME !== "desktop"} /> : <AcessoAlternativoNegado />;
}
