
"use client";

import { chaveItemRevisao, validarConfirmacoesRevisao, type ItemRevisao, type RevisaoDirecionada, type ConfirmacoesRevisaoLocal } from "@/lib/auditorias/revisao-direcionada";
import ResponsaveisSetor from "@/app/components/ResponsaveisSetor";
import { confirmarExclusaoEvidencias } from "@/lib/auditorias-v2/confirmar-exclusao-evidencias";
import EditarEstruturaAuditoria from "./EditarEstruturaAuditoriaV2";
import FotoLocalV2 from "./FotoLocalV2";
import CartaoCapturaTemporaria from "./CapturaTemporariaV2";
import MiniaturaConfirmadaV2 from "./MiniaturaConfirmadaV2";
import PainelSincronizacaoFlutuanteV2 from "./PainelSincronizacaoFlutuanteV2";
import { resumirSincronizacaoV2 } from "./resumo-sincronizacao-v2";

import Link from "next/link";
import { lerPreferenciaCopiaFoto, guardarPreferenciaCopiaFoto, solicitarCopiaFoto } from "@/lib/auditorias-v2/copia-foto-camera";
import { sincronizarRespostas, comFilaDeEnvio, aguardarFilaDeEnvio, fetchOffline, emitirDiagnosticoOffline, SessaoBloqueadaV2 } from "@/lib/offline-v2/sincronizar-respostas";
import { EVENTO_DIAGNOSTICO_FOTO, PREFIXO_DIAGNOSTICO_FOTO, lerDiagnosticoFoto, fotoEmEnvio, refletirContadoresFoto } from "@/lib/offline-v2/diagnostico-fotos";
import { listarRespostasPendentes } from "@/lib/offline-v2/respostas-pendentes";
import { registrarRespostaPendente, type AlteracaoResposta } from "@/lib/offline-v2/respostas-pendentes";
import { descartarEvidenciaPendente, reenfileirarEvidenciaPendente, guardarFotoCompactada } from "@/lib/offline-v2/evidencias-pendentes";
import { guardarSnapshotOffline, lerRegistroOffline, atualizarRegistroOffline, lerArquivoEvidencia, prepararBytesFotografia, type EvidenciaOffline, type EscopoOffline } from "@/lib/offline-v2/registro-auditoria";
import { compactarFotoV2, podeCompactarFotoV2 } from "@/lib/offline-v2/compactar-foto";
import { reservarExecucao, verificarPendenciasV1, type BloqueioExecucao } from "@/lib/auditorias-v2/protecao-motores";
import { esperaProgressiva, proximaAcaoEm, respostaCompleta } from "@/lib/offline-v2/politica-fila";
import { observarRetomadaV2, paginaVisivelV2 } from "@/lib/offline-v2/retomada";
import { solicitarPersistenciaOffline } from "@/lib/offline-v2/persistencia";
import { useParams } from "next/navigation";
import { useEffect, useId, useRef, useState, useSyncExternalStore } from "react";
import {
    capturasDoEscopo, observarCapturasTemporarias, lerCapturasTemporarias, lerCapturasTemporariasServidor,
    reservarCapturaTemporaria, gravarCapturaTemporaria,
} from "@/lib/offline-v2/capturas-temporarias";
import {
    calcularResultados,
    type RespostaParaCalculo,
    type ResultadoPontuacao,
} from "@/lib/auditorias/calcular-resultados";


type FotoLocal = EvidenciaOffline;

function CartaoFotoPendente({ foto, escopo, web, podeEditar, cancelando, abrir, cancelar, reenfileirar, motivoEspera, compactando, compactar, erroCompactacao }: {
    foto: FotoLocal; escopo: EscopoOffline; web: boolean; podeEditar: boolean; cancelando: boolean; abrir: () => void; cancelar: () => void; reenfileirar: () => Promise<boolean>; motivoEspera?: string; compactando: boolean; compactar: () => void; erroCompactacao?: string;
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
        if (toque.current || fotoEmEnvio(foto.operacaoId) || cancelando || compactando) return;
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
    const starvation = !motivoEspera && diagnostico.adiamentos >= 3;
    const grande = podeCompactarFotoV2(foto, web);
    return (
        <div className="rounded-lg border p-2">
            <div className="w-24">
                <FotoLocalV2 foto={foto} escopo={escopo} abrir={abrir} />
                <div className="mt-1 flex justify-center gap-1 text-xs tabular-nums" aria-live="polite">
                    <span title="Tentativas de envio" aria-label={`Tentativas: ${diagnostico.tentativas}`}>T: {diagnostico.tentativas}</span>
                    <span aria-hidden="true">|</span>
                    <span className="text-red-700 dark:text-red-300" title="Falhas de envio" aria-label={`Falhas: ${diagnostico.falhas}`}>F: {diagnostico.falhas}</span>
                </div>
                <p className={`text-center text-[10px] leading-4 ${starvation ? "font-medium text-amber-700 dark:text-amber-300" : ""}`} aria-live="polite"
                    title={starvation ? "Possível starvation: três ou mais adiamentos acumulados por respostas prioritárias." : undefined}>
                    {foto.bloqueioEnvio ? "⚠ Verificar" : motivoEspera || (starvation ? "⚠ Starvation" : foto.tipo === "substituir" ? "Substituição" : "Pendente")}
                </p>
                {(foto.bloqueioEnvio || grande) && <button type="button" onClick={abrir}
                    className="w-full break-words text-center text-[10px] font-semibold text-red-700 underline dark:text-red-300">
                    {foto.ultimaFalhaHttp?.startsWith("413") ? "Foto grande" : foto.bloqueioEnvio ? "Ver motivo" : "Tamanho alto"}
                </button>}
                {foto.arquivoOriginalLocal && <p className="text-center text-[10px] text-emerald-700 dark:text-emerald-300">Compactada</p>}
                {(reposicionada || enviando || cancelando) && (
                    <p className="text-center text-[10px] leading-4" aria-live="polite">{cancelando ? "Cancelando…" : enviando ? "Enviando…" : "No fim da fila"}</p>
                )}
                {podeEditar && (
                    <div className="mt-1 flex flex-col gap-1">
                        <button type="button" className={classeBotao + " border-ui-border"} disabled={cancelando || compactando || enviando || solicitado || reposicionada || !!motivoEspera} onClick={() => void reenviar()}>
                            {enviando ? <>{spinner} Enviando</> : solicitado ? <>{spinner} Na fila</> : "Reenviar"}
                        </button>
                        {grande && <button type="button" className={classeBotao + " border-amber-600 text-amber-800 dark:text-amber-200"} disabled={compactando || cancelando || enviando || solicitado} onClick={compactar}>
                            {compactando ? <>{spinner} Compactando</> : "Compactar e reenviar"}
                        </button>}
                        {erroCompactacao && <button type="button" className="w-full text-[10px] leading-4 text-red-700 underline dark:text-red-300" onClick={abrir}>Ver erro</button>}
                        <button type="button" className={classeBotao + " border-red-500 text-red-700 dark:text-red-300"} disabled={cancelando || compactando} onClick={cancelar}>
                            {cancelando ? <>{spinner} Cancelando</> : "Cancelar"}
                        </button>
                    </div>
                )}
            </div>
        </div>
    );
}

type PendenciaEvidencia = { id: string; ordem: number; texto: string; secao: string; semFoto: boolean; fotosPendentes: number; capturasTemporarias: number };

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
    const capturasTemporarias = pendencias.reduce((total, item) => total + item.capturasTemporarias, 0);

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
                        className={`flex h-10 w-full touch-manipulation items-center justify-between gap-2 rounded-md border px-3 text-left text-xs font-semibold transition active:scale-[0.98] sm:text-sm ${faltantes || capturasTemporarias ? "border-red-200 bg-red-50 text-[#c22a2e] dark:border-red-900 dark:bg-red-950/40 dark:text-red-300" : "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800 dark:bg-amber-950/40 dark:text-amber-300"}`}
                        onClick={() => setAberto(atual => !atual)}>
                        <span className="min-w-0 leading-4" aria-live="polite">
                            {faltantes > 0 && capturasTemporarias === 0 && <span className="block">⚠ {faltantes} {faltantes === 1 ? "evidência faltando" : "evidências faltando"}</span>}
                            {fotosPendentes > 0 && <span className="block text-amber-800 dark:text-amber-300">⏳ {fotosPendentes} {fotosPendentes === 1 ? "foto pendente" : "fotos pendentes"}</span>}
                            {capturasTemporarias > 0 && <span className="block text-red-700 dark:text-red-300">⚠ {capturasTemporarias} sem gravação</span>}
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
                                            {item.capturasTemporarias > 0 && <span className="mt-1 block text-xs font-semibold text-red-700 dark:text-red-300">{item.capturasTemporarias} captura(s) ainda não gravada(s)</span>}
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
    const [confirmadas, setConfirmadas] = useState(0);
    const [diagnosticoAberto, setDiagnosticoAberto] = useState(false);
    const [totalEventos, setTotalEventos] = useState(0);
    const [falhaCopia, setFalhaCopia] = useState(false);
    const campoDiagnostico = useRef<HTMLTextAreaElement>(null);
    useEffect(() => {
        let inicio: number | null = null;
        let ocultoDesde: number | null = null;
        let oculto = 0;
        let fim: number | null = null;
        const registrar = (evento: EventoDiagnostico) => {
            if (((evento.etapa === "Sincronização iniciada" || evento.etapa === "Interface atualizada") && inicio === null) ||
                (evento.etapa === "Sincronização iniciada" && fim !== null)) {
                inicio = evento.horario;
                fim = null;
                oculto = 0;
                ocultoDesde = document.hidden ? inicio : null;
                setEventos([]);
                setConfirmadas(0);
                setTotalEventos(0);
            }
            if (inicio === null || (fim !== null && evento.etapa !== "Interface atualizada")) return;
            if (evento.etapa === "confirmação IndexedDB — fim") setConfirmadas(n => n + 1);
            const agora = evento.horario;
            if (evento.etapa === "Página ocultada" && ocultoDesde === null) ocultoDesde = agora;
            if (evento.etapa === "Página visível" && ocultoDesde !== null) {
                oculto += agora - ocultoDesde;
                ocultoDesde = null;
            }
            if (evento.etapa === "Sincronização concluída") fim = agora;
            setTempos({ total: Math.max(0, agora - inicio), oculto: oculto + (ocultoDesde === null ? 0 : Math.max(0, agora - ocultoDesde)) });
            setEventos(atual => [...atual.slice(-1999), evento]);
            setTotalEventos(n => n + 1);
            setCopiado(false);
        };
        const receber = (evento: Event) => registrar((evento as CustomEvent<EventoDiagnostico>).detail);
        const visibilidade = () => registrar({ etapa: document.hidden ? "Página ocultada" : "Página visível", detalhe: "", horario: Date.now() });
        window.addEventListener("quality:offline:v2:diagnostico", receber);
        document.addEventListener("visibilitychange", visibilidade);
        return () => {
            window.removeEventListener("quality:offline:v2:diagnostico", receber);
            document.removeEventListener("visibilitychange", visibilidade);
        };
    }, []);
    const segundos = (ms: number) => (ms / 1000).toFixed(1) + " s";
    const resumo = "Total: " + segundos(tempos.total) + " | Primeiro plano: " + segundos(tempos.total - tempos.oculto) + " | Segundo plano: " + segundos(tempos.oculto);
    const linhas = diagnosticoAberto ? eventos.map(e => new Date(e.horario).toLocaleTimeString("pt-BR") + " — " + e.etapa + " " + e.detalhe) : [];
    return (
        <details onToggle={e => setDiagnosticoAberto(e.currentTarget.open)} className="mb-4 rounded-xl border border-ui-border bg-surface p-4 text-foreground">
            <summary className="cursor-pointer font-semibold">Diagnóstico temporário de sincronização</summary>
            {diagnosticoAberto && <>
            <p className="mt-2 break-words text-sm">{resumo}</p>
            <p className="text-xs text-muted-text">Atualizado por eventos. Tempo oculto não comprova suspensão.</p>
            <p className="mt-2 text-sm">Fotos confirmadas nesta sessão: {confirmadas}</p>
            {totalEventos > eventos.length && <p className="text-xs text-muted-text">Exibindo os últimos {eventos.length} de {totalEventos} eventos.</p>}
            <button type="button" className="my-2 min-h-[44px] rounded border border-ui-border px-3 py-2 text-base touch-manipulation active:scale-95" onClick={async () => {
                try {
                    await navigator.clipboard.writeText([resumo, ...linhas].join("\n"));
                    setCopiado(true);
                    setFalhaCopia(false);
                } catch {
                    setCopiado(false);
                    setFalhaCopia(true);
                    campoDiagnostico.current?.focus();
                    campoDiagnostico.current?.select();
                }
            }}>{copiado ? "Copiado" : "Copiar diagnóstico"}</button>
            {falhaCopia && <p role="status" className="text-sm text-amber-700 dark:text-amber-300">Cópia automática indisponível. Selecione e copie o texto abaixo.</p>}
            <textarea ref={campoDiagnostico} readOnly aria-label="Texto do diagnóstico" rows={10}
                className="w-full rounded border border-ui-border bg-surface p-2 text-xs text-foreground"
                value={linhas.length ? [resumo, ...linhas].join("\n") : "Aguardando sincronização..."} />
            </>}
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

export default function ExecucaoAuditoriaV2({ web = true }: { web?: boolean }) {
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


    const [setoresAbertos, setSetoresAbertos] = useState<
        Record<string, boolean>
    >({});

    const [observacoes, setObservacoes] = useState<
        Record<string, string>
    >({});

    const [salvando, setSalvando] = useState<
        Record<string, boolean>
    >({});

    // A interface não deve confundir uma edição em memória com uma
    // resposta persistida. Um ref impede corridas antes do próximo render.
    type RascunhoLocal = AlteracaoResposta & { descartesConfirmados: ReadonlySet<string> };
    const rascunhosLocais = useRef(new Map<string, RascunhoLocal>());
    const salvamentosLocais = useRef(new Set<string>());
    const [naoGravadas, setNaoGravadas] = useState<Set<string>>(new Set());
    const [incompletasLocais, setIncompletasLocais] = useState<Set<string>>(new Set());
    const [respostasBloqueadas, setRespostasBloqueadas] = useState<Record<string, string>>({});
    const enviandoValidacaoRef = useRef(false);
    const [enviandoValidacao, setEnviandoValidacao] = useState(false);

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
        window.addEventListener("quality:offline:v2:registro-alterado", evento);
        return () => { ativo = false; window.removeEventListener("quality:offline:v2:registro-alterado", evento); };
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
        let ativo = true;
        let reserva: BloqueioExecucao | undefined;
        let escopoReserva: EscopoOffline | undefined;
        const controlador = new AbortController();
        async function carregarAuditoria() {
            try {
                setCarregando(true);
                setAuditoria(null);
                setFotosLocais([]);
                setRespostasLocais(new Set());
                setIncompletasLocais(new Set());
                setRespostasBloqueadas({});
                rascunhosLocais.current = new Map();
                salvamentosLocais.current = new Set();
                setNaoGravadas(new Set());
                setEstadoOffline({ online: navigator.onLine, respostas: 0, fotos: 0, disponivel: false, lidoEm: 0, alteradoEm: 0 });
                setErro("");

                let auditoriaCarregada: Auditoria | undefined;
                let recuperadaLocalmente = false;
                let response: Response | undefined;
                try {
                    response = await fetchOffline(`/api/auditorias-alternativo/${id}`, { cache: "no-store", signal: controlador.signal });
                } catch (erroRede) {
                    if (!ativo || controlador.signal.aborted) return;
                    // Somente a mesma aba previamente autorizada pode recuperar o snapshot.
                    const chave = sessionStorage.getItem(`quality:offline:v2:${id}`);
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
                        sessionStorage.removeItem(`quality:offline:v2:${id}`);
                        throw new Error(data.message || "Não foi possível carregar a auditoria.");
                    }
                    auditoriaCarregada = data.auditoria;
                }
                if (!ativo) return;
                if (!auditoriaCarregada || auditoriaCarregada.id !== id) throw new Error("Auditoria indisponível.");
                const aberta = ["ABERTA", "EM_CORRECAO"].includes(auditoriaCarregada.versao.status);
                if (aberta && (auditoriaCarregada.pode_responder || auditoriaCarregada.pode_editar_estrutura)) {
                    escopoReserva = { usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id };
                    const bloqueio = await reservarExecucao("v2", escopoReserva.usuarioId, id);
                    if (!ativo) { bloqueio.liberar(); return; }
                    reserva = bloqueio;
                }

                const respostasSalvas: Record<
                    string,
                    Resultado
                > = {};

                const observacoesSalvas: Record<
                    string,
                    string
                > = {};

                auditoriaCarregada.setores.forEach(
                    (setor) => {
                        setor.secoes.forEach(
                            (secao) => {
                                secao.itens.forEach(
                                    (item) => {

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
                        if (!recuperadaLocalmente) sessionStorage.setItem(`quality:offline:v2:${id}`, JSON.stringify({ usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id }));
                        const pendentes = await listarRespostasPendentes({
                            usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id,
                        });
                        for (const resposta of pendentes) {
                            respostasSalvas[resposta.itemId] = resposta.resultado;
                            observacoesSalvas[resposta.itemId] = resposta.observacao;
                        }
                    } catch (erroLocal) {
                        console.warn("Não foi possível recuperar respostas locais:", erroLocal);
                        throw new Error("Não foi possível preparar o armazenamento seguro. A execução foi bloqueada para preservar os dados.");
                    }
                }
                if (!ativo) return;
                setAuditoria(auditoriaCarregada);
                setRespostas(respostasSalvas);
                setObservacoes(
                    observacoesSalvas
                );
            } catch (error) {
                if (!ativo) return;
                reserva?.liberar();
                reserva = undefined;
                console.error(error);

                setErro(
                    error instanceof Error
                        ? error.message
                        : "Não foi possível carregar a auditoria."
                );
            } finally {
                if (ativo) setCarregando(false);
            }
        }

        if (id) void carregarAuditoria();
        return () => {
            ativo = false;
            controlador.abort();
            const bloqueio = reserva;
            if (bloqueio && escopoReserva) {
                void aguardarFilaDeEnvio(escopoReserva).finally(() => bloqueio.liberar());
            } else bloqueio?.liberar();
        };
    }, [id]);

    useEffect(() => {
        const bloquear = (evento: StorageEvent) => {
            if (evento.key !== "quality:offline:bloqueio" && evento.key !== "quality:offline:usuario" && evento.key !== null) return;
            if (evento.key === "quality:offline:usuario" && evento.newValue === auditoria?.usuario_id) return;
            sessionStorage.removeItem(`quality:offline:v2:${id}`);
            window.location.replace("/login");
        };
        window.addEventListener("storage", bloquear);
        return () => window.removeEventListener("storage", bloquear);
    }, [id, auditoria?.usuario_id]);

    const [fotoLocalAberta, setFotoLocalAberta] = useState<string | null>(null);
    const [fotosLocais, setFotosLocais] = useState<FotoLocal[]>([]);
    const [cacheOffline, setCacheOffline] = useState<"preparando" | "confirmado" | "indisponivel">("preparando");
    const [estadoOffline, setEstadoOffline] = useState({ online: true, respostas: 0, fotos: 0, disponivel: false, lidoEm: 0, alteradoEm: 0 });
    const [verificandoPendencias, setVerificandoPendencias] = useState(true);
    const [respostasLocais, setRespostasLocais] = useState<Set<string>>(new Set());
    const [persistencia, setPersistencia] = useState<Awaited<ReturnType<typeof solicitarPersistenciaOffline>> | null>(null);
    const [erroSincronizacao, setErroSincronizacao] = useState("");
    const capturasMemoria = useSyncExternalStore(observarCapturasTemporarias, lerCapturasTemporarias, lerCapturasTemporariasServidor);
    const capturasDaAuditoria = capturasMemoria.filter(c => c.escopo.usuarioId === auditoria?.usuario_id &&
        c.escopo.auditoriaId === id && c.escopo.versaoId === auditoria?.versao.id);
    const capturasOutrasAuditorias = capturasMemoria.filter(c => c.escopo.usuarioId === auditoria?.usuario_id &&
        (c.escopo.auditoriaId !== id || c.escopo.versaoId !== auditoria?.versao.id));
    function existemCapturasNaoGravadas(itemId?: string) {
        return !!auditoria && capturasDoEscopo({ usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id }, itemId).length > 0;
    }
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
        if (!capturasDaAuditoria.length && !naoGravadas.size) return;
        const bloquearNavegacao = (evento: MouseEvent) => {
            const link = evento.target instanceof Element ? evento.target.closest("a[href]") : null;
            if (!link || link.hasAttribute("download") || link.getAttribute("target") === "_blank") return;
            if (!existemCapturasNaoGravadas() && !haTrabalhoNaoGravado()) return;
            const destino = new URL((link as HTMLAnchorElement).href, location.href);
            if (destino.pathname === location.pathname && destino.search === location.search && destino.origin === location.origin) return;
            evento.preventDefault();
            evento.stopImmediatePropagation();
            window.alert("Há respostas ou fotografias ainda não gravadas. Resolva os salvamentos antes de sair desta auditoria.");
        };
        document.addEventListener("click", bloquearNavegacao, true);
        return () => document.removeEventListener("click", bloquearNavegacao, true);
    }, [capturasDaAuditoria.length, naoGravadas.size, id, auditoria?.usuario_id, auditoria?.versao.id]);

    useEffect(() => {
        if (!permiteOffline || carregando) return;
        const chave = "qualityOfflineNavigationGuardV2";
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
                if (!navigator.onLine || existemCapturasNaoGravadas() || haTrabalhoNaoGravado()) evento.stopImmediatePropagation();
                return;
            }
            if (restaurando) return;
            evento.stopImmediatePropagation();
            if (navigator.onLine && !existemCapturasNaoGravadas() && !haTrabalhoNaoGravado()) {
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
        const controlador = new AbortController();
        let sincronizando = false;
        let falhasGerais = 0;
        let bloqueado = false;
        let esperaGeralAte = 0;
        let tentativa: number | undefined;
        let notificacoes = 0;
        const podeTrabalhar = () => ativo && navigator.onLine && paginaVisivelV2() && !bloqueado;
        const agendar = (atraso: number) => {
            if (!podeTrabalhar()) return;
            if (tentativa !== undefined) window.clearTimeout(tentativa);
            emitirDiagnosticoOffline("Espera para próxima tentativa", Math.round(atraso) + " ms");
            tentativa = window.setTimeout(() => { tentativa = undefined; void sincronizar(); }, atraso);
        };
        const sincronizar = async () => {
            if (!podeTrabalhar() || sincronizando) return;
            if (tentativa !== undefined) { window.clearTimeout(tentativa); tentativa = undefined; }
            if (Date.now() < esperaGeralAte) { agendar(esperaGeralAte - Date.now()); return; }
            sincronizando = true;
            try {
                const registro = await lerRegistroOffline(escopo);
                if (!podeTrabalhar()) return;
                if (!registro) throw new Error("Registro local não encontrado.");
                if (!Object.keys(registro.respostas).length && !registro.evidencias.length) return;
                emitirDiagnosticoOffline("Sincronização iniciada");
                await sincronizarRespostas(escopo, () => {}, controlador.signal);
                if (ativo) {
                    falhasGerais = 0;
                    esperaGeralAte = 0;
                    setErroSincronizacao("");
                }
            } catch (erro) {
                if (!ativo) return;
                console.warn("Sincronização pendente:", erro);
                if (erro instanceof SessaoBloqueadaV2) {
                    bloqueado = true;
                    setErroSincronizacao(erro.message);
                } else {
                    falhasGerais++;
                    esperaGeralAte = Date.now() + esperaProgressiva(falhasGerais);
                    setErroSincronizacao("Sincronização temporariamente indisponível. Os dados locais serão preservados.");
                }
            } finally {
                try {
                    if (podeTrabalhar()) {
                        const antesDaLeitura = notificacoes;
                        const restante = await lerRegistroOffline(escopo);
                        if (podeTrabalhar()) {
                            if (!restante) throw new Error("Registro local não encontrado.");
                            const agora = Date.now();
                            const proxima = proximaAcaoEm(restante, agora);
                            if (esperaGeralAte > agora) agendar(esperaGeralAte - agora);
                            else if (proxima !== null) agendar(Math.max(0, proxima - agora));
                            else if (notificacoes !== antesDaLeitura) agendar(0);
                            if (!Object.keys(restante?.respostas ?? {}).length && !restante?.evidencias.length) {
                                setErroSincronizacao("");
                                emitirDiagnosticoOffline("Sincronização concluída");
                            } else if (proxima === null) {
                                emitirDiagnosticoOffline("Aguardando intervenção ou resposta compatível", "Sem repetição automática de fotos bloqueadas.");
                            }
                        }
                    }
                } catch (erro) {
                    console.warn("Não foi possível consultar pendências:", erro);
                    if (podeTrabalhar()) {
                        setErroSincronizacao("Não foi possível conferir a fila local. Nova verificação em até 10 segundos com a página ativa.");
                        agendar(10000);
                    }
                } finally { sincronizando = false; }
            }
        };
        const registroAlterado = (evento: Event) => {
            const alterado = (evento as CustomEvent).detail;
            if (alterado?.usuarioId !== usuarioOffline || alterado?.auditoriaId !== id ||
                alterado?.versaoId !== versaoOffline) return;
            notificacoes++;
            if (sincronizando) return;
            agendar(Math.max(0, esperaGeralAte - Date.now()));
        };
        const tentarNovamente = () => {
            bloqueado = false;
            esperaGeralAte = 0;
            falhasGerais = 0;
            notificacoes++;
            if (sincronizando) return;
            agendar(0);
        };
        const removerRetomada = observarRetomadaV2(() => {
            emitirDiagnosticoOffline("Retomada da auditoria", sincronizando ? "Ciclo anterior ainda ativo; aguardando conclusão." : "Reavaliando fila local.");
            // Não interromper à força um commit local nem criar outro ciclo.
            notificacoes++;
            if (!sincronizando && !bloqueado) agendar(Math.max(0, esperaGeralAte - Date.now()));
        });
        window.addEventListener("quality:offline:v2:registro-alterado", registroAlterado);
        window.addEventListener("quality:offline:v2:tentar-novamente", tentarNovamente);
        window.addEventListener("online", tentarNovamente);
        void sincronizar();
        return () => {
            ativo = false;
            controlador.abort();
            window.removeEventListener("quality:offline:v2:tentar-novamente", tentarNovamente);
            window.removeEventListener("online", tentarNovamente);
            removerRetomada();
            window.removeEventListener("quality:offline:v2:registro-alterado", registroAlterado);
            if (tentativa !== undefined) window.clearTimeout(tentativa);
        };
    }, [id, usuarioOffline, versaoOffline, permiteOffline, carregando]);

    useEffect(() => {
        if (!usuarioOffline || !versaoOffline || !permiteOffline) return;
        let ativo = true;
        let lendo = false;
        let atualizarNovamente = false;
        let timerLeitura: number | undefined;
        const cancelarLeituraAgendada = () => {
            if (timerLeitura !== undefined) window.clearTimeout(timerLeitura);
            timerLeitura = undefined;
        };
        const atualizar = async () => {
            if (!ativo) return;
            if (lendo) { atualizarNovamente = true; return; }
            lendo = true;
            cancelarLeituraAgendada();
            try {
                const registro = await lerRegistroOffline({ usuarioId: usuarioOffline, auditoriaId: id, versaoId: versaoOffline });
                if (!ativo) return;
                if (!registro || registro.escopo.usuarioId !== usuarioOffline ||
                    registro.escopo.auditoriaId !== id || registro.escopo.versaoId !== versaoOffline) {
                    throw new Error("Registro local não identificado.");
                }
                // Metadados primeiro: não decodifica imagens nem espera hashes das miniaturas.
                const fotos = (registro?.evidencias ?? []).filter(e => e.tipo !== "remover");
                for (const e of fotos) refletirContadoresFoto(e);
                const ids = new Set(fotos.map(f => f.operacaoId));
                const respostasPendentes = new Set(Object.values(registro?.respostas ?? {}).map(r => r.itemId));
                // O snapshot atualizado junto à confirmação já contém cada foto
                // enviada. Reflita isso agora, sem aguardar o restante do lote/GET.
                const confirmado = registro?.snapshot as Auditoria | undefined;
                if (confirmado?.usuario_id === usuarioOffline && confirmado.versao.id === versaoOffline) {
                    const itensConfirmados = new Map(confirmado.setores.flatMap(setor => setor.secoes.flatMap(secao =>
                        secao.itens.map(item => [item.id, item] as const))));
                    setEvidenciaAberta(aberta => {
                        if (!aberta) return aberta;
                        const nova = Array.from(itensConfirmados.values()).flatMap(i => i.resposta?.evidencias ?? []).find(e => e.id === aberta.id);
                        return nova ? { ...nova, versao: nova.versao ?? aberta.versao } : null;
                    });
                    setAuditoria(atual => {
                        if (!atual || atual.versao.id !== versaoOffline) return atual;
                        return {
                            ...atual,
                            setores: atual.setores.map(setor => ({
                                ...setor,
                                secoes: setor.secoes.map(secao => ({
                                    ...secao,
                                    itens: secao.itens.map(item => {
                                        const resposta = itensConfirmados.get(item.id)?.resposta;
                                        if (!resposta) return item;
                                        const evidencias = resposta.evidencias.map(e => ({
                                            ...e, versao: e.versao ?? item.resposta?.evidencias.find(f => f.id === e.id)?.versao,
                                        }));
                                        return { ...item, resposta: { ...resposta, evidencias } };
                                    }),
                                })),
                            })),
                        };
                    });
                }
                setFotosLocais(fotos);
                setRespostasLocais(respostasPendentes);
                setIncompletasLocais(new Set(Object.values(registro.respostas).filter(r => !respostaCompleta(r)).map(r => r.itemId)));
                setRespostasBloqueadas(Object.fromEntries(Object.values(registro.respostas).filter(r => !!r.bloqueioEnvio).map(r => [r.itemId, r.bloqueioEnvio!])));
                setFotoLocalAberta(atual => atual && ids.has(atual) ? atual : null);
                if (ativo) setEstadoOffline({
                    online: navigator.onLine,
                    respostas: Object.keys(registro?.respostas ?? {}).length,
                    fotos: registro?.evidencias.length ?? 0,
                    disponivel: true,
                    lidoEm: Date.now(),
                    alteradoEm: registro?.atualizadoEm ?? 0,
                });
            } catch (erro) {
                if (ativo) {
                    setEstadoOffline(atual => ({ ...atual, online: navigator.onLine, disponivel: false }));
                    emitirDiagnosticoOffline("Leitura da interface indisponível", erro instanceof Error ? erro.message : String(erro));
                    // Só após falha e enquanto a página estiver visível.
                    // Não há consulta periódica quando o armazenamento funciona.
                    if (paginaVisivelV2()) timerLeitura = window.setTimeout(() => { if (paginaVisivelV2()) void atualizar(); }, 10000);
                }
            } finally {
                lendo = false;
                if (ativo && !atualizarNovamente) setVerificandoPendencias(false);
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
        const conferir = () => {
            setEstadoOffline(atual => ({ ...atual, online: navigator.onLine, disponivel: false }));
            setVerificandoPendencias(true);
            void atualizar();
        };
        const removerRetomada = observarRetomadaV2(conferir);
        const aoTentar = () => conferir();
        window.addEventListener("quality:offline:v2:registro-alterado", registroAlterado);
        window.addEventListener("online", conferir);
        window.addEventListener("offline", conferir);
        window.addEventListener("quality:offline:v2:tentar-novamente", aoTentar);
        conferir();
        return () => {
            ativo = false;
            window.removeEventListener("quality:offline:v2:registro-alterado", registroAlterado);
            window.removeEventListener("online", conferir);
            window.removeEventListener("offline", conferir);
            window.removeEventListener("quality:offline:v2:tentar-novamente", aoTentar);
            removerRetomada();
            cancelarLeituraAgendada();
        };
    }, [id, usuarioOffline, versaoOffline, permiteOffline]);

    useEffect(() => {
        if (!estadoOffline.disponivel || !estadoOffline.lidoEm) return;
        emitirDiagnosticoOffline("Interface atualizada",
            estadoOffline.respostas + " respostas | " + estadoOffline.fotos + " fotos pendentes | " +
            Math.max(0, Date.now() - estadoOffline.lidoEm) + " ms após leitura local" +
            (estadoOffline.alteradoEm ? " | " + Math.max(0, Date.now() - estadoOffline.alteradoEm) + " ms desde atualização do registro" : ""));
    }, [estadoOffline.disponivel, estadoOffline.lidoEm, estadoOffline.alteradoEm, estadoOffline.respostas, estadoOffline.fotos]);

    useEffect(() => {
        if (!permiteOffline || carregando) return;
        let ativo = true;
        // Melhor esforço, sem bloquear a auditoria nem a abertura da câmera.
        void solicitarPersistenciaOffline().then(estado => {
            if (!ativo) return;
            setPersistencia(estado);
            emitirDiagnosticoOffline("Armazenamento persistente", estado);
        });
        return () => { ativo = false; };
    }, [permiteOffline, carregando]);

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
                const registro = await navigator.serviceWorker.register("/auditorias-alternativo/auditoria-sw.js", { scope: "/auditorias-alternativo/", updateViaCache: "none" });
                // A espera global navigator.serviceWorker.ready pode resolver com o worker
                // da V1. Aguarde somente a ativação do registro da execução alternativa.
                const worker = registro.installing ?? registro.waiting ?? registro.active;
                if (!worker) throw new Error("Worker alternativo não encontrado.");
                if (worker.state !== "activated") {
                    await new Promise<void>((resolve, reject) => {
                        const limpar = () => {
                            clearTimeout(limite);
                            worker.removeEventListener("statechange", mudou);
                        };
                        const mudou = () => {
                            if (worker.state === "activated") { limpar(); resolve(); }
                            else if (worker.state === "redundant") {
                                limpar();
                                reject(new Error("Worker alternativo indisponível."));
                            }
                        };
                        const limite = setTimeout(() => {
                            limpar();
                            reject(new Error("Tempo de ativação do worker alternativo excedido."));
                        }, 15000);
                        worker.addEventListener("statechange", mudou);
                        mudou();
                    });
                }
                const pronto = registro;
                if (!ativo) return;
                if (!pronto.active) throw new Error("Worker alternativo não ativado.");
                const urls = [
                    ...performance.getEntriesByType("resource").map(recurso => recurso.name),
                    ...Array.from(document.querySelectorAll<HTMLScriptElement>("script[src]")).map(script => script.src),
                    ...Array.from(document.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')).map(link => link.href),
                ].filter(valor => {
                    const url = new URL(valor, location.origin);
                    return url.origin === location.origin && url.pathname.startsWith("/_next/static/");
                });
                pronto.active?.postMessage({ tipo: "PREPARAR_RECURSOS", urls });
                if (navigator.onLine && sessionStorage.getItem(`quality:offline:v2:${id}`)) {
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

    function marcarRascunho(alteracao: RascunhoLocal) {
        rascunhosLocais.current.set(alteracao.itemId, alteracao);
        setNaoGravadas(new Set(rascunhosLocais.current.keys()));
    }

    async function salvarRascunho(itemId: string) {
        if (!podeEditarAuditoria(itemId) || !auditoria || salvamentosLocais.current.has(itemId)) return;
        const mapa = rascunhosLocais.current;
        const emCurso = salvamentosLocais.current;
        const rascunho = mapa.get(itemId);
        if (!rascunho) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        emCurso.add(itemId);
        setSalvando(atual => ({ ...atual, [itemId]: true }));
        setErroResposta(atual => ({ ...atual, [itemId]: "" }));
        try {
            const { descartesConfirmados, ...alteracao } = rascunho;
            await registrarRespostaPendente(escopo, alteracao, descartesConfirmados);
            // Uma gravação antiga não confirma uma edição mais recente.
            if (rascunhosLocais.current === mapa && mapa.get(itemId) === rascunho) {
                rascunhosLocais.current.delete(itemId);
                setNaoGravadas(new Set(rascunhosLocais.current.keys()));
            }
        } catch (erro) {
            console.error("Erro ao guardar resposta:", erro);
            if (rascunhosLocais.current === mapa && mapa.get(itemId) === rascunho) {
                setErroResposta(atual => ({ ...atual, [itemId]: erro instanceof Error ? erro.message : "Não foi possível salvar a resposta." }));
            }
        } finally {
            emCurso.delete(itemId);
            if (rascunhosLocais.current === mapa) {
                setSalvando(atual => ({ ...atual, [itemId]: false }));
                const nova = mapa.get(itemId);
                if (nova && nova !== rascunho && !timersObservacao.current[itemId]) void salvarRascunho(itemId);
            }
        }
    }

    async function salvarResposta(
        auditoriaSetorId: string, itemId: string, resultado: Resultado, observacao: string,
        descartesConfirmados: ReadonlySet<string> = new Set()
    ) {
        if (!podeEditarAuditoria(itemId) || !auditoria) return;
        marcarRascunho({ auditoriaSetorId, itemId, resultado, observacao, descartesConfirmados });
        await salvarRascunho(itemId);
    }

    function respostaNaoGravada(itemId: string) {
        return rascunhosLocais.current.has(itemId) || salvamentosLocais.current.has(itemId);
    }

    function protegerCaptura(itemId: string): boolean {
        if (!respostaNaoGravada(itemId)) return true;
        setErroResposta(atual => ({ ...atual, [itemId]: "Grave a resposta no dispositivo antes de abrir a câmera. A observação pode ser completada depois." }));
        return false;
    }

    function haTrabalhoNaoGravado() {
        return rascunhosLocais.current.size > 0 || salvamentosLocais.current.size > 0 ||
            confirmandoExclusao.current.size > 0 || Object.keys(timersObservacao.current).length > 0;
    }

    const [acoesFotoPendente, setAcoesFotoPendente] = useState<Record<string, boolean>>({});

    const compactacoesEmCurso = useRef(new Set<string>());
    const [compactacoes, setCompactacoes] = useState<Record<string, boolean>>({});
    const [errosCompactacao, setErrosCompactacao] = useState<Record<string, string>>({});

    async function compactarFotoPendente(operacaoId: string) {
        if (!auditoria || !podeEditarAuditoria() || !web || acoesFotoPendente[operacaoId] ||
            compactacoesEmCurso.current.has(operacaoId) || fotoEmEnvio(operacaoId)) return;
        // Limita a uma codificação por vez para não sobrecarregar o iPhone.
        if (compactacoesEmCurso.current.size) {
            setErrosCompactacao(atual => ({ ...atual, [operacaoId]: "Aguarde a compactação da outra foto." }));
            return;
        }
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        compactacoesEmCurso.current.add(operacaoId);
        setCompactacoes(atual => ({ ...atual, [operacaoId]: true }));
        setErrosCompactacao(atual => ({ ...atual, [operacaoId]: "" }));
        try {
            const foto = (await lerRegistroOffline(escopo))?.evidencias.find(e => e.operacaoId === operacaoId);
            if (!foto || !podeCompactarFotoV2(foto, web)) throw new Error("Esta fotografia não precisa mais ser compactada.");
            const original = await lerArquivoEvidencia(escopo, foto);
            const compactada = await compactarFotoV2(original);
            const bytesOriginal = await prepararBytesFotografia(original);
            const bytesCompactados = await prepararBytesFotografia(compactada);
            // A codificação não segura a fila. Só a troca atômica precisa do mesmo
            // lock de envio; se houve confirmação ou descarte, não recria a foto.
            await comFilaDeEnvio(escopo, () => guardarFotoCompactada(escopo, operacaoId, bytesOriginal, bytesCompactados));
            emitirDiagnosticoOffline("Fotografia compactada", bytesOriginal.tamanho + " → " + bytesCompactados.tamanho + " bytes");
            window.dispatchEvent(new CustomEvent("quality:offline:v2:tentar-novamente", { detail: operacaoId }));
        } catch (erro) {
            setErrosCompactacao(atual => ({ ...atual, [operacaoId]: (erro instanceof Error ? erro.message : "Não foi possível compactar.") + " A compactação não descartou a original." }));
        } finally {
            compactacoesEmCurso.current.delete(operacaoId);
            setCompactacoes(atual => ({ ...atual, [operacaoId]: false }));
        }
    }

    async function reenviarFotoPendente(operacaoId: string, itemId: string): Promise<boolean> {
        if (!auditoria || !podeEditarAuditoria() || acoesFotoPendente[operacaoId] || compactacoesEmCurso.current.has(operacaoId) || fotoEmEnvio(operacaoId)) return false;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        try {
            const reposicionada = await reenfileirarEvidenciaPendente(escopo, operacaoId);
            if (reposicionada) window.dispatchEvent(new CustomEvent("quality:offline:v2:tentar-novamente", { detail: operacaoId }));
            return reposicionada;
        } catch {
            setErroResposta(atual => ({ ...atual, [itemId]: "Não foi possível recolocar a fotografia na fila." }));
            return false;
        }
    }

    async function cancelarFotoPendente(operacaoId: string, itemId: string) {
        invalidarConfirmacaoRevisao(itemId);
        if (!auditoria || !podeEditarAuditoria(itemId) || acoesFotoPendente[operacaoId] || compactacoesEmCurso.current.has(operacaoId)) return;
        if (!window.confirm("Cancelar esta fotografia pendente? Se o envio já tiver sido concluído, a fotografia será preservada no servidor.") ||
            !window.confirm("Confirma o descarte definitivo da cópia pendente deste dispositivo?")) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        setAcoesFotoPendente(atual => ({ ...atual, [operacaoId]: true }));
        try {
            // Retira a operação imediatamente, sem aguardar o restante da fila.
            // Um envio já recebido pelo servidor pode ser concluído.
            await descartarEvidenciaPendente(escopo, operacaoId);
            window.dispatchEvent(new CustomEvent("quality:offline:v2:cancelar-foto", { detail: operacaoId }));
            setFotoLocalAberta(atual => atual === operacaoId ? null : atual);
            setErroResposta(atual => ({ ...atual, [itemId]: "" }));
        } catch {
            setErroResposta(atual => ({ ...atual, [itemId]: "Não foi possível cancelar a fotografia. Tente novamente." }));
        } finally {
            setAcoesFotoPendente(atual => ({ ...atual, [operacaoId]: false }));
        }
    }

    const seletorFotoRef = useRef<HTMLInputElement | null>(null);

    useEffect(() => () => {
        // Só remove seletor ainda aguardando seleção. Capturas já recebidas
        // possuem sua própria rotina de liberação mesmo após navegar.
        seletorFotoRef.current?.remove();
        seletorFotoRef.current = null;
    }, []);

    function abrirSeletorFoto(input: HTMLInputElement, itemId: string) {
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
        try { input.click(); }
        catch {
            input.remove();
            if (seletorFotoRef.current === input) seletorFotoRef.current = null;
            setErroResposta(atual => ({ ...atual, [itemId]: "Não foi possível abrir o seletor. Toque novamente." }));
        }
    }

    function limiteFotoConhecido(itemId: string) {
        const item = auditoria?.setores.flatMap(s => s.secoes.flatMap(secao => secao.itens)).find(i => i.id === itemId);
        const ids = new Set(item?.resposta?.evidencias.map(e => e.id) ?? []);
        for (const e of fotosLocais) if (e.itemId === itemId && e.tipo === "adicionar") ids.add(e.operacaoId);
        if (auditoria) for (const c of capturasDoEscopo({ usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id }, itemId)) if (c.tipo === "adicionar") ids.add(c.operacaoId);
        return ids.size >= 2;
    }

    function abrirCaptura(itemId: string, tipo: "adicionar" | "substituir", origem?: "camera" | "arquivo", evidenciaId?: string) {
        if (!podeEditarAuditoria() || !auditoria || confirmandoExclusao.current.has(itemId) || !protegerCaptura(itemId)) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        if (capturasDoEscopo(escopo, itemId).some(c => c.estado === "falha")) {
            setErroResposta(atual => ({ ...atual, [itemId]: "Grave ou descarte a captura que falhou antes de selecionar outra foto deste item." }));
            return;
        }
        const input = document.createElement("input");
        input.type = "file";
        input.style.fontSize = "16px";
        input.accept = "image/jpeg,image/png,image/webp";
        if (origem === "camera") input.setAttribute("capture", "environment");
        input.onchange = () => {
            const arquivo = input.files?.[0];
            // Não remover o elemento antes de materializar os bytes.
            // O próximo seletor não deve remover este, que já devolveu um File.
            if (seletorFotoRef.current === input) seletorFotoRef.current = null;
            if (!arquivo) { input.remove(); return; }
            input.onchange = null;
            const solicitarCopia = prepararCopiaFoto(origem, escopo.usuarioId, itemId, arquivo);
            const idsConfirmados = auditoria.setores.flatMap(s => s.secoes.flatMap(secao => secao.itens))
                .find(i => i.id === itemId)?.resposta?.evidencias.map(e => e.id) ?? [];
            const operacaoId = reservarCapturaTemporaria(escopo, {
                itemId, tipo, evidenciaId, arquivo, nomeArquivo: arquivo.name,
            }, {
                idsConfirmados,
                liberarSeletor: () => input.remove(),
                solicitarCopia,
            });
            setErroResposta(atual => ({ ...atual, [itemId]: "" }));
            void solicitarPersistenciaOffline().then(estado => emitirDiagnosticoOffline("Armazenamento persistente", estado));
            void gravarCapturaTemporaria(operacaoId);
        };
        abrirSeletorFoto(input, itemId);
    }

    async function adicionarEvidencia(itemId: string, origem?: "camera" | "arquivo") {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId) || !auditoria || confirmandoExclusao.current.has(itemId) || !protegerCaptura(itemId)) return;
        if (!["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(respostas[itemId])) return;
        if (limiteFotoConhecido(itemId)) {
            setErroResposta(atual => ({ ...atual, [itemId]: "Limite de duas fotografias por item atingido." }));
            return;
        }
        if (!origem && dispositivoMovel()) {
            setPerguntarCopiaFoto(false);
            setEscolhaEvidencia({ tipo: "adicionar", itemId });
            return;
        }
        abrirCaptura(itemId, "adicionar", origem);
    }

    const substituirEvidencia = async (evidencia: Evidencia, itemId: string, origem?: "camera" | "arquivo") => {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId) || !auditoria || confirmandoExclusao.current.has(itemId) || !protegerCaptura(itemId)) return;
        if (!origem && dispositivoMovel()) {
            setPerguntarCopiaFoto(false);
            setEscolhaEvidencia({ tipo: "substituir", itemId, evidencia });
            return;
        }
        abrirCaptura(itemId, "substituir", origem, evidencia.id);
    };
    // Alterações estruturais são exclusivamente online e nunca descartam a fila.
    async function verificarPendenciasEstrutura() {
        if (!auditoria || !navigator.onLine ||
            !["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status) ||
            !auditoria.pode_editar_estrutura) {
            throw new Error("Conecte-se à internet e atualize a auditoria aberta para editar sua estrutura.");
        }
        if (existemCapturasNaoGravadas() || haTrabalhoNaoGravado() || enviandoValidacaoRef.current || (Object.values(acoesFotoPendente).some(Boolean) || compactacoesEmCurso.current.size > 0)) {
            throw new Error("Aguarde a conclusão dos salvamentos antes de editar a estrutura.");
        }
        await verificarPendenciasV1(auditoria.usuario_id,id);
        // MASTER/SUPERVISORA que apenas visualizam a auditoria não mantêm
        // uma fila local para o auditor responsável.
        if (auditoria.pode_responder) {
            const registro = await lerRegistroOffline({
                usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id,
            });
            if (!registro || haTrabalhoNaoGravado() || existemCapturasNaoGravadas() || Object.keys(registro.respostas).length || registro.evidencias.length) {
                throw new Error("Aguarde a sincronização das respostas e fotos pendentes antes de editar.");
            }
        }
    }

    async function enviarParaValidacao() {
        if (revisaoGravandoRef.current || !todosRevisados) { alert("Confirme a revisão de todos os itens solicitados."); return; }
        if (!auditoria || !podeEditarAuditoria() || enviandoValidacaoRef.current) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        const verificarTrabalhoLocal = () => {
            if (existemCapturasNaoGravadas() || haTrabalhoNaoGravado() || !navigator.onLine ||
                (Object.values(acoesFotoPendente).some(Boolean) || compactacoesEmCurso.current.size > 0) || seletorFotoRef.current || escolhaEvidencia) {
                throw new Error("Conclua os salvamentos e feche o seletor de fotos antes de enviar a auditoria.");
            }
        };
        // Trava síncrona ANTES da primeira leitura assíncrona.
        enviandoValidacaoRef.current = true;
        setEnviandoValidacao(true);
        try {
            // Alguns seletores iOS não disparam cancel. Só encerre uma
            // referência vazia com autorização explícita.
            const seletor = seletorFotoRef.current;
            if (seletor && !seletor.files?.length) {
                if (!window.confirm("O seletor ainda está registrado como aberto. Se você o fechou sem escolher nenhuma foto, deseja encerrá-lo para continuar?")) return;
                if (seletorFotoRef.current === seletor && !seletor.files?.length) {
                    seletor.onchange = null;
                    seletor.remove();
                    seletorFotoRef.current = null;
                }
            }
            verificarTrabalhoLocal();
            const registro = await lerRegistroOffline(escopo);
            if (!registro) throw new Error("Não foi possível verificar as pendências locais.");
            if (Object.keys(registro.respostas).length || registro.evidencias.length) {
                throw new Error("Complete as observações obrigatórias e aguarde a sincronização das pendências.");
            }
            const estaEmCorrecao = auditoria.versao.status === "EM_CORRECAO";
            if (!window.confirm(estaEmCorrecao
                ? "Deseja reenviar esta auditoria para validação?\n\nAs correções serão enviadas na mesma versão da auditoria."
                : "Deseja enviar esta auditoria para validação?\n\nDepois do envio, a auditoria não poderá mais ser editada nesta versão.")) return;

            setErro("");
            const response = await comFilaDeEnvio(escopo, async () => {
                verificarTrabalhoLocal();
                const atual = await lerRegistroOffline(escopo);
                verificarTrabalhoLocal();
                if (!atual || Object.keys(atual.respostas).length || atual.evidencias.length) {
                    throw new Error("Ainda existem salvamentos pendentes. Aguarde a sincronização.");
                }
                return fetchOffline(`/api/auditorias-alternativo/${id}/enviar-validacao`, { method: "POST", ...dadosReenvio(atual.confirmacoesRevisao) });
            });

            const data = await response.json();
            if (!response.ok || data.success !== true) throw new Error(data.message ?? "Não foi possível enviar a auditoria para validação.");
            sessionStorage.removeItem(`quality:offline:v2:${id}`);
            setAuditoria(atual => atual ? { ...atual, versao: { ...atual.versao, status: "ENVIADA" } } : atual);
        } catch (error) {
            console.error("Erro ao enviar auditoria para validação:", error);
            alert(error instanceof Error ? error.message : "Não foi possível enviar a auditoria para validação.");
        } finally {
            enviandoValidacaoRef.current = false;
            setEnviandoValidacao(false);
        }
    }

    async function finalizarAuditoria() {
        if (!auditoria) return;
        if (existemCapturasNaoGravadas()) {
            window.alert("Resolva as capturas não gravadas antes de finalizar.");
            return;
        }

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
                `/api/auditorias-alternativo/${id}/finalizar`,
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
                `/api/auditorias-alternativo/${id}/devolver`,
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
            !enviandoValidacaoRef.current && !enviandoValidacao && auditoria?.pode_responder === true &&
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
        if (!podeEditarAuditoria(itemId) || !auditoria || confirmandoExclusao.current.has(itemId) || salvamentosLocais.current.has(itemId)) return;

        const descartesConfirmados = new Set<string>();
        if (resultado === "CONFORME" || resultado === "NAO_APLICAVEL") {
            // Uma foto ainda em preparação pode não ter chegado ao IndexedDB.
            if (existemCapturasNaoGravadas(itemId)) {
                window.alert("Grave ou descarte a captura deste item antes de alterar a resposta.");
                return;
            }
            confirmandoExclusao.current.add(itemId);
            try {
                const itemAtual = auditoria.setores.find(s => s.auditoria_setor_id === auditoriaSetorId)
                    ?.secoes.flatMap(secao => secao.itens).find(item => item.id === itemId);
                for (const e of itemAtual?.resposta?.evidencias ?? []) descartesConfirmados.add(e.id);
                let possuiEvidencias = !!itemAtual?.resposta?.evidencias.length || fotosLocais.some(f => f.itemId === itemId);
                // Consulte sempre a fila persistida para incluir pendências ainda não renderizadas.
                {
                    try {
                        const registro = await lerRegistroOffline({
                            usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id,
                        });
                        if (!registro) throw new Error("Registro local não encontrado.");
                        const snapshot = registro.snapshot as Auditoria | undefined;
                        const itemConfirmado = snapshot?.setores.find(s => s.auditoria_setor_id === auditoriaSetorId)
                            ?.secoes.flatMap(secao => secao.itens).find(item => item.id === itemId);
                        for (const e of itemConfirmado?.resposta?.evidencias ?? []) descartesConfirmados.add(e.id);
                        for (const e of registro.evidencias) {
                            if (e.itemId === itemId) {
                                descartesConfirmados.add(e.operacaoId);
                                if (e.evidenciaId) descartesConfirmados.add(e.evidenciaId);
                            }
                        }
                        possuiEvidencias = possuiEvidencias || descartesConfirmados.size > 0 ||
                            !!itemConfirmado?.resposta?.evidencias.length;
                    } catch {
                        window.alert("Não foi possível verificar as fotografias locais. Nenhuma alteração foi realizada.");
                        return;
                    }
                }
                if (possuiEvidencias &&
                    !confirmarExclusaoEvidencias(resultado, mensagem => window.confirm(mensagem))) {
                    return;
                }

                if (!podeEditarAuditoria() || existemCapturasNaoGravadas(itemId)) {
                    window.alert("Uma nova captura ainda não foi gravada. Resolva-a antes de alterar a resposta.");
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

        // Um resultado sem observação é um rascunho local durável. A fila
        // só o envia quando a observação obrigatória estiver preenchida.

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
            observacaoParaSalvar,
            descartesConfirmados
        );
    }

    function alterarObservacao(auditoriaSetorId: string, itemId: string, observacao: string) {
        invalidarConfirmacaoRevisao(itemId);
        if (!podeEditarAuditoria(itemId) || confirmandoExclusao.current.has(itemId)) return;
        const resultado = respostas[itemId];
        if (resultado !== "PARCIALMENTE_CONFORME" && resultado !== "NAO_CONFORME") return;
        setObservacoes(atual => ({ ...atual, [itemId]: observacao }));
        setErroResposta(atual => ({ ...atual, [itemId]: "" }));
        marcarRascunho({ auditoriaSetorId, itemId, resultado, observacao: observacao.trim(), descartesConfirmados: new Set() });
        if (timersObservacao.current[itemId]) clearTimeout(timersObservacao.current[itemId]);
        // Mantém autosave de cinco segundos. Inclusive apagar a observação
        // precisa ficar registrado localmente e impedir o envio incompleto.
        timersObservacao.current[itemId] = setTimeout(() => {
            delete timersObservacao.current[itemId];
            void salvarRascunho(itemId);
        }, 5000);
    }

    async function salvarObservacaoAoSair(_auditoriaSetorId: string, itemId: string) {
        if (!podeEditarAuditoria(itemId) || !rascunhosLocais.current.has(itemId)) return;
        if (timersObservacao.current[itemId]) clearTimeout(timersObservacao.current[itemId]);
        delete timersObservacao.current[itemId];
        await salvarRascunho(itemId);
    }

    useEffect(() => {
        if (!permiteOffline) return;
        const aoOcultar = () => {
            if (!document.hidden) return;
            for (const itemId of Object.keys(timersObservacao.current)) {
                clearTimeout(timersObservacao.current[itemId]);
                delete timersObservacao.current[itemId];
                void salvarRascunho(itemId);
            }
        };
        document.addEventListener("visibilitychange", aoOcultar);
        return () => document.removeEventListener("visibilitychange", aoOcultar);
    }, [id, usuarioOffline, versaoOffline, permiteOffline]);

    useEffect(() => {
        if (!usuarioOffline) return;
        const verificar = (evento: Event) => {
            if ((evento as CustomEvent<string>).detail === usuarioOffline && haTrabalhoNaoGravado()) evento.preventDefault();
        };
        window.addEventListener("quality:offline:v2:verificar-rascunhos", verificar);
        return () => window.removeEventListener("quality:offline:v2:verificar-rascunhos", verificar);
    }, [id, usuarioOffline]);

    useEffect(() => {
        if (!naoGravadas.size) return;
        const aviso = (e: BeforeUnloadEvent) => { if (rascunhosLocais.current.size) { e.preventDefault(); e.returnValue = ""; } };
        window.addEventListener("beforeunload", aviso);
        return () => window.removeEventListener("beforeunload", aviso);
    }, [naoGravadas.size]);

    useEffect(() => () => {
        Object.values(timersObservacao.current).forEach(clearTimeout);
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
                        href="/auditorias-alternativo"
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
        <main className={`min-h-screen bg-muted-surface p-6 ${permiteOffline ? "pb-24" : ""}`}>
            <div className="mx-auto max-w-7xl">
                <div className="mb-6">
                    <Link
                        href="/auditorias-alternativo"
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

                {(capturasOutrasAuditorias.length > 0 || capturasDaAuditoria.some(c => !permiteOffline ||
                    !auditoria.setores.some(s => s.secoes.some(secao => secao.itens.some(item => item.id === c.itemId))))) && (
                    <section className="mb-4 rounded-xl border border-red-400 bg-surface p-4 text-sm text-red-700 dark:text-red-300">
                        <p role="alert" className="font-semibold">Há capturas não gravadas fora dos itens editáveis desta auditoria. Não feche a página.</p>
                        <div className="mt-2 flex flex-wrap gap-2">
                            {[...capturasOutrasAuditorias, ...capturasDaAuditoria.filter(c => !permiteOffline ||
                                !auditoria.setores.some(s => s.secoes.some(secao => secao.itens.some(item => item.id === c.itemId))))].map(c => (
                                <div key={c.operacaoId}>
                                    {c.escopo.auditoriaId !== id && <Link className="block max-w-32 underline" href={`/auditorias-alternativo/${c.escopo.auditoriaId}`}>Abrir auditoria da captura</Link>}
                                    <CartaoCapturaTemporaria captura={c} podeGravar={false} />
                                </div>
                            ))}
                        </div>
                    </section>
                )}
                {permiteOffline && (
                    <PainelSincronizacaoFlutuanteV2
                        key={auditoria.versao.id}
                        resumo={resumirSincronizacaoV2({
                            idsConfirmados: auditoria.setores.flatMap(setor => setor.secoes.flatMap(secao =>
                                secao.itens.flatMap(item => (item.resposta?.evidencias ?? []).map(e => e.id)))),
                            fotosLocais,
                            capturas: capturasDaAuditoria,
                            disponivel: estadoOffline.disponivel,
                            verificando: verificandoPendencias,
                            online: estadoOffline.online,
                            respostasPendentes: estadoOffline.respostas,
                            operacoesFotoPendentes: estadoOffline.fotos,
                            respostasNaoGravadasAdicionais: [...naoGravadas].filter(itemId => !respostasLocais.has(itemId)).length,
                            atencao: !!erroSincronizacao || naoGravadas.size > 0 ||
                                Object.keys(respostasBloqueadas).length > 0 || incompletasLocais.size > 0 ||
                                capturasDaAuditoria.some(c => c.estado === "falha") || fotosLocais.some(f => !!f.bloqueioEnvio),
                            enviando: fotosLocais.some(f => !!f.tentativaEmCurso),
                        })}
                    >
                        <p className="text-sm">{estadoOffline.online ? "Rede conectada" : "Sem conexão"}</p>
                        {erroSincronizacao && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{erroSincronizacao}</p>}
                        {!estadoOffline.online && (
                            <p className="mt-2 text-sm font-medium text-foreground">
                                Proteção de navegação offline ativa. Restabeleça a conexão antes de sair ou atualizar esta página.
                            </p>
                        )}
                        <p className="text-sm">{cacheOffline === "confirmado" ? "Página armazenada no cache." : cacheOffline === "indisponivel" ? "Mantenha esta página aberta durante a execução offline. Não recarregue sem conexão." : "Cache ainda não confirmado. Evite recarregar sem conexão."}</p>
                        {persistencia === "persistente" && <p className="text-xs text-muted-text">Armazenamento persistente concedido.</p>}
                        {(persistencia === "nao-concedida" || persistencia === "indisponivel") && <p className="text-xs text-amber-700 dark:text-amber-300">O navegador não garantiu armazenamento persistente. Não limpe os dados do site antes de sincronizar.</p>}
                        <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
                            <p>Respostas pendentes: <strong>{estadoOffline.disponivel ? estadoOffline.respostas : "—"}</strong></p>
                            <p>Fotos pendentes: <strong>{estadoOffline.disponivel ? estadoOffline.fotos : "—"}</strong></p>
                        </div>
                        {naoGravadas.size > 0 && <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">{naoGravadas.size} resposta(s) com alteração ainda não gravada. Não feche a página.</p>}
                        {Object.keys(respostasBloqueadas).length > 0 && <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">{Object.keys(respostasBloqueadas).length} resposta(s) aguardam nova confirmação.</p>}
                        {incompletasLocais.size > 0 && <p className="mt-2 text-sm font-semibold text-amber-700 dark:text-amber-300">{incompletasLocais.size} resposta(s) aguardam observação obrigatória.</p>}
                        {capturasDaAuditoria.length > 0 && <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">{capturasDaAuditoria.length} captura(s) ainda não gravada(s). Não feche a página. Se a gravação falhar, abra o aviso do setor para gravar novamente ou baixar a cópia.</p>}
                        {fotosLocais.some(f => f.bloqueioEnvio) && <p role="alert" className="mt-2 text-sm font-medium text-red-700 dark:text-red-300">{fotosLocais.filter(f => f.bloqueioEnvio).length} foto(s) requerem atenção. Abra os avisos dos setores; as demais fotos continuam na fila.</p>}
                        <p className="mt-2 text-sm text-muted-text">
                            {!estadoOffline.disponivel ? (verificandoPendencias ? "Conferindo pendências no dispositivo…" : "Não foi possível confirmar as pendências locais. As cópias conhecidas continuam visíveis.") :
                                capturasDaAuditoria.length > 0 ? "Capturas ainda não gravadas não estão incluídas nos contadores de sincronização." :
                                estadoOffline.respostas + estadoOffline.fotos > 0 ? "Pendências locais aguardando sincronização." :
                                "Nenhuma pendência registrada."}
                        </p>
                        {(!estadoOffline.disponivel || estadoOffline.respostas + estadoOffline.fotos > 0 || erroSincronizacao) && (
                            <button type="button" onClick={() => window.dispatchEvent(new CustomEvent("quality:offline:v2:tentar-novamente"))}
                                className="mt-2 min-h-10 rounded-md border border-ui-border px-3 text-sm font-semibold touch-manipulation transition active:scale-95">
                                Atualizar pendências
                            </button>
                        )}
                    </PainelSincronizacaoFlutuanteV2>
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
                                            const capturasTemporarias = capturasDaAuditoria.filter(c => c.itemId === item.id).length;
                                            return semFoto || fotosPendentes > 0 || capturasTemporarias > 0
                                                ? [{ id: item.id, ordem: item.ordem, texto: item.texto, secao: secao.nome, semFoto, fotosPendentes, capturasTemporarias }]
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
                                                                                                    disabled={!podeEditarAuditoria(item.id)}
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

                                                                                        {(
                                                                                            respostas[item.id] === "NAO_CONFORME" ||
                                                                                            respostas[item.id] === "PARCIALMENTE_CONFORME"
                                                                                        ) && (
                                                                                                <div className="mt-3">
                                                                                                    <button
                                                                                                        type="button"
                                                                                                        disabled={!podeEditarAuditoria()}
                                                                                                        onClick={() =>
                                                                                                            adicionarEvidencia(item.id)
                                                                                                        }
                                                                                                        className="w-full sm:w-auto touch-manipulation rounded-lg border border-ui-border px-3 py-2 text-base sm:text-sm font-medium text-heading hover:bg-[#22365b] hover:text-white"
                                                                                                    >
                                                                                                        {item.resposta?.evidencias.length
                                                                                                            ? "Adicionar outra foto"
                                                                                                            : "Adicionar foto"}
                                                                                                    </button>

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
                                                                                                                            <MiniaturaConfirmadaV2 auditoriaId={id} evidencia={evidencia} abrir={() => setEvidenciaAberta(evidencia)} />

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
                                                                                                </div>
                                                                                            )}

                                                                                        {respostasBloqueadas[item.id] && !exigeObservacao && !!item.resposta?.evidencias.length && (
                                                                                            <div className="mt-3">
                                                                                                <p className="mb-2 text-sm font-semibold text-red-700 dark:text-red-300">Fotografias preservadas no servidor</p>
                                                                                                <div className="flex flex-wrap gap-2">
                                                                                                    {item.resposta.evidencias.map(evidencia => (
                                                                                                        <MiniaturaConfirmadaV2 key={evidencia.id} auditoriaId={id} evidencia={evidencia} abrir={() => setEvidenciaAberta(evidencia)} />
                                                                                                    ))}
                                                                                                </div>
                                                                                            </div>
                                                                                        )}
                                                                                        {fotosLocais.some(f => f.itemId === item.id) && (
                                                                                            <div className="mt-3 w-full">
                                                                                                <p className="mb-2 text-sm font-semibold text-amber-700 dark:text-amber-300">Fotos aguardando sincronização</p>
                                                                                                <div className="flex flex-wrap gap-3">
                                                                                                    {fotosLocais.filter(f => f.itemId === item.id).map(f => (
                                                                                                        <CartaoFotoPendente key={f.operacaoId} foto={f} web={web} escopo={{ usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id }} podeEditar={podeEditarAuditoria()} cancelando={!!acoesFotoPendente[f.operacaoId]} compactando={!!compactacoes[f.operacaoId]} compactar={() => void compactarFotoPendente(f.operacaoId)} erroCompactacao={errosCompactacao[f.operacaoId]} motivoEspera={respostasBloqueadas[item.id] ? "Conf. pendente" : incompletasLocais.has(item.id) ? "Obs. pendente" : undefined} abrir={() => setFotoLocalAberta(f.operacaoId)} cancelar={() => void cancelarFotoPendente(f.operacaoId, f.itemId)} reenfileirar={() => reenviarFotoPendente(f.operacaoId, f.itemId)} />
                                                                                                    ))}
                                                                                                </div>
                                                                                            </div>
                                                                                        )}

                                                                                        {capturasDaAuditoria.some(c => c.itemId === item.id) && (
                                                                                            <div className="mt-3">
                                                                                                <p className="mb-2 text-sm font-semibold text-red-700 dark:text-red-300">Capturas ainda não gravadas</p>
                                                                                                <div className="flex flex-wrap gap-3">{capturasDaAuditoria.filter(c => c.itemId === item.id).map(c =>
                                                                                                    <CartaoCapturaTemporaria key={c.operacaoId} captura={c} podeGravar={podeEditarAuditoria()} />
                                                                                                )}</div>
                                                                                            </div>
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
                                                                                        {naoGravadas.has(item.id) ? (
                                                                                            <div className="mt-2 text-sm text-red-700 dark:text-red-300">
                                                                                                <p role="status">Alteração ainda não gravada no dispositivo.</p>
                                                                                                <button type="button" disabled={salvando[item.id] || !podeEditarAuditoria()} className="mt-1 min-h-10 rounded border border-ui-border px-3 font-semibold touch-manipulation transition active:scale-95 disabled:opacity-50" onClick={() => void salvarObservacaoAoSair(setor.auditoria_setor_id, item.id)}>Salvar agora</button>
                                                                                            </div>
                                                                                        ) : respostasBloqueadas[item.id] ? (
                                                                                            <p role="alert" className="mt-2 text-sm font-semibold text-red-700 dark:text-red-300">{respostasBloqueadas[item.id]} Selecione o resultado novamente para confirmar.</p>
                                                                                        ) : respostasLocais.has(item.id) && (
                                                                                            <p role="status" className="mt-2 text-sm text-amber-700 dark:text-amber-300">{incompletasLocais.has(item.id) ? "Resultado salvo no celular. Complete a observação para enviar." : "Resposta salva no dispositivo. Aguardando envio."}</p>
                                                                                        )}
                                                                                    {ocultarNaoMarcados && itemSolicitado(setor.auditoria_setor_id, item.id) && (
                                                                                        <label className="mt-3 flex min-h-11 cursor-pointer items-center gap-2 rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm font-semibold text-foreground">
                                                                                            <input type="checkbox" className="h-5 w-5 accent-green-600"
                                                                                                checked={chavesRevisadas.has(chaveItemRevisao({ auditoriaSetorId: setor.auditoria_setor_id, checklistItemId: item.id }))}
                                                                                                disabled={gravandoRevisao || !podeEditarAuditoria(item.id) || !!salvando[item.id] || respostaNaoGravada(item.id) || existemCapturasNaoGravadas(item.id)}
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
                (podeEditarAuditoria() || enviandoValidacao)
            ) && (
                    <div className="mt-6 flex justify-end">
                        <button
                            type="button"
                            onClick={enviarParaValidacao}
                            disabled={enviandoValidacao || gravandoRevisao || !todosRevisados}
                            className="min-h-[44px] rounded-lg bg-[#22365b] px-6 py-3 text-sm font-semibold text-white transition hover:bg-[#1a2a47]"
                        >
                            {enviandoValidacao ? "Enviando…" : auditoria.versao.status === "EM_CORRECAO"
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
                    <div className="max-h-[90dvh] max-w-5xl overflow-y-auto overscroll-contain rounded-xl bg-surface p-4" onClick={e => e.stopPropagation()}>
                        <div className="mb-3 flex items-center justify-between gap-4">
                            <p className="font-semibold text-foreground">Foto aguardando sincronização</p>
                            <button type="button" className="min-h-[44px] min-w-[44px] rounded border text-foreground" onClick={() => setFotoLocalAberta(null)} aria-label="Fechar fotografia">×</button>
                        </div>
                        <FotoLocalV2 key={fotoLocalAberta} foto={fotosLocais.find(f => f.operacaoId === fotoLocalAberta)!} web={web} escopo={{ usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id }} ampliada compactar={podeEditarAuditoria() && !acoesFotoPendente[fotoLocalAberta] ? () => void compactarFotoPendente(fotoLocalAberta) : undefined} compactando={!!compactacoes[fotoLocalAberta]} erroCompactacao={errosCompactacao[fotoLocalAberta]} />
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

                        <MiniaturaConfirmadaV2 auditoriaId={id} evidencia={evidenciaAberta} ampliada />
                    </div>
                </div>
            )}

        </main>
    );
}
