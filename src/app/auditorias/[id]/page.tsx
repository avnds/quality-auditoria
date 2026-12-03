
"use client";

import Link from "next/link";
import { sincronizarRespostas, comFilaDeEnvio, fetchOffline, diagnosticoFoto } from "@/lib/offline/sincronizar-respostas";
import { listarRespostasPendentes } from "@/lib/offline/respostas-pendentes";
import { registrarRespostaPendente, confirmarRespostaSincronizada } from "@/lib/offline/respostas-pendentes";
import { registrarEvidenciaPendente, confirmarEvidenciaSincronizada } from "@/lib/offline/evidencias-pendentes";
import { guardarSnapshotOffline, lerRegistroOffline, type RespostaOffline } from "@/lib/offline/registro-auditoria";
import { useParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import {
    calcularResultados,
    type RespostaParaCalculo,
    type ResultadoPontuacao,
} from "@/lib/auditorias/calcular-resultados";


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

    function dispositivoMovel() {
        return window.matchMedia("(max-width: 767px) and (pointer: coarse)").matches;
    }

    function escolherOrigemEvidencia(origem: "camera" | "arquivo") {
        if (!escolhaEvidencia) return;
        const escolha = escolhaEvidencia;
        setEscolhaEvidencia(null);
        if (escolha.tipo === "adicionar") {
            void adicionarEvidencia(escolha.itemId, origem);
        } else {
            void substituirEvidencia(escolha.evidencia, escolha.itemId, origem);
        }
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
                        if (!recuperadaLocalmente) await guardarSnapshotOffline({
                            usuarioId: auditoriaCarregada.usuario_id, auditoriaId: id, versaoId: auditoriaCarregada.versao.id,
                        }, auditoriaCarregada);
                        if (!recuperadaLocalmente) localStorage.setItem("quality:offline:usuario", auditoriaCarregada.usuario_id);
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
    const [fotosLocais, setFotosLocais] = useState<{ operacaoId: string; itemId: string; tipo: string; url: string }[]>([]);
    const urlsLocais = useRef(new Map<string, string>());
    useEffect(() => () => {
        for (const url of urlsLocais.current.values()) URL.revokeObjectURL(url);
        urlsLocais.current.clear();
    }, []);
    const [diagnosticosFoto, setDiagnosticosFoto] = useState<string[]>([]);
    useEffect(() => {
        const receber = (evento: Event) => {
            const etapa = (evento as CustomEvent<string>).detail;
            setDiagnosticosFoto(atual => [...atual.slice(-79), new Date().toLocaleTimeString() + " — " + etapa]);
        };
        window.addEventListener("quality:diagnostico-foto", receber);
        return () => window.removeEventListener("quality:diagnostico-foto", receber);
    }, []);
    const [cacheOffline, setCacheOffline] = useState<"preparando" | "confirmado" | "indisponivel">("preparando");
    const [estadoOffline, setEstadoOffline] = useState({ online: true, respostas: 0, fotos: 0, disponivel: false });
    const usuarioOffline = auditoria?.usuario_id;
    const versaoOffline = auditoria?.versao.id;
    const permiteOffline = auditoria?.pode_responder === true &&
        ["ABERTA", "EM_CORRECAO"].includes(auditoria.versao.status);
    useEffect(() => {
        if (!usuarioOffline || !versaoOffline || !permiteOffline || carregando) return;
        let ativo = true;
        const escopo = { usuarioId: usuarioOffline, auditoriaId: id, versaoId: versaoOffline };
        let sincronizando = false;
        let precisaAtualizar = false;
        let falhasConsecutivas = 0;
        let proximaTentativa = 0;
        const sincronizar = async () => {
            if (!ativo || sincronizando || !navigator.onLine || document.visibilityState === "hidden") return;
            sincronizando = true;
            try {
                const antes = await lerRegistroOffline(escopo);
                if (!ativo) return;
                const temPendencias = !!(Object.keys(antes?.respostas ?? {}).length || antes?.evidencias.length);
                if (!temPendencias && !precisaAtualizar) return;
                if (Date.now() < proximaTentativa && !Object.keys(antes?.respostas ?? {}).length) return;
                precisaAtualizar = true;
                let falhou = false;
            await sincronizarRespostas(escopo, (itemId, respostaId) => {
                if (!ativo) return;
                setRespostaIds(atual => ({ ...atual, [itemId]: respostaId }));
            }).catch(erro => {
                diagnosticoFoto("Falha na sincronização: " + (erro instanceof Error ? erro.name : "erro desconhecido"));
                console.warn("Sincronização parcial:", erro);
                falhou = true;
                falhasConsecutivas++;
                proximaTentativa = Date.now() + Math.min(300000, 15000 * 2 ** Math.min(falhasConsecutivas, 5));
            }).then(async () => {
                if (!ativo) return;
                if (falhou) {
                    const depois = await lerRegistroOffline(escopo);
                    // Atualize a interface somente se houve progresso parcial.
                    if (Object.keys(antes?.respostas ?? {}).length === Object.keys(depois?.respostas ?? {}).length &&
                        (antes?.evidencias.length ?? 0) === (depois?.evidencias.length ?? 0)) return;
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
            });
            } catch (erro) {
                console.warn("Sincronização pendente:", erro);
            } finally {
                sincronizando = false;
            }
        };
        window.addEventListener("online", sincronizar);
        document.addEventListener("visibilitychange", sincronizar);
        const intervalo = window.setInterval(sincronizar, 15000);
        sincronizar();
        return () => {
            ativo = false;
            window.removeEventListener("online", sincronizar);
            document.removeEventListener("visibilitychange", sincronizar);
            window.clearInterval(intervalo);
        };
    }, [id, usuarioOffline, versaoOffline, permiteOffline, carregando]);

    useEffect(() => {
        if (!usuarioOffline || !versaoOffline || !permiteOffline) return;
        let ativo = true;
        const atualizar = async () => {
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
            }
        };
        const intervalo = window.setInterval(atualizar, 2000);
        window.addEventListener("online", atualizar);
        window.addEventListener("offline", atualizar);
        void atualizar();
        return () => {
            ativo = false;
            window.clearInterval(intervalo);
            window.removeEventListener("online", atualizar);
            window.removeEventListener("offline", atualizar);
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
        if (!podeEditarAuditoria() || !auditoria) return;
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


    const fotosEmGravacao = useRef(0);

    async function adicionarEvidencia(
        itemId: string,
        origem?: "camera" | "arquivo"
    ) {
        if (!podeEditarAuditoria() || !auditoria) return;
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
            setEscolhaEvidencia({ tipo: "adicionar", itemId });
            return;
        }
        const input = document.createElement("input");

        input.type = "file";
        input.accept =
            "image/jpeg,image/png,image/webp";
        if (origem === "camera") {
            input.setAttribute("capture", "environment");
        }
        input.onchange = async () => {
            const arquivo = input.files?.[0];

            if (!arquivo) {
                return;
            }

            if (arquivo.size > 10 * 1024 * 1024) {
                setErroResposta((estadoAtual) => ({
                    ...estadoAtual,
                    [itemId]:
                        "A imagem deve ter no máximo 10 MB.",
                }));
                return;
            }

            fotosEmGravacao.current++;
            try {
                setErroResposta((estadoAtual) => ({
                    ...estadoAtual,
                    [itemId]: "",
                }));

                diagnosticoFoto("Selecionada: " + arquivo.type + " / " + arquivo.size + " bytes");
                const pendente = await registrarEvidenciaPendente(escopo, {
                    itemId, tipo: "adicionar", arquivo, nomeArquivo: arquivo.name,
                }, auditoria.setores.flatMap(s => s.secoes.flatMap(secao => secao.itens)).find(i => i.id === itemId)?.resposta?.evidencias.map(e => e.id) ?? []);
                diagnosticoFoto("Inclusão armazenada localmente");
                if (!navigator.onLine || !respostaId) {
                    setErroResposta((atual) => ({ ...atual, [itemId]: "Foto salva no dispositivo. Aguardando sincronização." }));
                    return;
                }
                const formData = new FormData();

                formData.append(
                    "respostaId",
                    respostaId
                );

                formData.append(
                    "arquivo",
                    arquivo
                );

                await comFilaDeEnvio(escopo, async () => {
                const atual = await lerRegistroOffline(escopo);
                if (!atual?.evidencias.some(e => e.operacaoId === pendente.operacaoId)) return;
                // Respostas pendentes têm prioridade sobre qualquer envio de foto.
                if (Object.keys(atual.respostas).length) {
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

                const data = await response.json();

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
            }
        };

        input.click();
    }

    const substituirEvidencia = async (
        evidencia: Evidencia,
        itemId: string,
        origem?: "camera" | "arquivo"
    ) => {
        if (!podeEditarAuditoria() || !auditoria) return;
        const escopo = { usuarioId: auditoria.usuario_id, auditoriaId: id, versaoId: auditoria.versao.id };
        if (!origem && dispositivoMovel()) {
            setEscolhaEvidencia({ tipo: "substituir", itemId, evidencia });
            return;
        }
        const input =
            document.createElement("input");

        input.type = "file";
        input.accept =
            "image/jpeg,image/png,image/webp";
        if (origem === "camera") {
            input.setAttribute("capture", "environment");
        }

        input.onchange = async () => {
            const arquivo = input.files?.[0];

            if (!arquivo) {
                return;
            }

            if (arquivo.size > 10 * 1024 * 1024) {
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

            formData.append(
                "arquivo",
                arquivo
            );

            fotosEmGravacao.current++;
            let gravadaLocalmente = false;
            try {
                diagnosticoFoto("Selecionada: " + arquivo.type + " / " + arquivo.size + " bytes");
                const pendente = await registrarEvidenciaPendente(escopo, {
                    itemId, tipo: "substituir", evidenciaId: evidencia.id, arquivo, nomeArquivo: arquivo.name,
                });
                gravadaLocalmente = true;
                if (!navigator.onLine) {
                    setErroResposta((atual) => ({ ...atual, [itemId]: "Foto salva no dispositivo. Aguardando sincronização." }));
                    return;
                }
                await comFilaDeEnvio(escopo, async () => {
                const atual = await lerRegistroOffline(escopo);
                if (!atual?.evidencias.some(e => e.operacaoId === pendente.operacaoId)) return;
                // Respostas pendentes têm prioridade sobre qualquer envio de foto.
                if (Object.keys(atual.respostas).length) {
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

                const data = await response.json();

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
            }
        };

        input.click();
    };
    async function enviarParaValidacao() {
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
                return fetchOffline(`/api/auditorias/${id}/enviar-validacao`, { method: "POST" });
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
    function podeEditarAuditoria() {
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
        if (!podeEditarAuditoria()) return;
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
        if (!podeEditarAuditoria()) {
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
        if (!podeEditarAuditoria()) {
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
            <main className="min-h-screen bg-gray-50 p-6">
                <div className="mx-auto max-w-7xl">
                    <div className="rounded-xl border border-gray-200 bg-white p-8 text-center shadow-sm">
                        <p className="text-gray-600">
                            Carregando auditoria...
                        </p>
                    </div>
                </div>
            </main>
        );
    }

    if (erro || !auditoria) {
        return (
            <main className="min-h-screen bg-gray-50 p-6">
                <div className="mx-auto max-w-7xl">
                    <Link
                        href="/auditorias"
                        className="mb-6 inline-flex min-h-[44px] items-center rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium text-gray-700 transition hover:bg-gray-50"
                    >
                        ← Voltar para auditorias
                    </Link>

                    <div className="rounded-xl border border-red-200 bg-white p-8 text-center shadow-sm">
                        <h1 className="text-lg font-semibold text-red-700">
                            Não foi possível carregar a auditoria
                        </h1>

                        <p className="mt-2 text-sm text-gray-600">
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
        <main className="min-h-screen bg-gray-50 p-6">
            <div className="mx-auto max-w-7xl">
                <div className="mb-6">
                    <Link
                        href="/auditorias"
                        className="inline-flex min-h-[44px] items-center rounded-lg border border-gray-300 bg-white px-4 py-2 font-medium text-gray-700 transition hover:bg-gray-50"
                    >
                        ← Voltar para auditorias
                    </Link>
                </div>

                <div className="mb-8">
                    <h1
                        className="text-3xl font-bold"
                        style={{ color: "#12223f" }}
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

                    <p className="mt-3 text-gray-600">
                        Avalie cada item do checklist
                        durante a execução da auditoria.
                    </p>
                </div>

                {permiteOffline && (
                    <section className="mb-4 rounded-xl border border-gray-300 bg-white p-4 text-gray-800 shadow-sm" aria-live="polite">
                        <h2 className="font-semibold text-[#22365b]">Sincronização da auditoria</h2>
                        <p className="text-sm">{estadoOffline.online ? "Rede conectada" : "Sem conexão"}</p>
                        <p className="text-sm">{cacheOffline === "confirmado" ? "Página armazenada no cache." : cacheOffline === "indisponivel" ? "Mantenha esta página aberta durante a execução offline. Não recarregue sem conexão." : "Cache ainda não confirmado. Evite recarregar sem conexão."}</p>
                        <div className="mt-2 grid grid-cols-2 gap-3 text-sm">
                            <p>Respostas pendentes: <strong>{estadoOffline.respostas}</strong></p>
                            <p>Fotos pendentes: <strong>{estadoOffline.fotos}</strong></p>
                        </div>
                        <p className="mt-2 text-sm text-gray-600">
                            {!estadoOffline.disponivel ? "Armazenamento local ainda não disponível." :
                                estadoOffline.respostas + estadoOffline.fotos > 0 ? "Pendências locais aguardando sincronização." :
                                "Nenhuma pendência registrada."}
                        </p>
                        <details className="mt-3 border-t pt-2 text-xs">
                            <summary className="cursor-pointer font-semibold">Diagnóstico temporário de fotografias</summary>
                            <button type="button" className="my-2 underline" onClick={() => setDiagnosticosFoto([])}>Limpar diagnóstico</button>
                            <pre className="max-h-80 overflow-auto whitespace-pre-wrap break-all">{diagnosticosFoto.join("\n") || "Nenhum evento registrado."}</pre>
                        </details>
                    </section>
                )}
                {/* DADOS DA AUDITORIA */}
                <section className="mb-8 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
                    <div className="mb-5">
                        <h2 className="text-xl font-bold text-gray-800">
                            Dados da Auditoria
                        </h2>
                    </div>

                    <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Cliente
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {
                                    auditoria.cliente_nome
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Loja
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {auditoria.loja_nome}
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Auditor
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {
                                    auditoria.auditor_nome
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Gerente da Loja
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {
                                    auditoria.gerente_loja_nome ||
                                    "—"
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Encarregado do Setor
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {
                                    auditoria.encarregado_nome ||
                                    "—"
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Gerente do Setor
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {
                                    auditoria.gerente_setor_nome ||
                                    "—"
                                }
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Versão da Auditoria
                            </p>

                            <p className="mt-1 font-semibold text-gray-800">
                                {auditoria.versao.numero}
                            </p>
                        </div>

                        <div>
                            <p className="text-sm font-medium text-gray-500">
                                Status
                            </p>

                            <span className="mt-1 inline-flex rounded-full bg-blue-100 px-3 py-1 text-sm font-semibold text-blue-700">
                                {
                                    auditoria.versao.status
                                }
                            </span>
                        </div>
                    </div>
                </section>

                {/* RESULTADO GERAL DA AUDITORIA */}
                <section className="mb-8 rounded-xl border border-gray-200 bg-white p-6 shadow-sm">
                    <h2 className="text-xl font-bold text-[#12223f]">
                        Resultado Geral da Auditoria
                    </h2>

                    <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                        <div className="rounded-lg bg-gray-50 p-4">
                            <p className="text-sm text-gray-500">
                                Percentual obtido
                            </p>
                            <p className="mt-1 text-2xl font-bold text-[#22365b]">
                                {resultadosGerais.percentual === null
                                    ? "—"
                                    : `${resultadosGerais.percentual.toFixed(2).replace(".", ",")}%`}
                            </p>
                        </div>

                        <div className="rounded-lg bg-gray-50 p-4">
                            <p className="text-sm text-gray-500">
                                Pontos obtidos
                            </p>
                            <p className="mt-1 text-2xl font-bold text-[#22365b]">
                                {resultadosGerais.pontosObtidos} /{" "}
                                {resultadosGerais.maximoAplicavel}
                            </p>
                        </div>

                        <div className="rounded-lg bg-gray-50 p-4">
                            <p className="text-sm text-gray-500">
                                Itens respondidos
                            </p>
                            <p className="mt-1 text-2xl font-bold text-[#22365b]">
                                {resultadosGerais.totalRespondidos} /{" "}
                                {resultadosGerais.totalItens}
                            </p>
                        </div>

                        <div className="rounded-lg bg-gray-50 p-4">
                            <p className="text-sm text-gray-500">
                                Itens pendentes
                            </p>
                            <p className="mt-1 text-2xl font-bold text-[#22365b]">
                                {resultadosGerais.totalPendentes}
                            </p>
                        </div>
                    </div>

                    <div className="mt-4 flex flex-wrap gap-3 text-sm">
                        <span className="rounded-full bg-green-100 px-3 py-1 font-medium text-green-800">
                            Conformes: {resultadosGerais.totalConformes}
                        </span>

                        <span className="rounded-full bg-yellow-100 px-3 py-1 font-medium text-yellow-800">
                            Parciais: {resultadosGerais.totalParcialmenteConformes}
                        </span>

                        <span className="rounded-full bg-red-100 px-3 py-1 font-medium text-red-800">
                            Não conformes: {resultadosGerais.totalNaoConformes}
                        </span>

                        <span className="rounded-full bg-gray-100 px-3 py-1 font-medium text-gray-700">
                            Não aplicáveis: {resultadosGerais.totalNaoAplicaveis}
                        </span>
                    </div>

                    {resultadosGerais.alertaAbaixoDe60 && (
                        <div className="mt-4 rounded-lg border border-red-200 bg-red-50 p-4">
                            <p className="font-semibold text-red-800">
                                Atenção: resultado abaixo de 60%
                            </p>
                            <p className="mt-1 text-sm text-red-700">
                                O percentual atual está abaixo do limite de referência.
                            </p>
                        </div>
                    )}

                    {resultadosGerais.percentual === null && (
                        <p className="mt-4 text-sm text-gray-500">
                            O percentual será calculado quando houver itens aplicáveis respondidos.
                        </p>
                    )}
                </section>

                {auditoria.versao.status === "EM_CORRECAO" && (
                    <section className="mb-8 rounded-xl border border-amber-300 bg-amber-50 p-5">
                        <h2 className="text-lg font-bold text-amber-900">
                            Auditoria devolvida para correção
                        </h2>

                        <p className="mt-2 text-sm text-amber-800">
                            A supervisora solicitou correções nesta mesma versão.
                            Revise o motivo abaixo, ajuste as respostas necessárias
                            e reenvie a auditoria para validação.
                        </p>

                        <div className="mt-4 rounded-lg border border-amber-200 bg-white p-4">
                            <p className="text-sm font-semibold text-gray-700">
                                Motivo da devolução
                            </p>

                            <p className="mt-2 whitespace-pre-wrap text-sm text-gray-800">
                                {auditoria.versao.motivo_devolucao ||
                                    "O motivo não foi informado."}
                            </p>
                        </div>
                    </section>
                )}

                {/* SETORES */}
                <div className="space-y-8">
                    {auditoria.setores.length ===
                        0 ? (
                        <section className="rounded-xl border border-gray-200 bg-white p-8 text-center shadow-sm">
                            <p className="text-gray-600">
                                Nenhum setor foi associado
                                a esta auditoria.
                            </p>
                        </section>
                    ) : (
                        auditoria.setores.map(
                            (setor) => (
                                <section
                                    key={
                                        setor.auditoria_setor_id
                                    }
                                    className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm"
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
                                            <div className="border-b border-gray-200 px-6 py-3">
                                                <div className="flex flex-wrap items-center justify-between gap-3">
                                                    <div>
                                                        <p className="text-sm text-gray-500">
                                                            Resultado do setor
                                                        </p>

                                                        <p className="text-lg font-bold text-[#22365b]">
                                                            {resultadoSetor.percentual === null
                                                                ? "Sem pontuação"
                                                                : `${resultadoSetor.percentual.toFixed(2).replace(".", ",")}%`}
                                                        </p>
                                                    </div>

                                                    <div className="text-sm text-gray-600">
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
                                                    <p className="mt-2 text-sm font-semibold text-red-700">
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
                                        className="w-full border-b border-gray-200 px-6 py-5 text-left transition hover:bg-gray-100"
                                        style={{
                                            backgroundColor:
                                                "#f8fafc",
                                        }}
                                    >
                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                            <div>
                                                <p className="text-sm font-medium text-gray-500">
                                                    Setor{" "}
                                                    {
                                                        setor.ordem
                                                    }
                                                </p>

                                                <div className="flex items-center gap-3">
                                                    <span
                                                        className="text-lg font-bold"
                                                        style={{ color: "#c22a2e" }}
                                                        aria-hidden="true"
                                                    >
                                                        {setoresAbertos[
                                                            setor.auditoria_setor_id
                                                        ]
                                                            ? "▼"
                                                            : "▶"}
                                                    </span>

                                                    <h2 className="text-2xl font-bold text-gray-800">
                                                        {setor.setor_nome}
                                                    </h2>
                                                </div>
                                            </div>

                                            <div className="text-left sm:text-right">
                                                <p className="text-sm text-gray-500">
                                                    Checklist
                                                </p>

                                                <p className="font-semibold text-gray-800">
                                                    {
                                                        setor.checklist_nome
                                                    }
                                                </p>

                                                <p className="text-sm text-gray-500">
                                                    Versão{" "}
                                                    {
                                                        setor.checklist_versao_numero
                                                    }
                                                </p>
                                            </div>
                                        </div>
                                    </button>

                                    {/* SEÇÕES */}
                                    {setoresAbertos[setor.auditoria_setor_id] && (
                                        <div className="divide-y divide-gray-200">
                                            {setor.secoes.length === 0 ? (
                                                <div className="p-6">
                                                    <p className="text-gray-500">
                                                        Este checklist não possui seções.
                                                    </p>
                                                </div>
                                            ) : (
                                                setor.secoes.map((secao) => (
                                                    <div
                                                        key={secao.id}
                                                        className="p-6"
                                                    >
                                                        <div className="mb-5">
                                                            <h3 className="text-lg font-bold text-gray-800">
                                                                {secao.nome}
                                                            </h3>

                                                            {secao.descricao && (
                                                                <p className="mt-1 text-sm text-gray-500">
                                                                    {secao.descricao}
                                                                </p>
                                                            )}
                                                        </div>

                                                        {/* ITENS */}
                                                        <div className="space-y-3">
                                                            {secao.itens.length === 0 ? (
                                                                <p className="text-sm text-gray-500">
                                                                    Nenhum item cadastrado nesta seção.
                                                                </p>
                                                            ) : (
                                                                secao.itens.map((item) => {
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
                                                                            className="rounded-lg border border-gray-200 bg-gray-50 p-4"
                                                                        >
                                                                            <div className="flex gap-3">
                                                                                <div className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-200 text-sm font-bold text-gray-700">
                                                                                    {item.ordem}
                                                                                </div>

                                                                                <div className="min-w-0 flex-1">
                                                                                    <p className="font-medium leading-relaxed text-gray-800">
                                                                                        {item.texto}
                                                                                    </p>

                                                                                    {item.orientacao && (
                                                                                        <div className="mt-2 rounded-md border border-blue-100 bg-blue-50 p-3">
                                                                                            <p className="text-xs font-semibold uppercase tracking-wide text-blue-700">
                                                                                                Orientação
                                                                                            </p>

                                                                                            <p className="mt-1 text-sm text-blue-900">
                                                                                                {item.orientacao}
                                                                                            </p>
                                                                                        </div>
                                                                                    )}

                                                                                    {/* RESULTADO */}
                                                                                    <div className="mt-4">
                                                                                        <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                                                                                            <p className="text-sm font-semibold text-gray-700">
                                                                                                Resultado
                                                                                            </p>

                                                                                            {salvando[item.id] && (
                                                                                                <span className="text-xs font-medium text-gray-500">
                                                                                                    Salvando...
                                                                                                </span>
                                                                                            )}
                                                                                        </div>

                                                                                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2 lg:grid-cols-4">
                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria()}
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
                                                                                                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
                                                                                                    }`}
                                                                                            >
                                                                                                Conforme
                                                                                            </button>

                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria()}
                                                                                                onClick={() =>
                                                                                                    selecionarResultado(
                                                                                                        setor.auditoria_setor_id,
                                                                                                        item.id,
                                                                                                        "PARCIALMENTE_CONFORME"
                                                                                                    )
                                                                                                }
                                                                                                className={`min-h-[44px] rounded-lg border px-3 py-2 text-sm font-semibold transition ${resultadoAtual ===
                                                                                                    "PARCIALMENTE_CONFORME"
                                                                                                    ? "border-yellow-500 bg-yellow-500 text-white"
                                                                                                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
                                                                                                    }`}
                                                                                            >
                                                                                                Parcialmente Conforme
                                                                                            </button>

                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria()}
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
                                                                                                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
                                                                                                    }`}
                                                                                            >
                                                                                                Não Conforme
                                                                                            </button>

                                                                                            <button
                                                                                                type="button"
                                                                                                disabled={salvando[item.id] || !podeEditarAuditoria()}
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
                                                                                                    : "border-gray-300 bg-white text-gray-700 hover:bg-gray-100"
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
                                                                                                            className="rounded-lg border border-[#22365b] px-3 py-2 text-sm font-medium text-[#22365b] hover:bg-[#22365b] hover:text-white"
                                                                                                        >
                                                                                                            {item.resposta?.evidencias.length
                                                                                                                ? "Adicionar outra foto"
                                                                                                                : "Adicionar foto"}
                                                                                                        </button>

                                                                                                        {fotosLocais.some(f => f.itemId === item.id) && (
                                                                                                            <div className="mt-3 w-full">
                                                                                                                <p className="mb-2 text-sm font-semibold text-amber-700">Fotos aguardando sincronização</p>
                                                                                                                <div className="flex flex-wrap gap-3">
                                                                                                                    {fotosLocais.filter(f => f.itemId === item.id).map(f => (
                                                                                                                        <div key={f.operacaoId} className="rounded-lg border p-2">
                                                                                                                            <button type="button" onClick={() => setFotoLocalAberta(f.operacaoId)} aria-label="Ampliar foto pendente"><img src={f.url} alt="Evidência salva no dispositivo" className="h-24 w-24 rounded object-cover" /></button>
                                                                                                                            <p className="text-xs">{f.tipo === "substituir" ? "Substituição pendente" : "Envio pendente"}</p>
                                                                                                                        </div>
                                                                                                                    ))}
                                                                                                                </div>
                                                                                                            </div>
                                                                                                        )}
                                                                                                        {item.resposta?.evidencias.length ? (
                                                                                                            <div className="mt-3 w-full">
                                                                                                                <p className="mb-2 text-sm font-semibold text-gray-700">
                                                                                                                    Evidências
                                                                                                                </p>

                                                                                                                <div className="flex flex-wrap gap-3">
                                                                                                                    {item.resposta.evidencias.map(
                                                                                                                        (evidencia) => (
                                                                                                                            <div
                                                                                                                                key={evidencia.id}
                                                                                                                                className="overflow-hidden rounded-lg border border-gray-200 bg-white shadow-sm"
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

                                                                                                                                <div className="px-2 py-1 text-center text-xs font-medium text-gray-600">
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
                                                                                                                                    className="w-full border-t border-gray-200 px-2 py-2 text-xs font-semibold text-[#c22a2e] hover:bg-gray-50 disabled:opacity-50"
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
                                                                                                    className="block text-sm font-semibold text-gray-700"
                                                                                                >
                                                                                                    Observação /
                                                                                                    Justificativa
                                                                                                    <span className="ml-1 text-red-600">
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
                                                                                                    className="mt-2 w-full rounded-lg border border-gray-300 bg-white px-3 py-3 text-sm text-gray-800 outline-none transition focus:border-blue-500 focus:ring-2 focus:ring-blue-100"
                                                                                                />

                                                                                                <p className="mt-1 text-xs text-gray-500">
                                                                                                    A observação é obrigatória
                                                                                                    para este resultado e é
                                                                                                    salva automaticamente.
                                                                                                </p>
                                                                                            </div>
                                                                                        )}

                                                                                        {erroResposta[item.id] && (
                                                                                            <p className="mt-2 text-sm font-medium text-red-600">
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
                            className="min-h-[44px] rounded-lg border border-[#c22a2e] px-6 py-3 text-sm font-semibold text-[#c22a2e] transition hover:bg-red-50"
                        >
                            Devolver para correção
                        </button>

                        <button
                            type="button"
                            onClick={finalizarAuditoria}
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
                        className="w-full max-w-sm rounded-2xl bg-white p-5 shadow-2xl"
                        onClick={(event) => event.stopPropagation()}
                    >
                        <h2 id="titulo-origem-evidencia" className="text-lg font-bold text-[#22365b]">
                            {escolhaEvidencia.tipo === "adicionar" ? "Adicionar evidência" : "Substituir evidência"}
                        </h2>
                        <p className="mt-1 text-sm text-slate-600">Como deseja selecionar a foto?</p>
                        <div className="mt-5 flex flex-col gap-3">
                            <button type="button" onClick={() => escolherOrigemEvidencia("camera")} className="min-h-[48px] rounded-xl bg-[#22365b] px-4 py-3 text-sm font-semibold text-white hover:bg-[#182947]">
                                Tirar foto com a câmera
                            </button>
                            <button type="button" onClick={() => escolherOrigemEvidencia("arquivo")} className="min-h-[48px] rounded-xl border border-[#22365b] px-4 py-3 text-sm font-semibold text-[#22365b] hover:bg-slate-50">
                                Escolher da galeria ou arquivos
                            </button>
                            <button type="button" onClick={() => setEscolhaEvidencia(null)} className="min-h-[44px] rounded-xl px-4 py-2 text-sm font-medium text-slate-600 hover:bg-slate-100">
                                Cancelar
                            </button>
                        </div>
                    </div>
                </div>
            )}

            {fotoLocalAberta && fotosLocais.some(f => f.operacaoId === fotoLocalAberta) && (
                <div role="dialog" aria-modal="true" aria-label="Fotografia pendente" className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4" onClick={() => setFotoLocalAberta(null)}>
                    <div className="max-h-[95vh] max-w-5xl rounded-xl bg-white p-4" onClick={e => e.stopPropagation()}>
                        <div className="mb-3 flex items-center justify-between gap-4">
                            <p className="font-semibold text-gray-800">Foto aguardando sincronização</p>
                            <button type="button" className="min-h-[44px] min-w-[44px] rounded border text-gray-800" onClick={() => setFotoLocalAberta(null)} aria-label="Fechar fotografia">×</button>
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
                        className="relative flex max-h-[95vh] max-w-5xl flex-col items-center rounded-xl bg-white p-4 shadow-2xl"
                        onClick={(event) =>
                            event.stopPropagation()
                        }
                    >
                        <div className="mb-3 flex w-full items-center justify-between gap-4">
                            <h2 className="text-lg font-bold text-gray-800">
                                Foto {evidenciaAberta.ordem}
                            </h2>

                            <button
                                type="button"
                                onClick={() =>
                                    setEvidenciaAberta(null)
                                }
                                className="inline-flex min-h-[44px] min-w-[44px] items-center justify-center rounded-lg border border-gray-300 bg-white px-3 text-xl font-semibold text-gray-700 hover:bg-gray-100"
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
