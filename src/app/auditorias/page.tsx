import { cookies } from "next/headers";
import Link from "next/link";
import db from "@/lib/db";
import { getSessionByToken } from "@/lib/auth/session";

export default async function AuditoriasPage() {
    const cookieStore = await cookies();
    const token = cookieStore.get("quality_session")?.value;

    if (!token) {
        return (
            <main className="min-h-screen bg-muted-surface p-8">
                <div className="mx-auto max-w-7xl">
                    <p className="text-muted-text">
                        Usuário não autenticado.
                    </p>
                </div>
            </main>
        );
    }

    const session = await getSessionByToken(token);

    if (!session) {
        return (
            <main className="min-h-screen bg-muted-surface p-8">
                <div className="mx-auto max-w-7xl">
                    <p className="text-muted-text">
                        Sessão inválida ou expirada.
                    </p>
                </div>
            </main>
        );
    }

    const ehMasterOuSupervisora =
        session.perfil === "MASTER" ||
        session.perfil === "SUPERVISORA";

    const ehConsultor = session.perfil === "CONSULTOR";

    const result = await db.execute({
        sql: `
        SELECT
            a.id,
            a.criada_em,
            l.nome AS loja_nome,
            c.nome_fantasia AS cliente_nome,
            u.nome AS auditor_nome,
            av.numero AS versao_numero,
            av.status
        FROM auditorias a
        INNER JOIN lojas l
            ON l.id = a.loja_id
        INNER JOIN clientes c
            ON c.id = l.cliente_id
        INNER JOIN usuarios u
            ON u.id = a.auditor_id
        INNER JOIN auditoria_versoes av
            ON av.auditoria_id = a.id
        ${!ehMasterOuSupervisora && !ehConsultor
                ? `
                    INNER JOIN usuario_lojas ul
                        ON ul.loja_id = a.loja_id
                       AND ul.usuario_id = ?
                `
                : ""
            }
        WHERE av.numero = (
            SELECT MAX(av2.numero)
            FROM auditoria_versoes av2
            WHERE av2.auditoria_id = a.id
        )
        ${ehConsultor ? "AND a.auditor_id = ?" : ""}
        ORDER BY a.criada_em DESC
    `,
        args:
            ehMasterOuSupervisora
                ? []
                : [session.usuario_id],
    });

    const auditorias = result.rows;
    const ehSupervisora = session.perfil === "SUPERVISORA";
    const statusPrincipais = ["ENVIADA", "EM_CORRECAO", "ABERTA", "FINALIZADA"];
    const rotulosStatus: Record<string, string> = {
        ENVIADA: "Aguardando análise",
        EM_CORRECAO: "Em correção",
        ABERTA: "Abertas",
        FINALIZADA: "Finalizadas",
        DEVOLVIDA: "Devolvidas",
        CANCELADA: "Canceladas",
    };
    const statusExtras = [...new Set(auditorias.map((auditoria) => String(auditoria.status)))]
        .filter((status) => !statusPrincipais.includes(status));

    const grupos = ehSupervisora
        ? [...statusPrincipais, ...statusExtras].map((status) => ({
            status,
            titulo: rotulosStatus[status] ?? status,
            auditorias: auditorias.filter((auditoria) => String(auditoria.status) === status),
        }))
        : [{ status: null, titulo: null, auditorias }];

    return (
        <main className="min-h-screen bg-muted-surface p-8">
            <div className="mx-auto max-w-7xl">
                <div className="mb-8 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
                    <div>
                        <h1
                            className="text-3xl font-bold"
                            style={{ color: "var(--heading)" }}
                        >
                            Auditorias
                        </h1>

                        <div
                            className="mt-2 h-1 w-16 rounded"
                            style={{ backgroundColor: "#c22a2e" }}
                        />

                        <p className="mt-3 text-muted-text">
                            Gerencie as auditorias realizadas nos
                            estabelecimentos.
                        </p>
                    </div>

                    <Link
                        href="/auditorias/nova"
                        className="inline-flex min-h-[44px] items-center justify-center rounded-lg px-5 py-3 font-semibold text-white transition hover:opacity-90"
                        style={{ backgroundColor: "#c22a2e" }}
                    >
                        + Nova Auditoria
                    </Link>
                </div>

                <div className="space-y-6">
                    {grupos.map((grupo) => (
                        <section
                            key={grupo.status ?? "todas"}
                            className="overflow-hidden rounded-xl border border-ui-border bg-surface shadow-sm"
                        >
                            {grupo.titulo !== null && (
                                <div className="flex flex-wrap items-center justify-between gap-2 border-b border-ui-border px-5 py-4">
                                    <h2 className="text-lg font-semibold" style={{ color: "var(--heading)" }}>
                                        {grupo.titulo}
                                    </h2>
                                    <span className="rounded-full bg-muted-surface px-3 py-1 text-sm font-semibold text-foreground">
                                        {grupo.auditorias.length}
                                    </span>
                                </div>
                            )}
                            {grupo.auditorias.length === 0 ? (
                                grupo.titulo !== null ? (
                                    <p className="px-5 py-6 text-center text-sm text-muted-text">
                                        Nenhuma auditoria neste status.
                                    </p>
                                ) : (
                                    <div className="px-6 py-16 text-center">
                                        <div className="text-lg font-semibold text-foreground">
                                            Nenhuma auditoria cadastrada
                                        </div>

                                        <p className="mt-2 text-sm text-muted-text">
                                            Clique em “Nova Auditoria” para iniciar a
                                            primeira auditoria.
                                        </p>
                                    </div>
                                )
                            ) : (
                                <>
                                    {/* DESKTOP */}
                                    <div className="hidden overflow-x-auto md:block">
                                        <table className="min-w-full">
                                            <thead className="border-b border-ui-border bg-muted-surface">
                                                <tr>
                                                    <th className="px-6 py-4 text-left text-sm font-semibold text-foreground">
                                                        Cliente
                                                    </th>

                                                    <th className="px-6 py-4 text-left text-sm font-semibold text-foreground">
                                                        Loja
                                                    </th>

                                                    <th className="px-6 py-4 text-left text-sm font-semibold text-foreground">
                                                        Auditor
                                                    </th>

                                                    <th className="px-6 py-4 text-left text-sm font-semibold text-foreground">
                                                        Versão
                                                    </th>

                                                    <th className="px-6 py-4 text-left text-sm font-semibold text-foreground">
                                                        Status
                                                    </th>

                                                    <th className="px-6 py-4 text-right text-sm font-semibold text-foreground">
                                                        Ação
                                                    </th>
                                                </tr>
                                            </thead>

                                            <tbody className="divide-y divide-ui-border">
                                                {grupo.auditorias.map((auditoria) => (
                                                    <tr key={String(auditoria.id)}>
                                                        <td className="px-6 py-4 text-sm text-foreground">
                                                            {String(
                                                                auditoria.cliente_nome
                                                            )}
                                                        </td>

                                                        <td className="px-6 py-4 text-sm text-foreground">
                                                            {String(
                                                                auditoria.loja_nome
                                                            )}
                                                        </td>

                                                        <td className="px-6 py-4 text-sm text-foreground">
                                                            {String(
                                                                auditoria.auditor_nome
                                                            )}
                                                        </td>

                                                        <td className="px-6 py-4 text-sm text-foreground">
                                                            v
                                                            {String(
                                                                auditoria.versao_numero
                                                            )}
                                                        </td>

                                                        <td className="px-6 py-4 text-sm font-medium text-foreground">
                                                            {String(
                                                                auditoria.status
                                                            )}
                                                        </td>

                                                        <td className="px-6 py-4 text-right">
                                                            <Link
                                                                href={`/auditorias/${String(
                                                                    auditoria.id
                                                                )}`}
                                                                className="inline-flex min-h-[40px] items-center justify-center rounded-lg px-4 py-2 text-sm font-semibold text-white transition hover:opacity-90"
                                                                style={{
                                                                    backgroundColor:
                                                                        "#22365b",
                                                                }}
                                                            >
                                                                Executar
                                                            </Link>
                                                        </td>
                                                    </tr>
                                                ))}
                                            </tbody>
                                        </table>
                                    </div>

                                    {/* MOBILE */}
                                    <div className="divide-y divide-ui-border md:hidden">
                                        {grupo.auditorias.map((auditoria) => (
                                            <div
                                                key={String(auditoria.id)}
                                                className="p-5"
                                            >
                                                <div className="font-semibold text-foreground">
                                                    {String(auditoria.loja_nome)}
                                                </div>

                                                <div className="mt-1 text-sm text-muted-text">
                                                    {String(auditoria.cliente_nome)}
                                                </div>

                                                <div className="mt-4 grid grid-cols-2 gap-3 text-sm">
                                                    <div>
                                                        <div className="text-xs text-muted-text">
                                                            Auditor
                                                        </div>

                                                        <div className="font-medium text-foreground">
                                                            {String(
                                                                auditoria.auditor_nome
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div>
                                                        <div className="text-xs text-muted-text">
                                                            Status
                                                        </div>

                                                        <div className="font-medium text-foreground">
                                                            {String(
                                                                auditoria.status
                                                            )}
                                                        </div>
                                                    </div>

                                                    <div>
                                                        <div className="text-xs text-muted-text">
                                                            Versão
                                                        </div>

                                                        <div className="font-medium text-foreground">
                                                            v
                                                            {String(
                                                                auditoria.versao_numero
                                                            )}
                                                        </div>
                                                    </div>
                                                </div>

                                                <div className="mt-5">
                                                    <Link
                                                        href={`/auditorias/${String(
                                                            auditoria.id
                                                        )}`}
                                                        className="flex min-h-[44px] w-full items-center justify-center rounded-lg px-4 py-2 font-semibold text-white transition hover:opacity-90"
                                                        style={{
                                                            backgroundColor: "#22365b",
                                                        }}
                                                    >
                                                        Executar auditoria
                                                    </Link>
                                                </div>
                                            </div>
                                        ))}
                                    </div>
                                </>
                            )}
                        </section>
                    ))}
                </div>
            </div>
        </main>
    );
}
