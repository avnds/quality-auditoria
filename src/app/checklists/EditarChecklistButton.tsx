"use client";

import { useState } from "react";

type Setor = {
    id: string;
    nome: string;
};

type Checklist = {
    id: string;
    nome: string;
    descricao: string | null;
    setorId: string;
    setorNome: string;
};

type EditarChecklistButtonProps = {
    checklist: Checklist;
    setores: Setor[];
    onUpdated: () => void;
};

export default function EditarChecklistButton({
    checklist,
    setores,
    onUpdated,
}: EditarChecklistButtonProps) {
    const [aberto, setAberto] = useState(false);
    const [nome, setNome] = useState(checklist.nome);
    const [descricao, setDescricao] = useState(checklist.descricao || "");
    const [setorId, setSetorId] = useState(checklist.setorId);
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState("");

    function abrir() {
        setNome(checklist.nome);
        setDescricao(checklist.descricao || "");
        setSetorId(checklist.setorId);
        setErro("");
        setAberto(true);
    }

    function fechar() {
        if (salvando) return;

        setAberto(false);
        setErro("");
    }

    async function salvar(event: React.FormEvent<HTMLFormElement>) {
        event.preventDefault();

        setErro("");

        const nomeNormalizado = nome.trim();
        const setorNormalizado = setorId.trim();

        if (!nomeNormalizado) {
            setErro("O nome do checklist é obrigatório.");
            return;
        }

        if (!setorNormalizado) {
            setErro("Selecione um setor.");
            return;
        }

        try {
            setSalvando(true);

            const response = await fetch(
                `/api/checklists/${checklist.id}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        nome: nomeNormalizado,
                        descricao: descricao.trim(),
                        setor_id: setorNormalizado,
                    }),
                }
            );

            const data = await response.json();

            if (!response.ok) {
                setErro(
                    typeof data.message === "string"
                        ? data.message
                        : "Não foi possível atualizar o checklist."
                );
                return;
            }

            fechar();
            onUpdated();
        } catch (error) {
            console.error("Erro ao editar checklist:", error);
            setErro("Não foi possível atualizar o checklist.");
        } finally {
            setSalvando(false);
        }
    }

    return (
        <>
            <button
                type="button"
                onClick={abrir}
                className="rounded-lg border border-ui-border bg-surface px-3 py-2 text-sm font-medium text-heading transition hover:bg-muted-surface"
            >
                Editar
            </button>

            {aberto && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4">
                    <div
                        className="w-full max-w-lg rounded-2xl bg-surface shadow-xl"
                        role="dialog"
                        aria-modal="true"
                        aria-labelledby="editar-checklist-titulo"
                    >
                        <div className="border-b border-ui-border px-6 py-5">
                            <h2
                                id="editar-checklist-titulo"
                                className="text-xl font-bold text-heading"
                            >
                                Editar Checklist
                            </h2>

                            <p className="mt-1 text-sm text-muted-text">
                                Atualize as informações do checklist.
                            </p>
                        </div>

                        <form onSubmit={salvar}>
                            <div className="space-y-5 px-6 py-6">
                                {erro && (
                                    <div className="rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                                        {erro}
                                    </div>
                                )}

                                <div>
                                    <label
                                        htmlFor={`editar-checklist-nome-${checklist.id}`}
                                        className="mb-2 block text-sm font-medium text-foreground"
                                    >
                                        Nome
                                    </label>

                                    <input
                                        id={`editar-checklist-nome-${checklist.id}`}
                                        type="text"
                                        value={nome}
                                        onChange={(event) =>
                                            setNome(event.target.value)
                                        }
                                        maxLength={200}
                                        disabled={salvando}
                                        className="w-full rounded-xl border border-ui-border px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10 disabled:bg-muted-surface"
                                    />
                                </div>

                                <div>
                                    <label
                                        htmlFor={`editar-checklist-setor-${checklist.id}`}
                                        className="mb-2 block text-sm font-medium text-foreground"
                                    >
                                        Setor
                                    </label>

                                    <select
                                        id={`editar-checklist-setor-${checklist.id}`}
                                        value={setorId}
                                        onChange={(event) =>
                                            setSetorId(event.target.value)
                                        }
                                        disabled={salvando}
                                        className="w-full rounded-xl border border-ui-border bg-surface px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10 disabled:bg-muted-surface"
                                    >
                                        <option value="">
                                            Selecione um setor
                                        </option>

                                        {setores.map((setor) => (
                                            <option
                                                key={setor.id}
                                                value={setor.id}
                                            >
                                                {setor.nome}
                                            </option>
                                        ))}
                                    </select>
                                </div>

                                <div>
                                    <label
                                        htmlFor={`editar-checklist-descricao-${checklist.id}`}
                                        className="mb-2 block text-sm font-medium text-foreground"
                                    >
                                        Descrição
                                    </label>

                                    <textarea
                                        id={`editar-checklist-descricao-${checklist.id}`}
                                        value={descricao}
                                        onChange={(event) =>
                                            setDescricao(event.target.value)
                                        }
                                        maxLength={1000}
                                        rows={4}
                                        disabled={salvando}
                                        className="w-full resize-none rounded-xl border border-ui-border px-4 py-2.5 text-sm text-foreground outline-none transition focus:border-[#22365b] focus:ring-2 focus:ring-[#22365b]/10 disabled:bg-muted-surface"
                                    />
                                </div>
                            </div>

                            <div className="flex justify-end gap-3 border-t border-ui-border px-6 py-4">
                                <button
                                    type="button"
                                    onClick={fechar}
                                    disabled={salvando}
                                    className="rounded-xl border border-ui-border px-4 py-2.5 text-sm font-semibold text-foreground transition hover:bg-muted-surface disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    Cancelar
                                </button>

                                <button
                                    type="submit"
                                    disabled={salvando}
                                    className="rounded-xl bg-[#c22a2e] px-5 py-2.5 text-sm font-semibold text-white transition hover:bg-[#a92327] disabled:cursor-not-allowed disabled:opacity-60"
                                >
                                    {salvando
                                        ? "Salvando..."
                                        : "Salvar Alterações"}
                                </button>
                            </div>
                        </form>
                    </div>
                </div>
            )}
        </>
    );
}