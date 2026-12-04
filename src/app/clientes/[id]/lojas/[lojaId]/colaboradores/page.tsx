import Link from "next/link";
import { redirect } from "next/navigation";
import db from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/current-user";
import { temPermissao } from "@/lib/auth/authorization";
import ColaboradoresManager from "./ColaboradoresManager";

type PageProps = {
    params: Promise<{ id: string; lojaId: string }>;
};

export default async function ColaboradoresPage({ params }: PageProps) {
    const usuario = await getCurrentUser();

    if (!usuario) {
        redirect("/login");
    }

    const permitido = await temPermissao(usuario.id, "colaboradores.visualizar");

    if (!permitido) {
        return (
            <main className="min-h-screen bg-muted-surface p-8">
                <div className="mx-auto max-w-5xl rounded-2xl border border-red-200 dark:border-red-800 bg-surface p-8 shadow-sm">
                    <h1 className="text-xl font-semibold text-[#c22a2e] dark:text-red-300">Acesso não permitido</h1>
                    <p className="mt-2 text-muted-text">Você não possui permissão para visualizar colaboradores.</p>
                </div>
            </main>
        );
    }

    const { id: clienteId, lojaId } = await params;

    let lojaResult;

    if (usuario.perfil === "MASTER" || usuario.perfil === "SUPERVISORA") {
        lojaResult = await db.execute({
            sql: `
                SELECT l.id, l.nome, l.cliente_id, c.nome_fantasia
                FROM lojas l
                INNER JOIN clientes c ON c.id = l.cliente_id
                WHERE l.id = ? AND l.cliente_id = ?
                LIMIT 1
            `,
            args: [lojaId, clienteId],
        });
    } else {
        lojaResult = await db.execute({
            sql: `
                SELECT l.id, l.nome, l.cliente_id, c.nome_fantasia
                FROM lojas l
                INNER JOIN clientes c ON c.id = l.cliente_id
                INNER JOIN usuario_lojas ul ON ul.loja_id = l.id
                WHERE l.id = ? AND l.cliente_id = ? AND ul.usuario_id = ?
                LIMIT 1
            `,
            args: [lojaId, clienteId, usuario.id],
        });
    }

    if (lojaResult.rows.length === 0) {
        redirect("/clientes");
    }

    const loja = lojaResult.rows[0];
    const podeGerenciar = await temPermissao(usuario.id, "colaboradores.visualizar");
    const podeAlterarStatus =
        (usuario.perfil === "MASTER" || usuario.perfil === "SUPERVISORA") &&
        await temPermissao(usuario.id, "colaboradores.gerenciar");

    return (
        <main className="min-h-screen bg-muted-surface p-6 sm:p-8">
            <div className="mx-auto max-w-5xl">
                <div className="mb-6">
                    <Link
                        href={`/clientes/${clienteId}/lojas`}
                        className="inline-flex items-center rounded-lg border border-ui-border bg-surface px-4 py-2 text-sm font-semibold text-foreground transition hover:bg-muted-surface"
                    >
                        ← Voltar para lojas
                    </Link>
                    <h1 className="mt-5 text-3xl font-bold text-heading">Colaboradores</h1>
                    <div className="mt-2 h-1 w-20 rounded-full bg-[#c22a2e]" />
                    <p className="mt-3 text-muted-text">
                        {String(loja.nome)} • {String(loja.nome_fantasia)}
                    </p>
                </div>

                {podeGerenciar ? (
                    <ColaboradoresManager lojaId={lojaId} lojaNome={String(loja.nome)} podeAlterarStatus={podeAlterarStatus} />
                ) : (
                    <div className="rounded-2xl border border-ui-border bg-surface p-6 shadow-sm">
                        <p className="text-sm text-muted-text">
                            Você possui acesso de consulta aos colaboradores desta loja.
                        </p>
                        <p className="mt-2 text-sm text-muted-text">
                            A edição e o cadastro são restritos à supervisão.
                        </p>
                    </div>
                )}
            </div>
        </main>
    );
}
