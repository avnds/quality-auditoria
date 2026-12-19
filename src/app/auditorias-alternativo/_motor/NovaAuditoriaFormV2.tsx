"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";

type UsuarioAtual = {
    id: string;
    nome: string;
    perfil: string;
};

type NovaAuditoriaFormProps = {
    usuario: UsuarioAtual;
};
type Cliente = {
    id: string;
    razao_social: string;
    nome_fantasia: string | null;
};

type Loja = {
    id: string;
    nome: string;
    cliente_id: string;
    ativo: number;
    gerente_loja_nome: string | null;
};

type Setor = {
    id: string;
    nome: string;
    descricao: string | null;
    ativo: number;
    associado: boolean;
    gerente_setor_nome: string | null;
    encarregado_nome: string | null;
};

type Checklist = {
    id: string;
    nome: string;
    descricao: string | null;
    ativo: number;
    setor_id: string;
};

type VersaoChecklist = {
    id: string;
    numero: number;
    descricao: string | null;
    publicada: boolean;
};

type ChecklistDoSetor = {
    setorId: string;
    checklist: Checklist | null;
    versoes: VersaoChecklist[];
};

type RevisaoAuditoria = {
    payload: {
        lojaId: string;
        auditorId: string;
        gerenteLojaNome: string;
        setores: { setorId: string; checklistVersaoId: string; gerenteSetorNome: string; encarregadoNome: string }[];
    };
    lojaNome: string;
    gerenteLojaNome: string | null;
    auditorNome: string;
    incluidos: { id: string; nome: string; versao?: number; gerenteSetorNome: string | null; encarregadoNome: string | null }[];
    excluidos: { id: string; nome: string }[];
};

export default function NovaAuditoriaFormV2({
    usuario,
}: NovaAuditoriaFormProps) {
    const [clientes, setClientes] = useState<Cliente[]>([]);
    const [lojas, setLojas] = useState<Loja[]>([]);
    const [setores, setSetores] = useState<Setor[]>([]);

    const [clienteId, setClienteId] = useState("");
    const [lojaId, setLojaId] = useState("");
    const [setoresSelecionados, setSetoresSelecionados] = useState<string[]>(
        []
    );

    const [checklistsPorSetor, setChecklistsPorSetor] = useState<
        Record<string, ChecklistDoSetor>
    >({});

    const [versoesSelecionadas, setVersoesSelecionadas] = useState<
        Record<string, string>
    >({});

    const [carregandoChecklists, setCarregandoChecklists] = useState<
        Record<string, boolean>
    >({});

    const [carregandoClientes, setCarregandoClientes] = useState(true);
    const [carregandoLojas, setCarregandoLojas] = useState(false);
    const [carregandoSetores, setCarregandoSetores] = useState(false);
    const [auditores, setAuditores] = useState<
        { id: string; nome: string; perfil: string; ativo: number }[]
    >([]);
    const [auditorId, setAuditorId] = useState("");
    const [carregandoAuditores, setCarregandoAuditores] = useState(false);
    const [gerenteLojaNome, setGerenteLojaNome] = useState("");
    const lojaSelecionadaRef = useRef("");

    const [erro, setErro] = useState("");
    const dialogRevisaoRef = useRef<HTMLDialogElement>(null);
    const enviandoRef = useRef(false);
    const [revisao, setRevisao] = useState<RevisaoAuditoria | null>(null);
    const [etapaConfirmacao, setEtapaConfirmacao] = useState<1 | 2>(1);
    const [criando, setCriando] = useState(false);
    const [confirmacaoFinalLiberada, setConfirmacaoFinalLiberada] = useState(false);

    // Separa as duas confirmações mesmo em caso de toque duplo.
    useEffect(() => {
        if (etapaConfirmacao !== 2) return;
        const timer = window.setTimeout(() => setConfirmacaoFinalLiberada(true), 650);
        return () => window.clearTimeout(timer);
    }, [etapaConfirmacao]);

    useEffect(() => {
        async function carregarClientes() {
            try {
                setErro("");

                const response = await fetch("/api/clientes");
                const data = await response.json();

                if (!response.ok || !data.success) {
                    throw new Error(
                        data.message || "Não foi possível carregar os clientes."
                    );
                }

                setClientes(data.clientes ?? []);
            } catch (error) {
                console.error(error);

                setErro(
                    error instanceof Error
                        ? error.message
                        : "Erro ao carregar clientes."
                );
            } finally {
                setCarregandoClientes(false);
            }
        }

        carregarClientes();
    }, []);
    useEffect(() => {
        async function carregarAuditores() {
            setAuditores([]);
            setAuditorId("");

            if (!lojaId) {
                if (usuario.perfil === "CONSULTOR") {
                    setAuditorId(usuario.id);
                }
                return;
            }

            if (usuario.perfil === "CONSULTOR") {
                setAuditorId(usuario.id);
                return;
            }

            try {
                setCarregandoAuditores(true);
                setErro("");

                const response = await fetch(
                    `/api/auditorias-alternativo/auditores?loja_id=${encodeURIComponent(
                        lojaId
                    )}`
                );

                const data = await response.json();

                if (!response.ok || !data.success) {
                    throw new Error(
                        data.message ||
                        "Não foi possível carregar os auditores."
                    );
                }

                setAuditores(data.auditores ?? []);
            } catch (error) {
                console.error(error);

                setErro(
                    error instanceof Error
                        ? error.message
                        : "Erro ao carregar auditores."
                );
            } finally {
                setCarregandoAuditores(false);
            }
        }

        carregarAuditores();
    }, [lojaId, usuario.id, usuario.perfil]);

    async function handleClienteChange(
        event: React.ChangeEvent<HTMLSelectElement>
    ) {
        const novoClienteId = event.target.value;

        setClienteId(novoClienteId);
        lojaSelecionadaRef.current = "";
        setLojaId("");
        setGerenteLojaNome("");
        setLojas([]);
        setSetores([]);
        setSetoresSelecionados([]);
        setChecklistsPorSetor({});
        setCarregandoChecklists({});
        setCarregandoSetores(false);

        if (!novoClienteId) {
            return;
        }

        try {
            setErro("");
            setCarregandoLojas(true);

            const response = await fetch(
                `/api/lojas?cliente_id=${encodeURIComponent(
                    novoClienteId
                )}`
            );

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message || "Não foi possível carregar as lojas."
                );
            }

            setLojas(data.lojas ?? []);
        } catch (error) {
            console.error(error);

            setErro(
                error instanceof Error
                    ? error.message
                    : "Erro ao carregar lojas."
            );
        } finally {
            setCarregandoLojas(false);
        }
    }

    async function handleLojaChange(
        event: React.ChangeEvent<HTMLSelectElement>
    ) {
        const novaLojaId = event.target.value;

        lojaSelecionadaRef.current = novaLojaId;
        setLojaId(novaLojaId);
        setGerenteLojaNome(lojas.find(loja => loja.id === novaLojaId)?.gerente_loja_nome ?? "");
        setSetores([]);
        setSetoresSelecionados([]);
        setAuditores([]);
        setAuditorId("");

        if (!novaLojaId) {
            setCarregandoSetores(false);
            return;
        }

        try {
            setErro("");
            setCarregandoSetores(true);

            const response = await fetch(
                `/api/lojas/${encodeURIComponent(novaLojaId)}/setores`
            );

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message ||
                    "Não foi possível carregar os setores da loja."
                );
            }

            const setoresDisponiveis = (data.setores ?? []).filter(
                (setor: Setor) =>
                    Number(setor.ativo) === 1 &&
                    (setor.associado === true || Number(setor.associado) === 1)
            );

            if (lojaSelecionadaRef.current !== novaLojaId) return;
            setSetores(setoresDisponiveis);
        } catch (error) {
            if (lojaSelecionadaRef.current !== novaLojaId) return;
            console.error(error);

            setErro(
                error instanceof Error
                    ? error.message
                    : "Erro ao carregar setores."
            );
        } finally {
            if (lojaSelecionadaRef.current === novaLojaId) setCarregandoSetores(false);
        }
    }

    function alterarResponsavelSetor(setorId: string, campo: "gerente_setor_nome" | "encarregado_nome", valor: string) {
        setSetores(atual => atual.map(setor => setor.id === setorId ? { ...setor, [campo]: valor } : setor));
        setErro("");
    }

    async function alternarSetor(setorId: string) {
        const jaSelecionado = setoresSelecionados.includes(setorId);

        if (jaSelecionado) {
            setSetoresSelecionados((atual) =>
                atual.filter((id) => id !== setorId)
            );

            setChecklistsPorSetor((atual) => {
                const novo = { ...atual };
                delete novo[setorId];
                return novo;
            });

            setVersoesSelecionadas((atual) => {
                const novo = { ...atual };
                delete novo[setorId];
                return novo;
            });

            return;
        }

        setSetoresSelecionados((atual) => [...atual, setorId]);

        try {
            setErro("");

            setCarregandoChecklists((atual) => ({
                ...atual,
                [setorId]: true,
            }));

            const checklistsResponse = await fetch("/api/checklists");
            const checklistsData = await checklistsResponse.json();

            if (!checklistsResponse.ok || !checklistsData.success) {
                throw new Error(
                    checklistsData.message ||
                    "Não foi possível carregar os checklists."
                );
            }

            const checklistsDoSetor = (checklistsData.checklists ?? []).filter(
                (checklist: Checklist) =>
                    checklist.setor_id === setorId &&
                    Number(checklist.ativo) === 1
            );

            if (checklistsDoSetor.length === 0) {
                setChecklistsPorSetor((atual) => ({
                    ...atual,
                    [setorId]: {
                        setorId,
                        checklist: null,
                        versoes: [],
                    },
                }));

                return;
            }

            // Regra atual: um setor possui um checklist para a auditoria.
            const checklist = checklistsDoSetor[0];

            const versoesResponse = await fetch(
                `/api/checklists/${encodeURIComponent(
                    checklist.id
                )}/versoes`
            );

            const versoesData = await versoesResponse.json();

            if (!versoesResponse.ok || !versoesData.success) {
                throw new Error(
                    versoesData.message ||
                    "Não foi possível carregar as versões do checklist."
                );
            }

            const versoesPublicadas = (versoesData.versoes ?? []).filter(
                (versao: VersaoChecklist) => versao.publicada === true
            );

            setChecklistsPorSetor((atual) => ({
                ...atual,
                [setorId]: {
                    setorId,
                    checklist,
                    versoes: versoesPublicadas,
                },
            }));

            // Pré-seleciona a V1 publicada, preservando a escolha manual
            // de qualquer outra versão pelo usuário.
            const versaoInicial = versoesPublicadas.find(
                (versao: VersaoChecklist) => Number(versao.numero) === 1
            );
            if (versaoInicial) {
                setVersoesSelecionadas((atual) => ({
                    ...atual,
                    [setorId]: atual[setorId] || versaoInicial.id,
                }));
            }
        } catch (error) {
            console.error(error);

            setErro(
                error instanceof Error
                    ? error.message
                    : "Erro ao carregar checklist."
            );
        } finally {
            setCarregandoChecklists((atual) => ({
                ...atual,
                [setorId]: false,
            }));
        }
    }
    function revisarAuditoria() {
        if (enviandoRef.current || dialogRevisaoRef.current?.open) return;

        try {
            setErro("");

            if (!lojaId) {
                setErro("Selecione uma loja.");
                return;
            }

            if (!auditorId) {
                setErro("Selecione o auditor.");
                return;
            }

            if (setoresSelecionados.length === 0) {
                setErro("Selecione pelo menos um setor.");
                return;
            }

            if (carregandoSetores || setoresSelecionados.some((id) => carregandoChecklists[id])) {
                setErro("Aguarde o carregamento dos setores e checklists.");
                return;
            }

            const setoresPayload: RevisaoAuditoria["payload"]["setores"] = [];

            for (const setorId of setoresSelecionados) {
                const checklistDoSetor = checklistsPorSetor[setorId];

                if (!checklistDoSetor?.checklist) {
                    setErro(
                        "Todos os setores selecionados precisam possuir um checklist."
                    );
                    return;
                }

                const checklistVersaoId = versoesSelecionadas[setorId];

                if (!checklistVersaoId) {
                    const setor = setores.find((item) => item.id === setorId);

                    setErro(
                        `Selecione a versão do checklist para o setor ${setor?.nome ?? setorId
                        }.`
                    );

                    return;
                }

                const setor = setores.find(item => item.id === setorId);
                if (!setor) {
                    setErro("Selecione novamente os setores desta loja.");
                    return;
                }

                setoresPayload.push({
                    setorId,
                    checklistVersaoId,
                    gerenteSetorNome: setor.gerente_setor_nome?.trim() ?? "",
                    encarregadoNome: setor.encarregado_nome?.trim() ?? "",
                });
            }

            const incluidos = setoresPayload.map(({ setorId, checklistVersaoId, gerenteSetorNome, encarregadoNome }) => ({
                id: setorId,
                nome: setores.find((setor) => setor.id === setorId)?.nome ?? setorId,
                gerenteSetorNome: gerenteSetorNome || null,
                encarregadoNome: encarregadoNome || null,
                versao: checklistsPorSetor[setorId]?.versoes.find(
                    (versao) => versao.id === checklistVersaoId
                )?.numero,
            }));

            setRevisao({
                payload: {
                    lojaId,
                    auditorId,
                    gerenteLojaNome: gerenteLojaNome.trim(),
                    setores: setoresPayload,
                },
                lojaNome: lojas.find((loja) => loja.id === lojaId)?.nome ?? lojaId,
                gerenteLojaNome: gerenteLojaNome.trim() || null,
                auditorNome: usuario.perfil === "CONSULTOR"
                    ? usuario.nome
                    : auditores.find((auditor) => auditor.id === auditorId)?.nome ?? auditorId,
                incluidos,
                excluidos: setores.filter((setor) => !setoresSelecionados.includes(setor.id))
                    .map(({ id, nome }) => ({ id, nome })),
            });
            setEtapaConfirmacao(1);
            dialogRevisaoRef.current?.showModal();
        } catch (error) {
            console.error(error);
            setRevisao(null);
            setErro("Não foi possível revisar a auditoria. Tente novamente.");
        }
    }

    async function criarAuditoria() {
        if (!revisao || etapaConfirmacao !== 2 || !confirmacaoFinalLiberada || enviandoRef.current) return;
        enviandoRef.current = true;
        setCriando(true);
        setErro("");

        try {
            const response = await fetch("/api/auditorias-alternativo", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify(revisao.payload),
            });

            const data = await response.json();

            if (!response.ok || !data.success) {
                throw new Error(
                    data.message || "Não foi possível criar a auditoria."
                );
            }

            window.location.href = "/auditorias-alternativo";
        } catch (error) {
            enviandoRef.current = false;
            setCriando(false);
            dialogRevisaoRef.current?.close();
            console.error(error);

            setErro(
                error instanceof Error
                    ? error.message
                    : "Erro ao criar auditoria."
            );
        }
    }
    return (
        <main className="min-h-screen bg-muted-surface p-8">
            <div className="mx-auto max-w-5xl">
                <div className="mb-8">
                    <div className="mb-4">
                        <Link
                            href="/auditorias-alternativo"
                            className="text-sm font-medium text-muted-text hover:text-foreground"
                        >
                            ← Voltar para Auditorias
                        </Link>
                    </div>

                    <h1
                        className="text-3xl font-bold"
                        style={{ color: "var(--heading)" }}
                    >
                        Nova Auditoria
                    </h1>

                    <div
                        className="mt-2 h-1 w-16 rounded"
                        style={{ backgroundColor: "#c22a2e" }}
                    />

                    <p className="mt-3 text-muted-text">
                        Preencha os dados para iniciar uma nova auditoria.
                    </p>
                </div>

                {erro && (
                    <div className="mb-6 rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                        {erro}
                    </div>
                )}

                <div className="space-y-6">
                    <section className="rounded-xl border border-ui-border bg-surface p-6 shadow-sm">
                        <div className="mb-5">
                            <h2 className="text-lg font-semibold text-foreground">
                                1. Estabelecimento
                            </h2>

                            <p className="mt-1 text-sm text-muted-text">
                                Selecione o cliente e a loja onde a auditoria
                                será realizada.
                            </p>
                        </div>

                        <div className="grid gap-5 md:grid-cols-2">
                            <div>
                                <label
                                    htmlFor="cliente"
                                    className="mb-2 block text-sm font-medium text-foreground"
                                >
                                    Cliente
                                </label>

                                <select
                                    id="cliente"
                                    value={clienteId}
                                    onChange={handleClienteChange}
                                    disabled={carregandoClientes}
                                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 text-foreground outline-none focus:border-[#c22a2e] focus:ring-1 focus:ring-[#c22a2e]"
                                >
                                    <option value="">
                                        {carregandoClientes
                                            ? "Carregando clientes..."
                                            : "Selecione o cliente"}
                                    </option>

                                    {clientes.map((cliente) => (
                                        <option
                                            key={cliente.id}
                                            value={cliente.id}
                                        >
                                            {cliente.nome_fantasia ||
                                                cliente.razao_social}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <div>
                                <label
                                    htmlFor="loja"
                                    className="mb-2 block text-sm font-medium text-foreground"
                                >
                                    Loja
                                </label>

                                <select
                                    id="loja"
                                    value={lojaId}
                                    onChange={handleLojaChange}
                                    disabled={
                                        !clienteId ||
                                        carregandoLojas ||
                                        lojas.length === 0
                                    }
                                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 text-foreground outline-none focus:border-[#c22a2e] focus:ring-1 focus:ring-[#c22a2e] disabled:bg-muted-surface disabled:text-muted-text"
                                >
                                    <option value="">
                                        {!clienteId
                                            ? "Selecione primeiro o cliente"
                                            : carregandoLojas
                                                ? "Carregando lojas..."
                                                : lojas.length === 0
                                                    ? "Nenhuma loja disponível"
                                                    : "Selecione a loja"}
                                    </option>

                                    {lojas.map((loja) => (
                                        <option
                                            key={loja.id}
                                            value={loja.id}
                                        >
                                            {loja.nome}
                                        </option>
                                    ))}
                                </select>
                            </div>
                        </div>
                    </section>

                    <section className="rounded-xl border border-ui-border bg-surface p-6 shadow-sm">
                        <div className="mb-5">
                            <h2 className="text-lg font-semibold text-foreground">
                                2. Responsáveis
                            </h2>

                            <p className="mt-1 text-sm text-muted-text">
                                Os responsáveis são preenchidos pelo cadastro. Você pode corrigir os nomes nesta auditoria.
                            </p>
                        </div>

                        <div className="grid gap-5 md:grid-cols-2">
                            <div>
                                <label
                                    htmlFor="auditor"
                                    className="mb-2 block text-sm font-medium text-foreground"
                                >
                                    Auditor
                                </label>

                                <select
                                    id="auditor"
                                    value={auditorId}
                                    onChange={(event) => setAuditorId(event.target.value)}
                                    disabled={
                                        usuario.perfil === "CONSULTOR" ||
                                        carregandoAuditores
                                    }
                                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 text-foreground outline-none focus:border-[#c22a2e] focus:ring-1 focus:ring-[#c22a2e] disabled:bg-muted-surface disabled:text-muted-text"
                                >
                                    {usuario.perfil === "CONSULTOR" ? (
                                        <option value={usuario.id}>
                                            {usuario.nome}
                                        </option>
                                    ) : (
                                        <>
                                            <option value="">
                                                {carregandoAuditores
                                                    ? "Carregando auditores..."
                                                    : "Selecione o auditor"}
                                            </option>

                                            {auditores.map((auditor) => (
                                                <option key={auditor.id} value={auditor.id}>
                                                    {auditor.nome} — {auditor.perfil}
                                                </option>
                                            ))}
                                        </>
                                    )}
                                </select>
                            </div>

                            <div>
                                <label htmlFor="gerente-loja-auditoria" className="mb-2 block text-sm font-medium text-foreground">Gerente da Loja</label>
                                <input
                                    id="gerente-loja-auditoria"
                                    type="text"
                                    value={gerenteLojaNome}
                                    onChange={event => setGerenteLojaNome(event.target.value)}
                                    maxLength={200}
                                    disabled={!lojaId}
                                    placeholder={lojaId ? "Nome do gerente da loja" : "Selecione uma loja"}
                                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 text-foreground outline-none focus:ring-2 focus:ring-[#22365b]/30 disabled:opacity-60"
                                />
                            </div>
                        </div>
                    </section>



                    <section className="rounded-xl border border-ui-border bg-surface p-6 shadow-sm">
                        <div className="mb-5">
                            <h2 className="text-lg font-semibold text-foreground">
                                3. Setores e Checklists
                            </h2>

                            <p className="mt-1 text-sm text-muted-text">
                                Selecione os setores que farão parte desta
                                auditoria.
                            </p>
                        </div>

                        {!lojaId && (
                            <div className="rounded-lg border border-dashed border-ui-border bg-muted-surface p-8 text-center">
                                <p className="text-sm text-muted-text">
                                    Selecione uma loja para carregar os
                                    setores.
                                </p>
                            </div>
                        )}

                        {lojaId && carregandoSetores && (
                            <div className="rounded-lg border border-ui-border bg-muted-surface p-8 text-center">
                                <p className="text-sm text-muted-text">
                                    Carregando setores...
                                </p>
                            </div>
                        )}

                        {lojaId &&
                            !carregandoSetores &&
                            setores.length === 0 && (
                                <div className="rounded-lg border border-yellow-200 dark:border-yellow-800 bg-yellow-50 dark:bg-yellow-950 p-6 text-center">
                                    <p className="text-sm text-yellow-800 dark:text-yellow-300">
                                        Esta loja não possui setores
                                        configurados para auditoria.
                                    </p>
                                </div>
                            )}

                        {lojaId &&
                            !carregandoSetores &&
                            setores.length > 0 && (
                                <div className="grid gap-3 sm:grid-cols-2">
                                    {setores.map((setor) => {
                                        const selecionado =
                                            setoresSelecionados.includes(
                                                setor.id
                                            );

                                        return (
                                            <div key={setor.id}>
                                                <button
                                                    type="button"
                                                    onClick={() => alternarSetor(setor.id)}
                                                    className={`w-full min-h-[70px] rounded-lg border p-4 text-left transition ${selecionado
                                                        ? "border-[#c22a2e] bg-red-50 dark:bg-red-950"
                                                        : "border-ui-border bg-surface hover:border-ui-border hover:bg-muted-surface"
                                                        }`}
                                                >
                                                    <div className="flex items-start gap-3">
                                                        <div
                                                            className={`mt-0.5 flex h-5 w-5 shrink-0 items-center justify-center rounded border ${selecionado
                                                                ? "border-[#c22a2e] bg-[#c22a2e] text-white"
                                                                : "border-ui-border bg-surface"
                                                                }`}
                                                        >
                                                            {selecionado && (
                                                                <span className="text-xs font-bold">
                                                                    ✓
                                                                </span>
                                                            )}
                                                        </div>

                                                        <div>
                                                            <div className="font-semibold text-foreground">
                                                                {setor.nome}
                                                            </div>

                                                            {setor.descricao && (
                                                                <div className="mt-1 text-sm text-muted-text">
                                                                    {setor.descricao}
                                                                </div>
                                                            )}
                                                            {!selecionado && (
                                                                <div className="mt-2 space-y-1 text-xs text-muted-text break-words">
                                                                    <p>Gerente: {setor.gerente_setor_nome || "Não informado"}</p>
                                                                    <p>Encarregado: {setor.encarregado_nome || "Não informado"}</p>
                                                                </div>
                                                            )}
                                                        </div>
                                                    </div>
                                                </button>

                                                {selecionado && (
                                                    <div className="mt-2 rounded-lg border border-ui-border bg-muted-surface p-4">
                                                        <div className="mb-4 grid gap-3 border-b border-ui-border pb-4">
                                                            {([
                                                                ["gerente_setor_nome", "Gerente do setor"],
                                                                ["encarregado_nome", "Encarregado do setor"],
                                                            ] as const).map(([campo, titulo]) => (
                                                                <div key={campo}>
                                                                    <label htmlFor={`auditoria-${setor.id}-${campo}`} className="mb-1 block text-sm font-medium text-foreground">{titulo}</label>
                                                                    <input
                                                                        id={`auditoria-${setor.id}-${campo}`}
                                                                        type="text"
                                                                        value={setor[campo] ?? ""}
                                                                        onChange={event => alterarResponsavelSetor(setor.id, campo, event.target.value)}
                                                                        maxLength={200}
                                                                        placeholder="Nome do responsável"
                                                                        className="w-full rounded-lg border border-ui-border bg-surface px-3 py-2.5 text-foreground outline-none focus:ring-2 focus:ring-[#22365b]/30"
                                                                    />
                                                                </div>
                                                            ))}
                                                        </div>
                                                        {carregandoChecklists[setor.id] && (
                                                            <p className="text-sm text-muted-text">
                                                                Carregando checklist...
                                                            </p>
                                                        )}

                                                        {!carregandoChecklists[setor.id] &&
                                                            !checklistsPorSetor[setor.id]?.checklist && (
                                                                <p className="text-sm text-yellow-700 dark:text-yellow-300">
                                                                    Este setor não possui checklist cadastrado.
                                                                </p>
                                                            )}

                                                        {!carregandoChecklists[setor.id] &&
                                                            checklistsPorSetor[setor.id]?.checklist &&
                                                            checklistsPorSetor[setor.id]?.versoes.length === 0 && (
                                                                <p className="text-sm text-yellow-700 dark:text-yellow-300">
                                                                    Este checklist não possui versões publicadas.
                                                                </p>
                                                            )}

                                                        {!carregandoChecklists[setor.id] &&
                                                            checklistsPorSetor[setor.id]?.checklist &&
                                                            checklistsPorSetor[setor.id]?.versoes.length > 0 && (
                                                                <div>
                                                                    <div className="mb-2 text-sm font-semibold text-foreground">
                                                                        {
                                                                            checklistsPorSetor[setor.id]?.checklist
                                                                                ?.nome
                                                                        }
                                                                    </div>

                                                                    <select
                                                                        className="w-full rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm text-foreground"
                                                                        value={versoesSelecionadas[setor.id] ?? ""}
                                                                        onChange={(event) =>
                                                                            setVersoesSelecionadas((atual) => ({
                                                                                ...atual,
                                                                                [setor.id]: event.target.value,
                                                                            }))
                                                                        }
                                                                    >
                                                                        <option value="">
                                                                            Selecione a versão
                                                                        </option>

                                                                        {checklistsPorSetor[
                                                                            setor.id
                                                                        ]?.versoes.map((versao) => (
                                                                            <option
                                                                                key={versao.id}
                                                                                value={versao.id}
                                                                            >
                                                                                Versão {versao.numero}
                                                                                {versao.descricao
                                                                                    ? ` — ${versao.descricao}`
                                                                                    : ""}
                                                                            </option>
                                                                        ))}
                                                                    </select>
                                                                </div>
                                                            )}
                                                    </div>
                                                )}
                                            </div>
                                        );
                                    })}
                                </div>
                            )}

                        {setoresSelecionados.length > 0 && (
                            <div className="mt-4 text-sm text-muted-text">
                                {setoresSelecionados.length}{" "}
                                {setoresSelecionados.length === 1
                                    ? "setor selecionado"
                                    : "setores selecionados"}
                            </div>
                        )}
                    </section>

                    <div className="flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                        <Link
                            href="/auditorias-alternativo"
                            className="inline-flex min-h-[44px] items-center justify-center rounded-lg border border-ui-border bg-surface px-5 py-3 font-medium text-foreground hover:bg-muted-surface"
                        >
                            Cancelar
                        </Link>

                        <button
                            type="button"
                            onClick={revisarAuditoria}
                            disabled={criando}
                            className="inline-flex min-h-[44px] items-center justify-center rounded-lg bg-[#c22a2e] px-5 py-3 font-semibold text-white hover:bg-[#a92327]"
                        >
                            Criar Auditoria
                        </button>
                    </div>
                </div>
            </div>

            <dialog
                ref={dialogRevisaoRef}
                aria-labelledby="titulo-revisao-auditoria"
                onCancel={(event) => {
                    if (enviandoRef.current) event.preventDefault();
                }}
                onClose={() => {
                    setRevisao(null);
                    setEtapaConfirmacao(1);
                    setConfirmacaoFinalLiberada(false);
                }}
                className="m-auto max-h-[85dvh] w-[calc(100%-2rem)] max-w-lg overflow-y-auto rounded-xl border border-ui-border bg-surface p-5 text-foreground shadow-xl backdrop:bg-black/60 sm:p-6"
            >
                {revisao && (
                    <>
                        <h2 id="titulo-revisao-auditoria" className="text-lg font-bold">
                            {etapaConfirmacao === 1 ? "Confira os setores" : "Confirmar criação"}
                        </h2>
                        <p className="mt-1 text-sm text-muted-text">
                            {etapaConfirmacao === 1 ? "Confirmação 1 de 2" : "Confirmação 2 de 2"}
                        </p>
                        <div className="mt-4 rounded-lg border border-ui-border bg-muted-surface p-3 text-sm">
                            <p><strong>Loja:</strong> {revisao.lojaNome}</p>
                            <p className="mt-1"><strong>Auditor:</strong> {revisao.auditorNome}</p>
                            <p className="mt-1"><strong>Gerente da loja:</strong> {revisao.gerenteLojaNome || "Não informado"}</p>
                        </div>

                        {etapaConfirmacao === 1 ? (
                            <div className="mt-4 space-y-4">
                                <section className="rounded-lg border border-green-300 bg-green-50 p-3 dark:border-green-800 dark:bg-green-950">
                                    <h3 className="font-semibold text-green-800 dark:text-green-300">
                                        Setores incluídos ({revisao.incluidos.length})
                                    </h3>
                                    <ul className="mt-2 space-y-1 text-sm text-green-900 dark:text-green-200">
                                        {revisao.incluidos.map((setor) => (
                                            <li key={setor.id}>
                                                ✓ {setor.nome}{setor.versao !== undefined ? ` — V${setor.versao}` : ""}
                                                <div className="ml-4 text-xs">
                                                    <p>Gerente: {setor.gerenteSetorNome || "Não informado"}</p>
                                                    <p>Encarregado: {setor.encarregadoNome || "Não informado"}</p>
                                                </div>
                                            </li>
                                        ))}
                                    </ul>
                                </section>

                                {revisao.excluidos.length > 0 ? (
                                    <section className="rounded-lg border border-red-300 bg-red-50 p-3 dark:border-red-800 dark:bg-red-950">
                                        <h3 className="font-semibold text-red-800 dark:text-red-300">
                                            Setores não selecionados ({revisao.excluidos.length})
                                        </h3>
                                        <ul className="mt-2 space-y-1 text-sm text-red-900 dark:text-red-200">
                                            {revisao.excluidos.map((setor) => (
                                                <li key={setor.id}>• {setor.nome}</li>
                                            ))}
                                        </ul>
                                        <p className="mt-3 text-sm font-medium text-red-800 dark:text-red-300">
                                            Esses setores ficarão de fora da auditoria.
                                        </p>
                                    </section>
                                ) : (
                                    <p className="text-sm font-medium text-green-800 dark:text-green-300">
                                        Todos os setores disponíveis foram selecionados.
                                    </p>
                                )}
                            </div>
                        ) : (
                            <div className="mt-4 space-y-3 text-sm">
                                <p>
                                    Você confirma a criação desta auditoria com {revisao.incluidos.length} de {revisao.incluidos.length + revisao.excluidos.length} setores?
                                </p>
                                {revisao.excluidos.length > 0 && (
                                    <p className="font-semibold text-red-700 dark:text-red-300">
                                        {revisao.excluidos.length} setor(es) ficarão de fora. Volte se precisar incluí-los.
                                    </p>
                                )}
                            </div>
                        )}

                        <div className="mt-5 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
                            <button
                                type="button"
                                disabled={criando}
                                onClick={() => {
                                    if (etapaConfirmacao === 2) {
                                        setConfirmacaoFinalLiberada(false);
                                        setEtapaConfirmacao(1);
                                    } else {
                                        dialogRevisaoRef.current?.close();
                                    }
                                }}
                                className="min-h-[44px] rounded-lg border border-ui-border bg-surface px-4 py-3 font-medium text-foreground hover:bg-muted-surface disabled:opacity-50"
                            >
                                {etapaConfirmacao === 1 ? "Revisar seleção" : "Voltar"}
                            </button>
                            <button
                                type="button"
                                disabled={criando || (etapaConfirmacao === 2 && !confirmacaoFinalLiberada)}
                                onClick={() => {
                                    if (etapaConfirmacao === 1) {
                                        setConfirmacaoFinalLiberada(false);
                                        setEtapaConfirmacao(2);
                                    } else {
                                        void criarAuditoria();
                                    }
                                }}
                                className="min-h-[44px] rounded-lg bg-[#c22a2e] px-4 py-3 font-semibold text-white hover:bg-[#a92327] disabled:opacity-50"
                            >
                                {etapaConfirmacao === 1 ? "Confirmar setores" : criando ? "Criando..." : "Confirmar e criar"}
                            </button>
                        </div>
                    </>
                )}
            </dialog>
        </main>
    );
}