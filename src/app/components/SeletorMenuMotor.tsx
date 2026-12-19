import GlobalMenu from "@/app/components/GlobalMenu";
import GlobalMenuV2 from "@/app/auditorias-alternativo/_motor/menu/GlobalMenuV2";
import { autorizarMotorV2 } from "@/lib/auditorias-v2/autorizacao-servidor";

export default async function SeletorMenuMotor() {
    try {
        const auth = await autorizarMotorV2();
        if (auth.autorizado) return <GlobalMenuV2 usuario={auth.usuario} />;
    } catch (erro) {
        // Falha na verificação experimental não deve bloquear o menu original.
        console.warn("Menu alternativo indisponível:", erro);
    }
    return <GlobalMenu />;
}
