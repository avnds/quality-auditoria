"use client";

import { useState } from "react";
import NovoSetorButton from "./NovoSetorButton";
import EditarSetorButton from "./EditarSetorButton";
import AlterarStatusSetorButton from "./AlterarStatusSetorButton";

type Setor = {
    id: string;
    nome: string;
    descricao: string | null;
    ativo: boolean;
};

type SetoresTableProps = {
    setores: Setor[];
    podeGerenciar: boolean;
};

export default function SetoresTable({
    setores: setoresIniciais,
    podeGerenciar,
}: SetoresTableProps) {
    const [setores] = useState(setoresIniciais);

    function atualizarLista() {
        window.location.reload();
    }

    return (
        <div className="space-y-6">
            {podeGerenciar && (
                <div className="flex justify-end">
                    <NovoSetorButton onCreated={atualizarLista} />
                </div>
            )}

            {/* Desktop */}
            <div className="hidden overflow-hidden rounded-2xl border border-ui-border/80 bg-surface shadow-sm md:block">
                <table className="w-full">
                    <thead>
                        <tr className="border-b border-ui-border bg-muted-surface">
                            <th className="px-6 py-4 text-left text-sm font-semibold text-heading">
                                Setor
                            </th>

                            <th className="px-6 py-4 text-left text-sm font-semibold text-heading">
                                Descrição
                            </th>

                            <th className="px-6 py-4 text-center text-sm font-semibold text-heading">
                                Status
                            </th>

                            {podeGerenciar && (
                                <th className="px-6 py-4 text-right text-sm font-semibold text-heading">
                                    Ações
                                </th>
                            )}
                        </tr>
                    </thead>

                    <tbody>
                        {setores.length === 0 ? (
                            <tr>
                                <td
                                    colSpan={podeGerenciar ? 4 : 3}
                                    className="px-6 py-12 text-center text-sm text-muted-text"
                                >
                                    Nenhum setor cadastrado.
                                </td>
                            </tr>
                        ) : (
                            setores.map((setor) => (
                                <tr
                                    key={setor.id}
                                    className="border-b border-ui-border last:border-b-0"
                                >
                                    <td className="px-6 py-4">
                                        <span className="font-medium text-foreground">
                                            {setor.nome}
                                        </span>
                                    </td>

                                    <td className="px-6 py-4 text-sm text-muted-text">
                                        {setor.descricao || "—"}
                                    </td>

                                    <td className="px-6 py-4 text-center">
                                        <span
                                            className={`inline-flex rounded-full px-3 py-1 text-xs font-semibold ${
                                                setor.ativo
                                                    ? "bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300"
                                                    : "bg-muted-surface text-muted-text"
                                            }`}
                                        >
                                            {setor.ativo
                                                ? "Ativo"
                                                : "Inativo"}
                                        </span>
                                    </td>

                                    {podeGerenciar && (
                                        <td className="px-6 py-4">
                                            <div className="flex justify-end gap-2">
                                                <EditarSetorButton
                                                    setor={setor}
                                                    onChanged={
                                                        atualizarLista
                                                    }
                                                />

                                                <AlterarStatusSetorButton
                                                    setorId={setor.id}
                                                    ativo={setor.ativo}
                                                    nome={setor.nome}
                                                    onChanged={
                                                        atualizarLista
                                                    }
                                                />
                                            </div>
                                        </td>
                                    )}
                                </tr>
                            ))
                        )}
                    </tbody>
                </table>
            </div>

            {/* Mobile */}
            <div className="space-y-3 md:hidden">
                {setores.length === 0 ? (
                    <div className="rounded-2xl border border-ui-border/80 bg-surface px-5 py-12 text-center text-sm text-muted-text shadow-sm">
                        Nenhum setor cadastrado.
                    </div>
                ) : (
                    setores.map((setor) => (
                        <div
                            key={setor.id}
                            className="rounded-2xl border border-ui-border/80 bg-surface p-5 shadow-sm"
                        >
                            <div className="flex items-start justify-between gap-3">
                                <div className="min-w-0">
                                    <h3 className="break-words font-semibold text-foreground">
                                        {setor.nome}
                                    </h3>

                                    <p className="mt-2 break-words text-sm text-muted-text">
                                        {setor.descricao || "Sem descrição"}
                                    </p>
                                </div>

                                <span
                                    className={`shrink-0 rounded-full px-3 py-1 text-xs font-semibold ${
                                        setor.ativo
                                            ? "bg-green-100 dark:bg-green-950 text-green-700 dark:text-green-300"
                                            : "bg-muted-surface text-muted-text"
                                    }`}
                                >
                                    {setor.ativo
                                        ? "Ativo"
                                        : "Inativo"}
                                </span>
                            </div>

                            {podeGerenciar && (
                                <div className="mt-4 flex flex-wrap gap-4 border-t border-ui-border pt-4">
                                    <EditarSetorButton
                                        setor={setor}
                                        onChanged={atualizarLista}
                                    />

                                    <AlterarStatusSetorButton
                                        setorId={setor.id}
                                        ativo={setor.ativo}
                                        nome={setor.nome}
                                        onChanged={atualizarLista}
                                    />
                                </div>
                            )}
                        </div>
                    ))
                )}
            </div>
        </div>
    );
}