import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import { getSessionByToken } from "@/lib/auth/session";
import db from "@/lib/db";
import Link from "next/link";
import NovaLojaButton from "./NovaLojaButton";
import EditarLojaButton from "./EditarLojaButton";
import AlterarStatusLojaButton from "./AlterarStatusLojaButton";
import TelefonesLoja from "./TelefonesLoja";
import LojaCard from "./LojaCard";
import TelefonesLojaButton from "./TelefonesLojaButton";
import SetoresLojaButton from "./SetoresLojaButton";

type Loja = {
    id: string;
    nome: string;
    gerente_loja_nome: string | null;
    cnpj: string | null;
    cidade: string;
    estado: string;
    ativo: number;
    endereco: string;
    numero: string | null;
    complemento: string | null;
    bairro: string | null;
    cep: string | null;
    telefone_principal: string | null;
    telefone_principal_tipo: string | null;
};

type Cliente = {
    id: string;
    nome_fantasia: string;
};

type PageProps = {
    params: Promise<{
        id: string;
    }>;
};

export default async function LojasPage({
    params,
}: PageProps) {
    const cookieStore = await cookies();
    const token = cookieStore.get("quality_session")?.value;

    if (!token) {
        redirect("/login");
    }

    const session = await getSessionByToken(token);

    if (!session) {
        redirect("/login");
    }

    const perfil = String(session.perfil);
    const { id } = await params;

    if (
        perfil !== "MASTER" &&
        perfil !== "SUPERVISORA" &&
        perfil !== "CONSULTOR"
    ) {
        return (
            <main className="min-h-screen bg-muted-surface p-8">
                <div className="mx-auto max-w-7xl">
                    <div className="rounded-2xl border border-red-200 dark:border-red-800 bg-surface p-8 shadow-sm">
                        <h1 className="text-xl font-semibold text-[#c22a2e] dark:text-red-300">
                            Acesso não permitido
                        </h1>

                        <p className="mt-2 text-muted-text">
                            Você não possui permissão para visualizar as lojas.
                        </p>
                    </div>
                </div>
            </main>
        );
    }

    let clienteResult;

    if (
        perfil === "MASTER" ||
        perfil === "SUPERVISORA"
    ) {
        clienteResult = await db.execute({
            sql: `
                SELECT
                    id,
                    nome_fantasia
                FROM clientes
                WHERE id = ?
                LIMIT 1
            `,
            args: [id],
        });
    } else {
        clienteResult = await db.execute({
            sql: `
                SELECT
                    c.id,
                    c.nome_fantasia
                FROM clientes c
                INNER JOIN usuario_clientes uc
                    ON uc.cliente_id = c.id
                WHERE c.id = ?
                  AND uc.usuario_id = ?
                LIMIT 1
            `,
            args: [id, String(session.usuario_id)],
        });
    }

    if (clienteResult.rows.length === 0) {
        redirect("/clientes");
    }

    const cliente: Cliente = {
        id: String(clienteResult.rows[0].id),
        nome_fantasia: String(
            clienteResult.rows[0].nome_fantasia
        ),
    };

    let lojasResult;

    if (
        perfil === "MASTER" ||
        perfil === "SUPERVISORA"
    ) {
        lojasResult = await db.execute({
            sql: `
                SELECT
                    l.id,
                    l.nome,
                    l.gerente_loja_nome,
                    l.cnpj,
                    l.endereco,
                    l.numero,
                    l.complemento,
                    l.bairro,
                    l.cidade,
                    l.estado,
                    l.cep,
                    l.ativo,
                    tp.numero AS telefone_principal,
                    tp.tipo AS telefone_principal_tipo
                FROM lojas l
                LEFT JOIN telefones tp
                    ON tp.loja_id = l.id
                    AND tp.principal = 1
                WHERE l.cliente_id = ?
                ORDER BY l.nome
            `,
            args: [id],
        });
    } else {
        lojasResult = await db.execute({
            sql: `
                SELECT
                    l.id,
                    l.nome,
                    l.gerente_loja_nome,
                    l.cnpj,
                    l.endereco,
                    l.numero,
                    l.complemento,
                    l.bairro,
                    l.cidade,
                    l.estado,
                    l.cep,
                    l.ativo,
                    tp.numero AS telefone_principal,
                    tp.tipo AS telefone_principal_tipo
                FROM lojas l
                INNER JOIN usuario_lojas ul
                    ON ul.loja_id = l.id
                LEFT JOIN telefones tp
                    ON tp.loja_id = l.id
                    AND tp.principal = 1
                WHERE l.cliente_id = ?
                    AND ul.usuario_id = ?
                ORDER BY l.nome
            `,
            args: [id, String(session.usuario_id)],
        });
    }

    const lojas: Loja[] = lojasResult.rows.map((loja) => ({
        id: String(loja.id),
        nome: String(loja.nome),
        gerente_loja_nome: loja.gerente_loja_nome == null ? null : String(loja.gerente_loja_nome),
        cnpj:
            loja.cnpj === null
                ? null
                : String(loja.cnpj),
        endereco: String(loja.endereco),
        numero:
            loja.numero === null
                ? null
                : String(loja.numero),
        complemento:
            loja.complemento === null
                ? null
                : String(loja.complemento),
        bairro:
            loja.bairro === null
                ? null
                : String(loja.bairro),
        cidade: String(loja.cidade),
        estado: String(loja.estado),
        cep:
            loja.cep === null
                ? null
                : String(loja.cep),
        ativo: Number(loja.ativo),
        telefone_principal:
            loja.telefone_principal === null
                ? null
                : String(loja.telefone_principal),
        telefone_principal_tipo:
            loja.telefone_principal_tipo === null
                ? null
                : String(loja.telefone_principal_tipo),
    }));

    const podeGerenciar =
        perfil === "MASTER" ||
        perfil === "SUPERVISORA";

    return (
        <main className="min-h-screen bg-muted-surface p-8">
            <div className="mx-auto max-w-7xl">

                <div className="mb-8">
                    <Link
                        href="/clientes"
                        className="mb-4 inline-flex items-center rounded-lg border border-ui-border px-4 py-2 font-semibold text-foreground transition hover:bg-muted-surface"
                    >
                        ← Voltar para clientes
                    </Link>

                    <h1 className="text-3xl font-bold text-heading font-['Montserrat']">
                        Lojas
                    </h1>

                    <div className="mt-2 h-1 w-20 rounded-full bg-[#c22a2e]" />

                    <p className="mt-3 text-muted-text">
                        Estabelecimentos vinculados ao cliente{" "}
                        <span className="font-semibold text-heading">
                            {cliente.nome_fantasia}
                        </span>
                    </p>
                </div>

                <div className="rounded-2xl border border-ui-border bg-surface p-6 shadow-sm">

                    <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                        <div>
                            <h2 className="text-xl font-semibold text-heading">
                                Lojas cadastradas
                            </h2>

                            <p className="mt-1 text-sm text-muted-text">
                                Consulte e gerencie os estabelecimentos deste cliente.
                            </p>
                        </div>

                        {podeGerenciar && (
                            <NovaLojaButton clienteId={cliente.id} />
                        )}
                    </div>

                    <div className="mt-8">

                        {lojas.length === 0 ? (
                            <div className="rounded-xl border border-ui-border px-5 py-12 text-center">
                                <p className="font-medium text-muted-text">
                                    Nenhuma loja cadastrada.
                                </p>

                                {podeGerenciar && (
                                    <p className="mt-2 text-sm text-muted-text">
                                        Clique em “+ Nova loja” para cadastrar o primeiro estabelecimento.
                                    </p>
                                )}
                            </div>
                        ) : (
                            <>
                                {/* Desktop */}
                                <div className="hidden overflow-hidden rounded-xl border border-ui-border md:block">
                                    <table className="w-full table-fixed">
                                        <thead className="bg-muted-surface">
                                            <tr className="text-left text-sm text-muted-text">
                                                <th className="w-[18%] px-5 py-4 font-semibold">
                                                    Loja
                                                </th>

                                                <th className="w-[14%] px-5 py-4 font-semibold">
                                                    CNPJ
                                                </th>

                                                <th className="w-[13%] px-5 py-4 font-semibold">
                                                    Cidade / UF
                                                </th>

                                                <th className="w-[17%] px-5 py-4 font-semibold">
                                                    Telefone / WhatsApp
                                                </th>

                                                <th className="w-[12%] px-5 py-4 font-semibold">
                                                    Status
                                                </th>

                                                <th className="w-[26%] px-5 py-4 text-right font-semibold">
                                                    Ações
                                                </th>
                                            </tr>
                                        </thead>

                                        <tbody>
                                            {lojas.map((loja) => (
                                                <tr
                                                    key={loja.id}
                                                    className="border-t border-ui-border"
                                                >
                                                    <td className="px-5 py-4 text-sm font-medium text-foreground">
                                                        {loja.nome}
                                                        <p className="mt-1 text-xs font-normal text-muted-text break-words">
                                                            Gerente: {loja.gerente_loja_nome || "Não informado"}
                                                        </p>
                                                    </td>

                                                    <td className="px-5 py-4 text-sm text-muted-text">
                                                        {loja.cnpj || "Não informado"}
                                                    </td>

                                                    <td className="px-5 py-4 text-sm text-muted-text">
                                                        {loja.cidade} / {loja.estado}
                                                    </td>

                                                    <td className="px-5 py-4 text-sm text-muted-text">
                                                        {loja.telefone_principal ? (
                                                            <div className="flex flex-col gap-1">
                                                                <span>{loja.telefone_principal}</span>

                                                                {loja.telefone_principal_tipo === "WhatsApp" && (
                                                                    <a
                                                                        href={`https://wa.me/55${loja.telefone_principal.replace(/\D/g, "")}`}
                                                                        target="_blank"
                                                                        rel="noopener noreferrer"
                                                                        className="font-semibold text-green-600 dark:text-green-300 hover:underline"
                                                                    >
                                                                        WhatsApp
                                                                    </a>
                                                                )}
                                                            </div>
                                                        ) : (
                                                            <span className="text-muted-text">
                                                                Não informado
                                                            </span>
                                                        )}
                                                    </td>

                                                    <td className="px-5 py-4">
                                                        <span
                                                            className={
                                                                loja.ativo === 1
                                                                    ? "rounded-full bg-green-100 dark:bg-green-950 px-3 py-1 text-xs font-semibold text-green-700 dark:text-green-300"
                                                                    : "rounded-full bg-red-100 dark:bg-red-950 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300"
                                                            }
                                                        >
                                                            {loja.ativo === 1
                                                                ? "Ativo"
                                                                : "Inativo"}
                                                        </span>
                                                    </td>

                                                    <td className="px-5 py-4">
                                                        <div className="flex flex-wrap items-center justify-end gap-2">
                                                            {podeGerenciar && (
                                                                <>
                                                                    <Link
                                                                        href={`/clientes/${cliente.id}/lojas/${loja.id}/colaboradores`}
                                                                        className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-[#22365b]/20 bg-surface px-3 py-2 text-xs font-semibold text-heading shadow-sm transition-colors hover:border-[#22365b] hover:bg-[#22365b]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22365b]/30 disabled:cursor-not-allowed disabled:opacity-50"
                                                                    >
                                                                        Colaboradores
                                                                    </Link>
                                                                    <Link
                                                                        href={`/treinamentos?clienteId=${encodeURIComponent(cliente.id)}&lojaId=${encodeURIComponent(loja.id)}`}
                                                                        className="inline-flex items-center justify-center whitespace-nowrap rounded-lg border border-[#22365b]/20 bg-surface px-3 py-2 text-xs font-semibold text-heading shadow-sm transition-colors hover:border-[#22365b] hover:bg-[#22365b]/5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#22365b]/30"
                                                                    >
                                                                        Treinamentos
                                                                    </Link>
                                                                    <EditarLojaButton lojaId={loja.id} />
                                                                </>
                                                            )}

                                                            {!podeGerenciar && (
                                                                <Link
                                                                    href={`/clientes/${cliente.id}/lojas/${loja.id}/colaboradores`}
                                                                    className="inline-flex items-center justify-center rounded-lg border border-[#22365b]/20 px-3 py-2 text-xs font-semibold text-heading hover:bg-muted-surface"
                                                                >
                                                                    Colaboradores
                                                                </Link>
                                                            )}

                                                            <TelefonesLojaButton
                                                                lojaId={loja.id}
                                                                podeGerenciar={podeGerenciar}
                                                            />

                                                            <SetoresLojaButton
                                                                lojaId={loja.id}
                                                                podeGerenciar={podeGerenciar}
                                                            />

                                                            {podeGerenciar && (
                                                                <AlterarStatusLojaButton
                                                                    lojaId={loja.id}
                                                                    ativo={Boolean(loja.ativo)}
                                                                />
                                                            )}
                                                        </div>
                                                    </td>
                                                </tr>
                                            ))}
                                        </tbody>
                                    </table>
                                </div>

                                {/* Mobile */}
                                <div className="space-y-3 md:hidden">
                                    {lojas.map((loja) => (
                                        <div
                                            key={loja.id}
                                            className="rounded-xl border border-ui-border bg-surface p-4 shadow-sm"
                                        >
                                            <p className="font-semibold text-foreground break-words">
                                                {loja.nome}
                                            </p>

                                            <p className="mt-2 text-sm text-muted-text">
                                                Gerente: {loja.gerente_loja_nome || "Não informado"}
                                            </p>
                                            <p className="mt-1 text-sm text-muted-text">
                                                CNPJ: {loja.cnpj || "Não informado"}
                                            </p>

                                            <p className="mt-1 text-sm text-muted-text">
                                                {loja.cidade} / {loja.estado}
                                            </p>

                                            <div className="mt-2 text-sm text-muted-text">
                                                {loja.telefone_principal ? (
                                                    <div className="flex flex-wrap items-center gap-2">
                                                        <span>
                                                            {loja.telefone_principal}
                                                        </span>

                                                        {loja.telefone_principal_tipo === "WhatsApp" && (
                                                            <a
                                                                href={`https://wa.me/55${loja.telefone_principal.replace(/\D/g, "")}`}
                                                                target="_blank"
                                                                rel="noopener noreferrer"
                                                                className="font-semibold text-green-600 dark:text-green-300 hover:underline"
                                                            >
                                                                WhatsApp
                                                            </a>
                                                        )}
                                                    </div>
                                                ) : (
                                                    <span className="text-muted-text">
                                                        Telefone: Não informado
                                                    </span>
                                                )}
                                            </div>

                                            <div className="mt-4">
                                                <span
                                                    className={
                                                        loja.ativo === 1
                                                            ? "rounded-full bg-green-100 dark:bg-green-950 px-3 py-1 text-xs font-semibold text-green-700 dark:text-green-300"
                                                            : "rounded-full bg-red-100 dark:bg-red-950 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300"
                                                    }
                                                >
                                                    {loja.ativo === 1
                                                        ? "Ativo"
                                                        : "Inativo"}
                                                </span>
                                            </div>

                                            {!podeGerenciar && (
                                                <div className="mt-4 border-t border-ui-border pt-4">
                                                    <Link
                                                        href={`/clientes/${cliente.id}/lojas/${loja.id}/colaboradores`}
                                                        className="inline-flex rounded-lg border border-[#22365b] px-3 py-2 text-xs font-semibold text-heading"
                                                    >
                                                        Colaboradores
                                                    </Link>
                                                </div>
                                            )}

                                            {podeGerenciar && (
                                                <div className="mt-4 border-t border-ui-border pt-4 flex flex-wrap items-center gap-2">
                                                    <Link
                                                                href={`/clientes/${cliente.id}/lojas/${loja.id}/colaboradores`}
                                                                className="rounded-lg border border-[#22365b] px-3 py-2 text-xs font-semibold text-heading transition hover:bg-muted-surface"
                                                            >
                                                                Colaboradores
                                                            </Link>
                                                            <Link
                                                                href={`/treinamentos?clienteId=${encodeURIComponent(cliente.id)}&lojaId=${encodeURIComponent(loja.id)}`}
                                                                className="rounded-lg border border-[#22365b] px-3 py-2 text-xs font-semibold text-heading transition hover:bg-muted-surface"
                                                            >
                                                                Treinamentos
                                                            </Link>

                                                            <EditarLojaButton lojaId={loja.id} />

                                                    <TelefonesLojaButton
                                                        lojaId={loja.id}
                                                        podeGerenciar={podeGerenciar}
                                                    />

                                                    <SetoresLojaButton
                                                        lojaId={loja.id}
                                                        podeGerenciar={podeGerenciar}
                                                    />

                                                    <AlterarStatusLojaButton
                                                        lojaId={loja.id}
                                                        ativo={Boolean(loja.ativo)}
                                                    />
                                                </div>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            </>
                        )}
                    </div>
                </div>
            </div>
        </main>
    );
}