// Telemetria local: nunca bloqueia a fila nem abre transações IndexedDB.
export type DiagnosticoFoto = { tentativas: number; falhas: number; adiamentos: number };
export const EVENTO_DIAGNOSTICO_FOTO = "quality:offline:diagnostico-foto";
export const PREFIXO_DIAGNOSTICO_FOTO = "quality:offline:foto:";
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

export function iniciarTentativaFoto(id: string): (falhou: boolean) => void {
    const token = Symbol();
    envios.set(id, token);
    const anterior = lerDiagnosticoFoto(id);
    guardar(id, { ...anterior, tentativas: anterior.tentativas + 1 });
    return falhou => {
        if (envios.get(id) !== token) return;
        envios.delete(id);
        if (falhou) {
            const atual = lerDiagnosticoFoto(id);
            guardar(id, { ...atual, falhas: atual.falhas + 1 });
        } else avisar(id);
    };
}

export function registrarFalhaRetornoFoto(id: string) {
    const atual = lerDiagnosticoFoto(id);
    if (atual.tentativas > 0) guardar(id, { ...atual, falhas: Math.min(atual.tentativas, atual.falhas + 1) });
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
