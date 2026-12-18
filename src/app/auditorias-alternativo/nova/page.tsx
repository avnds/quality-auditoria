import { requirePermissionV2 } from "@/lib/auditorias-v2/autorizacao-servidor";
import NovaAuditoriaFormV2 from "../_motor/NovaAuditoriaFormV2";
import AcessoAlternativoNegado from "../_motor/AcessoAlternativoNegado";

export default async function NovaAuditoriaAlternativaPage() {
    const auth = await requirePermissionV2("auditorias.iniciar");
    return auth.autorizado ? <NovaAuditoriaFormV2 usuario={auth.usuario} /> : <AcessoAlternativoNegado />;
}
