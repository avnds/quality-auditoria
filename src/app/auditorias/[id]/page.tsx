
"use client";

import { chaveItemRevisao, validarConfirmacoesRevisao, type ItemRevisao, type RevisaoDirecionada, type ConfirmacoesRevisaoLocal } from "@/lib/auditorias/revisao-direcionada";
import ResponsaveisSetor from "@/app/components/ResponsaveisSetor";
import { confirmarExclusaoEvidencias } from "@/lib/auditorias/confirmar-exclusao-evidencias";
import EditarEstruturaAuditoria from "@/app/components/EditarEstruturaAuditoria";

import Link from "next/link";
import { lerPreferenciaCopiaFoto, guardarPreferenciaCopiaFoto, solicitarCopiaFoto } from "@/lib/auditorias/copia-foto-camera";
import { sincronizarRespostas, comFilaDeEnvio, fetchOffline, emitirDiagnosticoOffline, lerRetornoFoto } from "@/lib/offline/sincronizar-respostas";
import { EVENTO_DIAGNOSTICO_FOTO, PREFIXO_DIAGNOSTICO_FOTO, lerDiagnosticoFoto, fotoEmEnvio, registrarAdiamentoFotos } from "@/lib/offline/diagnostico-fotos";
import { listarRespostasPendentes } from "@/lib/offline/respostas-pendentes";
import { registrarRespostaPendente, confirmarRespostaSincronizada } from "@/lib/offline/respostas-pendentes";
import { registrarEvidenciaPendente, confirmarEvidenciaSincronizada, reenfileirarEvidenciaPendente } from "@/lib/offline/evidencias-pendentes";
import { guardarSnapshotOffline, lerRegistroOffline, atualizarRegistroOffline, type RespostaOffline } from "@/lib/offline/registro-auditoria";
import { useParams } from "next/navigation";
import { useEffect, useId, useRef, useState } from "react";
import {
    calcularResultados,
    type RespostaParaCalculo,
    type ResultadoPontuacao,
} from "@/lib/auditorias/calcular-resultados";


type FotoLocal = { operacaoId: string; itemId: string; tipo: string; url: string };

function CartaoFotoPendente({ foto, podeEditar, cancelando, abrir, cancelar, reenfileirar }: {
    foto: FotoLocal; podeEditar: boolean; cancelando: boolean; abrir: () => void; cancelar: () => void; reenfileirar: () => Promise<boolean>;
}) {
    const [diagnostico, setDiagnostico] = useState(() => lerDiagnosticoFoto(foto.operacaoId));
    const [enviando, setEnviando] = useState(() => fotoEmEnvio(foto.operacaoId));
    const [solicitado, setSolicitado] = useState(false);
    const [reposicionada, setReposicionada] = useState(false);
    const toque = useRef(false);
    const timer = useRef<number | undefined>(undefined);
    useEffect(() => {
        const atualizar = () => {
            setDiagnostico(lerDiagnosticoFoto(foto.operacaoId));
            const emEnvio = fotoEmEnvio(foto.operacaoId);
            setEnviando(emEnvio);
            if (emEnvio) setReposicionada(false);
        };
        const evento = (e: Event) => {
            if ((e as CustomEvent<string>).detail === foto.operacaoId) atualizar();
        };
        const armazenamento = (e: StorageEvent) => {
            if (e.key === PREFIXO_DIAGNOSTICO_FOTO + foto.operacaoId || e.key === null) atualizar();
        };
        window.addEventListener(EVENTO_DIAGNOSTICO_FOTO, evento);
        window.addEventListener("storage", armazenamento);
        atualizar();
        return () => {
            window.removeEventListener(EVENTO_DIAGNOSTICO_FOTO, evento);
            window.removeEventListener("storage", armazenamento);
            if (timer.current !== undefined) window.clearTimeout(timer.current);
            toque.current = false;
        };
    }, [foto.operacaoId]);
    const reenviar = async () => {
        if (toque.current || fotoEmEnvio(foto.operacaoId) || cancelando) return;
        toque.current = true;
        setSolicitado(true);
        try {
            const sucesso = await reenfileirar();
            if (sucesso) setReposicionada(!fotoEmEnvio(foto.operacaoId));
        } finally {
            setSolicitado(false);
            // Feedback único de interface; não agenda nem repete sincronizações.
            timer.current = window.setTimeout(() => {
                toque.current = false;
                setReposicionada(false);
            }, 1200);
        }
    };
    const classeBotao = "flex min-h-[36px] w-full items-center justify-center gap-1 rounded border px-1 py-1 text-xs touch-manipulation transition-[transform,background-color] duration-150 active:scale-95 active:bg-slate-200 dark:active:bg-slate-700 motion-reduce:transition-none disabled:opacity-60";
    const spinner = <span aria-hidden="true" className="h-3 w-3 shrink-0 animate-spin rounded-full border border-current border-t-transparent motion-reduce:animate-none" />;
    const starvation = diagnostico.adiamentos >= 3;
    return (
        <div className="rounded-lg border p-2">
            <div className="w-24">
                <button type="button" className="block touch-manipulation" onClick={abrir} aria-label="Ampliar foto pendente">
                    <img src={foto.url} alt="Evidência salva no dispositivo" className="h-24 w-24 rounded object-cover" />
                </button>
                <div className="mt-1 flex justify-center gap-1 text-xs tabular-nums" aria-live="polite">
                    <span title="Tentativas de envio" aria-label={`Tentativas: ${diagnostico.tentativas}`}>T: {diagnostico.tentativas}</span>
                    <span aria-hidden="true">|</span>
                    <span className="text-red-700 dark:text-red-300" title="Falhas de envio" aria-label={`Falhas: ${diagnostico.falhas}`}>F: {diagnostico.falhas}</span>
                </div>
                <p className={`text-center text-[10px] leading-4 ${starvation ? "font-medium text-amber-700 dark:text-amber-300" : ""}`} aria-live="polite"
                    title={starvation ? "Possível starvation: três ou mais adiamentos acumulados por respostas prioritárias." : undefined}>
                    {starvation ? "⚠ Starvation" : foto.tipo === "substituir" ? "Substituição" : "Pendente"}
                </p>
                {(reposicionada || enviando || cancelando) && (
                    <p className="text-center text-[10px] leading-4" aria-live="polite">{cancelando ? "Cancelando…" : enviando ? "Enviando…" : "No fim da fila"}</p>
                )}
                {podeEditar && (
                    <div className="mt-1 flex flex-col gap-1">
                        <button type="button" className={classeBotao + " border-ui-border"} disabled={cancelando || enviando || solicitado || reposicionada} onClick={() => void reenviar()}>
                            {enviando ? <>{spinner} Enviando</> : solicitado ? <>{spinner} Na fila</> : "Reenviar"}
                        </button>
                        <button type="button" className={classeBotao + " border-red-500 text-red-700 dark:text-red-300"} disabled={cancelando} onClick={cancelar}>
                            {cancelando ? <>{spinner} Cancelando</> : "Cancelar"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

type PendenciaEvidencia = { id: string; ordem: number; texto: string; secao: string; semFoto: boolean; fotosPendentes: number };

function MenuPendenciasEvidencias({ pendencias, aoSelecionar }: {
    pendencias: PendenciaEvidencia[];
    aoSelecionar: (itemId: string) => void;
}) {
    const [aberto, setAberto] = useState(false);
    const area = useRef<HTMLDivElement>(null);
    const botao = useRef<HTMLButtonElement>(null);
    const listaId = useId();
    const faltantes = pendencias.filter(item => item.semFoto).length;
    const fotosPendentes = pendencias.reduce((total, item) => total + item.fotosPendentes, 0);

    useEffect(() => {
        if (!pendencias.length) setAberto(false);
    }, [pendencias.length]);

    useEffect(() => {
        if (!aberto) return;
        const fora = (evento: PointerEvent) => {
            if (evento.target instanceof Node && !area.current?.contains(evento.target)) setAberto(false);
        };
        const tecla = (evento: KeyboardEvent) => {
            if (evento.key === "Escape") {
                setAberto(false);
                botao.current?.focus({ preventScroll: true });
            }
        };
        document.addEventListener("pointerdown", fora);
        document.addEventListener("keydown", tecla);
        return () => {
            document.removeEventListener("pointerdown", fora);
            document.removeEventListener("keydown", tecla);
        };
    }, [aberto]);

    return (
        <div ref={area} className="relative flex h-12 items-center px-4 sm:px-6">
            {pendencias.length > 0 && (
                <>
                    <button ref={botao} type="button" aria-expanded={aberto} aria-controls={listaId}
                        className={`flex h-10 w-full touch-manipulation items-center justify-between gap-2 rounded-md border px-3 text-left text-xs font-semibold transition active:scale-[0.98] sm:text-sm ${faltantes ? "border-red-200 bg-red-50 text-[#c22a2e] dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"}`}
                        onClick={() => setAberto(atual => !atual)}>
                        <span className="min-w-0 leading-4" aria-live="polite">
                            {faltantes > 0 && <span className="block">⚠ {faltantes} {faltantes === 1 ? "evidência faltando" : "evidências faltando"}</span>}
                            {fotosPendentes > 0 && <span className="block text-amber-800 dark:text-amber-300">⏳ {fotosPendentes} {fotosPendentes === 1 ? "foto pendente" : "fotos pendentes"}</span>}
                        </span>
                        <span aria-hidden="true">{aberto ? "▲" : "▼"}</span>
                    </button>
                    {aberto && (
                        <div id={listaId} className="absolute left-4 right-4 top-full z-30 max-h-60 overflow-y-auto overscroll-contain rounded-lg border border-red-200 bg-surface p-2 shadow-lg dark:border-red-900 sm:left-6 sm:right-6"
                            aria-label="Pendências de evidências fotográficas">
                            <ul className="space-y-1">
                                {pendencias.map(item => (
                                    <li key={item.id}>
                                        <button type="button"
                                            className="block w-full touch-manipulation rounded-md border border-ui-border bg-surface px-3 py-2 text-left text-sm text-foreground transition hover:bg-muted-surface active:scale-[0.98]"
                                            onClick={() => {
                                                setAberto(false);
                                                aoSelecionar(item.id);
                                            }}>
                                            <span className="font-semibold">{item.secao} · Item {item.ordem}</span>
                                            <span className="block">{item.texto}</span>
                                            {item.semFoto && <span className="mt-1 block text-xs font-semibold text-[#c22a2e] dark:text-red-300">Sem evidência</span>}
                                            {item.fotosPendentes > 0 && <span className="mt-1 block text-xs font-semibold text-amber-800 dark:text-amber-300">{item.fotosPendentes} {item.fotosPendentes === 1 ? "foto apenas no dispositivo" : "fotos apenas no dispositivo"}</span>}
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </div>
                    )}
                </>
            )}
        </div>
    );
}

type EventoDiagnostico = { etapa: string; detalhe: string; horario: number };

function PainelDiagnosticoOffline() {
    const [eventos, setEventos] = useState<EventoDiagnostico[]>([]);
    const [tempos, setTempos] = useState({ total: 0, oculto: 0 });
    const [copiado, setCopiado] = useState(false);
    useEffect(() => {
        let inicio: number | null = null;
        let ocultoDesde: number | null = null;
        let oculto = 0;
        let fim: number | null = null;
        const registrar = (evento: EventoDiagnostico) => {
            if (evento.etapa === "Sincronização iniciada" && (inicio === null || fim !== null)) {
                inicio = evento.horario;
                fim = null;
                oculto = 0;
                ocultoDesde = document.hidden ? inicio : null;
                setEventos([]);
            }
            if (inicio === null || fim !== null) return;
            const agora = evento.horario;
            if (evento.etapa === "Página ocultada" && ocultoDesde === null) ocultoDesde = agora;
            if (evento.etapa === "Página visível" && ocultoDesde !== null) {
                oculto += agora - ocultoDesde;
                ocultoDesde = null;
            }
            if (evento.etapa === "Sincronização concluída") fim = agora;
            setTempos({ total: Math.max(0, agora - inicio), oculto: oculto + (ocultoDesde === null ? 0 : Math.max(0, agora - ocultoDesde)) });
            setEventos(atual => [...atual.slice(-299), evento]);
            setCopiado(false);
        };
        const receber = (evento: Event) => registrar((evento as CustomEvent<EventoDiagnostico>).detail);
        const visibilidade = () => registrar({ etapa: document.hidden ? "Página ocultada" : "Página visível", detalhe: "", horario: Date.now() });
        window.addEventListener("quality:offline:diagnostico", receber);
        document.addEventListener("visibilitychange", visibilidade);
        return () => {
            window.removeEventListener("quality:offline:diagnostico", receber);
            document.removeEventListener("visibilitychange", visibilidade);
        };
    }, []);
    const segundos = (ms: number) => (ms / 1000).toFixed(1) + " s";
    const resumo = "Total: " + segundos(tempos.total) + " | Primeiro plano: " + segundos(tempos.total - tempos.oculto) + " | Segundo plano: " + segundos(tempos.oculto);
    const linhas = eventos.map(e => new Date(e.horario).toLocaleTimeString("pt-BR") + " — " + e.etapa + " " + e.detalhe);
    return (
        <details className="mb-4 rounded-xl border border-ui-border bg-surface p-4 text-foreground">
            <summary className="cursor-pointer font-semibold">Diagnóstico temporário de sincronização</summary>
            <p className="mt-2 break-words text-sm">{resumo}</p>
            <p className="text-xs text-muted-text">Atualizado por eventos. Tempo oculto não comprova suspensão.</p>
            <p className="mt-2 text-sm">Fotos confirmadas nesta sessão: {eventos.filter(e => e.etapa === "confirmação IndexedDB — fim").length}</p>
            <button type="button" className="my-2 rounded border border-ui-border px-3 py-2 text-base" onClick={async () => {
                try { await navigator.clipboard.writeText([resumo, ...linhas].join("\n")); setCopiado(true); }
                catch { setCopiado(false); }
            }}>{copiado ? "Copiado" : "Copiar diagnóstico"}</button>
            <pre className="max-h-64 overflow-auto whitespace-pre-wrap break-all text-xs">{linhas.join("\n") || "Aguardando sincronização..."}</pre>
        </details>
    );
}

type Resultado =
    | "CONFORME"
    | "PARCIALMENTE_CONFORME"
    | "NAO_CONFORME"
    | "NAO_APLICAVEL";

type Evidencia = {
    id: string;
    ordem: number;
    versao?: number;
};

type Item = {
    id: string;
    texto: string;
    orientacao: string | null;
    ordem: number;
    ativo: boolean;
    item_vencimento: number | null;
    resposta: {
        id: string;
        resultado: Resultado | null;
        observacao: string | null;
        respondido_em: string | null;
        evidencias: Evidencia[];
    } | null;
};

type Secao = {
    id: string;
    nome: string;
    descricao: string | null;
    ordem: number;
    itens: Item[];
};

type Setor = {
    auditoria_setor_id: string;
    setor_id: string;
    setor_nome: string;
    gerente_setor_nome?: string | null;
    encarregado_nome?: string | null;
    responsaveis_legado?: boolean;
    checklist_versao_id: string;
    checklist_versao_numero: number;
    checklist_id: string;
    checklist_nome: string;
    ordem: number;
    secoes: Secao[];
};

type Auditoria = {
    id: string;
    loja_id: string;
    loja_nome: string;
    cliente_nome: string;
    auditor_id: string;
    auditor_nome: string;
    auditor_perfil: string;
    usuario_perfil: string;
    usuario_id: string;
    pode_responder: boolean;
    pode_solicitar_revisao?: boolean;
    pode_editar_estrutura?: boolean;
    encarregado_nome: string | null;
    gerente_setor_nome: string | null;
    gerente_loja_nome: string | null;
    criada_em: string;
    versao: {
        id: string;
        numero: number;
        status: string;
        criada_em: string;
        motivo_devolucao: string | null;
        revisao_direcionada?: RevisaoDirecionada | null;
    };
    setores: Setor[];
};

function calcularPontuacaoItens(
    itens: Item[],
    respostasAtuais: Record<string, Resultado>
): ResultadoPontuacao {
    const itensParaCalculo: RespostaParaCalculo[] =
        itens.map((item) => ({
            checklist_item_id: item.id,
            item_vencimento: item.item_vencimento,
            resultado:
                respostasAtuais[item.id] ??
                item.resposta?.resultado ??
                null,
        }));

    return calcularResultados(itensParaCalculo);
}

export default function ExecucaoAuditoriaPage() {
    const params = useParams();
    const id = String(params.id);

    const [auditoria, setAuditoria] =
        useState<Auditoria | null>(null);

    const [carregando, setCarregando] =
        useState(true);

    const [erro, setErro] = useState("");

    const [respostas, setRespostas] = useState<
        Record<string, Resultado>
    >({});

    const [respostaIds, setRespostaIds] = useState<
        Record<string, string>
    >({});

    const [setoresAbertos, setSetoresAbertos] = useState<
        Record<string, boolean>
    >({});

    const [observacoes, setObservacoes] = useState<
        Record<string, string>
    >({});

    const [salvando, setSalvando] = useState<
        Record<string, boolean>
    >({});

    const [erroResposta, setErroResposta] = useState<
        Record<string, string>
    >({});

    const [evidenciaAberta, setEvidenciaAberta] =
        useState<Evidencia | null>(null);

    const [escolhaEvidencia, setEscolhaEvidencia] = useState<
        | { tipo: "adicionar"; itemId: string }
        | { tipo: "substituir"; itemId: string; evidencia: Evidencia }
        | null
    >(null);

    const [itensSolicitados, setItensSolicitados] = useState<ItemRevisao[]>([]);
    const [confirmacoesRevisao, setConfirmacoesRevisao] = useState<ConfirmacoesRevisaoLocal | null>(null);
    const [gravandoRevisao, setGravandoRevisao] = useState(false);
    const revisaoGravandoRef = useRef(0);
    const revisaoAtiva = auditoria?.versao.status === "EM_CORRECAO" ? auditoria.versao.revisao_direcionada ?? null : null;
    const ocultarNaoMarcados = !!revisaoAtiva && (auditoria?.usuario_perfil === "CONSULTOR" || auditoria?.pode_responder === true);
    const revisaoAtualId = revisaoAtiva?.id;
    const usuarioRevisao = auditoria?.usuario_id;
    const versaoRevisao = auditoria?.versao.id;
    const responsavelRevisao = auditoria?.pode_responder === true;
    const chavesSolicitadas = new Set(itensSolicitados.map(chaveItemRevisao));
    const comentariosPendentes = itensSolicitados.filter(item => !item.comentario?.trim()).length;

    function comentarioSolicitado(setorId: string, itemId: string) {
        return itensSolicitados.find(item => item.auditoriaSetorId === setorId && item.checklistItemId === itemId)?.comentario ?? "";
    }

    function alterarComentarioRevisao(setorId: string, itemId: string, comentario: string) {
        setItensSolicitados(atual => atual.map(item =>
            item.auditoriaSetorId === setorId && item.checklistItemId === itemId ? { ...item, comentario } : item
        ));
    }

    function comentarioDaSupervisora(setorId: string, itemId: string) {
        return revisaoAtiva?.itens.find(item => item.auditoriaSetorId === setorId && item.checklistItemId === itemId)?.comentario;
    }
    const chavesRevisadas = new Set(confirmacoesRevisao?.id === revisaoAtualId ? confirmacoesRevisao?.itens.map(chaveItemRevisao) : []);
    const todosRevisados = !revisaoAtiva || revisaoAtiva.itens.every(item => chavesRevisadas.has(chaveItemRevisao(item)));

    function itemSolicitado(setorId: string, itemId: string) {
        return revisaoAtiva?.itens.some(item => item.auditoriaSetorId === setorId && item.checklistItemId === itemId) ?? false;
    }

    function alternarSolicitacao(setorId: string, itemId: string, marcar: boolean) {
        const item = { auditoriaSetorId: setorId, checklistItemId: itemId, comentario: "" };
        const chave = chaveItemRevisao(item);
        setItensSolicitados(atual => marcar ? [...atual.filter(i => chaveItemRevisao(i) !== chave), item] : atual.filter(i => chaveItemRevisao(i) !== chave));
    }

    useEffect(() => {
        setItensSolicitados([]);
    }, [id, versaoRevisao, auditoria?.versao.status]);

    useEffect(() => {
        setConfirmacoesRevisao(null);
        if (!revisaoAtualId || !usuarioRevisao || !versaoRevisao || !responsavelRevisao) return;
        const escopo = { usuarioId: usuarioRevisao, auditoriaId: id, versaoId: versaoRevisao };
        let ativo = true;
        let leitura = 0;
        const carregar = async () => {
            const atual = ++leitura;
            try {
                const registro = await lerRegistroOffline(escopo);
                if (ativo && atual === leitura) setConfirmacoesRevisao(registro?.confirmacoesRevisao?.id === revisaoAtualId ? registro.confirmacoesRevisao : null);
            } catch {
                if (ativo && atual === leitura) setConfirmacoesRevisao(null);
            }
        };
        void carregar();
        const evento = (e: Event) => {
            const escopoEvento = (e as CustomEvent).detail;
            if (escopoEvento?.usuarioId === usuarioRevisao && escopoEvento?.auditoriaId === id && escopoEvento?.versaoId === versaoRevisao) void carregar();
        };
        window.addEventListener("quality:offline:registro-alterado", evento);
        return () => { ativo = false; window.removeEventListener("quality:offline:registro-alterado", evento); };
    }, [revisaoAtualId, usuarioRevisao, versaoRevisao, responsavelRevisao, id]);

    useEffect(() => {
        if (revisaoAtiva && ocultarNaoMarcados) {
            setSetoresAbertos(Object.fromEntries(revisaoAtiva.itens.map(item => [item.auditoriaSetorId, true])));
        }
    }, [revisaoAtualId, ocultarNaoMarcados]);

    async function confirmarItemRevisao(setorId: string, itemId: string, confirmar: boolean) {
        if (!auditoria || !revisaoAtiva || !podeEditarAuditoria(itemId) || !itemSolicitado(setorId, itemId)) return;
        if (confirmar && (!respostas[itemId] ||
            (["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(respostas[itemId]) && !observacoes[itemId]?.trim()))) {
            alert("Preencha a resposta e a observação obrigatória antes de confirmar a revisão.");
            return;
        }
        const revisaoId = revisaoAtiva.id;
        const item = { auditoriaSetorId: setorId, checklistItemId: itemId };
        const chave = chaveItemRevisao(item);
        revisaoGravandoRef.current++;
        setGravandoRevisao(true);
        try {
            const registro = await atualizarRegistroOffline({ usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id }, atual => {
                const anteriores = atual.confirmacoesRevisao?.id === revisaoId ? atual.confirmacoesRevisao.itens : [];
                const itens = anteriores.filter(i => chaveItemRevisao(i) !== chave);
                return { ...atual, confirmacoesRevisao: { id: revisaoId, itens: confirmar ? [...itens, item] : itens } };
            });
            setConfirmacoesRevisao(registro.confirmacoesRevisao ?? null);
        } catch (error) {
            setConfirmacoesRevisao(null);
            alert(error instanceof Error ? error.message : "Não foi possível salvar a confirmação de revisão.");
        } finally {
            revisaoGravandoRef.current--;
            setGravandoRevisao(revisaoGravandoRef.current > 0);
        }
    }

    function invalidarConfirmacaoRevisao(itemId: string) {
        if (!revisaoAtiva) return;
        const item = revisaoAtiva.itens.find(i => i.checklistItemId === itemId);
        if (!item || !chavesRevisadas.has(chaveItemRevisao(item))) return;
        setConfirmacoesRevisao(atual => atual ? { ...atual, itens: atual.itens.filter(i => i.checklistItemId !== itemId) } : atual);
        void confirmarItemRevisao(item.auditoriaSetorId, itemId, false);
    }

    function dadosReenvio(confirmacoes: ConfirmacoesRevisaoLocal | undefined) {
        if (!revisaoAtiva) return {};
        validarConfirmacoesRevisao(revisaoAtiva, confirmacoes?.id, confirmacoes?.itens);
        return { headers: { "Content-Type": "application/json" }, body: JSON.stringify({ revisaoId: revisaoAtiva.id, itensRevisados: confirmacoes!.itens }) };
    }

    function dispositivoMovel() {
        return window.matchMedia("(max-width: 767px) and (pointer: coarse)").matches;
    }

    const [perguntarCopiaFoto, setPerguntarCopiaFoto] = useState(false);
    const [avisosCopiaFoto, setAvisosCopiaFoto] = useState<Record<string, string>>({});
    // Mantém somente a última captura desta auditoria para um download manual,
    // caso o navegador tenha bloqueado a solicitação automática sem informar.
    const [ultimaCopiaFoto, setUltimaCopiaFoto] = useState<{ auditoriaId: string; usuarioId: string; itemId: string; foto: Blob } | null>(null);
    const numeroCapturaCopia = useRef(0);
    const versaoCopiaPorItem = useRef<Record<string, number>>({});
    const confirmandoExclusao = useRef(new Set<string>());

    function escolherOrigemEvidencia(origem: "camera" | "arquivo", preferencia?: boolean) {
        if (!escolhaEvidencia || !auditoria || !podeEditarAuditoria() || confirmandoExclusao.current.has(escolhaEvidencia.itemId)) return;
        if (origem === "camera") {
            if (preferencia !== undefined) {
                guardarPreferenciaCopiaFoto(auditoria.usuario_id, preferencia);
            } else if (lerPreferenciaCopiaFoto(auditoria.usuario_id) === null) {
                setPerguntarCopiaFoto(true);
                return;
            }
        }
        const escolha = escolhaEvidencia;
        setPerguntarCopiaFoto(false);
        setEscolhaEvidencia(null);
        if (escolha.tipo === "adicionar") {
            void adicionarEvidencia(escolha.itemId, origem);
        } else {
            void substituirEvidencia(escolha.evidencia, escolha.itemId, origem);
        }
    }

    function prepararCopiaFoto(origem: "camera" | "arquivo" | undefined, usuarioId: string, itemId: string, arquivo: File) {
        const ativada = origem === "camera" && lerPreferenciaCopiaFoto(usuarioId) === true;
        const numeroCaptura = origem === "camera" ? ++numeroCapturaCopia.current : 0;
        const versaoCopia = versaoCopiaPorItem.current[itemId] ?? 0;
        if (origem === "camera") setUltimaCopiaFoto(null);
        let solicitada = false;
        return (foto: Blob = arquivo) => {
            if (!ativada || solicitada || (versaoCopiaPorItem.current[itemId] ?? 0) !== versaoCopia) return;
            solicitada = true;
            // Não propaga falhas de download nem altera os avisos da evidência.
            try {
                if (numeroCaptura === numeroCapturaCopia.current) {
                    setUltimaCopiaFoto({ auditoriaId: id, usuarioId, itemId, foto });
                }
                const disparada = solicitarCopiaFoto(foto);
                setAvisosCopiaFoto(atual => ({
                    ...atual,
                    [itemId]: disparada ? "" : "Não foi possível solicitar a cópia nos Arquivos do celular.",
                }));
            } catch {
                setAvisosCopiaFoto(atual => ({
                    ...atual,
                    [itemId]: "Não foi possível solicitar a cópia nos Arquivos do celular.",
                }));
            }
        };
    }

    const timersObservacao = useRef<
        Record<string, ReturnType<typeof setTimeout>>
    >({});



    useEffect(() => {
        async function carregarAuditoria() {
            try {
                setCarregando(true);
                setErro("");

                let auditoriaCarregada: Auditoria | undefined;
                let recuperadaLocalmente = false;
                let response: Response | undefined;
                try {
                    response = await fetchOffline(`/api/auditorias/${id}`, { cache: "no-store" });
                } catch (erroRede) {
                    // Somente a mesma aba previamente autorizada pode recuperar o snapshot.
                    const chave = sessionStorage.getItem(`quality:offline:${id}`);
                    if (!chave) throw erroRede;
                    const escopo = JSON.parse(chave) as { usuarioId: string; auditoriaId: string; versaoId: string };
                    if (escopo.auditoriaId !== id) throw erroRede;
                    if (localStorage.getItem("quality:offline:usuario") !== escopo.usuarioId) throw erroRede;
                    const registro = await lerRegistroOffline(escopo);
                    const local = registro?.snapshot as Auditoria | undefined;
                    if (!local || local.id !== id || local.usuario_id !== escopo.usuarioId ||
                        local.versao.id !== escopo.versaoId || !local.pode_responder ||
                        !["ABERTA", "EM_CORRECAO"].includes(local.versao.status)) throw erroRede;
                    auditoriaCarregada = local;
                    recuperadaLocalmente = true;
                }
                if (response) {
                    const data = await response.json();
                    if (!response.ok || !data.success) {
                        sessionStorage.removeItem(`quality:offline:${id}`);
                        throw new Error(data.message || "Não foi possível carregar a auditoria.");
                    }
                    auditoriaCarregada = data.auditoria;
                }
                if (!auditoriaCarregada) throw new Error("Auditoria indisponível.");
                setAuditoria(auditoriaCarregada);

                const respostasSalvas: Record<
                    string,
                    Resultado
                > = {};

                const observacoesSalvas: Record<
                    string,
                    string
                > = {};
                const respostaIdsSalvas: Record<
                    string,
                    string
                > = {};

                auditoriaCarregada.setores.forEach(
                    (setor) => {
                        setor.secoes.forEach(
                            (secao) => {
                                secao.itens.forEach(
                                    (item) => {

                                        if (item.resposta?.id) {
                                            respostaIdsSalvas[item.id] =
                                                item.resposta.id;
                                        }
                                        const resultadoSalvo =
                                            item.resposta
                                                ?.resultado;

                                        if (
                                            resultadoSalvo ===
                                            "CONFORME" ||
                                            resultadoSalvo ===
                                            "PARCIALMENTE_CONFORME" ||
                                            resultadoSalvo ===
                                            "NAO_CONFORME" ||
                                            resultadoSalvo ===
                                            "NAO_APLICAVEL"
                                        ) {
                                            respostasSalvas[
                                                item.id
                                            ] =
                                                resultadoSalvo;
                                        }

                                        if (
                                            item.resposta
                                                ?.observacao
                                        ) {
                                            observacoesSalvas[
                                                item.id
                                            ] =
                                                item.resposta.observacao;
                                        }
                                    }
                                );
                            }
                        );
                    }
                );

                if (auditoriaCarregada.pode_responder && ["ABERTA", "EM_CORRECAO"].includes(auditoriaCarregada.versao.status)) {
                    try {
                        if (!recuperadaLocalmente) localStorage.setItem("quality:offline:usuario", auditoriaCarregada.usuario_id);
                        if (!recuperadaLocalmente) await guardarSnapshotOffline({
                            usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id,
                        }, auditoriaCarregada);
                        if (!recuperadaLocalmente) sessionStorage.setItem(`quality:offline:${id}`, JSON.stringify({ usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id }));
                        const pendentes = await listarRespostasPendentes({
                            usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id,
                        });
                        for (const resposta of pendentes) {
                            respostasSalvas[resposta.itemId] = resposta.resultado;
                            observacoesSalvas[resposta.itemId] = resposta.observacao;
                        }
                    } catch (erroLocal) {
                        console.warn("Não foi possível recuperar respostas locais:", erroLocal);
                    }
                }
                setRespostas(respostasSalvas);
                setObservacoes(
                    observacoesSalvas
                );
                setRespostaIds(respostaIdsSalvas);
            } catch (error) {
                console.error(error);

                setErro(
                    error instanceof Error
                        ? error.message
                        : "Não foi possível carregar a auditoria."
                );
            } finally {
                setCarregando(false);
            }
        }

        if (id) {
            carregarAuditoria();
        }
    }, [id]);

    useEffect(() => {
        const bloquear = (evento: StorageEvent) => {
            if (evento.key !== "quality:offline:bloqueio" && evento.key !== "quality:offline:usuario" && evento.key !== null) return;
            if (evento.key === "quality:offline:usuario" && evento.newValue === auditoria?.usuario_id) return;
            sessionStorage.removeItem(`quality:offline:${id}`);
            window.location.replace("/login");
        };
        window.addEventListener("storage", bloquear);
        return () => window.removeEventListener("storage", bloquear);
    }, [id, auditoria?.usuario_id]);

    const [tentativaMiniatura, setTentativaMiniatura] = useState<Record<string, number>>({});
    const miniaturasComFalha = useRef(new Set<string>());
    useEffect(() => {
        const tentarNovamente = () => {
            if (!navigator.onLine || !miniaturasComFalha.current.size) return;
            const ids = Array.from(miniaturasComFalha.current);
            miniaturasComFalha.current.clear();
            setTentativaMiniatura(atual => {
                const proximo = { ...atual };
                for (const evidenciaId of ids) proximo[evidenciaId] = (atual[evidenciaId] ?? 0) + 1;
                return proximo;
            });
        };
        window.addEventListener("online", tentarNovamente);
        const intervalo = window.setInterval(tentarNovamente, 10000);
        return () => {
            window.removeEventListener("online", tentarNovamente);
            window.clearInterval(intervalo);
        };
    }, []);

    const [fotoLocalAberta, setFotoLocalAberta] = useState<string | null>(null);
    const [fotosLocais, setFotosLocais] = useState<FotoLocal[]>([]);
    const urlsLocais = useRef(new Map<string, string>());
    useEffect(() => () => {
        for (const url of urlsLocais.current.values()) URL.revokeObjectURL(url);
        urlsLocais.current.clear();
    }, []);
    const [cacheOffline, setCacheOffline] = useState<"preparando" | "confirmado" | "indisponivel">("preparando");
    const [estadoOffline, setEstadoOffline] = useState({ online: true, respostas: 0, fotos: 0, disponivel: false });
    const usuarioOffline = auditoria?.usuario_id;
    const versaoOffline = auditoria?.versao.id;
    const permiteOffline = auditoria?.pode_responder === true &&
        ["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status);
    useEffect(() => {
        if (!permiteOffline || carregando) return;
        const elementos = [document.documentElement, document.body];
        const propriedades = ["overscroll-behavior-x", "overscroll-behavior-y"];
        const anteriores = elementos.flatMap(elemento => propriedades.map(propriedade => ({
            elemento,
            propriedade,
            valor: elemento.style.getPropertyValue(propriedade),
            prioridade: elemento.style.getPropertyPriority(propriedade),
        })));
        const restaurar = () => anteriores.forEach(({ elemento, propriedade, valor, prioridade }) => {
            if (valor) elemento.style.setProperty(propriedade, valor, prioridade);
            else elemento.style.removeProperty(propriedade);
        });
        let inicioBorda: { x: number; y: number } | null = null;
        const iniciarGesto = (evento: TouchEvent) => {
            inicioBorda = null;
            if (navigator.onLine || evento.touches.length !== 1) return;
            const toque = evento.touches[0];
            if (toque.clientX <= 24 || toque.clientX >= window.innerWidth - 24) {
                inicioBorda = { x: toque.clientX, y: toque.clientY };
            }
        };
        const protegerGesto = (evento: TouchEvent) => {
            if (navigator.onLine || !inicioBorda || evento.touches.length !== 1) return;
            const toque = evento.touches[0];
            const dx = toque.clientX - inicioBorda.x;
            const dy = toque.clientY - inicioBorda.y;
            if (Math.abs(dx) > 8 && Math.abs(dx) > Math.abs(dy) * 1.5 && evento.cancelable) {
                evento.preventDefault();
            }
        };
        const encerrarGesto = () => { inicioBorda = null; };
        document.addEventListener("touchstart", iniciarGesto, { passive: true, capture: true });
        document.addEventListener("touchmove", protegerGesto, { passive: false, capture: true });
        document.addEventListener("touchend", encerrarGesto, true);
        document.addEventListener("touchcancel", encerrarGesto, true);
        const confirmarSaida = (evento: BeforeUnloadEvent) => {
            if (navigator.onLine) return;
            evento.preventDefault();
            evento.returnValue = "";
        };
        const atualizar = () => {
            if (navigator.onLine) {
                restaurar();
                window.removeEventListener("beforeunload", confirmarSaida);
            } else {
                anteriores.forEach(({ elemento, propriedade }) => elemento.style.setProperty(propriedade, "none"));
                window.addEventListener("beforeunload", confirmarSaida);
            }
        };
        window.addEventListener("online", atualizar);
        window.addEventListener("offline", atualizar);
        atualizar();
        return () => {
            window.removeEventListener("online", atualizar);
            window.removeEventListener("offline", atualizar);
            window.removeEventListener("beforeunload", confirmarSaida);
            document.removeEventListener("touchstart", iniciarGesto, true);
            document.removeEventListener("touchmove", protegerGesto, true);
            document.removeEventListener("touchend", encerrarGesto, true);
            document.removeEventListener("touchcancel", encerrarGesto, true);
            restaurar();
        };
    }, [permiteOffline, carregando]);

    useEffect(() => {
        if (!permiteOffline || carregando) return;
        const chave = "qualityOfflineNavigationGuard";
        const endereco = window.location.href;
        let preparado = window.history.state?.[chave] === endereco;
        let restaurando = false;

        const preparar = (evento: Event) => {
            if (!evento.isTrusted || preparado || window.location.href !== endereco) return;
            // Cria a entrada durante uma interação real, inclusive antes de perder a rede.
            window.history.pushState({ ...window.history.state, [chave]: endereco }, "", endereco);
            preparado = true;
        };

        const interceptar = (evento: PopStateEvent) => {
            if (!preparado || window.location.href !== endereco) return;
            if (evento.state?.[chave] === endereco) {
                restaurando = false;
                if (!navigator.onLine) evento.stopImmediatePropagation();
                return;
            }
            if (restaurando) return;
            evento.stopImmediatePropagation();
            if (navigator.onLine) {
                // Ignora a entrada auxiliar ao voltar com conexão.
                preparado = false;
                window.history.back();
            } else {
                restaurando = true;
                window.history.forward();
            }
        };

        const reconectar = () => {
            restaurando = false;
        };

        window.addEventListener("pointerup", preparar, true);
        window.addEventListener("keydown", preparar, true);
        window.addEventListener("popstate", interceptar, true);
        window.addEventListener("online", reconectar);
        return () => {
            window.removeEventListener("pointerup", preparar, true);
            window.removeEventListener("keydown", preparar, true);
            window.removeEventListener("popstate", interceptar, true);
            window.removeEventListener("online", reconectar);
        };
    }, [id, permiteOffline, carregando]);

    useEffect(() => {
        if (!usuarioOffline || !versaoOffline || !permiteOffline || carregando) return;
        let ativo = true;
        const escopo = { usuarioId: usuarioOffline, auditoriaId: id, versaoId: versaoOffline };
        let sincronizando = false;
        let precisaAtualizar = false;
        let falhasConsecutivas = 0;
        let proximaTentativa = 0;
        let tentativa: number | undefined;
        const paginaVisivel = () => document.visibilityState !== "hidden";
        const agendar = (atraso: number) => {
            if (!ativo || !navigator.onLine || !paginaVisivel()) return;
            if (tentativa !== undefined) window.clearTimeout(tentativa);
            emitirDiagnosticoOffline("Espera para próxima tentativa", Math.round(atraso) + " ms");
            tentativa = window.setTimeout(() => { tentativa = undefined; void sincronizar(); }, atraso);
        };
        const sincronizar = async () => {
            if (!ativo || !navigator.onLine || !paginaVisivel()) return;
            if (sincronizando) return;
            if (tentativa !== undefined) { window.clearTimeout(tentativa); tentativa = undefined; }
            sincronizando = true;
            try {
                const antes = await lerRegistroOffline(escopo);
                if (!ativo) return;
                const temPendencias = !!(Object.keys(antes?.respostas ?? {}).length || antes?.evidencias.length);
                if (!temPendencias && !precisaAtualizar) return;
                if (Date.now() < proximaTentativa && !Object.keys(antes?.respostas ?? {}).length) {
                    agendar(proximaTentativa - Date.now());
                    return;
                }
                precisaAtualizar = true;
                emitirDiagnosticoOffline("Sincronização iniciada");
                let falhou = false;
            await sincronizarRespostas(escopo, (itemId, respostaId) => {
                if (!ativo) return;
                setRespostaIds(atual => ({ ...atual, [itemId]: respostaId }));
            }).catch(erro => {
                console.warn("Sincronização parcial:", erro);
                falhou = true;
                falhasConsecutivas++;
                proximaTentativa = Date.now() + Math.min(10000, 1000 * 2 ** Math.min(falhasConsecutivas, 4));
            }).then(async () => {
                if (!ativo) return;
                if (falhou) {
                    const depois = await lerRegistroOffline(escopo);
                    // Atualize a interface somente se houve progresso parcial.
                    const revisoesRestantes = new Set(Object.values(depois?.respostas ?? {}).map(r => r.revisao));
                    const operacoesRestantes = new Set((depois?.evidencias ?? []).map(e => e.operacaoId));
                    const progresso = !!depois && (Object.values(antes?.respostas ?? {}).some(r => !revisoesRestantes.has(r.revisao)) ||
                        (antes?.evidencias ?? []).some(e => !operacoesRestantes.has(e.operacaoId)));
                    if (!progresso) return;
                    falhasConsecutivas = 0;
                    proximaTentativa = Date.now() + 1000;
                    emitirDiagnosticoOffline("Progresso parcial", "Espera reduzida para 1000 ms");
                } else {
                    falhasConsecutivas = 0;
                    proximaTentativa = 0;
                }
                const retorno = await fetchOffline(`/api/auditorias/${id}`, { cache: "no-store" });
                const dados = await retorno.json();
                const remoto = dados.auditoria as Auditoria | undefined;
                if (!ativo || !retorno.ok || !dados.success || !remoto ||
                    remoto.usuario_id !== usuarioOffline || remoto.versao.id !== versaoOffline) return;
                await guardarSnapshotOffline(escopo, remoto);
                if (!ativo) return;
                const itens = new Map(remoto.setores.flatMap(setor => setor.secoes.flatMap(secao =>
                    secao.itens.map(item => [item.id, item] as const))));
                // A substituição mantém o ID da evidência; altere a URL para invalidar a imagem anterior.
                const idsSubstituidos = new Set((antes?.evidencias ?? []).filter(e => e.tipo === "substituir").map(e => e.evidenciaId));
                const versaoImagem = Date.now();
                const atualizarEvidencia = (e: Evidencia) => idsSubstituidos.has(e.id) ? { ...e, versao: versaoImagem } : e;
                setEvidenciaAberta(atual => atual ? atualizarEvidencia(atual) : atual);
                setAuditoria(atual => atual && atual.versao.id === versaoOffline ? {
                    ...atual,
                    setores: atual.setores.map(setor => ({
                        ...setor,
                        secoes: setor.secoes.map(secao => ({
                            ...secao,
                            itens: secao.itens.map(item => {
                                const respostaRemota = itens.get(item.id)?.resposta;
                                const resposta = respostaRemota ? { ...respostaRemota, evidencias: respostaRemota.evidencias.map(atualizarEvidencia) } : null;
                                return resposta ? { ...item, resposta: item.resposta
                                    ? { ...item.resposta, evidencias: resposta.evidencias }
                                    : resposta } : item;
                            }),
                        })),
                    })),
                } : atual);
                precisaAtualizar = false;
                emitirDiagnosticoOffline("Interface atualizada");
            });
            } catch (erro) {
                console.warn("Sincronização pendente:", erro);
            } finally {
                if (ativo && navigator.onLine && paginaVisivel()) {
                    try {
                        const restante = await lerRegistroOffline(escopo);
                        if (ativo && (Object.keys(restante?.respostas ?? {}).length || restante?.evidencias.length || precisaAtualizar)) {
                            agendar(proximaTentativa > 0 ? Math.max(1000, proximaTentativa - Date.now()) : 5000);
                        } else if (ativo) {
                            emitirDiagnosticoOffline("Sincronização concluída");
                        }
                    } catch (erro) {
                        console.warn("Não foi possível consultar pendências:", erro);
                    }
                }
                sincronizando = false;
            }
        };
        const registroAlterado = (evento: Event) => {
            const alterado = (evento as CustomEvent).detail;
            if (alterado?.usuarioId !== usuarioOffline || alterado?.auditoriaId !== id ||
                alterado?.versaoId !== versaoOffline) return;
            if (sincronizando) return;
            agendar(0);
        };
        window.addEventListener("quality:offline:registro-alterado", registroAlterado);
        const tentarNovamente = () => {
            proximaTentativa = 0;
            falhasConsecutivas = 0;
            if (!sincronizando) agendar(0);
        };
        window.addEventListener("quality:offline:tentar-novamente", tentarNovamente);
        window.addEventListener("online", sincronizar);
        document.addEventListener("visibilitychange", sincronizar);
        sincronizar();
        return () => {
            ativo = false;
            window.removeEventListener("quality:offline:tentar-novamente", tentarNovamente);
            window.removeEventListener("online", sincronizar);
            document.removeEventListener("visibilitychange", sincronizar);
            window.removeEventListener("quality:offline:registro-alterado", registroAlterado);
            if (tentativa !== undefined) window.clearTimeout(tentativa);
        };
    }, [id, usuarioOffline, versaoOffline, permiteOffline, carregando]);

    useEffect(() => {
        if (!usuarioOffline || !versaoOffline || !permiteOffline) return;
        let ativo = true;
        let lendo = false;
        let atualizarNovamente = false;
        const atualizar = async () => {
            if (!ativo) return;
            if (lendo) { atualizarNovamente = true; return; }
            lendo = true;
            try {
                const registro = await lerRegistroOffline({ usuarioId: usuarioOffline, auditoriaId: id, versaoId: versaoOffline });
                if (!ativo) return;
                const fotos = (registro?.evidencias ?? []).flatMap(e => {
                    if (!e.arquivo) return [];
                    let url = urlsLocais.current.get(e.operacaoId);
                    if (!url) {
                        url = URL.createObjectURL(e.arquivo);
                        urlsLocais.current.set(e.operacaoId, url);
                    }
                    return [{ operacaoId: e.operacaoId, itemId: e.itemId, tipo: e.tipo, url }];
                });
                const ids = new Set(fotos.map(f => f.operacaoId));
                for (const [operacaoId, url] of urlsLocais.current) {
                    if (!ids.has(operacaoId)) {
                        URL.revokeObjectURL(url);
                        urlsLocais.current.delete(operacaoId);
                    }
                }
                // Limpe somente avisos de pendência, preservando erros reais.
                const fotosPendentes = new Set((registro?.evidencias ?? []).map(e => e.itemId));
                const respostasPendentes = new Set(Object.values(registro?.respostas ?? {}).map(r => r.itemId));
                setErroResposta(atual => {
                    let novo = atual;
                    for (const [itemId, mensagem] of Object.entries(atual)) {
                        const avisoFoto = mensagem === "Foto salva no dispositivo. Aguardando sincronização." ||
                            mensagem === "Foto salva no dispositivo. Aguardando sincronização da resposta." ||
                            mensagem === "Foto salva no dispositivo. Sincronização pendente.";
                        const avisoResposta = mensagem === "Salvo no dispositivo. Aguardando sincronização.";
                        if ((avisoFoto && !fotosPendentes.has(itemId)) ||
                            (avisoResposta && !respostasPendentes.has(itemId))) {
                            if (novo === atual) novo = { ...atual };
                            delete novo[itemId];
                        }
                    }
                    return novo;
                });
                setFotosLocais(fotos);
                setFotoLocalAberta(atual => atual && ids.has(atual) ? atual : null);
                if (ativo) setEstadoOffline({
                    online: navigator.onLine,
                    respostas: Object.keys(registro?.respostas ?? {}).length,
                    fotos: registro?.evidencias.length ?? 0,
                    disponivel: true,
                });
            } catch {
                if (ativo) setEstadoOffline(atual => ({ ...atual, online: navigator.onLine, disponivel: false }));
            } finally {
                lendo = false;
                if (ativo && atualizarNovamente) {
                    atualizarNovamente = false;
                    void atualizar();
                }
            }
        };
        const registroAlterado = (evento: Event) => {
            const escopo = (evento as CustomEvent).detail;
            if (escopo?.usuarioId === usuarioOffline && escopo?.auditoriaId === id &&
                escopo?.versaoId === versaoOffline) void atualizar();
        };
        const aoVoltar = () => {
            if (document.visibilityState === "visible") void atualizar();
        };
        window.addEventListener("quality:offline:registro-alterado", registroAlterado);
        window.addEventListener("online", atualizar);
        window.addEventListener("offline", atualizar);
        document.addEventListener("visibilitychange", aoVoltar);
        void atualizar();
        return () => {
            ativo = false;
            window.removeEventListener("quality:offline:registro-alterado", registroAlterado);
            window.removeEventListener("online", atualizar);
            window.removeEventListener("offline", atualizar);
            document.removeEventListener("visibilitychange", aoVoltar);
        };
    }, [id, usuarioOffline, versaoOffline, permiteOffline]);

    useEffect(() => {
        if (!permiteOffline || carregando) return;
        if (!("serviceWorker" in navigator) || !window.isSecureContext) {
            setCacheOffline("indisponivel");
            return;
        }
        let ativo = true;
        const receber = (evento: MessageEvent) => {
            if (!ativo || evento.data?.tipo !== "PAGINA_OFFLINE_PREPARADA" ||
                evento.data.url !== window.location.href) return;
            setCacheOffline(evento.data.confirmado ? "confirmado" : "indisponivel");
        };
        navigator.serviceWorker.addEventListener("message", receber);
        async function preparar() {
            try {
                const registro = await navigator.serviceWorker.register("/auditoria-sw.js", { scope: "/", updateViaCache: "none" });
                const pronto = await navigator.serviceWorker.ready;
                if (!ativo || pronto.scope !== registro.scope) return;
                const urls = [
                    ...performance.getEntriesByType("resource").map(recurso => recurso.name),
                    ...Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]")).map(script => script.src),
                    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map(link => link.href),
                ].filter(valor => {
                    const url = new URL(valor, location.origin);
                    return url.origin === location.origin && url.pathname.startsWith("/_next/static/");
                });
                pronto.active?.postMessage({ tipo: "PREPARAR_RECURSOS", urls });
                if (navigator.onLine && sessionStorage.getItem(`quality:offline:${id}`)) {
                    pronto.active?.postMessage({ tipo: "PREPARAR_PAGINA" });
                }
            } catch (erro) {
                if (ativo) setCacheOffline("indisponivel");
                console.warn("Não foi possível preparar o cache offline:", erro);
            }
        }
        void preparar();
        window.addEventListener("online", preparar);
        return () => {
            ativo = false;
            navigator.serviceWorker.removeEventListener("message", receber);
            window.removeEventListener("online", preparar);
        };
    }, [permiteOffline, carregando, id]);

    async function atualizarSnapshotConfirmado(escopo: { usuarioId: string; auditoriaId: string; versaoId: string }) {
        try {
            const retorno = await fetchOffline(`/api/auditorias/${escopo.auditoriaId}`, { cache: "no-store" });
            const dados = await retorno.json();
            const remoto = dados.auditoria as Auditoria | undefined;
            if (retorno.ok && dados.success && remoto?.usuario_id === escopo.usuarioId &&
                remoto.versao.id === escopo.versaoId && remoto.pode_responder &&
                ["ABERTA", "EM_CORRECAO"].includes(remoto.versao.status)) {
                await guardarSnapshotOffline(escopo, remoto);
            }
        } catch (erro) {
            console.warn("Não foi possível atualizar o snapshot offline:", erro);
        }
    }

    async function salvarResposta(
        auditoriaSetorId: string,
        itemId: string,
        resultado: Resultado,
        observacao: string
    ) {
        if (!podeEditarAuditoria(itemId) || !auditoria) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        let pendente: RespostaOffline | undefined;
        setSalvando((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: true,
        }));

        setErroResposta((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: "",
        }));

        try {
            try {
                pendente = await registrarRespostaPendente(escopo, { auditoriaSetorId, itemId, resultado, observacao });
            } catch (erroLocal) {
                console.warn("Armazenamento offline indisponível:", erroLocal);
                if (!navigator.onLine) throw new Error("Não foi possível salvar no dispositivo.");
            }
            if (!navigator.onLine && pendente) {
                setErroResposta((atual) => ({ ...atual, [itemId]: "Salvo no dispositivo. Aguardando sincronização." }));
                return;
            }
            await comFilaDeEnvio(escopo, async () => {
            if (pendente) {
                const atual = await lerRegistroOffline(escopo);
                if (!Object.values(atual?.respostas ?? {}).some(r => r.revisao === pendente?.revisao)) return;
            }
            const response = await fetchOffline(
                `/api/auditorias/${id}/respostas`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        auditoriaSetorId,
                        checklistItemId: itemId,
                        resultado,
                        observacao,
                    }),
                }
            );

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message ||
                    "Não foi possível salvar a resposta."
                );
            }
            await atualizarSnapshotConfirmado(escopo);
            if (pendente) await confirmarRespostaSincronizada(escopo, pendente);
            if (data.resposta?.id) {
                setRespostaIds((estadoAtual) => ({
                    ...estadoAtual,
                    [itemId]: String(data.resposta.id),
                }));
            }

            setAuditoria((auditoriaAtual) => {
                if (!auditoriaAtual) {
                    return auditoriaAtual;
                }

                return {
                    ...auditoriaAtual,
                    setores: auditoriaAtual.setores.map((setor) => ({
                        ...setor,
                        secoes: setor.secoes.map((secao) => ({
                            ...secao,
                            itens: secao.itens.map((item) => {
                                if (item.id !== itemId) {
                                    return item;
                                }

                                return {
                                    ...item,
                                    resposta: {
                                        id: String(data.resposta.id),
                                        resultado,
                                        observacao: observacao || null,
                                        respondido_em:
                                            item.resposta?.respondido_em ?? null,
                                        evidencias:
                                            resultado === "CONFORME" ||
                                                resultado === "NAO_APLICAVEL"
                                                ? []
                                                : item.resposta?.evidencias ?? [],
                                    },
                                };
                            }),
                        })),
                    })),
                };
            });

            });
        } catch (error) {
            console.error(
                "Erro ao salvar resposta:",
                error
            );

            setErroResposta((estadoAtual) => ({
                ...estadoAtual,
                [itemId]:
                    error instanceof Error
                        ? error.message
                        : "Não foi possível salvar a resposta.",
            }));
        } finally {
            setSalvando((estadoAtual) => ({
                ...estadoAtual,
                [itemId]: false,
            }));
        }
    }


    const [acoesFotoPendente, setAcoesFotoPendente] = useState<Record<string, boolean>>({});

    async function reenviarFotoPendente(operacaoId: string, itemId: string): Promise<boolean> {
        if (!auditoria || !podeEditarAuditoria() || acoesFotoPendente[operacaoId] || fotoEmEnvio(operacaoId)) return false;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        try {
            const reposicionada = await reenfileirarEvidenciaPendente(escopo, operacaoId);
            if (reposicionada) window.dispatchEvent(new CustomEvent("quality:offline:tentar-novamente", { detail: operacaoId }));
            return reposicionada;
        } catch {
            setErroResposta(atual => ({ ...atual, [itemId]: "Não foi possível recolocar a fotografia na fila." }));
            return false;
        }
    }

    async function cancelarFotoPendente(operacaoId: string, itemId: string) {
        invalidarConfirmacaoRevisao(itemId);
        if (!auditoria || !podeEditarAuditoria(itemId) || acoesFotoPendente[operacaoId]) return;
        if (!window.confirm("Cancelar esta fotografia pendente? Se o envio já tiver sido concluído, a fotografia será preservada no servidor.")) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        setAcoesFotoPendente(atual => ({ ...atual, [operacaoId]: true }));
        try {
            // Retira a operação imediatamente, sem aguardar o restante da fila.
            // Um envio já recebido pelo servidor pode ser concluído.
            await confirmarEvidenciaSincronizada(escopo, operacaoId);
            window.dispatchEvent(new CustomEvent("quality:offline:cancelar-foto", { detail: operacaoId }));
            setFotoLocalAberta(atual => atual === operacaoId ? null : atual);
            setErroResposta(atual => ({ ...atual, [itemId]: "" }));
        } catch {
            setErroResposta(atual => ({ ...atual, [itemId]: "Não foi possível cancelar a fotografia. Tente novamente." }));
        } finally {
            setAcoesFotoPendente(atual => ({ ...atual, [operacaoId]: false }));
        }
    }

    const fotosEmGravacao = useRef(0);
    const seletorFotoRef = useRef<HTMLInputElement | null>(null);
    const [fotosProcessando, setFotosProcessando] = useState<Record<string, number>>({});

    useEffect(() => () => {
        seletorFotoRef.current?.remove();
        seletorFotoRef.current = null;
    }, []);

    function abrirSeletorFoto(input: HTMLInputElement) {
        seletorFotoRef.current?.remove();
        seletorFotoRef.current = input;
        input.style.position = "fixed";
        input.style.left = "-10000px";
        input.style.width = "1px";
        input.style.height = "1px";
        input.tabIndex = -1;
        input.setAttribute("aria-hidden", "true");
        input.addEventListener("cancel", () => {
            input.remove();
            if (seletorFotoRef.current === input) seletorFotoRef.current = null;
        }, { once: true });
        document.body.appendChild(input);
        input.click();
    }

    async function adicionarEvidencia(
        itemId: string,
        origem?: "camera" | "arquivo"
    ) {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId) || !auditoria || confirmandoExclusao.current.has(itemId)) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        const respostaId = respostaIds[itemId];

        const resultado = respostas[itemId];

        if (
            resultado !== "NAO_CONFORME" &&
            resultado !== "PARCIALMENTE_CONFORME"
        ) {
            return;
        }
        if (!origem && dispositivoMovel()) {
            setPerguntarCopiaFoto(false);
            setEscolhaEvidencia({ tipo: "adicionar", itemId });
            return;
        }
        const input = document.createElement("input");

        input.type = "file";
        input.style.fontSize = "16px";
        input.accept =
            "image/jpeg,image/png,image/webp";
        if (origem === "camera") {
            input.setAttribute("capture", "environment");
        }
        input.onchange = async () => {
            const arquivo = input.files?.[0];
            input.remove();
            if (seletorFotoRef.current === input) seletorFotoRef.current = null;

            if (!arquivo) {
                return;
            }

            const solicitarCopia = prepararCopiaFoto(origem, escopo.usuarioId, itemId, arquivo);
            if (arquivo.size > 10 * 1024 * 1024) {
                solicitarCopia();
                setErroResposta((estadoAtual) => ({
                    ...estadoAtual,
                    [itemId]:
                        "A imagem deve ter no máximo 10 MB.",
                }));
                return;
            }

            fotosEmGravacao.current++;
            setFotosProcessando(atual => ({ ...atual, [itemId]: (atual[itemId] ?? 0) + 1 }));
            let indicadorLocalAtivo = true;
            const concluirIndicadorLocal = () => {
                if (!indicadorLocalAtivo) return;
                indicadorLocalAtivo = false;
                setFotosProcessando(atual => ({ ...atual, [itemId]: Math.max(0, (atual[itemId] ?? 1) - 1) }));
            };
            try {
                setErroResposta((estadoAtual) => ({
                    ...estadoAtual,
                    [itemId]: "",
                }));
                const pendente = await registrarEvidenciaPendente(escopo, {
                    itemId, tipo: "adicionar", arquivo, nomeArquivo: arquivo.name,
                }, auditoria.setores.flatMap(s => s.secoes.flatMap(secao => secao.itens)).find(i => i.id === itemId)?.resposta?.evidencias.map(e => e.id) ?? []);
                concluirIndicadorLocal();
                solicitarCopia(pendente.arquivo);
                if (!navigator.onLine || !respostaId) {
                    setErroResposta((atual) => ({ ...atual, [itemId]: "Foto salva no dispositivo. Aguardando sincronização." }));
                    return;
                }
                const formData = new FormData();

                formData.append(
                    "respostaId",
                    respostaId
                );

                if (!pendente.arquivo) throw new Error("Fotografia local indisponível.");
                formData.append("arquivo", pendente.arquivo, pendente.nomeArquivo ?? "foto.jpg");

                await comFilaDeEnvio(escopo, async () => {
                const atual = await lerRegistroOffline(escopo);
                if (!atual?.evidencias.some(e => e.operacaoId === pendente.operacaoId && !e.reenvioSolicitado)) return;
                // Respostas pendentes têm prioridade sobre qualquer envio de foto.
                if (Object.keys(atual.respostas).length) {
                    registrarAdiamentoFotos([pendente.operacaoId]);
                    setErroResposta(estado => ({ ...estado, [itemId]: "Foto salva no dispositivo. Aguardando sincronização da resposta." }));
                    return;
                }
                formData.set("operacaoId", pendente.operacaoId);
                const response = await fetchOffline(
                    `/api/auditorias/${id}/evidencias`,
                    {
                        method: "POST",
                        body: formData,
                    }
                );

                const data = await lerRetornoFoto(response, pendente.operacaoId);

                if (!response.ok) {
                    throw new Error(
                        data.message ??
                        "Não foi possível salvar a foto."
                    );
                }

                await atualizarSnapshotConfirmado(escopo);
                await confirmarEvidenciaSincronizada(escopo, pendente.operacaoId);
                const evidenciaSalva: Evidencia = {
                    id: String(data.evidencia.id),
                    ordem: Number(data.evidencia.ordem),
                };

                setAuditoria((auditoriaAtual) => {
                    if (!auditoriaAtual) {
                        return auditoriaAtual;
                    }

                    return {
                        ...auditoriaAtual,
                        setores: auditoriaAtual.setores.map(
                            (setor) => ({
                                ...setor,
                                secoes: setor.secoes.map(
                                    (secao) => ({
                                        ...secao,
                                        itens: secao.itens.map(
                                            (item) => {
                                                if (
                                                    item.id !==
                                                    itemId
                                                ) {
                                                    return item;
                                                }

                                                if (
                                                    !item.resposta
                                                ) {
                                                    return item;
                                                }

                                                return {
                                                    ...item,
                                                    resposta: {
                                                        ...item.resposta,
                                                        evidencias: [
                                                            ...item.resposta
                                                                .evidencias,
                                                            evidenciaSalva,
                                                        ],
                                                    },
                                                };
                                            }
                                        ),
                                    })
                                ),
                            })
                        ),
                    };
                });
                });
            } catch (error) {
                solicitarCopia();
                console.error(
                    "Erro ao enviar evidência:",
                    error
                );

                setErroResposta((estadoAtual) => ({
                    ...estadoAtual,
                    [itemId]:
                        error instanceof Error
                            ? error.message
                            : "Não foi possível enviar a foto.",
                }));
            } finally {
                fotosEmGravacao.current--;
                concluirIndicadorLocal();
            }
        };

        abrirSeletorFoto(input);
    }

    const substituirEvidencia = async (
        evidencia: Evidencia,
        itemId: string,
        origem?: "camera" | "arquivo"
    ) => {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId) || !auditoria || confirmandoExclusao.current.has(itemId)) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        if (!origem && dispositivoMovel()) {
            setPerguntarCopiaFoto(false);
            setEscolhaEvidencia({ tipo: "substituir", itemId, evidencia });
            return;
        }
        const input =
            document.createElement("input");

        input.type = "file";
        input.style.fontSize = "16px";
        input.accept =
            "image/jpeg,image/png,image/webp";
        if (origem === "camera") {
            input.setAttribute("capture", "environment");
        }

        input.onchange = async () => {
            const arquivo = input.files?.[0];
            input.remove();
            if (seletorFotoRef.current === input) seletorFotoRef.current = null;

            if (!arquivo) {
                return;
            }

            const solicitarCopia = prepararCopiaFoto(origem, escopo.usuarioId, itemId, arquivo);
            if (arquivo.size > 10 * 1024 * 1024) {
                solicitarCopia();
                alert(
                    "A imagem deve ter no máximo 10 MB."
                );
                return;
            }

            const formData = new FormData();

            formData.append(
                "evidenciaId",
                evidencia.id
            );


            fotosEmGravacao.current++;
            setFotosProcessando(atual => ({ ...atual, [itemId]: (atual[itemId] ?? 0) + 1 }));
            let indicadorLocalAtivo = true;
            const concluirIndicadorLocal = () => {
                if (!indicadorLocalAtivo) return;
                indicadorLocalAtivo = false;
                setFotosProcessando(atual => ({ ...atual, [itemId]: Math.max(0, (atual[itemId] ?? 1) - 1) }));
            };
            let gravadaLocalmente = false;
            try {
                const pendente = await registrarEvidenciaPendente(escopo, {
                    itemId, tipo: "substituir", evidenciaId: evidencia.id, arquivo, nomeArquivo: arquivo.name,
                });
                gravadaLocalmente = true;
                concluirIndicadorLocal();
                solicitarCopia(pendente.arquivo);
                if (!pendente.arquivo) throw new Error("Fotografia local indisponível.");
                formData.append("arquivo", pendente.arquivo, pendente.nomeArquivo ?? "foto.jpg");
                if (!navigator.onLine) {
                    setErroResposta((atual) => ({ ...atual, [itemId]: "Foto salva no dispositivo. Aguardando sincronização." }));
                    return;
                }
                await comFilaDeEnvio(escopo, async () => {
                const atual = await lerRegistroOffline(escopo);
                if (!atual?.evidencias.some(e => e.operacaoId === pendente.operacaoId && !e.reenvioSolicitado)) return;
                // Respostas pendentes têm prioridade sobre qualquer envio de foto.
                if (Object.keys(atual.respostas).length) {
                    registrarAdiamentoFotos([pendente.operacaoId]);
                    setErroResposta(estado => ({ ...estado, [itemId]: "Foto salva no dispositivo. Aguardando sincronização da resposta." }));
                    return;
                }
                formData.set("operacaoId", pendente.operacaoId);
                const response = await fetchOffline(
                    `/api/auditorias/${id}/evidencias`,
                    {
                        method: "PUT",
                        body: formData,
                    }
                );

                const data = await lerRetornoFoto(response, pendente.operacaoId);

                if (!response.ok) {
                    throw new Error(
                        data.message ??
                        "Não foi possível substituir a foto."
                    );
                }

                await atualizarSnapshotConfirmado(escopo);
                await confirmarEvidenciaSincronizada(escopo, pendente.operacaoId);
                const evidenciaAtualizada: Evidencia = {
                    id: String(data.evidencia.id),
                    ordem: Number(
                        data.evidencia.ordem
                    ),
                    versao: Date.now(),
                };

                setAuditoria(
                    (auditoriaAtual) => {
                        if (!auditoriaAtual) {
                            return auditoriaAtual;
                        }

                        return {
                            ...auditoriaAtual,
                            setores:
                                auditoriaAtual.setores.map(
                                    (setor) => ({
                                        ...setor,
                                        secoes:
                                            setor.secoes.map(
                                                (
                                                    secao
                                                ) => ({
                                                    ...secao,
                                                    itens:
                                                        secao.itens.map(
                                                            (
                                                                item
                                                            ) => {
                                                                if (
                                                                    item.id !==
                                                                    itemId
                                                                ) {
                                                                    return item;
                                                                }

                                                                if (
                                                                    !item.resposta
                                                                ) {
                                                                    return item;
                                                                }

                                                                return {
                                                                    ...item,
                                                                    resposta:
                                                                    {
                                                                        ...item.resposta,
                                                                        evidencias:
                                                                            item.resposta.evidencias.map(
                                                                                (
                                                                                    evidenciaAtual
                                                                                ) =>
                                                                                    evidenciaAtual.id ===
                                                                                        evidencia.id
                                                                                        ? evidenciaAtualizada
                                                                                        : evidenciaAtual
                                                                            ),
                                                                    },
                                                                };
                                                            }
                                                        ),
                                                })
                                            ),
                                    })
                                ),
                        };
                    }
                );

                setEvidenciaAberta(

                    (aberta) =>
                        aberta?.id === evidencia.id
                            ? evidenciaAtualizada
                            : aberta
                );
                });
            } catch (error) {
                solicitarCopia();
                console.error(
                    "Erro ao substituir evidência:",
                    error
                );

                if (gravadaLocalmente) {
                    setErroResposta(atual => ({ ...atual, [itemId]: "Foto salva no dispositivo. Sincronização pendente." }));
                    return;
                }
                alert(
                    error instanceof Error
                        ? error.message
                        : "Não foi possível substituir a foto."
                );
            } finally {
                fotosEmGravacao.current--;
                concluirIndicadorLocal();
            }
        };

        abrirSeletorFoto(input);
    };
    // Alterações estruturais são exclusivamente online e nunca descartam a fila.
    async function verificarPendenciasEstrutura() {
        if (!auditoria || !navigator.onLine ||
            !["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status) ||
            !auditoria.pode_editar_estrutura) {
            throw new Error("Conecte-se à internet e atualize a auditoria aberta para editar sua estrutura.");
        }
        if (fotosEmGravacao.current > 0 || Object.values(salvando).some(Boolean) ||
            Object.keys(timersObservacao.current).length || Object.values(acoesFotoPendente).some(Boolean)) {
            throw new Error("Aguarde a conclusão dos salvamentos antes de editar a estrutura.");
        }
        // MASTER/SUPERVISORA que apenas visualizam a auditoria não mantêm
        // uma fila local para o auditor responsável.
        if (auditoria.pode_responder) {
            const registro = await lerRegistroOffline({
                usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id,
            });
            if (Object.keys(registro?.respostas ?? {}).length || registro?.evidencias.length) {
                throw new Error("Aguarde a sincronização das respostas e fotos pendentes antes de editar.");
            }
        }
    }

    async function enviarParaValidacao() {
        if (revisaoGravandoRef.current || !todosRevisados) { alert("Confirme a revisão de todos os itens solicitados."); return; }
        if (!auditoria || !podeEditarAuditoria()) {
            return;
        }

        if (
            auditoria.versao.status !== "ABERTA" &&
            auditoria.versao.status !== "EM_CORRECAO"
        ) {
            return;
        }

        if (fotosEmGravacao.current > 0 || !navigator.onLine || Object.values(salvando).some(Boolean) || Object.keys(timersObservacao.current).length) {
            alert("Aguarde a conclusão dos salvamentos antes de enviar a auditoria.");
            return;
        }
        try {
            const registro = await lerRegistroOffline({ usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id });
            if (registro && (Object.keys(registro.respostas).length || registro.evidencias.length)) {
                alert("Aguarde a sincronização das respostas e fotos pendentes.");
                return;
            }
        } catch {
            alert("Não foi possível verificar as pendências locais.");
            return;
        }
        const estaEmCorrecao =
            auditoria.versao.status === "EM_CORRECAO";

        const confirmar = window.confirm(
            estaEmCorrecao
                ? "Deseja reenviar esta auditoria para validação?\n\nAs correções serão enviadas na mesma versão da auditoria."
                : "Deseja enviar esta auditoria para validação?\n\nDepois do envio, a auditoria não poderá mais ser editada nesta versão."
        );

        if (!confirmar) {
            return;
        }

        try {
            setErro("");

            const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
            const response = await comFilaDeEnvio(escopo, async () => {
                const registro = await lerRegistroOffline(escopo);
                if (fotosEmGravacao.current > 0 || !navigator.onLine || Object.keys(timersObservacao.current).length ||
                    Object.keys(registro?.respostas ?? {}).length || registro?.evidencias.length) {
                    throw new Error("Ainda existem salvamentos pendentes. Aguarde a sincronização.");
                }
                return fetchOffline(`/api/auditorias/${id}/enviar-validacao`, { method: "POST", ...dadosReenvio(registro?.confirmacoesRevisao) });
            });

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message ??
                    "Não foi possível enviar a auditoria para validação."
                );
            }

            sessionStorage.removeItem(`quality:offline:${id}`);
            setAuditoria((auditoriaAtual) => {
                if (!auditoriaAtual) {
                    return auditoriaAtual;
                }

                return {
                    ...auditoriaAtual,
                    versao: {
                        ...auditoriaAtual.versao,
                        status: "ENVIADA",
                    },
                };
            });
        } catch (error) {
            console.error(
                "Erro ao enviar auditoria para validação:",
                error
            );

            alert(error instanceof Error ? error.message : "Não foi possível enviar a auditoria para validação.");
        }
    }

    async function finalizarAuditoria() {
        if (!auditoria) return;

        if (
            auditoria.usuario_perfil !== "SUPERVISORA" ||
            auditoria.versao.status !== "ENVIADA"
        ) {
            return;
        }

        const confirmar = window.confirm(
            "Deseja finalizar esta auditoria?\n\nDepois da finalização, esta versão será encerrada."
        );

        if (!confirmar) return;

        try {
            setErro("");

            const response = await fetch(
                `/api/auditorias/${id}/finalizar`,
                {
                    method: "POST",
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message ??
                    "Não foi possível finalizar a auditoria."
                );
            }

            setAuditoria((auditoriaAtual) => {
                if (!auditoriaAtual) return auditoriaAtual;

                return {
                    ...auditoriaAtual,
                    versao: {
                        ...auditoriaAtual.versao,
                        status: "FINALIZADA",
                    },
                };
            });
        } catch (error) {
            console.error(
                "Erro ao finalizar auditoria:",
                error
            );

            setErro(
                error instanceof Error
                    ? error.message
                    : "Não foi possível finalizar a auditoria."
            );
        }
    }

    async function devolverParaCorrecao() {
        if (
            !auditoria ||
            auditoria.usuario_perfil !== "SUPERVISORA" ||
            auditoria.versao.status !== "ENVIADA"
        ) {
            return;
        }

        if (itensSolicitados.length === 0) {
            alert("Selecione pelo menos um item para revisão.");
            return;
        }
        if (comentariosPendentes > 0) {
            alert("Informe um comentário para cada item marcado antes de devolver.");
            return;
        }
        const motivo = window.prompt(
            "Informe o motivo da devolução para correção:"
        );

        if (motivo === null) {
            return;
        }

        if (!motivo.trim()) {
            setErro("O motivo da devolução é obrigatório.");
            return;
        }

        if (motivo.trim().length > 2000) {
            setErro(
                "O motivo deve ter no máximo 2000 caracteres."
            );
            return;
        }

        const confirmar = window.confirm(
            "Deseja devolver esta auditoria para correção?\n\nA mesma versão será reaberta, preservando as respostas e evidências."
        );

        if (!confirmar) {
            return;
        }

        try {
            setErro("");

            const response = await fetch(
                `/api/auditorias/${id}/devolver`,
                {
                    method: "POST",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        motivo: motivo.trim(),
                        versaoId: auditoria.versao.id,
                        itens: itensSolicitados,
                    }),
                }
            );

            const data = await response.json();

            if (!response.ok) {
                throw new Error(
                    data.message ??
                    "Não foi possível devolver a auditoria para correção."
                );
            }

            setAuditoria((auditoriaAtual) => {
                if (!auditoriaAtual) {
                    return auditoriaAtual;
                }

                return {
                    ...auditoriaAtual,
                    versao: {
                        ...auditoriaAtual.versao,
                        status: "EM_CORRECAO",
                        motivo_devolucao: motivo.trim(),
                        revisao_direcionada: data.revisaoDirecionada,
                    },
                };
            });
        } catch (error) {
            console.error(
                "Erro ao devolver auditoria para correção:",
                error
            );

            setErro(
                error instanceof Error
                    ? error.message
                    : "Não foi possível devolver a auditoria para correção."
            );
        }
    }
    function podeEditarAuditoria(itemId?: string) {
        if (itemId && revisaoAtiva && !revisaoAtiva.itens.some(item => item.checklistItemId === itemId)) return false;
        return (
            auditoria?.pode_responder === true &&
            (auditoria.versao.status === "ABERTA" ||
            auditoria.versao.status === "EM_CORRECAO")
        );
    }


    async function selecionarResultado(
        auditoriaSetorId: string,
        itemId: string,
        resultado: Resultado
    ) {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId) || !auditoria || confirmandoExclusao.current.has(itemId)) return;

        if (resultado === "CONFORME" || resultado === "NAO_APLICAVEL") {
            // Uma foto ainda em preparação pode não ter chegado ao IndexedDB.
            if ((fotosProcessando[itemId] ?? 0) > 0) {
                window.alert("Aguarde a gravação da fotografia deste item antes de alterar a resposta.");
                return;
            }
            confirmandoExclusao.current.add(itemId);
            try {
                const itemAtual = auditoria.setores.find(s => s.auditoria_setor_id === auditoriaSetorId)
                    ?.secoes.flatMap(secao => secao.itens).find(item => item.id === itemId);
                let possuiEvidencias = !!itemAtual?.resposta?.evidencias.length || fotosLocais.some(f => f.itemId === itemId);
                let pendenciasIncertas = false;
                const anterior = respostas[itemId] ?? itemAtual?.resposta?.resultado;
                // Consulta local somente se vinha de resposta que admite foto e
                // nenhuma evidência está visível, para identificar pendências ocultas.
                if (!possuiEvidencias && (anterior === "NAO_CONFORME" || anterior === "PARCIALMENTE_CONFORME")) {
                    try {
                        const registro = await lerRegistroOffline({
                            usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id,
                        });
                        const snapshot = registro?.snapshot as Auditoria | undefined;
                        const itemConfirmado = snapshot?.setores.find(s => s.auditoria_setor_id === auditoriaSetorId)
                            ?.secoes.flatMap(secao => secao.itens).find(item => item.id === itemId);
                        possuiEvidencias = !!registro?.evidencias.some(e => e.itemId === itemId) ||
                            !!itemConfirmado?.resposta?.evidencias.length;
                    } catch {
                        pendenciasIncertas = true;
                    }
                }
                if ((possuiEvidencias || pendenciasIncertas) &&
                    !confirmarExclusaoEvidencias(resultado, mensagem => window.confirm(mensagem), pendenciasIncertas)) {
                    return;
                }

                // Executado só depois das duas confirmações, quando necessárias.
                // Invalida também callbacks de uma captura iniciada anteriormente.
                versaoCopiaPorItem.current[itemId] = (versaoCopiaPorItem.current[itemId] ?? 0) + 1;
                setUltimaCopiaFoto(atual => atual?.itemId === itemId ? null : atual);
                setAvisosCopiaFoto(atual => ({ ...atual, [itemId]: "" }));
            } finally {
                confirmandoExclusao.current.delete(itemId);
            }
        }

        if (timersObservacao.current[itemId]) {
            clearTimeout(timersObservacao.current[itemId]);
            delete timersObservacao.current[itemId];
        }
        setErroResposta((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: "",
        }));

        const observacaoAtual =
            observacoes[itemId] ?? "";

        const exigeObservacao =
            resultado ===
            "PARCIALMENTE_CONFORME" ||
            resultado === "NAO_CONFORME";

        /*
         * Para resultados que exigem observação,
         * mantemos a observação atual.
         *
         * Para CONFORME e NÃO APLICÁVEL,
         * a observação deve ser apagada.
         */
        const observacaoParaSalvar =
            exigeObservacao
                ? observacaoAtual.trim()
                : "";

        /*
         * Não permite salvar PARCIALMENTE_CONFORME
         * ou NAO_CONFORME sem observação.
         */
        if (
            exigeObservacao &&
            !observacaoParaSalvar
        ) {
            setRespostas((estadoAtual) => ({
                ...estadoAtual,
                [itemId]: resultado,
            }));

            return;
        }

        /*
         * Atualiza a interface imediatamente.
         */
        setRespostas((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: resultado,
        }));

        /*
         * Se mudou para CONFORME ou
         * NÃO APLICÁVEL, limpa também
         * a observação local.
         */
        setObservacoes((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: observacaoParaSalvar,
        }));

        /*
         * Salva imediatamente no banco.
         */
        await salvarResposta(
            auditoriaSetorId,
            itemId,
            resultado,
            observacaoParaSalvar
        );
    }

    function alterarObservacao(
        auditoriaSetorId: string,
        itemId: string,
        observacao: string
    ) {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId)) {
            return;
        }
        setObservacoes((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: observacao,
        }));

        setErroResposta((estadoAtual) => ({
            ...estadoAtual,
            [itemId]: "",
        }));

        if (timersObservacao.current[itemId]) {
            clearTimeout(
                timersObservacao.current[itemId]
            );
            delete timersObservacao.current[itemId];
        }

        const resultadoAtual =
            respostas[itemId];

        if (
            resultadoAtual !==
            "PARCIALMENTE_CONFORME" &&
            resultadoAtual !== "NAO_CONFORME"
        ) {
            return;
        }

        /*
         * Não tenta salvar observação vazia,
         * pois ela é obrigatória.
         */
        if (!observacao.trim()) {
            return;
        }

        /*
         * Salva automaticamente após
         * 5 segundos sem nova alteração.
         */
        timersObservacao.current[itemId] =
            setTimeout(() => {
                delete timersObservacao.current[itemId];
                salvarResposta(
                    auditoriaSetorId,
                    itemId,
                    resultadoAtual,
                    observacao.trim()
                );
            }, 5000);
    }

    async function salvarObservacaoAoSair(
        auditoriaSetorId: string,
        itemId: string
    ) {
        if (!podeEditarAuditoria(itemId)) {
            return;
        }
        const resultadoAtual = respostas[itemId];
        const observacaoAtual = observacoes[itemId] ?? "";

        if (
            resultadoAtual !==
            "PARCIALMENTE_CONFORME" &&
            resultadoAtual !== "NAO_CONFORME"
        ) {
            return;
        }

        if (!observacaoAtual.trim()) {
            return;
        }

        if (!timersObservacao.current[itemId]) return;
        clearTimeout(timersObservacao.current[itemId]);
        delete timersObservacao.current[itemId];

        await salvarResposta(
            auditoriaSetorId,
            itemId,
            resultadoAtual,
            observacaoAtual.trim()
        );
    }

    useEffect(() => {
        return () => {
            Object.values(
                timersObservacao.current
            ).forEach((timer) => {
                clearTimeout(timer);
            });
        };
    }, []);

    if (carregando) {
        return (
            <main className="min-h-screen bg-muted-surface p-6">
                <div className="mx-auto max-w-7xl">
                    <div className="rounded-xl border border-ui-border bg-surface p-8 text-center shadow-sm">
                        <p className="text-muted-text">
                            Carregando auditoria...
                        </p>
                    </div>
                </div>
            </main>
        );
    }

    if (erro || !auditoria) {
        return (
            <main className="min-h-screen bg-muted-surface p-6">
                <div className="mx-auto max-w-7xl">
                    <Link
                        href="/auditorias"
                        className="mb-6 inline-flex min-h-[44px] items-center rounded-lg border border-ui-border bg-surface px-4 py-2 font-medium text-foreground transition hover:bg-muted-surface"
                    >
                        ← Voltar para auditorias
                    </Link>

                    <div className="rounded-xl border border-red-200 dark:border-red-800 bg-surface p-8 text-center shadow-sm">
                        <h1 className="text-lg font-semibold text-red-700 dark:text-red-300">
                            Não foi possível carregar a auditoria
                        </h1>

                        <p className="mt-2 text-sm text-muted-text">
                            {erro ||
                                "Auditoria não encontrada."}
                        </p>
                    </div>
                </div>
            </main>
        );
    }

    function alternarSetor(setorId: string) {
        setSetoresAbertos((estadoAtual) => ({
            ...estadoAtual,
            [setorId]: !estadoAtual[setorId],
        }));
    }

    const resultadosSetores = auditoria.setores.map(
        (setor) => {
            const itensSetor = setor.secoes.flatMap(
                (secao) => secao.itens
            );

            return {
                id: setor.auditoria_setor_id,
                nome: setor.setor_nome,
                resultado: calcularPontuacaoItens(
                    itensSetor,
                    respostas
                ),
            };
        }
    );

    const resultadosGerais: ResultadoPontuacao = {
        totalItens: 0,
        totalRespondidos: 0,
        totalConformes: 0,
        totalParcialmenteConformes: 0,
        totalNaoConformes: 0,
        totalNaoAplicaveis: 0,
        totalPendentes: 0,
        pontosObtidos: 0,
        maximoAplicavel: 0,
        percentual: null,
        alertaAbaixoDe60: false,
    };

    let somaPercentuaisPonderados = 0;
    let denominadorPercentuais = 0;

    for (const setor of resultadosSetores) {
        const resultado = setor.resultado;

        resultadosGerais.totalItens += resultado.totalItens;
        resultadosGerais.totalRespondidos += resultado.totalRespondidos;
        resultadosGerais.totalConformes += resultado.totalConformes;
        resultadosGerais.totalParcialmenteConformes +=
            resultado.totalParcialmenteConformes;
        resultadosGerais.totalNaoConformes +=
            resultado.totalNaoConformes;
        resultadosGerais.totalNaoAplicaveis +=
            resultado.totalNaoAplicaveis;
        resultadosGerais.totalPendentes += resultado.totalPendentes;
        resultadosGerais.pontosObtidos += resultado.pontosObtidos;
        resultadosGerais.maximoAplicavel += resultado.maximoAplicavel;

        if (
            resultado.percentual !== null &&
            resultado.maximoAplicavel > 0
        ) {
            somaPercentuaisPonderados +=
                resultado.percentual * resultado.maximoAplicavel;

            denominadorPercentuais += resultado.maximoAplicavel;
        }
    }

    if (denominadorPercentuais > 0) {
        resultadosGerais.percentual =
            somaPercentuaisPonderados / denominadorPercentuais;

        resultadosGerais.alertaAbaixoDe60 =
            resultadosGerais.percentual < 60;
    }


    return (
        <main className="min-h-screen bg-muted-surface p-6">
            <div className="mx-auto max-w-7xl">
                <div className="mb-6">
                    <Link
                        href="/auditorias"
                        className="inline-flex min-h-[44px] items-center rounded-lg border border-ui-border bg-surface px-4 py-2 font-medium text-foreground transition hover:bg-muted-surface"
                    >
                        ← Voltar para auditorias
                    </Link>
                </div>

                <div className="mb-8">
                    <h1
                        className="text-3xl font-bold"
                        style={{ color: "var(--heading)" }}
                    >
                        Execução da Auditoria
                    </h1>


                    <div
                        className="mt-2 h-1 w-16 rounded"
                        style={{
                            backgroundColor:
                                "#c22a2e",
                        }}
                    />

                    <p className="mt-3 text-muted-text">
                        Avalie cada item do checklist
                        durante a execução da auditoria.
                    </p>
                </div>

                {permiteOffline && (
                    <section className="mb-4 rounded-xl border border-ui-border bg-surface p-4 text-foreground shadow-sm" aria-live="polite">
                        <h2 className="font-semibold text-heading">Sincronização da auditoria</h2>
                        <p className="text-sm">{estadoOffline.online ? "Rede conectada" : "Sem conexão"}</p>
                        {!estadoOffline.online && (
                            <p className="mt-2 text-sm font-medium text-foreground">
                                Proteção de navegação offline ativa. Restabeleça a conexão antes de sair ou atualizar esta página.
                            </p>
                        )}
                        <p className="text-sm">{cacheOffline === "confirmado" ? "Página armazenada no cache." : cacheOffline === "indisponivel" ? "Mantenha esta página aberta durante a execução offline. Não recarregue sem conexão." : "Cache ainda não confirmado. Evite recarregar sem conexão."}</p>
                        <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
                            <p>Respostas pendentes: <strong>{estadoOffline.respostas}</strong></p>
                            <p>Fotos pendentes: <strong>{estadoOffline.fotos}</strong></p>
                        </div>
                        <p className="mt-2 text-sm text-muted-text">
                            {!estadoOffline.disponivel ? "Armazenamento local ainda não disponível." :
                                estadoOffline.respostas + estadoOffline.fotos > 0 ? "Pendências locais aguardando sincronização." :
                                "Nenhuma pendência registrada."}
                        </p>
                    </section>
                )}
                {(auditoria.usuario_perfil === "MASTER" || auditoria.usuario_perfil === "SUPERVISORA") && (
                    <PainelDiagnosticoOffline />
                )}
                {/* DADOS DA AUDITORIA */}
                <section className="mb-8 rounded-xl border border-ui-border bg-surface p-6 shadow-sm">
                    <div className="mb-5">
                        <h2 className="text-xl font-bold text-foreground">
                            Dados da Auditoria
                        </h2>
                    </div>

                    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <p className="text-sm font-medium text-muted-text">
                                Cliente
                            </p>

                            <p className="mt-1 font-semibold text-foreground">
                                {
                                    auditoria.cliente_nome
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-muted-text">
                                Loja
                            </p>

                            <p className="mt-1 font-semibold text-foreground">
                                {auditoria.loja_nome}
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-muted-text">
                                Auditor
                            </p>

                            <p className="mt-1 font-semibold text-foreground">
                                {
                                    auditoria.auditor_nome
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-muted-text">
                                Gerente da Loja
                            </p>

                            <p className="mt-1 font-semibold text-foreground">
                                {
                                    auditoria.gerente_loja_nome ||
                                    "Não informado"
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-muted-text">
                                Versão da Auditoria
                            </p>

                            <p className="mt-1 font-semibold text-foreground">
                                {auditoria.versao.numero}
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-muted-text">
                                Status
                            </p>

                            <span className="mt-1 inline-flex rounded-full bg-blue-100 dark:bg-blue-950 px-3 py-1 text-sm font-semibold text-blue-700 dark:text-blue-300">
                                {
                                    auditoria.versao.status
                                }
                            </span>
                        </div>
                    </div>
                    {auditoria.pode_editar_estrutura &&
                        ["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status) && (
                        <EditarEstruturaAuditoria
                            key={auditoria.versao.id}
                            auditoriaId={id}
                            versaoId={auditoria.versao.id}
                            verificarPendencias={verificarPendenciasEstrutura}
                        />
                    )}
                </section>

                {/* RESULTADO GERAL DA AUDITORIA */}
                <section className="mb-8 rounded-xl border border-ui-border bg-surface p-6 shadow-sm">
                    <h2 className="text-xl font-bold text-heading">
                        Resultado Geral da Auditoria
                    </h2>

                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-lg bg-muted-surface p-4">
                            <p className="text-sm text-muted-text">
                                Percentual obtido
                            </p>
                            <p className="mt-1 text-2xl font-bold text-heading">
                                {resultadosGerais.percentual === null
                                    ? "—"
                                    : `${resultadosGerais.percentual.toFixed(2).replace(".", ",")}%`}
                            </p>
                        </div>

                        <div className="rounded-lg bg-muted-surface p-4">
                            <p className="text-sm text-muted-text">
                                Pontos obtidos
                            </p>
                            <p className="mt-1 text-2xl font-bold text-heading">
                                {resultadosGerais.pontosObtidos} /{" "}
                                {resultadosGerais.maximoAplicavel}
                            </p>
                        </div>

                        <div className="rounded-lg bg-muted-surface p-4">
                            <p className="text-sm text-muted-text">
                                Itens respondidos
                            </p>
                            <p className="mt-1 text-2xl font-bold text-heading">
                                {resultadosGerais.totalRespondidos} /{" "}
                                {resultadosGerais.totalItens}
                            </p>
                        </div>

                        <div className="rounded-lg bg-muted-surface p-4">
                            <p className="text-sm text-muted-text">
                                Itens pendentes
                            </p>
                            <p className="mt-1 text-2xl font-bold text-heading">
                                {resultadosGerais.totalPendentes}
                            </p>
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3 text-sm">
                        <span className="rounded-full bg-green-100 dark:bg-green-950 px-3 py-1 font-medium text-green-800 dark:text-green-300">
                            Conformes: {resultadosGerais.totalConformes}
                        </span>

                        <span className="rounded-full bg-yellow-100 dark:bg-yellow-950 px-3 py-1 font-medium text-yellow-800 dark:text-yellow-300">
                            Parciais: {resultadosGerais.totalParcialmenteConformes}
                        </span>

                        <span className="rounded-full bg-red-100 dark:bg-red-950 px-3 py-1 font-medium text-red-800 dark:text-red-300">
                            Não conformes: {resultadosGerais.totalNaoConformes}
                        </span>

                        <span className="rounded-full bg-muted-surface px-3 py-1 font-medium text-foreground">
                            Não aplicáveis: {resultadosGerais.totalNaoAplicaveis}
                        </span>
                    </div>

                    {resultadosGerais.alertaAbaixoDe60 && (
                        <div className="mt-4 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 p-4">
                            <p className="font-semibold text-red-800 dark:text-red-300">
                                Atenção: resultado abaixo de 60%
                            </p>
                            <p className="mt-1 text-sm text-red-700 dark:text-red-300">
                                O percentual atual está abaixo do limite de referência.
                            </p>
                        </div>
                    )}

                    {resultadosGerais.percentual === null && (
                        <p className="mt-4 text-sm text-muted-text">
                            O percentual será calculado quando houver itens aplicáveis respondidos.
                        </p>
                    )}
                </section>

                {auditoria.versao.status === "EM_CORRECAO" && (
                    <section className="mb-8 rounded-xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-5">
                        <h2 className="text-lg font-bold text-amber-900 dark:text-amber-300">
                            Auditoria devolvida para correção
                        </h2>

                        <p className="mt-2 text-sm text-amber-800 dark:text-amber-300">
                            A supervisora solicitou correções nesta mesma versão.
                            Revise o motivo abaixo, ajuste as respostas necessárias
                            e reenvie a auditoria para validação.
                        </p>

                        <div className="mt-4 rounded-lg border border-amber-200 dark:border-amber-800 bg-surface p-4">
                            <p className="text-sm font-semibold text-foreground">
                                Motivo da devolução
                            </p>

                            <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">
                                {auditoria.versao.motivo_devolucao ||
                                    "O motivo não foi informado."}
                            </p>
                        </div>
                    </section>
                )}

                {ocultarNaoMarcados && revisaoAtiva && (
                    <section className="mb-6 rounded-xl border border-ui-border bg-surface p-4">
                        <p className="font-semibold text-heading">Progresso da correção: {chavesRevisadas.size}/{revisaoAtiva.itens.length}</p>
                        <progress className="mt-2 h-3 w-full accent-green-600" value={chavesRevisadas.size} max={revisaoAtiva.itens.length} />
                        <p className="mt-2 text-sm text-muted-text">Somente os itens solicitados estão visíveis. Confirme cada revisão antes do reenvio.</p>
                    </section>
                )}
                {auditoria.pode_solicitar_revisao === true && auditoria.versao.status === "ENVIADA" && (
                    <section className="mb-6 rounded-xl border border-ui-border bg-surface p-4">
                        <p className="font-semibold text-heading">{itensSolicitados.length} item(ns) selecionado(s) para revisão</p>
                        {comentariosPendentes > 0 && <p className="mt-1 text-sm text-muted-text">{comentariosPendentes} item(ns) ainda sem comentário.</p>}
                    </section>
                )}

                {/* SETORES */}
                <div className="space-y-8">
                    {auditoria.setores.length ===
                        0 ? (
                        <section className="rounded-xl border border-ui-border bg-surface p-8 text-center shadow-sm">
                            <p className="text-muted-text">
                                Nenhum setor foi associado
                                a esta auditoria.
                            </p>
                        </section>
                    ) : (
                        auditoria.setores.filter(setor => !ocultarNaoMarcados || setor.secoes.some(secao => secao.itens.some(item => itemSolicitado(setor.auditoria_setor_id, item.id)))).map(
                            (setor) => (
                                <section
                                    key={
                                        setor.auditoria_setor_id
                                    }
                                    className="rounded-xl border border-ui-border bg-surface shadow-sm"
                                >

                                    {(() => {
                                        const resultadoSetor = resultadosSetores.find(
                                            (resultado) =>
                                                resultado.id === setor.auditoria_setor_id
                                        )?.resultado;

                                        if (!resultadoSetor) {
                                            return null;
                                        }

                                        return (
                                            <div className="border-b border-ui-border px-6 py-3">
                                                <div className="flex flex-wrap items-center justify-between gap-3">
                                                    <div>
                                                        <p className="text-sm text-muted-text">
                                                            Resultado do setor
                                                        </p>

                                                        <p className="text-lg font-bold text-heading">
                                                            {resultadoSetor.percentual === null
                                                                ? "Sem pontuação"
                                                                : `${resultadoSetor.percentual.toFixed(2).replace(".", ",")}%`}
                                                        </p>
                                                    </div>

                                                    <div className="text-sm text-muted-text">
                                                        <p>
                                                            Pontos: {resultadoSetor.pontosObtidos} /{" "}
                                                            {resultadoSetor.maximoAplicavel}
                                                        </p>
                                                        <p>
                                                            Respondidos: {resultadoSetor.totalRespondidos} de{" "}
                                                            {resultadoSetor.totalItens}
                                                        </p>
                                                    </div>
                                                </div>

                                                {resultadoSetor.alertaAbaixoDe60 && (
                                                    <p className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">
                                                        Atenção: setor abaixo de 60%.
                                                    </p>
                                                )}
                                            </div>
                                        );
                                    })()}
                                    {/* CABEÇALHO DO SETOR */}
                                    <button
                                        type="button"
                                        onClick={() =>
                                            alternarSetor(
                                                setor.auditoria_setor_id
                                            )
                                        }
                                        className="w-full border-b border-ui-border px-6 py-5 text-left transition first:rounded-t-xl hover:bg-muted-surface"
                                        style={{
                                            backgroundColor: "var(--muted-surface)",
                                        }}
                                    >
                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                            <div>
                                                <p className="text-sm font-medium text-muted-text">
                                                    Setor{" "}
                                                    {
                                                        setor.ordem
                                                    }
                                                </p>

                                                <div className="flex items-center gap-3">
                                                    <span
                                                        className="text-lg font-bold"
                                                        style={{ color: "var(--accent-text)" }}
                                                        aria-hidden="true"
                                                    >
                                                        {setoresAbertos[
                                                            setor.auditoria_setor_id
                                                        ]
                                                            ? "▼"
                                                            : "▶"}
                                                    </span>

                                                    <h2 className="text-2xl font-bold text-foreground">
                                                        {setor.setor_nome}
                                                    </h2>
                                                </div>
                                                <ResponsaveisSetor setor={setor} auditoria={auditoria} />
                                            </div>

                                            <div className="text-left sm:text-right">
                                                <p className="text-sm text-muted-text">
                                                    Checklist
                                                </p>

                                                <p className="font-semibold text-foreground">
                                                    {
                                                        setor.checklist_nome
                                                    }
                                                </p>

                                                <p className="text-sm text-muted-text">
                                                    Versão{" "}
                                                    {
                                                        setor.checklist_versao_numero
                                                    }
                                                </p>
                                            </div>
                                        </div>
                                    </button>

                                    <MenuPendenciasEvidencias
                                        pendencias={setor.secoes.flatMap(secao => secao.itens.flatMap(item => {
                                            const fotosPendentes = fotosLocais.filter(f => f.itemId === item.id).length;
                                            const semFoto = ["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(respostas[item.id]) &&
                                                !item.resposta?.evidencias.length && fotosPendentes === 0;
                                            return semFoto || fotosPendentes > 0
                                                ? [{ id: item.id, ordem: item.ordem, texto: item.texto, secao: secao.nome, semFoto, fotosPendentes }]
                                                : [];
                                        }))}
                                        aoSelecionar={itemId => {
                                            setSetoresAbertos(atual => ({ ...atual, [setor.auditoria_setor_id]: true }));
                                            requestAnimationFrame(() => requestAnimationFrame(() => {
                                                document.getElementById("item-auditoria-" + itemId)?.scrollIntoView({ behavior: "smooth", block: "start" });
                                            }));
                                        }}
                                    />

                                    {/* SEÇÕES */}
                                    {setoresAbertos[setor.auditoria_setor_id] && (
                                        <div className="divide-y divide-ui-border">
                                            {setor.secoes.length === 0 ? (
                                                <div className="p-6">
                                                    <p className="text-muted-text">
                                                        Este checklist não possui seções.
                                                    </p>
                                                </div>
                                            ) : (
                                                setor.secoes.filter(secao => !ocultarNaoMarcados || secao.itens.some(item => itemSolicitado(setor.auditoria_setor_id, item.id))).map((secao) => (
                                                    <div
                                                        key={secao.id}
                                                        className="p-6"
                                                    >
                                                        <div className="mb-5">
                                                            <h3 className="text-lg font-bold text-foreground">
                                                                {secao.nome}
                                                            </h3>

                                                            {secao.descricao && (
                                                                <p className="mt-1 text-sm text-muted-text">
                                                                    {secao.descricao}
                                                                </p>
                                                            )}
                                                        </div>

                                                        {/* ITENS */}
                                                        <div className="space-y-3">
                                                            {secao.itens.length === 0 ? (
                                                                <p className="text-sm text-muted-text">
                                                                    Nenhum item cadastrado nesta seção.
                                                                </p>
                                                            ) : (
                                                                secao.itens.filter(item => !ocultarNaoMarcados || itemSolicitado(setor.auditoria_setor_id, item.id)).map((item) => {
                                                                    const resultadoAtual =
                                                                        respostas[item.id];

                                                                    const exigeObservacao =
                                                                        resultadoAtual ===
                                                                        "PARCIALMENTE_CONFORME" ||
                                                                        resultadoAtual ===
                                                                        "NAO_CONFORME";

                                                                    return (
                                                                        <div
                                                                            key={item.id}
                                                                            id={"item-auditoria-" + item.id}
                                                                            className="scroll-mt-28 rounded-lg border border-ui-border bg-muted-surface p-4"
                                                                        >
                                                                            <div className="flex gap-3">
                                                                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-muted-surface text-sm font-bold text-foreground">
                                                                                    {item.ordem}
                                                                                </div>

                                                                                <div className="min-w-0 flex-1">
                                                                                    <p className="font-medium leading-relaxed text-foreground">
                                                                                        {item.texto}
                                                                                    </p>
                                                                                    {auditoria.pode_solicitar_revisao === true && auditoria.versao.status === "ENVIADA" && (
                                                                                        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm font-semibold text-foreground">
                                                                                            <input type="checkbox" className="h-5 w-5 accent-[#c22a2e]"
                                                                                                checked={chavesSolicitadas.has(chaveItemRevisao({ auditoriaSetorId: setor.auditoria_setor_id, checklistItemId: item.id }))}
                                                                                                onChange={event => alternarSolicitacao(setor.auditoria_setor_id, item.id, event.target.checked)} />
                                                                                            Solicitar revisão deste item
                                                                                        </label>
                                                                                    )}
                                                                                    {auditoria.pode_solicitar_revisao === true && auditoria.versao.status === "ENVIADA" &&
                                                                                        chavesSolicitadas.has(chaveItemRevisao({ auditoriaSetorId: setor.auditoria_setor_id, checklistItemId: item.id })) && (
                                                                                        <label className="mt-2 block rounded-lg border border-ui-border bg-surface p-3">
                                                                                            <span className="text-sm font-semibold text-foreground">Comentário da revisão (obrigatório)</span>
                                                                                            <textarea
                                                                                                className="mt-2 block w-full rounded-lg border border-ui-border bg-surface p-3 text-sm text-foreground"
                                                                                                rows={3}
                                                                                                maxLength={2000}
                                                                                                required
                                                                                                placeholder="Informe o que precisa ser corrigido neste item."
                                                                                                value={comentarioSolicitado(setor.auditoria_setor_id, item.id)}
                                                                                                onChange={event => alterarComentarioRevisao(setor.auditoria_setor_id, item.id, event.target.value)}
                                                                                            />
                                                                                        </label>
                                                                                    )}
                                                                                    {comentarioDaSupervisora(setor.auditoria_setor_id, item.id) && (
                                                                                        <div className="mt-3 rounded-lg border border-amber-300 bg-amber-50 p-3 dark:border-amber-800 dark:bg-amber-950">
                                                                                            <p className="text-sm font-semibold text-amber-900 dark:text-amber-300">Solicitação da supervisora</p>
                                                                                            <p className="mt-1 whitespace-pre-wrap break-words text-sm text-foreground">{comentarioDaSupervisora(setor.auditoria_setor_id, item.id)}</p>
                                                                                        </div>
                                                                                    )}


                                                                                    {item.orientacao && (
                                                                                        <div className="mt-2 rounded-md border border-blue-100 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 p-3">
                                                                                            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300">
                                                                                                Orientação
                                                                                            </p>

                                                                                            <p className="mt-1 text-sm text-blue-900 dark:text-blue-300">
                                                                                                {item.orientacao}
                                                                                            </p>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* RESULTADO */}
                                                                                    <div className="mt-4">
                                                                                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                                                            <p className="text-sm font-semibold text-foreground">
                                                                                                Resultado
                                                                                            </p>

                                                                                            {salvando[item.id] && (
                                                                                                <span className="text-xs font-medium text-muted-text">
                                                                                                    Salvando...
                                                                                                </span>
                                                                                            )}
                                                                                        </div>

                                                                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria(item.id)}
                                                                                                onClick={() =>
                                                                                                    selecionarResultado(
                                                                                                        setor.auditoria_setor_id,
                                                                                                        item.id,
                                                                                                        "CONFORME"
                                                                                                    )
                                                                                                }
                                                                                                className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-semibold transition ${resultadoAtual ===
                                                                                                    "CONFORME"
                                                                                                    ? "border-green-600 bg-green-600 text-white"
                                                                                                    : "border-ui-border bg-surface text-foreground hover:bg-muted-surface"
                                                                                                    }`}
                                                                                            >
                                                                                                Conforme
                                                                                            </button>

                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria(item.id)}
                                                                                                onClick={() =>
                                                                                                    selecionarResultado(
                                                                                                        setor.auditoria_setor_id,
                                                                                                        item.id,
                                                                                                        "PARCIALMENTE_CONFORME"
                                                                                                    )
                                                                                                }
                                                                                                className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-semibold transition ${resultadoAtual ===
                                                                                                    "PARCIALMENTE_CONFORME"
                                                                                                    ? "border-yellow-500 bg-yellow-500 text-slate-950"
                                                                                                    : "border-ui-border bg-surface text-foreground hover:bg-muted-surface"
                                                                                                    }`}
                                                                                            >
                                                                                                Parcialmente Conforme
                                                                                            </button>

                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria(item.id)}
                                                                                                onClick={() =>
                                                                                                    selecionarResultado(
                                                                                                        setor.auditoria_setor_id,
                                                                                                        item.id,
                                                                                                        "NAO_CONFORME"
                                                                                                    )
                                                                                                }
                                                                                                className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-semibold transition ${resultadoAtual ===
                                                                                                    "NAO_CONFORME"
                                                                                                    ? "border-red-600 bg-red-600 text-white"
                                                                                                    : "border-ui-border bg-surface text-foreground hover:bg-muted-surface"
                                                                                                    }`}
                                                                                            >
                                                                                                Não Conforme
                                                                                            </button>

                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria(item.id)}
                                                                                                onClick={() =>
                                                                                                    selecionarResultado(
                                                                                                        setor.auditoria_setor_id,
                                                                                                        item.id,
                                                                                                        "NAO_APLICAVEL"
                                                                                                    )
                                                                                                }
                                                                                                className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-semibold transition ${resultadoAtual ===
                                                                                                    "NAO_APLICAVEL"
                                                                                                    ? "border-gray-600 bg-gray-600 text-white"
                                                                                                    : "border-ui-border bg-surface text-foreground hover:bg-muted-surface"
                                                                                                    }`}
                                                                                            >
                                                                                                Não Aplicável
                                                                                            </button>

                                                                                            {(
                                                                                                respostas[item.id] === "NAO_CONFORME" ||
                                                                                                respostas[item.id] === "PARCIALMENTE_CONFORME"
                                                                                            ) && (
                                                                                                    <>
                                                                                                        <button
                                                                                                            type="button"
                                                                                                            disabled={!podeEditarAuditoria()}
                                                                                                            onClick={() =>
                                                                                                                adicionarEvidencia(item.id)
                                                                                                            }
                                                                                                            className="touch-manipulation rounded-lg border border-ui-border px-3 py-2 text-base sm:text-sm font-medium text-heading hover:bg-[#22365b] hover:text-white"
                                                                                                        >
                                                                                                            {item.resposta?.evidencias.length
                                                                                                                ? "Adicionar outra foto"
                                                                                                                : "Adicionar foto"}
                                                                                                        </button>

                                                                                                        {fotosLocais.some(f => f.itemId === item.id) && (
                                                                                                            <div className="mt-3 w-full">
                                                                                                                <p className="mb-2 text-sm font-semibold text-amber-700 dark:text-amber-300">Fotos aguardando sincronização</p>
                                                                                                                <div className="flex flex-wrap gap-3">
                                                                                                                    {fotosLocais.filter(f => f.itemId === item.id).map(f => (
                                                                                                                        <CartaoFotoPendente key={f.operacaoId} foto={f} podeEditar={podeEditarAuditoria()} cancelando={!!acoesFotoPendente[f.operacaoId]} abrir={() => setFotoLocalAberta(f.operacaoId)} cancelar={() => void cancelarFotoPendente(f.operacaoId, f.itemId)} reenfileirar={() => reenviarFotoPendente(f.operacaoId, f.itemId)} />
                                                                                                                    ))}
                                                                                                                </div>
                                                                                                            </div>
                                                                                                        )}
                                                                                                        {item.resposta?.evidencias.length ? (
                                                                                                            <div className="mt-3 w-full">
                                                                                                                <p className="mb-2 text-sm font-semibold text-foreground">
                                                                                                                    Evidências
                                                                                                                </p>

                                                                                                                <div className="flex flex-wrap gap-3">
                                                                                                                    {item.resposta.evidencias.map(
                                                                                                                        (evidencia) => (
                                                                                                                            <div
                                                                                                                                key={evidencia.id}
                                                                                                                                className="overflow-hidden rounded-lg border border-ui-border bg-surface shadow-sm"
                                                                                                                            >
                                                                                                                                <button
                                                                                                                                    type="button"
                                                                                                                                    onClick={() =>
                                                                                                                                        setEvidenciaAberta(evidencia)
                                                                                                                                    }
                                                                                                                                    className="block cursor-zoom-in"
                                                                                                                                    aria-label={`Abrir Foto ${evidencia.ordem}`}
                                                                                                                                >
                                                                                                                                    <img
                                                                                                                                        src={`/api/auditorias/${id}/evidencias?evidenciaId=${encodeURIComponent(
                                                                                                                                            evidencia.id
                                                                                                                                        )}&v=${evidencia.versao ?? 0}&retry=${tentativaMiniatura[evidencia.id] ?? 0}`}
                                                                                                                                        onError={() => miniaturasComFalha.current.add(evidencia.id)}
                                                                                                                                        onLoad={() => miniaturasComFalha.current.delete(evidencia.id)}
                                                                                                                                        alt={`Evidência ${evidencia.ordem}`}
                                                                                                                                        className="h-28 w-28 object-cover"
                                                                                                                                    />
                                                                                                                                </button>

                                                                                                                                <div className="px-2 py-1 text-center text-xs font-medium text-muted-text">
                                                                                                                                    Foto {evidencia.ordem}
                                                                                                                                </div>

                                                                                                                                <button
                                                                                                                                    type="button"
                                                                                                                                    onClick={() =>
                                                                                                                                        substituirEvidencia(
                                                                                                                                            evidencia,
                                                                                                                                            item.id
                                                                                                                                        )
                                                                                                                                    }
                                                                                                                                    disabled={!podeEditarAuditoria()}
                                                                                                                                    className="w-full border-t border-ui-border px-2 py-2 text-xs font-semibold text-[#c22a2e] dark:text-red-300 hover:bg-muted-surface disabled:opacity-50"
                                                                                                                                >
                                                                                                                                    Substituir foto
                                                                                                                                </button>
                                                                                                                            </div>
                                                                                                                        )
                                                                                                                    )}
                                                                                                                </div>
                                                                                                            </div>
                                                                                                        ) : null}
                                                                                                    </>
                                                                                                )}
                                                                                        </div>

                                                                                        {/* OBSERVAÇÃO */}
                                                                                        {exigeObservacao && (
                                                                                            <div className="mt-4">
                                                                                                <label
                                                                                                    htmlFor={`observacao-${item.id}`}
                                                                                                    className="block text-sm font-semibold text-foreground"
                                                                                                >
                                                                                                    Observação /
                                                                                                    Justificativa
                                                                                                    <span className="ml-1 text-red-600 dark:text-red-300">
                                                                                                        *
                                                                                                    </span>
                                                                                                </label>

                                                                                                <textarea
                                                                                                    id={`observacao-${item.id}`}
                                                                                                    disabled={!podeEditarAuditoria()}
                                                                                                    value={
                                                                                                        observacoes[item.id] ??
                                                                                                        ""
                                                                                                    }
                                                                                                    onChange={(event) =>
                                                                                                        alterarObservacao(
                                                                                                            setor.auditoria_setor_id,
                                                                                                            item.id,
                                                                                                            event.target.value
                                                                                                        )
                                                                                                    }
                                                                                                    onBlur={() =>
                                                                                                        salvarObservacaoAoSair(
                                                                                                            setor.auditoria_setor_id,
                                                                                                            item.id
                                                                                                        )
                                                                                                    }
                                                                                                    placeholder="Informe a justificativa ou descreva a situação encontrada..."
                                                                                                    rows={4}
                                                                                                    className="mt-2 w-full rounded-lg border border-ui-border bg-surface px-3 py-3 text-base sm:text-sm text-foreground outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                                                                                                />

                                                                                                <p className="mt-1 text-xs text-muted-text">
                                                                                                    A observação é obrigatória
                                                                                                    para este resultado e é
                                                                                                    salva automaticamente.
                                                                                                </p>
                                                                                            </div>
                                                                                        )}

                                                                                        {(fotosProcessando[item.id] ?? 0) > 0 && (
                                                                                            <p role="status" className="mt-2 text-sm text-slate-600 dark:text-slate-300">Processando fotografia…</p>
                                                                                        )}
                                                                                        {exigeObservacao && ultimaCopiaFoto?.auditoriaId === id && ultimaCopiaFoto.usuarioId === auditoria.usuario_id && ultimaCopiaFoto.itemId === item.id && podeEditarAuditoria() && (
                                                                                            <button
                                                                                                type="button"
                                                                                                onClick={() => {
                                                                                                    const disparada = solicitarCopiaFoto(ultimaCopiaFoto.foto);
                                                                                                    setAvisosCopiaFoto(atual => ({ ...atual, [item.id]: disparada ? "" : "Não foi possível solicitar a cópia nos Arquivos do celular." }));
                                                                                                }}
                                                                                                className="mt-1 min-h-[36px] touch-manipulation rounded px-1 text-xs font-medium text-heading underline active:opacity-70"
                                                                                            >
                                                                                                Baixar cópia da última foto
                                                                                            </button>
                                                                                        )}
                                                                                        {exigeObservacao && avisosCopiaFoto[item.id] && (
                                                                                            <p role="status" className="mt-2 text-sm text-amber-700 dark:text-amber-300">
                                                                                                {avisosCopiaFoto[item.id]}
                                                                                            </p>
                                                                                        )}
                                                                                    {ocultarNaoMarcados && itemSolicitado(setor.auditoria_setor_id, item.id) && (
                                                                                        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm font-semibold text-foreground">
                                                                                            <input type="checkbox" className="h-5 w-5 accent-green-600"
                                                                                                checked={chavesRevisadas.has(chaveItemRevisao({ auditoriaSetorId: setor.auditoria_setor_id, checklistItemId: item.id }))}
                                                                                                disabled={gravandoRevisao || !podeEditarAuditoria(item.id) || !!salvando[item.id] || !!timersObservacao.current[item.id] || fotosEmGravacao.current > 0}
                                                                                                onChange={event => void confirmarItemRevisao(setor.auditoria_setor_id, item.id, event.target.checked)} />
                                                                                            Confirmo que este item foi revisado
                                                                                        </label>
                                                                                    )}
                                                                                        {erroResposta[item.id] && (
                                                                                            <p className="mt-2 text-sm font-medium text-red-600 dark:text-red-300">
                                                                                                {erroResposta[item.id]}
                                                                                            </p>
                                                                                        )}
                                                                                    </div>
                                                                                </div>
                                                                            </div>
                                                                        </div>
                                                                    );
                                                                })
                                                            )}
                                                        </div>
                                                    </div>
                                                ))
                                            )}
                                        </div>
                                    )}
                                </section>
                            )
                        )
                    )}
                </div>
            </div>

            {(
                podeEditarAuditoria()
            ) && (
                    <div className="mt-6 flex justify-end">
                        <button
                            type="button"
                            onClick={enviarParaValidacao}
                            disabled={gravandoRevisao || !todosRevisados}
                            className="min-h-[44px] rounded-lg bg-[#22365b] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#1a2a47]"
                        >
                            {auditoria.versao.status === "EM_CORRECAO"
                                ? "Enviar novamente para validação"
                                : "Enviar para validação"}
                        </button>
                    </div>
                )}

            {auditoria.usuario_perfil === "SUPERVISORA" &&
                auditoria.versao.status === "ENVIADA" && (
                    <div className="mt-6 flex flex-wrap justify-end gap-3">
                        <button
                            type="button"
                            onClick={devolverParaCorrecao}
                            disabled={auditoria.pode_solicitar_revisao !== true || itensSolicitados.length === 0 || comentariosPendentes > 0}
                            className="min-h-[44px] rounded-lg border border-[#c22a2e] px-6 py-3 text-sm font-semibold text-[#c22a2e] dark:text-red-300 transition hover:bg-red-50 dark:hover:bg-red-950"
                        >
                            Devolver para correção ({itensSolicitados.length})
                        </button>

                        <button
                            type="button"
                            onClick={finalizarAuditoria}
                            disabled={itensSolicitados.length > 0}
                            className="min-h-[44px] rounded-lg bg-[#c22a2e] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#a82226]"
                        >
                            Finalizar auditoria
                        </button>
                    </div>
                )}

            {escolhaEvidencia && (
                <div
                    className="fixed inset-0 z-[60] flex items-end justify-center bg-black/60 p-3 sm:items-center"
                    onClick={() => setEscolhaEvidencia(null)}
                >
                    <div
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="titulo-origem-evidencia"
                        className="w-full max-w-sm rounded-2xl bg-surface p-5 shadow-2xl"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <h2 id="titulo-origem-evidencia" className="text-lg font-bold text-heading">
                            {escolhaEvidencia.tipo === "adicionar" ? "Adicionar evidência" : "Substituir evidência"}
                        </h2>
                        {perguntarCopiaFoto ? (
                            <>
                                <p className="mt-2 text-sm font-medium text-foreground">Deseja salvar uma cópia das fotos tiradas pela câmera nos Arquivos do celular?</p>
                                <p className="mt-2 text-sm text-muted-text">O Quality lembrará sua escolha. O navegador pode solicitar confirmação. Se a cópia não aparecer nos Arquivos/Downloads, use o botão de baixar a última foto. Altere a preferência no menu do celular.</p>
                                <div className="mt-5 flex flex-col gap-3">
                                    <button type="button" onClick={() => escolherOrigemEvidencia("camera", true)} className="touch-manipulation min-h-[48px] rounded-xl bg-[#22365b] px-4 py-3 text-base font-semibold text-white active:scale-[0.98]">Sim, salvar sempre</button>
                                    <button type="button" onClick={() => escolherOrigemEvidencia("camera", false)} className="touch-manipulation min-h-[48px] rounded-xl border border-ui-border px-4 py-3 text-base font-semibold text-heading active:scale-[0.98]">Não salvar</button>
                                    <button type="button" onClick={() => setPerguntarCopiaFoto(false)} className="touch-manipulation min-h-[44px] rounded-xl px-4 py-2 text-base font-medium text-muted-text hover:bg-muted-surface">Voltar</button>
                                </div>
                            </>
                        ) : (
                            <>
                                <p className="mt-1 text-sm text-muted-text">Como deseja selecionar a foto?</p>
                                <div className="mt-5 flex flex-col gap-3">
                                    <button type="button" onClick={() => escolherOrigemEvidencia("camera")} className="touch-manipulation min-h-[48px] rounded-xl bg-[#22365b] px-4 py-3 text-base sm:text-sm font-semibold text-white hover:bg-[#182947]">
                                        Tirar foto com a câmera
                                    </button>
                                    <button type="button" onClick={() => escolherOrigemEvidencia("arquivo")} className="touch-manipulation min-h-[48px] rounded-xl border border-ui-border px-4 py-3 text-base sm:text-sm font-semibold text-heading hover:bg-muted-surface">
                                        Escolher da galeria ou arquivos
                                    </button>
                                    <button type="button" onClick={() => setEscolhaEvidencia(null)} className="touch-manipulation min-h-[44px] rounded-xl px-4 py-2 text-base sm:text-sm font-medium text-muted-text hover:bg-muted-surface">
                                        Cancelar
                                    </button>
                                </div>
                            </>
                        )}
                    </div>
                </div>
            )}

            {fotoLocalAberta && fotosLocais.some(f => f.operacaoId === fotoLocalAberta) && (
                <div role="dialog" aria-modal="true" aria-label="Fotografia pendente" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setFotoLocalAberta(null)}>
                    <div className="max-h-[95vh] max-w-5xl rounded-xl bg-surface p-4" onClick={e => e.stopPropagation()}>
                        <div className="mb-3 flex items-center justify-between gap-4">
                            <p className="font-semibold text-foreground">Foto aguardando sincronização</p>
                            <button type="button" className="min-h-[44px] min-w-[44px] rounded border text-foreground" onClick={() => setFotoLocalAberta(null)} aria-label="Fechar fotografia">×</button>
                        </div>
                        <img src={fotosLocais.find(f => f.operacaoId === fotoLocalAberta)?.url} alt="Evidência local ampliada" className="max-h-[75vh] max-w-full object-contain" />
                    </div>
                </div>
            )}

            {evidenciaAberta && (
                <div
                    className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4"
                    onClick={() =>
                        setEvidenciaAberta(null)
                    }
                >
                    <div
                        className="relative flex max-h-[95vh] max-w-5xl flex-col items-center rounded-xl bg-surface p-4 shadow-2xl"
                        onClick={(event) =>
                            event.stopPropagation()
                        }
                    >
                        <div className="mb-3 flex w-full items-center justify-between gap-4">
                            <h2 className="text-lg font-bold text-foreground">
                                Foto {evidenciaAberta.ordem}
                            </h2>

                            <button
                                type="button"
                                onClick={() =>
                                    setEvidenciaAberta(null)
                                }
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-ui-border bg-surface px-3 text-xl font-semibold text-foreground hover:bg-muted-surface"
                                aria-label="Fechar visualização"
                            >
                                ×
                            </button>
                        </div>

                        <img
                            src={`/api/auditorias/${id}/evidencias?evidenciaId=${encodeURIComponent(
                                evidenciaAberta.id
                            )}&v=${evidenciaAberta.versao ?? 0}`}
                            alt={`Evidência ${evidenciaAberta.ordem}`}
                            className="max-h-[80vh] max-w-full rounded-lg object-contain"
                        />
                    </div>
                </div>
            )}

        </main>
    );
}
