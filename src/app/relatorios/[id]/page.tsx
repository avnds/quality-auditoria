"use client";

import ResponsaveisSetor from "@/app/components/ResponsaveisSetor";

import { useCallback, useEffect, useRef, useState } from "react";
import { useParams, useRouter } from "next/navigation";

type ResultadoPontuacao = {
    totalItens: number;
    totalRespondidos: number;
    totalConformes: number;
    totalParcialmenteConformes: number;
    totalNaoConformes: number;
    totalNaoAplicaveis: number;
    totalPendentes: number;
    pontosObtidos: number;
    maximoAplicavel: number;
    percentual: number | null;
    alertaAbaixoDe60: boolean;
};

type Evidencia = {
    id: string;
    ordem: number;
};

type RespostaItem = {
    id: string;
    resultado: string | null;
    observacao: string | null;
    respondido_em: string | null;
    evidencias: Evidencia[];
};

type ItemAuditoria = {
    id: string;
    texto: string;
    orientacao: string | null;
    ordem: number;
    item_vencimento: number | null;
    resposta: RespostaItem | null;
};

type SecaoAuditoria = {
    id: string;
    nome: string;
    descricao: string | null;
    ordem: number;
    itens: ItemAuditoria[];
};

type SetorAuditoria = {
    id: string;
    setor_id: string;
    nome: string;
    gerente_setor_nome: string | null;
    encarregado_nome: string | null;
    responsaveis_legado: boolean;
    checklist_nome: string;
    checklist_versao_numero: number;
    ordem: number;
    secoes: SecaoAuditoria[];
    resultados: ResultadoPontuacao;
};

type Auditoria = {
    id: string;
    cliente_nome: string;
    loja_id: string;
    loja_nome: string;
    auditor_id: string;
    auditor_nome: string;
    gerente_loja_nome: string | null;
    encarregado_nome: string | null;
    gerente_setor_nome: string | null;
    criada_em: string;
    versao: {
        id: string;
        numero: number;
        status: string;
        criada_em: string;
        finalizada_em: string | null;
    };
    podeReabrir: boolean;
    podeGerar: boolean;
    podeBaixar: boolean;
    pdfDisponivel: boolean;
    pdfGeradoEm: string | null;
    setores: SetorAuditoria[];
    resultados: ResultadoPontuacao;
};

type ApiResponse = {
    success: boolean;
    message?: string;
    auditoria?: Auditoria;
};

type AcaoResponse = {
    success?: boolean;
    message?: string;
};

function formatarData(valor?: string | null) {
    if (!valor) return "Não informada";

    const data = new Date(valor);

    if (Number.isNaN(data.getTime())) return valor;

    return data.toLocaleDateString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        timeZone: "America/Fortaleza",
    });
}

function formatarDataHora(valor?: string | null) {
    if (!valor) return "Não informado";

    const data = new Date(valor);

    if (Number.isNaN(data.getTime())) return valor;

    return data.toLocaleString("pt-BR", {
        day: "2-digit",
        month: "2-digit",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZone: "America/Fortaleza",
    });
}

function formatarPercentual(valor: number | null | undefined) {
    if (valor == null) return "Não disponível";

    return `${valor.toLocaleString("pt-BR", {
        minimumFractionDigits: 1,
        maximumFractionDigits: 1,
    })}%`;
}

function nomeResultado(resultado: string | null) {
    switch (resultado) {
        case "CONFORME":
            return "Conforme";
        case "PARCIALMENTE_CONFORME":
            return "Parcialmente conforme";
        case "NAO_CONFORME":
            return "Não conforme";
        case "NAO_APLICAVEL":
            return "Não aplicável";
        default:
            return "Pendente";
    }
}

function corResultado(resultado: string | null) {
    switch (resultado) {
        case "CONFORME":
            return "bg-green-50 dark:bg-green-950 text-green-800 dark:text-green-300";
        case "PARCIALMENTE_CONFORME":
            return "bg-amber-50 dark:bg-amber-950 text-amber-800 dark:text-amber-300";
        case "NAO_CONFORME":
            return "bg-red-50 dark:bg-red-950 text-red-800 dark:text-red-300";
        case "NAO_APLICAVEL":
            return "bg-muted-surface text-foreground";
        default:
            return "bg-muted-surface text-muted-text";
    }
}

export default function RelatorioPreviewPage() {
    const params = useParams<{ id: string }>();
    const router = useRouter();
    const id = params.id;

    const [auditoria, setAuditoria] = useState<Auditoria | null>(null);
    const [carregando, setCarregando] = useState(true);
    const [erro, setErro] = useState("");
    const [gerando, setGerando] = useState(false);
    const [mostrarReabertura, setMostrarReabertura] = useState(false);
    const [motivoReabertura, setMotivoReabertura] = useState("");
    const [reabrindo, setReabrindo] = useState(false);
    const acaoEmCurso = useRef(false);

    const carregarRelatorio = useCallback(async () => {
        setErro("");

        try {
            const resposta = await fetch(`/api/relatorios/${id}`, {
                method: "GET",
                cache: "no-store",
            });

            const dados = (await resposta.json()) as ApiResponse;

            if (!resposta.ok || !dados.success || !dados.auditoria) {
                setErro(
                    dados.message ??
                    "Não foi possível carregar a pré-visualização."
                );
                return false;
            }

            setAuditoria(dados.auditoria);
            return true;
        } catch {
            setErro("Erro de comunicação ao carregar o relatório.");
            return false;
        } finally {
            setCarregando(false);
        }
    }, [id]);

    useEffect(() => {
        let ativo = true;

        async function carregar() {
            try {
                const resposta = await fetch(`/api/relatorios/${id}`, {
                    method: "GET",
                    cache: "no-store",
                });

                const dados = (await resposta.json()) as ApiResponse;

                if (!resposta.ok || !dados.success || !dados.auditoria) {
                    if (ativo) {
                        setErro(
                            dados.message ??
                            "Não foi possível carregar a pré-visualização."
                        );
                    }
                    return;
                }

                if (ativo) {
                    setAuditoria(dados.auditoria);
                    setErro("");
                }
            } catch {
                if (ativo) {
                    setErro("Erro de comunicação ao carregar o relatório.");
                }
            } finally {
                if (ativo) {
                    setCarregando(false);
                }
            }
        }

        void carregar();

        return () => {
            ativo = false;
        };
    }, [id]);

    async function gerarRelatorio() {
        if (!auditoria?.podeGerar || acaoEmCurso.current || mostrarReabertura) return;
        acaoEmCurso.current = true;

        setGerando(true);
        setErro("");

        try {
            const resposta = await fetch(
                `/api/relatorios/${id}/gerar`,
                { method: "POST" }
            );

            const dados = (await resposta.json()) as AcaoResponse;

            if (!resposta.ok || !dados.success) {
                setErro(
                    dados.message ?? "Não foi possível gerar o PDF."
                );
                return;
            }

            const atualizado = await carregarRelatorio();

            if (atualizado) {
                window.alert("Relatório PDF gerado com sucesso.");
            }
        } catch {
            setErro("Erro de comunicação ao gerar o relatório.");
        } finally {
            acaoEmCurso.current = false;
            setGerando(false);
        }
    }

    async function reabrirAuditoria() {
        const motivo = motivoReabertura.trim();
        if (!auditoria?.podeReabrir || !motivo || motivo.length > 2000 || acaoEmCurso.current) return;
        if (!window.confirm("Confirma a reabertura desta auditoria? Ela voltará para ABERTA e o PDF anterior deixará de estar disponível.")) return;

        acaoEmCurso.current = true;
        setReabrindo(true);
        setErro("");
        try {
            const resposta = await fetch(`/api/auditorias/${id}/reabrir`, {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                    motivo,
                    versaoId: auditoria.versao.id,
                    finalizadaEm: auditoria.versao.finalizada_em,
                }),
            });
            const dados = (await resposta.json()) as AcaoResponse;
            if (!resposta.ok || !dados.success) {
                setErro(dados.message ?? "Não foi possível reabrir a auditoria.");
                return;
            }
            window.alert("Auditoria reaberta com sucesso. As respostas e evidências foram preservadas.");
            router.replace("/auditorias-preferencial");
            router.refresh();
        } catch {
            setErro("Erro de comunicação ao reabrir a auditoria. Atualize a página antes de repetir.");
        } finally {
            acaoEmCurso.current = false;
            setReabrindo(false);
        }
    }

    function baixarPdf() {
        if (!auditoria?.podeBaixar || !auditoria.pdfDisponivel || acaoEmCurso.current || mostrarReabertura) return;

        window.location.assign(`/api/relatorios/${id}/pdf`);
    }

    if (carregando) {
        return (
            <main className="mx-auto max-w-6xl p-6">
                <p className="text-sm text-muted-text">
                    Carregando pré-visualização...
                </p>
            </main>
        );
    }

    if (!auditoria) {
        return (
            <main className="mx-auto max-w-6xl space-y-4 p-6">
                <button
                    type="button"
                    onClick={() => router.push("/relatorios")}
                    className="text-sm font-medium text-blue-800 dark:text-blue-300 hover:underline"
                >
                    ← Voltar para relatórios
                </button>

                <div
                    role="alert"
                    className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 p-4 text-sm text-red-800 dark:text-red-300"
                >
                    {erro || "Não foi possível carregar esta auditoria."}
                </div>

                <button
                    type="button"
                    onClick={() => void carregarRelatorio()}
                    className="rounded-lg border border-ui-border px-4 py-2 text-sm font-medium hover:bg-muted-surface"
                >
                    Tentar novamente
                </button>
            </main>
        );
    }

    const resultados = auditoria.resultados;

    return (
        <main className="mx-auto max-w-6xl space-y-6 p-4 md:p-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
                <button
                    type="button"
                    onClick={() => router.push("/relatorios")}
                    className="text-sm font-medium text-blue-800 dark:text-blue-300 hover:underline"
                >
                    ← Voltar para relatórios
                </button>

                <div className="flex flex-wrap items-center gap-2">
                    {auditoria.podeBaixar && auditoria.pdfDisponivel && (
                        <button
                            type="button"
                            onClick={baixarPdf}
                            disabled={gerando || reabrindo || mostrarReabertura}
                            className="rounded-lg border border-ui-border px-5 py-3 text-sm font-semibold text-heading hover:bg-muted-surface"
                        >
                            Baixar PDF
                        </button>
                    )}

                    {auditoria.podeGerar && (
                        <button
                            type="button"
                            onClick={() => void gerarRelatorio()}
                            disabled={gerando || reabrindo || mostrarReabertura}
                            className="rounded-lg bg-[#002B5C] px-5 py-3 text-sm font-semibold text-white hover:bg-[#003d80] disabled:cursor-not-allowed disabled:opacity-60"
                        >
                            {gerando
                                ? "Gerando relatório..."
                                : auditoria.pdfDisponivel
                                    ? "Gerar PDF novamente"
                                    : "Gerar relatório PDF"}
                        </button>
                    )}

                    {auditoria.podeReabrir && (
                        <button
                            type="button"
                            disabled={gerando || reabrindo}
                            onClick={() => {
                                setMostrarReabertura((anterior) => !anterior);
                                setErro("");
                            }}
                            className="rounded-lg border border-red-300 px-5 py-3 text-sm font-semibold text-red-700 hover:bg-red-50 dark:border-red-800 dark:text-red-300 dark:hover:bg-red-950 disabled:opacity-60"
                        >
                            Reabrir auditoria
                        </button>
                    )}
                </div>
            </div>

            {auditoria.podeReabrir && mostrarReabertura && (
                <section className="space-y-3 rounded-lg border border-red-200 bg-surface p-4 dark:border-red-800">
                    <h2 className="font-semibold text-heading">Confirmar reabertura da auditoria</h2>
                    <p className="text-sm text-muted-text">
                        A versão atual voltará para ABERTA e poderá ser editada pela consultora.
                        As respostas, evidências e responsáveis serão preservados.
                        O PDF anterior precisará ser gerado novamente depois da finalização.
                    </p>
                    <label htmlFor="motivo-reabertura" className="block text-sm font-medium text-heading">
                        Motivo da reabertura (obrigatório)
                    </label>
                    <textarea
                        id="motivo-reabertura"
                        maxLength={2000}
                        rows={3}
                        value={motivoReabertura}
                        disabled={reabrindo}
                        onChange={(event) => setMotivoReabertura(event.target.value)}
                        className="w-full rounded-lg border border-ui-border bg-surface p-3 text-sm text-foreground"
                    />
                    <div className="flex flex-wrap gap-2">
                        <button
                            type="button"
                            disabled={reabrindo}
                            onClick={() => {
                                setMostrarReabertura(false);
                                setMotivoReabertura("");
                            }}
                            className="rounded-lg border border-ui-border px-4 py-2 text-sm font-semibold text-heading disabled:opacity-60"
                        >
                            Cancelar
                        </button>
                        <button
                            type="button"
                            disabled={reabrindo || !motivoReabertura.trim()}
                            onClick={() => void reabrirAuditoria()}
                            className="rounded-lg bg-[#c22a2e] px-4 py-2 text-sm font-semibold text-white disabled:opacity-60"
                        >
                            {reabrindo ? "Reabrindo..." : "Confirmar reabertura"}
                        </button>
                    </div>
                </section>
            )}

            {erro && (
                <div
                    role="alert"
                    className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 p-4 text-sm text-red-800 dark:text-red-300"
                >
                    {erro}
                </div>
            )}

            {auditoria.pdfDisponivel && (
                <p className="text-sm text-muted-text">
                    PDF disponível.
                    {auditoria.pdfGeradoEm
                        ? ` Última geração: ${formatarDataHora(auditoria.pdfGeradoEm)}.`
                        : ""}
                </p>
            )}

            {!auditoria.pdfDisponivel && !auditoria.podeGerar && (
                <p className="rounded-lg border border-amber-200 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-4 text-sm text-amber-900 dark:text-amber-300">
                    O PDF ainda não foi gerado. Você não tem permissão para
                    gerá-lo; solicite a geração a uma supervisora.
                </p>
            )}

            <header className="rounded-xl border border-ui-border bg-surface p-5 shadow-sm">
                <p className="text-sm font-semibold uppercase tracking-wide text-[#c22a2e] dark:text-red-300">
                    Pré-visualização do relatório
                </p>

                <h1 className="mt-2 text-2xl font-bold text-heading">
                    {auditoria.cliente_nome}
                </h1>

                <p className="mt-1 text-lg text-foreground">
                    {auditoria.loja_nome}
                </p>

                <div className="mt-5 grid gap-4 border-t border-ui-border pt-4 sm:grid-cols-2 lg:grid-cols-3">
                    <div>
                        <p className="text-xs text-muted-text">Auditor</p>
                        <p className="mt-1 font-medium text-foreground">
                            {auditoria.auditor_nome}
                        </p>
                    </div>

                    <div>
                        <p className="text-xs text-muted-text">Gerente da Loja</p>
                        <p className="mt-1 font-medium text-foreground">
                            {auditoria.gerente_loja_nome || "Não informado"}
                        </p>
                    </div>

                    <div>
                        <p className="text-xs text-muted-text">Data da auditoria</p>
                        <p className="mt-1 font-medium text-foreground">
                            {formatarData(auditoria.criada_em)}
                        </p>
                    </div>

                    <div>
                        <p className="text-xs text-muted-text">Versão</p>
                        <p className="mt-1 font-medium text-foreground">
                            {auditoria.versao.numero}
                        </p>
                    </div>
                </div>
            </header>

            <section className="rounded-xl border border-ui-border bg-surface p-5 shadow-sm">
                <h2 className="text-lg font-bold text-heading">
                    Resultado geral
                </h2>

                <div className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                    <div className="rounded-lg bg-muted-surface p-4">
                        <p className="text-sm text-muted-text">Pontuação</p>
                        <p className="mt-2 text-2xl font-bold text-heading">
                            {formatarPercentual(resultados.percentual)}
                        </p>
                    </div>

                    <div className="rounded-lg bg-muted-surface p-4">
                        <p className="text-sm text-muted-text">Pontos obtidos</p>
                        <p className="mt-2 text-2xl font-bold text-heading">
                            {resultados.pontosObtidos}
                        </p>
                    </div>

                    <div className="rounded-lg bg-muted-surface p-4">
                        <p className="text-sm text-muted-text">
                            Itens respondidos
                        </p>
                        <p className="mt-2 text-2xl font-bold text-heading">
                            {resultados.totalRespondidos}
                        </p>
                    </div>

                    <div className="rounded-lg bg-muted-surface p-4">
                        <p className="text-sm text-muted-text">
                            Não conformidades
                        </p>
                        <p className="mt-2 text-2xl font-bold text-red-700 dark:text-red-300">
                            {resultados.totalNaoConformes}
                        </p>
                    </div>
                </div>
            </section>

            <section className="space-y-4">
                <h2 className="text-xl font-bold text-heading">
                    Resultados por setor
                </h2>

                {auditoria.setores.map((setor) => (
                    <article
                        key={setor.id}
                        className="overflow-hidden rounded-xl border border-ui-border bg-surface shadow-sm"
                    >
                        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-ui-border p-4">
                            <div>
                                <h3 className="text-lg font-semibold text-heading">
                                    {setor.nome}
                                </h3>
                                <p className="mt-1 text-sm text-muted-text">
                                    {setor.checklist_nome} — versão{" "}
                                    {setor.checklist_versao_numero}
                                </p>
                                <ResponsaveisSetor setor={setor} auditoria={auditoria} />
                            </div>

                            <span className="rounded-full bg-muted-surface px-3 py-1 text-sm font-semibold text-foreground">
                                {formatarPercentual(
                                    setor.resultados.percentual
                                )}
                            </span>
                        </div>

                        <div className="grid grid-cols-2 gap-3 p-4 sm:grid-cols-4">
                            <div>
                                <p className="text-xs text-muted-text">
                                    Pontos obtidos
                                </p>
                                <p className="font-semibold">
                                    {setor.resultados.pontosObtidos}
                                </p>
                            </div>

                            <div>
                                <p className="text-xs text-muted-text">
                                    Máximo aplicável
                                </p>
                                <p className="font-semibold">
                                    {setor.resultados.maximoAplicavel}
                                </p>
                            </div>

                            <div>
                                <p className="text-xs text-muted-text">
                                    Conformes
                                </p>
                                <p className="font-semibold text-green-700 dark:text-green-300">
                                    {setor.resultados.totalConformes}
                                </p>
                            </div>

                            <div>
                                <p className="text-xs text-muted-text">
                                    Não conformes
                                </p>
                                <p className="font-semibold text-red-700 dark:text-red-300">
                                    {setor.resultados.totalNaoConformes}
                                </p>
                            </div>
                        </div>

                        <div className="space-y-5 p-4">
                            {setor.secoes.map((secao) => (
                                <section
                                    key={secao.id}
                                    className="space-y-3"
                                >
                                    <div>
                                        <h4 className="font-semibold text-foreground">
                                            {secao.nome}
                                        </h4>

                                        {secao.descricao && (
                                            <p className="mt-1 text-sm text-muted-text">
                                                {secao.descricao}
                                            </p>
                                        )}
                                    </div>

                                    {secao.itens.map((item) => {
                                        const resposta = item.resposta;
                                        const resultado =
                                            resposta?.resultado ?? null;

                                        return (
                                            <div
                                                key={item.id}
                                                className="rounded-lg border border-ui-border p-3"
                                            >
                                                <div className="flex flex-wrap items-start justify-between gap-2">
                                                    <p className="font-medium text-foreground">
                                                        {item.texto}
                                                    </p>

                                                    <span
                                                        className={`rounded-full px-2.5 py-1 text-xs font-semibold ${corResultado(resultado)}`}
                                                    >
                                                        {nomeResultado(resultado)}
                                                    </span>
                                                </div>

                                                {item.orientacao && (
                                                    <p className="mt-2 text-sm text-muted-text">
                                                        Orientação:{" "}
                                                        {item.orientacao}
                                                    </p>
                                                )}

                                                {resposta?.observacao && (
                                                    <p className="mt-2 whitespace-pre-wrap text-sm text-foreground">
                                                        <strong>
                                                            Observação:
                                                        </strong>{" "}
                                                        {resposta.observacao}
                                                    </p>
                                                )}

                                                {resposta?.evidencias &&
                                                    resposta.evidencias.length > 0 && (
                                                        <p className="mt-2 text-xs text-muted-text">
                                                            {resposta.evidencias.length}{" "}
                                                            evidência(s) anexada(s).
                                                            As imagens serão
                                                            incorporadas ao PDF
                                                            na geração.
                                                        </p>
                                                    )}
                                            </div>
                                        );
                                    })}
                                </section>
                            ))}
                        </div>
                    </article>
                ))}
            </section>

            <footer className="border-t border-ui-border py-4 text-xs text-muted-text">
                Pré-visualização da auditoria finalizada. O PDF é gerado
                somente quando uma pessoa autorizada solicita a geração.
            </footer>
        </main>
    );
}