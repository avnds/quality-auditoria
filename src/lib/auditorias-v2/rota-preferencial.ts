import { autorizarMotorV2 } from "./autorizacao-servidor";

// Apenas para atalhos externos aos motores. A V1 continua acessível pelo menu.
export async function resolverRotaPreferencialAuditorias(): Promise<"/auditorias" | "/auditorias-alternativo"> {
    try {
        const auth = await autorizarMotorV2();
        if (auth.autorizado) return "/auditorias-alternativo";
    } catch (erro) {
        // Mesmo fallback do seletor de menu: não bloquear a navegação original.
        console.warn("Rota preferencial de auditorias indisponível:", erro);
    }
    return "/auditorias";
}
