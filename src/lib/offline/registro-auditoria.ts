import type { ConfirmacoesRevisaoLocal } from "@/lib/auditorias/revisao-direcionada";
// Persistência local exclusiva da execução de auditorias.
// Não armazena credenciais nem concede autorização para sincronizar.
export type EscopoOffline = {
    usuarioId: string;
    auditoriaId: string;
    versaoId: string;
};

export type RespostaOffline = {
    itemId: string;
    auditoriaSetorId: string;
    resultado: "CONFORME" | "PARCIALMENTE_CONFORME" | "NAO_CONFORME" | "NAO_APLICAVEL";
    observacao: string;
    revisao: string;
};

export type EvidenciaOffline = {
    operacaoId: string;
    itemId: string;
    evidenciaId?: string;
    tipo: "adicionar" | "substituir" | "remover";
    arquivo?: Blob;
    nomeArquivo?: string;
    reenvioSolicitado?: boolean;
};

export type RegistroOffline = {
    escopo: EscopoOffline;
    respostas: Record<string, RespostaOffline>;
    evidencias: EvidenciaOffline[];
    atualizadoEm: number;
    snapshot?: unknown;
    confirmacoesRevisao?: ConfirmacoesRevisaoLocal;
};

const BANCO = "quality-auditorias-offline";
const STORE = "execucoes";
const VERSAO = 1;

export function logoutOfflineEmCurso(usuarioId: string): boolean {
    return Number(localStorage.getItem("quality:logout:" + usuarioId) ?? 0) > Date.now();
}

function chave(escopo: EscopoOffline): string {
    if (!escopo.usuarioId || !escopo.auditoriaId || !escopo.versaoId) {
        throw new Error("Escopo offline incompleto.");
    }
    return JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
}

function abrirBanco(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") {
            reject(new Error("Armazenamento offline indisponível neste navegador."));
            return;
        }
        const pedido = indexedDB.open(BANCO, VERSAO);
        pedido.onupgradeneeded = () => {
            if (!pedido.result.objectStoreNames.contains(STORE)) {
                pedido.result.createObjectStore(STORE);
            }
        };
        pedido.onerror = () => reject(pedido.error ?? new Error("Falha ao abrir banco offline."));
        pedido.onblocked = () => reject(new Error("Banco offline bloqueado por outra aba."));
        pedido.onsuccess = () => {
            const db = pedido.result;
            db.onversionchange = () => db.close();
            resolve(db);
        };
    });
}

export async function lerRegistroOffline(escopo: EscopoOffline): Promise<RegistroOffline | null> {
    const id = chave(escopo);
    const db = await abrirBanco();
    try {
        return await new Promise<RegistroOffline | null>((resolve, reject) => {
            const tx = db.transaction(STORE, "readonly");
            const pedido = tx.objectStore(STORE).get(id);
            tx.oncomplete = () => resolve((pedido.result as RegistroOffline | undefined) ?? null);
            tx.onabort = () => reject(tx.error ?? new Error("Leitura offline interrompida."));
            tx.onerror = () => reject(tx.error ?? pedido.error ?? new Error("Falha na leitura offline."));
        });
    } finally {
        db.close();
    }
}

// Atualização atômica: evita sobrescrever alterações concorrentes de outra aba.
// O callback deve ser síncrono para manter a transação IndexedDB ativa.
export async function atualizarRegistroOffline(
    escopo: EscopoOffline,
    atualizar: (atual: RegistroOffline) => RegistroOffline
): Promise<RegistroOffline> {
    const id = chave(escopo);
    const db = await abrirBanco();
    try {
        return await new Promise<RegistroOffline>((resolve, reject) => {
            const tx = db.transaction(STORE, "readwrite");
            const store = tx.objectStore(STORE);
            const pedido = store.get(id);
            let novo: RegistroOffline;
            let erro: unknown;
            pedido.onsuccess = () => {
                try {
                    if (logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId) {
                        throw new Error("Autorização offline encerrada.");
                    }
                    const atual = (pedido.result as RegistroOffline | undefined) ?? {
                        escopo, respostas: {}, evidencias: [], atualizadoEm: Date.now(),
                    };
                    novo = { ...atualizar(atual), escopo, atualizadoEm: Date.now() };
                    store.put(novo, id);
                } catch (e) {
                    erro = e;
                    tx.abort();
                }
            };
            tx.oncomplete = () => {
                window.dispatchEvent(new CustomEvent("quality:offline:registro-alterado", { detail: escopo }));
                resolve(novo);
            };
            tx.onabort = () => reject(erro ?? tx.error ?? new Error("Gravação offline interrompida."));
            tx.onerror = () => reject(tx.error ?? new Error("Falha na gravação offline."));
        });
    } finally {
        db.close();
    }
}

export async function guardarSnapshotOffline(escopo: EscopoOffline, snapshot: unknown): Promise<void> {
    await atualizarRegistroOffline(escopo, atual => ({ ...atual, snapshot }));
}


// Usado exclusivamente pelo fluxo de logout explícito.
export async function registrosDoUsuarioOffline(usuarioId: string, excluir = false): Promise<{ respostas: number; evidencias: number }> {
    if (!usuarioId) throw new Error("Usuário offline não identificado.");
    const db = await abrirBanco();
    try {
        return await new Promise((resolve, reject) => {
            const tx = db.transaction(STORE, excluir ? "readwrite" : "readonly");
            const pedido = tx.objectStore(STORE).openCursor();
            const totais = { respostas: 0, evidencias: 0 };
            pedido.onsuccess = () => {
                const cursor = pedido.result;
                if (!cursor) return;
                const registro = cursor.value as RegistroOffline;
                if (registro.escopo.usuarioId === usuarioId) {
                    totais.respostas += Object.keys(registro.respostas).length;
                    totais.evidencias += registro.evidencias.length;
                    if (excluir) cursor.delete();
                }
                cursor.continue();
            };
            tx.oncomplete = () => resolve(totais);
            tx.onabort = () => reject(tx.error ?? new Error("Operação offline interrompida."));
            tx.onerror = () => reject(tx.error ?? new Error("Falha ao consultar dados offline."));
        });
    } finally {
        db.close();
    }
}
