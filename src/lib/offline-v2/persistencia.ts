// Solicitação é de melhor esforço: o navegador pode negar ou revogar.
export type EstadoPersistencia = "persistente" | "nao-concedida" | "indisponivel";
let solicitacao: Promise<EstadoPersistencia> | undefined;
export async function solicitarPersistenciaOffline(): Promise<EstadoPersistencia> {
    if (solicitacao) return solicitacao;
    solicitacao = (async () => {
        try {
            const storage = navigator.storage;
            if (!storage?.persisted || !storage.persist) return "indisponivel";
            if (await storage.persisted()) return "persistente";
            return await storage.persist() ? "persistente" : "nao-concedida";
        } catch { return "indisponivel"; }
    })();
    return solicitacao;
}
