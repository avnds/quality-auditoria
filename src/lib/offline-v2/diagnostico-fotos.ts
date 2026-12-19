// Telemetria local: nunca bloqueia a fila nem abre transações IndexedDB.
export type DiagnosticoFoto = { tentativas: number; falhas: number; adiamentos: number };
export const EVENTO_DIAGNOSTICO_FOTO = "quality:offline:v2:diagnostico-foto";
export const PREFIXO_DIAGNOSTICO_FOTO = "quality:offline:v2:foto:";
const memoria = new Map<string, DiagnosticoFoto>();
const envios = new Map<string, symbol>();
const vazio = (): DiagnosticoFoto => ({ tentativas: 0, falhas: 0, adiamentos: 0 });

export function lerDiagnosticoFoto(id: string): DiagnosticoFoto {
    if (memoria.has(id)) return memoria.get(id)!;
    try {
        const dados = localStorage.getItem(PREFIXO_DIAGNOSTICO_FOTO + id);
        if (dados) {
            const valor = JSON.parse(dados) as Partial<DiagnosticoFoto>;
            const validar = (n: unknown) => typeof n === "number" && Number.isSafeInteger(n) && n >= 0 ? n : 0;
            return { tentativas: validar(valor.tentativas), falhas: validar(valor.falhas), adiamentos: validar(valor.adiamentos) };
        }
    } catch { /* Armazenamento indisponível: diagnóstico opcional. */ }
    return vazio();
}

export function fotoEmEnvio(id: string): boolean {
    return envios.has(id);
}

function avisar(id: string) {
    if (typeof window !== "undefined") {
        window.dispatchEvent(new CustomEvent(EVENTO_DIAGNOSTICO_FOTO, { detail: id }));
    }
}

function guardar(id: string, dados: DiagnosticoFoto) {
    try {
        localStorage.setItem(PREFIXO_DIAGNOSTICO_FOTO + id, JSON.stringify(dados));
        memoria.delete(id);
    } catch {
        memoria.set(id, dados);
    }
    avisar(id);
}

// A contagem possui uma única fonte durável: os metadados da fila V2.
export function refletirContadoresFoto(foto: { operacaoId: string; tentativas?: number; falhas?: number }) {
    const atual = lerDiagnosticoFoto(foto.operacaoId);
    const dados = { ...atual, tentativas: foto.tentativas ?? atual.tentativas, falhas: foto.falhas ?? atual.falhas };
    if (atual.tentativas !== dados.tentativas || atual.falhas !== dados.falhas) guardar(foto.operacaoId, dados);
}
export function marcarFotoEmEnvio(id: string): () => void {
    const token = Symbol();
    envios.set(id, token);
    avisar(id);
    return () => {
        if (envios.get(id) !== token) return;
        envios.delete(id);
        avisar(id);
    };
}

export function registrarAdiamentoFotos(ids: Iterable<string>) {
    if (typeof navigator === "undefined" || !navigator.onLine) return;
    for (const id of new Set(ids)) {
        if (fotoEmEnvio(id)) continue;
        const atual = lerDiagnosticoFoto(id);
        guardar(id, { ...atual, adiamentos: atual.adiamentos + 1 });
    }
}

export function limparDiagnosticoFoto(id: string) {
    memoria.delete(id);
    envios.delete(id);
    try { localStorage.removeItem(PREFIXO_DIAGNOSTICO_FOTO + id); } catch { /* Opcional. */ }
    avisar(id);
}
