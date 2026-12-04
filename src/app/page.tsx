import Link from "next/link";
import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { temPermissao } from "@/lib/auth/authorization";
import db from "@/lib/db";
import { GET as consultarAlertasDocumentais } from "@/app/api/documentos/alertas/route";

type AuditoriaResumo = {
    id: string;
    cliente_nome: string;
    loja_nome: string;
    auditor_nome: string;
    status: string;
    versao_numero: number;
    criada_em: string;
    motivo_devolucao: string | null;
};

type Indicador = {
    titulo: string;
    valor: number;
    descricao: string;
    href?: string;
};

type AlertaTreinamento = {
    id: string;
    titulo: string;
    data_realizacao: string;
    validade_meses: number;
    vencimento: string;
    diasRestantes: number;
    loja_id: string;
    loja_nome: string;
    cliente_id: string;
    cliente_nome: string;
    participantes: string | null;
};

const STATUS_LABELS: Record<string, string> = {
    ABERTA: "Aberta",
    EM_CORRECAO: "Em correção",
    ENVIADA: "Aguardando análise",
    FINALIZADA: "Finalizada",
    DEVOLVIDA: "Devolvida",
    CANCELADA: "Cancelada",
};

function dataISOHoje() {
    const partes = new Intl.DateTimeFormat("en-CA", {
        timeZone: "America/Fortaleza",
        year: "numeric",
        month: "2-digit",
        day: "2-digit",
    }).formatToParts(new Date());
    const parte = (tipo: string) => partes.find((item) => item.type === tipo)?.value ?? "";
    return `${parte("year")}-${parte("month")}-${parte("day")}`;
}

function calcularVencimento(data: string, meses: number) {
    const [ano, mes, dia] = data.slice(0, 10).split("-").map(Number);
    const dataBase = new Date(Date.UTC(ano, mes - 1, 1));
    const mesDestino = dataBase.getUTCMonth() + meses;
    const anoDestino = dataBase.getUTCFullYear() + Math.floor(mesDestino / 12);
    const numeroMes = ((mesDestino % 12) + 12) % 12;
    const ultimoDia = new Date(Date.UTC(anoDestino, numeroMes + 1, 0)).getUTCDate();
    return new Date(Date.UTC(anoDestino, numeroMes, Math.min(dia, ultimoDia))).toISOString().slice(0, 10);
}

function formatarData(valor: string) {
    if (!valor) return "—";
    const data = new Date(valor);
    if (Number.isNaN(data.getTime())) return valor;
    return new Intl.DateTimeFormat("pt-BR", {
        dateStyle: "short",
        timeStyle: "short",
    }).format(data);
}

function CartaoIndicador({ indicador }: { indicador: Indicador }) {
    const conteudo = (
        <div className="h-full rounded-2xl border border-ui-border bg-surface p-5 shadow-sm transition hover:shadow-md">
            <p className="text-sm font-medium text-muted-text">{indicador.titulo}</p>
            <p className="mt-3 text-3xl font-bold text-heading">
                {indicador.valor.toLocaleString("pt-BR")}
            </p>
            <p className="mt-2 text-sm text-muted-text">{indicador.descricao}</p>
        </div>
    );

    return indicador.href ? (
        <Link href={indicador.href} className="block h-full">
            {conteudo}
        </Link>
    ) : conteudo;
}

function SecaoTitulo({
    titulo,
    descricao,
    href,
    linkTexto,
}: {
    titulo: string;
    descricao: string;
    href?: string;
    linkTexto?: string;
}) {
    return (
        <div className="mb-5 flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div>
                <h2 className="text-xl font-bold text-heading">{titulo}</h2>
                <p className="mt-1 text-sm text-muted-text">{descricao}</p>
            </div>
            {href && linkTexto ? (
                <Link
                    href={href}
                    className="text-sm font-semibold text-[#c22a2e] dark:text-red-300 hover:underline"
                >
                    {linkTexto}
                </Link>
            ) : null}
        </div>
    );
}

function ListaAuditorias({
    auditorias,
    vazio,
    textoAcao,
}: {
    auditorias: AuditoriaResumo[];
    vazio: string;
    textoAcao: string;
}) {
    if (auditorias.length === 0) {
        return (
            <div className="rounded-xl border border-dashed border-ui-border bg-muted-surface px-5 py-10 text-center text-sm text-muted-text">
                {vazio}
            </div>
        );
    }

    return (
        <div className="divide-y divide-ui-border">
            {auditorias.map((auditoria) => (
                <div
                    key={auditoria.id}
                    className="flex flex-col gap-3 py-4 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between"
                >
                    <div className="min-w-0">
                        <p className="font-semibold text-heading">
                            {auditoria.loja_nome}
                        </p>
                        <p className="mt-1 text-sm text-muted-text">
                            {auditoria.cliente_nome}
                        </p>
                        <p className="mt-1 text-xs text-muted-text">
                            Auditor: {auditoria.auditor_nome} · v{auditoria.versao_numero} · {formatarData(auditoria.criada_em)}
                        </p>
                        {auditoria.motivo_devolucao ? (
                            <p className="mt-2 text-sm text-[#c22a2e] dark:text-red-300">
                                Motivo da devolução: {auditoria.motivo_devolucao}
                            </p>
                        ) : null}
                    </div>
                    <div className="flex shrink-0 items-center gap-3">
                        <span className="rounded-full bg-muted-surface px-3 py-1 text-xs font-semibold text-foreground">
                            {STATUS_LABELS[auditoria.status] ?? auditoria.status}
                        </span>
                        <Link
                            href={`/auditorias/${auditoria.id}`}
                            className="inline-flex min-h-10 items-center justify-center rounded-lg bg-[#22365b] px-4 py-2 text-sm font-semibold text-white hover:opacity-90"
                        >
                            {textoAcao}
                        </Link>
                    </div>
                </div>
            ))}
        </div>
    );
}

export default async function Home() {
    const usuario = await getCurrentUser();

    if (!usuario) {
        redirect("/login");
    }

    const ehMaster = usuario.perfil === "MASTER";
    const ehSupervisora = usuario.perfil === "SUPERVISORA";
    const ehConsultor = usuario.perfil === "CONSULTOR";

    const podeVerAuditorias = await temPermissao(usuario.id, "auditorias.visualizar");
    const podeVerClientes = await temPermissao(usuario.id, "clientes.visualizar");
    const podeVerUsuarios = await temPermissao(usuario.id, "usuarios.visualizar");

    const indicadoresMaster: Indicador[] = [];
    let auditoriasRecentes: AuditoriaResumo[] = [];
    let totalAguardando = 0;
    let totalCorrecao = 0;
    let totalAbertas = 0;
    let alertasTreinamentos: AlertaTreinamento[] = [];
    let alertasDocumentais: Array<{
        loja_id: string; loja_nome: string; documento_loja_id: string;
        documento_nome: string; colaborador_nome: string | null; status: string;
    }> = [];
    const podeVerDocumentos = await temPermissao(usuario.id, "documentos.visualizar");
    if (podeVerDocumentos) {
        const resposta = await consultarAlertasDocumentais();
        if (resposta.ok) {
            const dados = await resposta.json();
            if (dados.success && Array.isArray(dados.alertas)) {
                alertasDocumentais = dados.alertas;
            }
        }
    }

    if (ehMaster || ehSupervisora) {
        const [clientes, lojas, usuariosAtivos, auditoriasStatus] = await Promise.all([
            db.execute("SELECT COUNT(*) AS total FROM clientes WHERE ativo = 1"),
            db.execute("SELECT COUNT(*) AS total FROM lojas WHERE ativo = 1"),
            db.execute("SELECT COUNT(*) AS total FROM usuarios WHERE ativo = 1"),
            podeVerAuditorias
                ? db.execute(`
                    SELECT av.status, COUNT(*) AS total
                    FROM auditorias a
                    INNER JOIN auditoria_versoes av ON av.auditoria_id = a.id
                    WHERE av.numero = (
                        SELECT MAX(av2.numero)
                        FROM auditoria_versoes av2
                        WHERE av2.auditoria_id = a.id
                    )
                    GROUP BY av.status
                `)
                : Promise.resolve({ rows: [] }),
        ]);

        const totaisStatus = new Map(
            auditoriasStatus.rows.map((linha) => [String(linha.status), Number(linha.total)] as const)
        );

        indicadoresMaster.push(
            { titulo: "Clientes ativos", valor: Number(clientes.rows[0]?.total ?? 0), descricao: "Clientes cadastrados", href: podeVerClientes ? "/clientes" : undefined },
            { titulo: "Lojas ativas", valor: Number(lojas.rows[0]?.total ?? 0), descricao: "Estabelecimentos cadastrados", href: podeVerClientes ? "/clientes" : undefined },
            { titulo: "Usuários ativos", valor: Number(usuariosAtivos.rows[0]?.total ?? 0), descricao: "Contas habilitadas", href: podeVerUsuarios ? "/usuarios" : undefined },
            { titulo: "Auditorias", valor: [...totaisStatus.values()].reduce((soma, total) => soma + total, 0), descricao: "Total de auditorias registradas", href: podeVerAuditorias ? "/auditorias" : undefined },
        );

        totalAguardando = totaisStatus.get("ENVIADA") ?? 0;
        totalCorrecao = totaisStatus.get("EM_CORRECAO") ?? 0;
        totalAbertas = totaisStatus.get("ABERTA") ?? 0;
    }

    if ((ehSupervisora || ehConsultor) && await temPermissao(usuario.id, "treinamentos.visualizar")) {
        const treinamentosResult = await db.execute(`
            SELECT
                t.id,
                t.titulo,
                t.data_realizacao,
                t.validade_meses,
                l.id AS loja_id,
                l.nome AS loja_nome,
                l.cliente_id,
                c.nome_fantasia AS cliente_nome,
                GROUP_CONCAT(tc.nome_colaborador_snapshot, ' | ') AS participantes
            FROM treinamentos t
            INNER JOIN lojas l ON l.id = t.loja_id
            INNER JOIN clientes c ON c.id = l.cliente_id
            LEFT JOIN treinamento_colaboradores tc ON tc.treinamento_id = t.id
            WHERE t.validade_meses IS NOT NULL
              AND l.ativo = 1
              AND (? = 1 OR EXISTS (SELECT 1 FROM usuario_lojas ul WHERE ul.loja_id = l.id AND ul.usuario_id = ?))
              AND NOT EXISTS (
                SELECT 1 FROM treinamentos novo
                WHERE novo.loja_id = t.loja_id
                  AND LOWER(TRIM(novo.titulo)) = LOWER(TRIM(t.titulo))
                  AND (novo.data_realizacao > t.data_realizacao
                       OR (novo.data_realizacao = t.data_realizacao AND novo.id > t.id))
              )
            GROUP BY t.id
            ORDER BY t.data_realizacao DESC
        `, [ehSupervisora ? 1 : 0, usuario.id]);

        const hoje = dataISOHoje();
        const hojeMs = Date.parse(`${hoje}T00:00:00Z`);
        alertasTreinamentos = treinamentosResult.rows
            .map((linha) => {
                const dataRealizacao = String(linha.data_realizacao).slice(0, 10);
                const validadeMeses = Number(linha.validade_meses);
                const vencimento = calcularVencimento(dataRealizacao, validadeMeses);
                const diasRestantes = Math.round((Date.parse(`${vencimento}T00:00:00Z`) - hojeMs) / 86400000);
                return {
                    id: String(linha.id),
                    titulo: String(linha.titulo),
                    data_realizacao: dataRealizacao,
                    validade_meses: validadeMeses,
                    vencimento,
                    diasRestantes,
                    loja_id: String(linha.loja_id),
                    loja_nome: String(linha.loja_nome),
                    cliente_id: String(linha.cliente_id),
                    cliente_nome: String(linha.cliente_nome),
                    participantes: linha.participantes == null ? null : String(linha.participantes),
                };
            })
            .filter((treinamento) => treinamento.diasRestantes <= 30);
    }

    if (podeVerAuditorias) {
        const filtroPerfil = ehConsultor ? "AND a.auditor_id = ?" : "";
        const args = ehConsultor ? [usuario.id] : [];
        const limite = ehSupervisora ? 8 : 6;

        const result = await db.execute({
            sql: `
                SELECT
                    a.id,
                    c.nome_fantasia AS cliente_nome,
                    l.nome AS loja_nome,
                    u.nome AS auditor_nome,
                    av.status,
                    av.numero AS versao_numero,
                    a.criada_em,
                    av.motivo_devolucao
                FROM auditorias a
                INNER JOIN lojas l ON l.id = a.loja_id
                INNER JOIN clientes c ON c.id = l.cliente_id
                INNER JOIN usuarios u ON u.id = a.auditor_id
                INNER JOIN auditoria_versoes av ON av.auditoria_id = a.id
                WHERE av.numero = (
                    SELECT MAX(av2.numero)
                    FROM auditoria_versoes av2
                    WHERE av2.auditoria_id = a.id
                )
                ${filtroPerfil}
                ${ehSupervisora ? "AND av.status IN ('ENVIADA', 'EM_CORRECAO')" : ""}
                ${ehConsultor ? "AND av.status IN ('ABERTA', 'EM_CORRECAO', 'FINALIZADA', 'DEVOLVIDA')" : ""}
                ORDER BY a.criada_em DESC
                LIMIT ${limite}
            `,
            args,
        });

        auditoriasRecentes = result.rows.map((linha) => ({
            id: String(linha.id),
            cliente_nome: String(linha.cliente_nome),
            loja_nome: String(linha.loja_nome),
            auditor_nome: String(linha.auditor_nome),
            status: String(linha.status),
            versao_numero: Number(linha.versao_numero),
            criada_em: String(linha.criada_em),
            motivo_devolucao: linha.motivo_devolucao == null ? null : String(linha.motivo_devolucao),
        }));

        if (ehSupervisora || ehConsultor) {
            const contagens = await db.execute({
                sql: `
                    SELECT av.status, COUNT(*) AS total
                    FROM auditorias a
                    INNER JOIN auditoria_versoes av ON av.auditoria_id = a.id
                    WHERE av.numero = (
                        SELECT MAX(av2.numero)
                        FROM auditoria_versoes av2
                        WHERE av2.auditoria_id = a.id
                    )
                    ${filtroPerfil}
                    GROUP BY av.status
                `,
                args,
            });

            const totais = new Map(
                contagens.rows.map((linha) => [String(linha.status), Number(linha.total)])
            );

            totalAguardando = totais.get("ENVIADA") ?? 0;
            totalCorrecao = totais.get("EM_CORRECAO") ?? 0;
            totalAbertas = totais.get("ABERTA") ?? 0;
        }
    }

    const nomePrimeiro = usuario.nome.trim().split(/\s+/)[0] || "usuário";

    return (
        <main className="min-h-screen bg-muted-surface px-4 py-8 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-7xl">
                <section className="mb-8 rounded-2xl bg-surface p-6 shadow-sm sm:p-8">
                    <p className="text-sm font-semibold uppercase tracking-wide text-[#c22a2e] dark:text-red-300">
                        Quality Consultoria em Alimentos
                    </p>
                    <h1 className="mt-2 text-3xl font-bold text-heading sm:text-4xl">
                        Olá, {nomePrimeiro}!
                    </h1>
                    <div className="mt-3 h-1 w-20 rounded-full bg-[#c22a2e]" />
                    <p className="mt-4 max-w-3xl text-muted-text">
                        {ehMaster
                            ? "Acompanhe os principais indicadores e a operação do sistema."
                            : ehSupervisora
                                ? "Acompanhe as auditorias que precisam de análise e as que estão em correção."
                                : "Acesse suas auditorias, continue o trabalho em andamento e consulte o histórico."}
                    </p>
                </section>

                {ehMaster ? (
                    <>
                        <section className="mb-8">
                            <SecaoTitulo
                                titulo="Visão geral"
                                descricao="Indicadores atuais do sistema."
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                {indicadoresMaster.map((indicador) => (
                                    <CartaoIndicador key={indicador.titulo} indicador={indicador} />
                                ))}
                            </div>
                        </section>

                        <section className="mb-8">
                            <SecaoTitulo
                                titulo="Auditorias por situação"
                                descricao="Quantidade de auditorias na situação atual."
                                href={podeVerAuditorias ? "/auditorias" : undefined}
                                linkTexto="Abrir auditorias"
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <CartaoIndicador indicador={{ titulo: "Aguardando análise", valor: totalAguardando, descricao: "Enviadas à supervisão", href: podeVerAuditorias ? "/auditorias" : undefined }} />
                                <CartaoIndicador indicador={{ titulo: "Em correção", valor: totalCorrecao, descricao: "Devolvidas para ajustes", href: podeVerAuditorias ? "/auditorias" : undefined }} />
                                <CartaoIndicador indicador={{ titulo: "Em andamento", valor: totalAbertas, descricao: "Auditorias ainda abertas", href: podeVerAuditorias ? "/auditorias" : undefined }} />
                            </div>
                        </section>

                        <section className="mb-8 rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                            <SecaoTitulo
                                titulo="Consumo da infraestrutura"
                                descricao="Área reservada para indicadores oficiais dos serviços."
                            />
                            <div className="grid grid-cols-1 gap-4 md:grid-cols-3">
                                {[
                                    { titulo: "Turso", descricao: "Uso do banco de dados e armazenamento" },
                                    { titulo: "Vercel", descricao: "Uso mensal e consumo do projeto" },
                                    { titulo: "Blob", descricao: "Armazenamento de evidências e arquivos" },
                                ].map((item) => (
                                    <div key={item.titulo} className="rounded-xl border border-dashed border-ui-border bg-muted-surface p-4">
                                        <p className="font-semibold text-heading">{item.titulo}</p>
                                        <p className="mt-2 text-sm text-muted-text">{item.descricao}</p>
                                        <p className="mt-3 text-xs font-semibold text-muted-text">Integração de métricas pendente</p>
                                    </div>
                                ))}
                            </div>
                            <p className="mt-4 text-xs text-muted-text">
                                Os valores serão exibidos após integração com fontes oficiais; nenhum consumo é estimado nesta tela.
                            </p>
                        </section>

                        <section className="mb-8 rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                            <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                                <div>
                                    <h2 className="text-xl font-bold text-heading">Backup e restauração</h2>
                                    <p className="mt-2 max-w-2xl text-sm text-muted-text">
                                        Acesse a área administrativa para consultar as etapas de proteção e restauração do banco de dados.
                                    </p>
                                    <p className="mt-2 text-xs font-medium text-amber-700 dark:text-amber-300">
                                        A restauração exige perfil MASTER, backup de recuperação salvo e confirmação explícita do banco de destino.
                                    </p>
                                </div>
                                <Link
                                    href="/backup-restauracao"
                                    className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-[#22365b] px-5 py-3 text-sm font-semibold text-white transition hover:opacity-90"
                                >
                                    Abrir área de backup
                                </Link>
                            </div>
                        </section>
                    </>
                ) : null}

                {podeVerDocumentos ? (
                    <section className="mb-8 rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                        <SecaoTitulo titulo="Alertas de documentação"
                            descricao="Documentos que exigem atenção nas lojas autorizadas."
                            href="/documentos" linkTexto="Abrir documentos" />
                        {alertasDocumentais.length === 0 ? (
                            <p className="text-sm text-muted-text">Nenhum alerta documental no momento.</p>
                        ) : (
                            <div className="space-y-3">
                                {alertasDocumentais.map((item, indice) => (
                                    <div key={item.documento_loja_id + "-" + indice}
                                        className="flex flex-col gap-2 border-t border-ui-border pt-3 sm:flex-row sm:items-center sm:justify-between">
                                        <div>
                                            <p className="font-semibold text-heading">
                                                {item.documento_nome}{item.colaborador_nome ? " — " + item.colaborador_nome : ""}
                                            </p>
                                            <p className="text-sm text-muted-text">{item.loja_nome} · {item.status}</p>
                                        </div>
                                        <Link href={"/documentos?lojaId=" + encodeURIComponent(item.loja_id)}
                                            className="text-sm font-semibold text-[#c22a2e] dark:text-red-300 hover:underline">Ver documento</Link>
                                    </div>
                                ))}
                            </div>
                        )}
                    </section>
                ) : null}

                {ehSupervisora ? (
                    <>
                    <section className="mb-8 rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                        <SecaoTitulo
                            titulo="Validade dos treinamentos"
                            descricao="Treinamentos vencidos ou com vencimento nos próximos 30 dias, organizados por loja."
                            href="/treinamentos"
                            linkTexto="Ver treinamentos"
                        />
                        {alertasTreinamentos.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-ui-border bg-muted-surface px-5 py-8 text-center text-sm text-muted-text">
                                Nenhum treinamento vencido ou próximo do vencimento.
                            </div>
                        ) : (
                            <div className="space-y-4">
                                {[...new Set(alertasTreinamentos.map((item) => item.loja_id))].map((lojaId) => {
                                    const itensDaLoja = alertasTreinamentos.filter((item) => item.loja_id === lojaId);
                                    const primeiro = itensDaLoja[0];
                                    const lojaNome = primeiro.loja_nome;
                                    return (
                                        <div key={lojaId} className="rounded-xl border border-ui-border p-4">
                                            <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                                                <div>
                                                    <h3 className="font-semibold text-heading">{lojaNome}</h3>
                                                    <p className="text-xs text-muted-text">{primeiro.cliente_nome}</p>
                                                </div>
                                                <Link
                                                    href={`/treinamentos?clienteId=${encodeURIComponent(primeiro.cliente_id)}&lojaId=${encodeURIComponent(lojaId)}`}
                                                    className="text-sm font-semibold text-[#c22a2e] dark:text-red-300 hover:underline"
                                                >
                                                    Abrir treinamentos →
                                                </Link>
                                            </div>
                                            <div className="space-y-3">
                                                {itensDaLoja.map((item) => (
                                                    <div key={item.id} className="border-t border-ui-border pt-3">
                                                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                                                            <div>
                                                                <p className="text-sm font-semibold text-foreground">{item.titulo}</p>
                                                                <p className="mt-1 text-xs text-muted-text">
                                                                    Realizado em {formatarData(item.data_realizacao)} · Validade de {item.validade_meses} meses · Participantes: {item.participantes || "Não informados"}
                                                                </p>
                                                            </div>
                                                            <span className={`w-fit rounded-full px-3 py-1 text-xs font-semibold ${item.diasRestantes < 0 ? "bg-red-100 dark:bg-red-950 text-red-700 dark:text-red-300" : "bg-amber-100 dark:bg-amber-950 text-amber-800 dark:text-amber-300"}`}>
                                                                {item.diasRestantes < 0
                                                                    ? `Vencido há ${Math.abs(item.diasRestantes)} dia(s)`
                                                                    : item.diasRestantes === 0
                                                                        ? "Vence hoje"
                                                                        : `Vence em ${item.diasRestantes} dia(s)`}
                                                                {" · "}{formatarData(item.vencimento)}
                                                            </span>
                                                        </div>
                                                    </div>
                                                ))}
                                            </div>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </section>
                    <section className="mb-8">
                        <SecaoTitulo
                            titulo="Fila de supervisão"
                            descricao="Auditorias enviadas para análise ou devolvidas para correção."
                            href="/auditorias"
                            linkTexto="Ver todas"
                        />
                        <div className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-2">
                            <CartaoIndicador indicador={{ titulo: "Aguardando análise", valor: totalAguardando, descricao: "Auditorias enviadas", href: "/auditorias" }} />
                            <CartaoIndicador indicador={{ titulo: "Em correção", valor: totalCorrecao, descricao: "Auditorias que precisam de ajustes", href: "/auditorias" }} />
                        </div>

                        <section className="mb-8">
                            <SecaoTitulo
                                titulo="Visão geral"
                                descricao="Indicadores atuais do sistema."
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
                                {indicadoresMaster.map((indicador) => (
                                    <CartaoIndicador key={indicador.titulo} indicador={indicador} />
                                ))}
                            </div>
                        </section>

                        <section className="mb-8">
                            <SecaoTitulo
                                titulo="Auditorias por situação"
                                descricao="Quantidade de auditorias na situação atual."
                                href="/auditorias"
                                linkTexto="Abrir auditorias"
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                <CartaoIndicador indicador={{ titulo: "Aguardando análise", valor: totalAguardando, descricao: "Enviadas à supervisão", href: "/auditorias" }} />
                                <CartaoIndicador indicador={{ titulo: "Em correção", valor: totalCorrecao, descricao: "Devolvidas para ajustes", href: "/auditorias" }} />
                                <CartaoIndicador indicador={{ titulo: "Em andamento", valor: totalAbertas, descricao: "Auditorias ainda abertas", href: "/auditorias" }} />
                            </div>
                        </section>

                        <div className="rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                            <ListaAuditorias
                                auditorias={auditoriasRecentes}
                                vazio="Não há auditorias aguardando análise ou em correção."
                                textoAcao="Analisar"
                            />
                        </div>
                    </section>
                    </>
                ) : null}

                {ehSupervisora ? (
                    <section className="mb-8 rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <div>
                                <h2 className="text-xl font-bold text-heading">Backup do banco de dados</h2>
                                <p className="mt-2 max-w-2xl text-sm text-muted-text">
                                    Baixe uma cópia da estrutura e dos dados do banco conectado. O arquivo contém informações sensíveis e deve ser guardado em local seguro.
                                </p>
                                <p className="mt-2 text-xs text-muted-text">Arquivos armazenados no Vercel Blob não são incluídos.</p>
                            </div>
                            <a href="/api/backup-restauracao" className="inline-flex min-h-11 shrink-0 items-center justify-center rounded-lg bg-[#22365b] px-5 py-3 text-sm font-semibold text-white transition hover:opacity-90">
                                Baixar backup
                            </a>
                        </div>
                    </section>
                ) : null}

                {ehConsultor ? (
                    <>
                        <section className="mb-8">
                            <SecaoTitulo
                                titulo="Acesso rápido"
                                descricao="Atalhos para as tarefas mais frequentes."
                            />
                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                                <Link href="/auditorias/nova" className="rounded-2xl bg-[#22365b] p-6 text-white shadow-sm transition hover:opacity-95">
                                    <p className="text-lg font-bold">Iniciar auditoria</p>
                                    <p className="mt-2 text-sm text-white/80">Comece uma nova auditoria em uma loja autorizada.</p>
                                </Link>
                                <Link href="/auditorias" className="rounded-2xl border border-ui-border bg-surface p-6 shadow-sm transition hover:shadow-md">
                                    <p className="text-lg font-bold text-heading">Minhas auditorias</p>
                                    <p className="mt-2 text-sm text-muted-text">Continue uma auditoria ou consulte as anteriores.</p>
                                </Link>
                            </div>
                        </section>
                        <section className="mb-8 rounded-2xl border border-ui-border bg-surface p-6 shadow-sm sm:p-8">
                            <SecaoTitulo
                                titulo="Minhas auditorias recentes"
                                descricao="Auditorias abertas, em correção e registros recentes."
                                href="/auditorias"
                                linkTexto="Ver histórico"
                            />
                            <ListaAuditorias
                                auditorias={auditoriasRecentes}
                                vazio="Nenhuma auditoria recente encontrada."
                                textoAcao="Abrir"
                            />
                        </section>
                    </>
                ) : null}

                {!ehMaster && !ehSupervisora && !ehConsultor ? (
                    <section className="rounded-2xl border border-red-200 dark:border-red-800 bg-surface p-6">
                        <h2 className="text-lg font-semibold text-[#c22a2e] dark:text-red-300">Perfil não reconhecido</h2>
                        <p className="mt-2 text-sm text-muted-text">
                            Não foi possível identificar um painel para este perfil. Entre em contato com o administrador.
                        </p>
                    </section>
                ) : null}
            </div>
        </main>
    );
}
