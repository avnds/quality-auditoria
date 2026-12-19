import { registrarEvidenciaPendente } from "./evidencias-pendentes";
import type { EscopoOffline } from "./registro-auditoria";

// A memória NÃO é armazenamento persistente. Esta pequena reserva protege o
// intervalo entre o retorno do seletor nativo e a confirmação do IndexedDB.
export type CapturaTemporaria = {
    operacaoId: string;
    escopo: EscopoOffline;
    itemId: string;
    tipo: "adicionar" | "substituir";
    evidenciaId?: string;
    nomeArquivo: string;
    arquivo: Blob;
    copiaIndependente: boolean;
    estado: "aguardando" | "gravando" | "falha";
    erro?: string;
    tentativasLocais: number;
};
type Interna = {
    captura: CapturaTemporaria;
    idsConfirmados: string[];
    liberarSeletor?: () => void;
    solicitarCopia?: (arquivo: Blob) => void;
};
const registros = new Map<string, Interna>();
const ouvintes = new Set<() => void>();
const vazio: readonly CapturaTemporaria[] = [];
let snapshot = vazio;
let protegendoSaida = false;

function impedirSaida(evento: BeforeUnloadEvent) {
    if (!registros.size) return;
    evento.preventDefault();
    evento.returnValue = "";
}
function notificar() {
    snapshot = Array.from(registros.values(), e => e.captura);
    if (typeof window !== "undefined") {
        if (registros.size && !protegendoSaida) {
            window.addEventListener("beforeunload", impedirSaida);
            protegendoSaida = true;
        } else if (!registros.size && protegendoSaida) {
            window.removeEventListener("beforeunload", impedirSaida);
            protegendoSaida = false;
        }
    }
    for (const ouvir of ouvintes) {
        try { ouvir(); } catch { /* A interface não pode invalidar uma gravação. */ }
    }
}
export function observarCapturasTemporarias(ouvir: () => void) {
    ouvintes.add(ouvir);
    return () => { ouvintes.delete(ouvir); };
}
export const lerCapturasTemporarias = () => snapshot;
export const lerCapturasTemporariasServidor = () => vazio;
export function capturasDoEscopo(escopo: EscopoOffline, itemId?: string) {
    return snapshot.filter(c => c.escopo.usuarioId === escopo.usuarioId &&
        c.escopo.auditoriaId === escopo.auditoriaId && c.escopo.versaoId === escopo.versaoId &&
        (!itemId || c.itemId === itemId));
}
export function possuiCapturaTemporaria(usuarioId: string) {
    return snapshot.some(c => c.escopo.usuarioId === usuarioId);
}
function atualizar(interna: Interna, alteracao: Partial<CapturaTemporaria>) {
    interna.captura = { ...interna.captura, ...alteracao };
    notificar();
}
function liberar(interna: Interna) {
    const callback = interna.liberarSeletor;
    interna.liberarSeletor = undefined;
    try { callback?.(); } catch { /* A cópia não depende da limpeza do DOM. */ }
}
function diagnostico(etapa: string, detalhe: string) {
    if (typeof window === "undefined") return;
    try {
        window.dispatchEvent(new CustomEvent("quality:offline:v2:diagnostico", {
            detail: { etapa, detalhe, horario: Date.now() },
        }));
    } catch { /* Diagnóstico opcional. */ }
}

export function reservarCapturaTemporaria(
    escopo: EscopoOffline,
    alteracao: Pick<CapturaTemporaria, "itemId" | "tipo" | "evidenciaId" | "arquivo" | "nomeArquivo">,
    opcoes: { idsConfirmados?: string[]; liberarSeletor?: () => void; solicitarCopia?: (arquivo: Blob) => void } = {},
): string {
    const operacaoId = crypto.randomUUID();
    registros.set(operacaoId, {
        captura: { ...alteracao, escopo: { ...escopo }, operacaoId, copiaIndependente: false, estado: "aguardando", tentativasLocais: 0 },
        idsConfirmados: [...(opcoes.idsConfirmados ?? [])],
        liberarSeletor: opcoes.liberarSeletor,
        solicitarCopia: opcoes.solicitarCopia,
    });
    // Registra antes de qualquer await; uma ação simultânea já vê a reserva.
    notificar();
    return operacaoId;
}

export async function gravarCapturaTemporaria(operacaoId: string): Promise<boolean> {
    const interna = registros.get(operacaoId);
    if (!interna || interna.captura.estado === "gravando") return false;
    atualizar(interna, { estado: "gravando", erro: undefined, tentativasLocais: interna.captura.tentativasLocais + 1 });
    try {
        const original = interna.captura.arquivo;
        // Não tente materializar arquivos arbitrariamente grandes na memória.
        if (!original.size) throw new Error("O seletor retornou um arquivo vazio.");
        if (original.size > 10 * 1024 * 1024) throw new Error("A imagem deve ter no máximo 10 MB.");
        if (!["image/jpeg", "image/png", "image/webp"].includes(original.type)) throw new Error("Formato de imagem não suportado.");
        if (!interna.captura.copiaIndependente) {
            const bytes = await original.arrayBuffer();
            if (bytes.byteLength !== original.size) throw new Error("Não foi possível ler a fotografia completa.");
            const copia = new Blob([bytes], { type: original.type });
            if (copia.size !== original.size) throw new Error("Não foi possível copiar a fotografia completa.");
            atualizar(interna, { arquivo: copia, copiaIndependente: true });
            // Agora os bytes não dependem mais do File devolvido pelo seletor.
            liberar(interna);
        }
        const c = interna.captura;
        diagnostico("Gravação da captura local — início", c.arquivo.size + " bytes");
        await registrarEvidenciaPendente(c.escopo, {
            itemId: c.itemId, tipo: c.tipo, evidenciaId: c.evidenciaId,
            arquivo: c.arquivo, nomeArquivo: c.nomeArquivo,
        }, interna.idsConfirmados, c.operacaoId);
        // A transação concluiu. A memória já não é a única cópia.
        registros.delete(operacaoId);
        liberar(interna);
        notificar();
        diagnostico("Gravação da captura local — confirmada", c.arquivo.size + " bytes");
        try { interna.solicitarCopia?.(c.arquivo); } catch { /* Backup opcional. */ }
        return true;
    } catch (erro) {
        const mensagem = erro instanceof Error ? erro.message : "Não foi possível gravar a fotografia.";
        atualizar(interna, { estado: "falha", erro: mensagem });
        diagnostico("Gravação da captura local — falha", mensagem);
        // Se a preferência de download estiver ativa, pode ser uma saída.
        // A cópia em memória continua disponível mesmo se o download falhar.
        if (interna.captura.copiaIndependente) {
            try { interna.solicitarCopia?.(interna.captura.arquivo); } catch { /* Opcional. */ }
        }
        return false;
    }
}

// O cartão exige dupla confirmação antes de chamar esta função.
// Enquanto existir uma transação, nunca oferecemos descarte concorrente.
export function descartarCapturaTemporaria(operacaoId: string): boolean {
    const interna = registros.get(operacaoId);
    if (!interna || interna.captura.estado === "gravando") return false;
    registros.delete(operacaoId);
    liberar(interna);
    notificar();
    return true;
}
