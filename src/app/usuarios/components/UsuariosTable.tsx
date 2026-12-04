"use client";

import { useRouter } from "next/navigation";

type Usuario = {
    id: string;
    nome: string;
    email: string;
    perfil: string;
    ativo: number;
};

type UsuariosTableProps = {
    usuarios: Usuario[];
};

export default function UsuariosTable({
    usuarios,
}: UsuariosTableProps) {
    const router = useRouter();

    if (usuarios.length === 0) {
        return (
            <div className="rounded-xl border border-ui-border bg-surface px-5 py-12 text-center text-muted-text">
                Nenhum usuário cadastrado.
            </div>
        );
    }

    return (
        <>
            {/* Desktop */}
            <div className="hidden overflow-hidden rounded-xl border border-ui-border md:block">
                <table className="w-full table-fixed">
                    <thead className="bg-muted-surface">
                        <tr className="text-left text-sm text-muted-text">
                            <th className="w-[22%] px-5 py-4 font-semibold">
                                Nome
                            </th>

                            <th className="w-[34%] px-5 py-4 font-semibold">
                                E-mail
                            </th>

                            <th className="w-[18%] px-5 py-4 font-semibold">
                                Perfil
                            </th>

                            <th className="w-[14%] px-5 py-4 font-semibold">
                                Status
                            </th>

                            <th className="w-[12%] px-5 py-4 text-right font-semibold">
                                Ações
                            </th>
                        </tr>
                    </thead>

                    <tbody>
                        {usuarios.map((usuario) => (
                            <tr
                                key={usuario.id}
                                className="border-t border-ui-border"
                            >
                                <td className="px-5 py-4 font-medium text-foreground break-words">
                                    {usuario.nome}
                                </td>

                                <td className="px-5 py-4 text-muted-text break-all">
                                    {usuario.email}
                                </td>

                                <td className="px-5 py-4">
                                    <span className="inline-block rounded-full bg-muted-surface px-3 py-1 text-xs font-semibold text-foreground">
                                        {usuario.perfil}
                                    </span>
                                </td>

                                <td className="px-5 py-4">
                                    <span
                                        className={
                                            usuario.ativo === 1
                                                ? "inline-block rounded-full bg-green-100 dark:bg-green-950 px-3 py-1 text-xs font-semibold text-green-700 dark:text-green-300"
                                                : "inline-block rounded-full bg-red-100 dark:bg-red-950 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300"
                                        }
                                    >
                                        {usuario.ativo === 1
                                            ? "Ativo"
                                            : "Inativo"}
                                    </span>
                                </td>

                                <td className="px-5 py-4 text-right">
                                    <div className="flex items-center justify-end gap-4">
                                        <button
                                            type="button"
                                            onClick={() =>
                                                router.push(
                                                    `/usuarios/${usuario.id}`
                                                )
                                            }
                                            className="text-sm font-semibold text-heading hover:underline"
                                        >
                                            Editar
                                        </button>

                                        {usuario.perfil === "CONSULTOR" && (
                                            <button
                                                type="button"
                                                onClick={() =>
                                                    router.push(
                                                        `/usuarios/${usuario.id}/autorizacoes`
                                                    )
                                                }
                                                className="text-sm font-semibold text-[#c22a2e] dark:text-red-300 hover:underline"
                                            >
                                                Autorizações
                                            </button>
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
                {usuarios.map((usuario) => (
                    <div
                        key={usuario.id}
                        className="rounded-xl border border-ui-border bg-surface p-4 shadow-sm"
                    >
                        <div className="min-w-0">
                            <p className="font-semibold text-foreground break-words">
                                {usuario.nome}
                            </p>

                            <p className="mt-1 text-sm text-muted-text break-all">
                                {usuario.email}
                            </p>
                        </div>

                        <div className="mt-4 flex flex-wrap items-center gap-2">
                            <span className="rounded-full bg-muted-surface px-3 py-1 text-xs font-semibold text-foreground">
                                {usuario.perfil}
                            </span>

                            <span
                                className={
                                    usuario.ativo === 1
                                        ? "rounded-full bg-green-100 dark:bg-green-950 px-3 py-1 text-xs font-semibold text-green-700 dark:text-green-300"
                                        : "rounded-full bg-red-100 dark:bg-red-950 px-3 py-1 text-xs font-semibold text-red-700 dark:text-red-300"
                                }
                            >
                                {usuario.ativo === 1
                                    ? "Ativo"
                                    : "Inativo"}
                            </span>
                        </div>

                        <div className="mt-4 border-t border-ui-border pt-4">
                            <div className="mt-4 grid grid-cols-1 gap-2 border-t border-ui-border pt-4 sm:grid-cols-2">
                                <button
                                    type="button"
                                    onClick={() =>
                                        router.push(
                                            `/usuarios/${usuario.id}`
                                        )
                                    }
                                    className="w-full rounded-lg bg-[#12223f] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90"
                                >
                                    Editar usuário
                                </button>

                                {usuario.perfil === "CONSULTOR" && (
                                    <button
                                        type="button"
                                        onClick={() =>
                                            router.push(
                                                `/usuarios/${usuario.id}/autorizacoes`
                                            )
                                        }
                                        className="w-full rounded-lg bg-[#c22a2e] px-4 py-3 text-sm font-semibold text-white transition hover:opacity-90"
                                    >
                                        Autorizações
                                    </button>
                                )}
                            </div>
                        </div>
                    </div>
                ))}
            </div>
        </>
    );
}