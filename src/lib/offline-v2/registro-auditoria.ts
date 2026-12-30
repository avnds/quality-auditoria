import type { ConfirmacoesRevisaoLocal } from "@/lib/auditorias/revisao-direcionada";
import { LIMITE_ARMAZENAMENTO_V2, lerTransacaoV2, vigiarPrazoV2 } from "./retomada";
import { limparDiagnosticoFoto } from "./diagnostico-fotos";
// Banco exclusivo da V2. Nenhum acesso de escrita ao banco da V1.
export type EscopoOffline = { usuarioId: string; auditoriaId: string; versaoId: string };
export type RespostaOffline = {
    itemId: string; auditoriaSetorId: string;
    resultado: "CONFORME" | "PARCIALMENTE_CONFORME" | "NAO_CONFORME" | "NAO_APLICAVEL";
    observacao: string; revisao: string;
    falhasEnvio?: number; proximaTentativaEm?: number;
    evidenciasAutorizadas?: string[]; bloqueioEnvio?: string;
};
export type MetadadosArquivo = { tamanho: number; tipo: string; sha256: string };
export type EvidenciaOffline = {
    operacaoId: string; itemId: string; evidenciaId?: string;
    tipo: "adicionar" | "substituir" | "remover";
    // Somente para recuperação de registros do formato antigo ou retorno em memória.
    arquivo?: Blob;
    arquivoLocal?: MetadadosArquivo;
    arquivoOriginalLocal?: MetadadosArquivo;
    nomeArquivoOriginal?: string;
    nomeArquivo?: string; reenvioSolicitado?: boolean;
    tentativas?: number; falhas?: number; falhasPreparacao?: number;
    tentativaEmCurso?: boolean; proximaTentativaEm?: number;
    ultimaFalha?: string; criadaEm?: number;
    // Pausa exclusivamente esta operação quando a resposta HTTP requer atenção.
    bloqueioEnvio?: string; ultimaFalhaHttp?: string; repeticoesHttp?: number;
};
export type RegistroOffline = {
    escopo: EscopoOffline; respostas: Record<string, RespostaOffline>;
    evidencias: EvidenciaOffline[]; atualizadoEm: number; snapshot?: unknown;
    confirmacoesRevisao?: ConfirmacoesRevisaoLocal;
};
export type BytesFotografia = MetadadosArquivo & { bytes: ArrayBuffer };
export const BANCO_V2 = "quality-auditorias-offline-v2";
const STORE = "execucoes";
const FOTOS = "fotografias";
const VERSAO = 2;

export function logoutOfflineEmCurso(usuarioId: string): boolean {
    return Number(localStorage.getItem("quality:logout:" + usuarioId) ?? 0) > Date.now();
}
function verificarUsuario(escopo: EscopoOffline) {
    if (logoutOfflineEmCurso(escopo.usuarioId) || localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId) {
        throw new Error("Autorização offline encerrada.");
    }
}
function chave(escopo: EscopoOffline): string {
    if (!escopo.usuarioId || !escopo.auditoriaId || !escopo.versaoId) throw new Error("Escopo offline incompleto.");
    return JSON.stringify([escopo.usuarioId, escopo.auditoriaId, escopo.versaoId]);
}
function chaveFoto(escopo: EscopoOffline, operacaoId: string): string[] {
    return [escopo.usuarioId, escopo.auditoriaId, escopo.versaoId, operacaoId];
}
function chaveOriginal(escopo: EscopoOffline, operacaoId: string): string[] {
    return [...chaveFoto(escopo, operacaoId), "original"];
}
function abrirBanco(): Promise<IDBDatabase> {
    return new Promise((resolve, reject) => {
        if (typeof indexedDB === "undefined") return reject(new Error("Armazenamento offline indisponível neste navegador."));
        const pedido = indexedDB.open(BANCO_V2, VERSAO);
        let bloqueado = false;
        const prazo = vigiarPrazoV2(LIMITE_ARMAZENAMENTO_V2, () => {
            bloqueado = true;
            reject(new Error("Tempo limite ao abrir o armazenamento offline."));
        });
        pedido.onupgradeneeded = () => {
            if (bloqueado) { pedido.transaction?.abort(); return; }
            if (!pedido.result.objectStoreNames.contains(STORE)) pedido.result.createObjectStore(STORE);
            if (!pedido.result.objectStoreNames.contains(FOTOS)) pedido.result.createObjectStore(FOTOS);
            // Os registros antigos ficam intactos até a migração individual verificada.
        };
        pedido.onerror = () => { prazo.cancelar(); reject(pedido.error ?? new Error("Falha ao abrir banco offline.")); };
        pedido.onblocked = () => { prazo.cancelar(); bloqueado = true; reject(new Error("Banco offline bloqueado por outra aba.")); };
        pedido.onsuccess = () => {
            prazo.cancelar();
            const db = pedido.result;
            if (bloqueado) { db.close(); return; }
            db.onversionchange = () => db.close();
            resolve(db);
        };
    });
}
function transacaoEscrita(db: IDBDatabase, stores: string[]): IDBTransaction {
    try { return db.transaction(stores, "readwrite", { durability: "strict" }); }
    catch (erro) {
        if (!(erro instanceof TypeError)) throw erro;
        return db.transaction(stores, "readwrite");
    }
}
async function sha256(bytes: ArrayBuffer): Promise<string> {
    const digest = await crypto.subtle.digest("SHA-256", bytes);
    return Array.from(new Uint8Array(digest), n => n.toString(16).padStart(2, "0")).join("");
}
export async function prepararBytesFotografia(arquivo: Blob): Promise<BytesFotografia> {
    const bytes = await arquivo.arrayBuffer();
    if (!bytes.byteLength || bytes.byteLength !== arquivo.size) throw new Error("Não foi possível ler a fotografia completa.");
    return { bytes, tamanho: bytes.byteLength, tipo: arquivo.type, sha256: await sha256(bytes) };
}
function iguais(a: ArrayBuffer, b: ArrayBuffer): boolean {
    if (!(a instanceof ArrayBuffer) || !(b instanceof ArrayBuffer) || a.byteLength !== b.byteLength) return false;
    const x = new Uint8Array(a), y = new Uint8Array(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return false;
    return true;
}
function metadados(arquivo: BytesFotografia): MetadadosArquivo {
    return { tamanho: arquivo.tamanho, tipo: arquivo.tipo, sha256: arquivo.sha256 };
}

function mesmosMetadados(a: MetadadosArquivo | undefined, b: MetadadosArquivo): boolean {
    return !!a && a.tamanho === b.tamanho && a.tipo === b.tipo && a.sha256 === b.sha256;
}
function conferirBytes(salvo: BytesFotografia | undefined, esperado: BytesFotografia): boolean {
    return !!salvo && mesmosMetadados(salvo, esperado) && iguais(salvo.bytes, esperado.bytes);
}

export async function lerRegistroOffline(escopo: EscopoOffline): Promise<RegistroOffline | null> {
    const id = chave(escopo);
    const db = await abrirBanco();
    try {
        const tx = db.transaction(STORE, "readonly");
        const pedido = tx.objectStore(STORE).get(id);
        return await lerTransacaoV2(tx, pedido, () => (pedido.result as RegistroOffline | undefined) ?? null, "Falha na leitura offline.");
    } finally { db.close(); }
}

// A fila e os arquivos vivem em stores diferentes. Adição, migração de formato
// e exclusão autorizada ocorrem na MESMA transação, sem janelas de perda.
export async function atualizarRegistroOffline(
    escopo: EscopoOffline,
    atualizar: (atual: RegistroOffline) => RegistroOffline,
    opcoes: { gravar?: { operacaoId: string; arquivo: BytesFotografia; permitirRepeticao?: boolean }; excluir?: ReadonlySet<string>; compactar?: { operacaoId: string; original: BytesFotografia; compactado: BytesFotografia } } = {}
): Promise<RegistroOffline> {
    const id = chave(escopo);
    const db = await abrirBanco();
    try {
        return await new Promise<RegistroOffline>((resolve, reject) => {
            const tx = transacaoEscrita(db, [STORE, FOTOS]);
            const store = tx.objectStore(STORE), fotos = tx.objectStore(FOTOS);
            const pedido = store.get(id);
            let novo: RegistroOffline;
            let erro: unknown;
            const abortar = (e: unknown) => { erro = e; tx.abort(); };
            const prazo = vigiarPrazoV2(LIMITE_ARMAZENAMENTO_V2, () => {
                // Se o commit já ocorreu, abort() lança InvalidStateError.
                // Nesse caso espere oncomplete: não invente uma falha de gravação.
                try { abortar(new Error("Gravação local demorada demais. Tente novamente.")); }
                catch { /* Confirmação real ainda necessária. */ }
            });
            pedido.onsuccess = () => {
                try {
                    verificarUsuario(escopo);
                    const atual = (pedido.result as RegistroOffline | undefined) ?? {
                        escopo, respostas: {}, evidencias: [], atualizadoEm: Date.now(),
                    };
                    novo = { ...atualizar(atual), escopo, atualizadoEm: Date.now() };
                    const ids = new Set(novo.evidencias.map(e => e.operacaoId));
                    if (ids.size !== novo.evidencias.length) throw new Error("Operações de foto duplicadas.");
                    for (const anterior of atual.evidencias) {
                        if (!ids.has(anterior.operacaoId)) {
                            if (!opcoes.excluir?.has(anterior.operacaoId)) throw new Error("Descarte de fotografia não autorizado.");
                            fotos.delete(chaveFoto(escopo, anterior.operacaoId));
                            fotos.delete(chaveOriginal(escopo, anterior.operacaoId));
                        }
                    }
                    if (opcoes.gravar) {
                        const { operacaoId, arquivo } = opcoes.gravar;
                        const evidencia = novo.evidencias.find(e => e.operacaoId === operacaoId);
                        if (!evidencia) throw new Error("Registro da fotografia ausente.");
                        const anterior = atual.evidencias.find(e => e.operacaoId === operacaoId);
                        const k = chaveFoto(escopo, operacaoId);
                        if (anterior?.arquivoLocal) {
                            if (!opcoes.gravar.permitirRepeticao || anterior.arquivoLocal.sha256 !== arquivo.sha256 ||
                                anterior.arquivoLocal.tamanho !== arquivo.tamanho || anterior.arquivoLocal.tipo !== arquivo.tipo) {
                                throw new Error("A fotografia já foi gravada.");
                            }
                            // Não sobrescrever: verifique os bytes já existentes.
                        } else {
                            delete evidencia.arquivo;
                            evidencia.arquivoLocal = metadados(arquivo);
                            fotos.add(arquivo, k);
                        }
                        const verificar = fotos.get(k);
                        verificar.onsuccess = () => {
                            const salvo = verificar.result as BytesFotografia | undefined;
                            if (!salvo || salvo.tamanho !== arquivo.tamanho || salvo.tipo !== arquivo.tipo ||
                                salvo.sha256 !== arquivo.sha256 || !iguais(salvo.bytes, arquivo.bytes)) {
                                abortar(new Error("A verificação dos bytes gravados falhou."));
                            }
                        };
                    }
                    if (opcoes.compactar) {
                        const { operacaoId, original, compactado } = opcoes.compactar;
                        const anterior = atual.evidencias.find(e => e.operacaoId === operacaoId);
                        const evidencia = novo.evidencias.find(e => e.operacaoId === operacaoId);
                        if (!anterior || !evidencia || anterior.arquivoOriginalLocal ||
                            !mesmosMetadados(anterior.arquivoLocal, original) ||
                            compactado.tamanho <= 0 || compactado.tamanho >= original.tamanho ||
                            compactado.tamanho > 4_000_000 || compactado.tipo !== "image/jpeg") {
                            throw new Error("A fotografia mudou ou já foi compactada. Nenhum arquivo foi descartado.");
                        }
                        const k = chaveFoto(escopo, operacaoId);
                        const backup = chaveOriginal(escopo, operacaoId);
                        evidencia.arquivoOriginalLocal = metadados(original);
                        evidencia.nomeArquivoOriginal = anterior.nomeArquivo;
                        evidencia.arquivoLocal = metadados(compactado);
                        evidencia.nomeArquivo = (anterior.nomeArquivo || "evidencia").replace(/\.[^.]+$/, "") + "-compactada.jpg";
                        delete evidencia.arquivo;
                        const leitura = fotos.get(k);
                        leitura.onsuccess = () => {
                            try {
                                if (!conferirBytes(leitura.result, original)) throw new Error("Integridade da fotografia original não confirmada.");
                                fotos.add(original, backup);
                                fotos.put(compactado, k);
                                for (const [chave, esperado] of [[backup, original], [k, compactado]] as const) {
                                    const verificar = fotos.get(chave);
                                    verificar.onsuccess = () => {
                                        if (!conferirBytes(verificar.result, esperado)) abortar(new Error("Falha na verificação da compactação. Original preservada."));
                                    };
                                }
                            } catch (e) { abortar(e); }
                        };
                    }
                    store.put(novo, id);
                } catch (e) { abortar(e); }
            };
            tx.oncomplete = () => {
                prazo.cancelar();
                resolve(novo);
                // Uma falha de notificação nunca transforma commit em erro de gravação.
                try { window.dispatchEvent(new CustomEvent("quality:offline:v2:registro-alterado", { detail: escopo })); }
                catch { /* Atualização visual é recuperada na próxima leitura. */ }
            };
            tx.onabort = () => { prazo.cancelar(); reject(erro ?? tx.error ?? new Error("Gravação offline interrompida.")); };
            // Erro de request normalmente causa abort da transação. Espere o
            // resultado terminal, em vez de declarar falha antes do rollback.
            tx.onerror = () => { erro ??= tx.error ?? new Error("Falha na gravação offline."); };
        });
    } finally { db.close(); }
}
export async function lerArquivoEvidencia(escopo: EscopoOffline, evidencia: EvidenciaOffline): Promise<Blob> {
    verificarUsuario(escopo);
    if (!evidencia.arquivoLocal && evidencia.arquivo) {
        // Conversão sob demanda: não apaga o Blob legado se a transação falhar.
        const preparado = await prepararBytesFotografia(evidencia.arquivo);
        await atualizarRegistroOffline(escopo, atual => ({ ...atual, evidencias: atual.evidencias.map(e =>
            e.operacaoId === evidencia.operacaoId ? { ...e } : e
        ) }), { gravar: { operacaoId: evidencia.operacaoId, arquivo: preparado } });
        return new Blob([preparado.bytes], { type: preparado.tipo });
    }
    return lerBytesVerificados(escopo, evidencia.arquivoLocal, chaveFoto(escopo, evidencia.operacaoId));
}
export async function lerArquivoOriginalEvidencia(escopo: EscopoOffline, evidencia: EvidenciaOffline): Promise<Blob> {
    return lerBytesVerificados(escopo, evidencia.arquivoOriginalLocal, chaveOriginal(escopo, evidencia.operacaoId));
}
async function lerBytesVerificados(escopo: EscopoOffline, esperado: MetadadosArquivo | undefined, key: string[]): Promise<Blob> {
    verificarUsuario(escopo);
    if (!esperado) throw new Error("Dados locais da fotografia indisponíveis.");
    const db = await abrirBanco();
    let salvo: BytesFotografia | undefined;
    try {
        const tx = db.transaction(FOTOS, "readonly");
        const pedido = tx.objectStore(FOTOS).get(key);
        salvo = await lerTransacaoV2(tx, pedido, () => pedido.result as BytesFotografia | undefined, "Falha ao ler fotografia.");
    } finally { db.close(); }
    if (!salvo || !(salvo.bytes instanceof ArrayBuffer) || salvo.tamanho !== esperado.tamanho ||
        salvo.tipo !== esperado.tipo || salvo.sha256 !== esperado.sha256 ||
        salvo.bytes.byteLength !== esperado.tamanho || await sha256(salvo.bytes) !== esperado.sha256) {
        throw new Error("Integridade da fotografia não confirmada. Pendência preservada.");
    }
    verificarUsuario(escopo);
    return new Blob([salvo.bytes], { type: salvo.tipo });
}
export async function guardarSnapshotOffline(escopo: EscopoOffline, snapshot: unknown): Promise<void> {
    await atualizarRegistroOffline(escopo, atual => ({ ...atual, snapshot }));
}
export async function registrosDoUsuarioOffline(usuarioId: string, excluir = false): Promise<{ respostas: number; evidencias: number }> {
    if (!usuarioId) throw new Error("Usuário offline não identificado.");
    const db = await abrirBanco();
    try {
        return await new Promise((resolve, reject) => {
            const tx = excluir ? transacaoEscrita(db, [STORE, FOTOS]) : db.transaction(STORE, "readonly");
            const pedido = tx.objectStore(STORE).openCursor();
            const totais = { respostas: 0, evidencias: 0 };
            const diagnosticos: string[] = [];
            pedido.onsuccess = () => {
                const cursor = pedido.result;
                if (!cursor) return;
                const registro = cursor.value as RegistroOffline;
                if (registro.escopo.usuarioId === usuarioId) {
                    totais.respostas += Object.keys(registro.respostas).length;
                    totais.evidencias += registro.evidencias.length;
                    if (excluir) {
                        for (const e of registro.evidencias) {
                            tx.objectStore(FOTOS).delete(chaveFoto(registro.escopo, e.operacaoId));
                            tx.objectStore(FOTOS).delete(chaveOriginal(registro.escopo, e.operacaoId));
                            diagnosticos.push(e.operacaoId);
                        }
                        cursor.delete();
                    }
                }
                cursor.continue();
            };
            tx.oncomplete = () => {
                for (const id of diagnosticos) limparDiagnosticoFoto(id);
                resolve(totais);
            };
            tx.onabort = () => reject(tx.error ?? new Error("Operação offline interrompida."));
            tx.onerror = () => reject(tx.error ?? new Error("Falha ao consultar dados offline."));
        });
    } finally { db.close(); }
}
