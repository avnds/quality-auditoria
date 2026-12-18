"use client";

import { useEffect, useState } from "react";

type Setor = {
    id: string;
    nome: string;
    descricao: string | null;
    ativo: boolean;
    associado: boolean;
    gerente_setor_nome: string | null;
    encarregado_nome: string | null;
};

type SetoresLojaProps = {
    lojaId: string;
    podeGerenciar: boolean;
};

export default function SetoresLoja({
    lojaId,
    podeGerenciar,
}: SetoresLojaProps) {
    const [setores, setSetores] = useState<Setor[]>([]);
    const [carregando, setCarregando] = useState(true);
    const [salvando, setSalvando] = useState(false);
    const [erro, setErro] = useState("");
    const [mensagem, setMensagem] = useState("");

    async function carregarSetores() {
        setErro("");
        setCarregando(true);

        try {
            const response = await fetch(
                `/api/lojas/${lojaId}/setores`
            );

            const data = await response.json();

            if (!response.ok) {
                setErro(
                    data.message ||
                        "Não foi possível consultar os setores."
                );
                return;
            }

            setSetores(data.setores);
        } catch {
            setErro(
                "Não foi possível consultar os setores. Tente novamente."
            );
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => {
        carregarSetores();
    }, [lojaId]);

    function alternarSetor(setorId: string) {
        setSetores((setoresAtuais) =>
            setoresAtuais.map((setor) =>
                setor.id === setorId
                    ? {
                          ...setor,
                          associado: !setor.associado,
                      }
                    : setor
            )
        );

        setMensagem("");
        setErro("");
    }

    function alterarResponsavel(setorId: string, campo: "gerente_setor_nome" | "encarregado_nome", valor: string) {
        setSetores(atual => atual.map(setor => setor.id === setorId ? { ...setor, [campo]: valor } : setor));
        setMensagem("");
        setErro("");
    }

    async function salvarSetores() {
        setErro("");
        setMensagem("");
        setSalvando(true);

        try {
            const setorIds = setores
                .filter((setor) => setor.associado)
                .map((setor) => setor.id);

            const response = await fetch(
                `/api/lojas/${lojaId}/setores`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        setorIds,
                        responsaveis: setores.filter(setor => setor.associado).map(setor => ({
                            setorId: setor.id,
                            gerente_setor_nome: setor.gerente_setor_nome ?? "",
                            encarregado_nome: setor.encarregado_nome ?? "",
                        })),
                    }),
                }
            );

            const data = await response.json();

            if (!response.ok) {
                setErro(
                    data.message ||
                        "Não foi possível salvar os setores."
                );
                return;
            }

            setMensagem("Setores atualizados com sucesso.");
            await carregarSetores();
        } catch {
            setErro(
                "Não foi possível salvar os setores. Tente novamente."
            );
        } finally {
            setSalvando(false);
        }
    }

    if (carregando) {
        return (
            <div className="rounded-2xl border border-ui-border/80 bg-surface p-5 shadow-sm">
                <p className="text-sm text-muted-text">
                    Carregando setores...
                </p>
            </div>
        );
    }

    return (
        <div className="rounded-2xl border border-ui-border/80 bg-surface p-5 shadow-sm">
            <div className="mb-5">
                <h3 className="text-lg font-bold text-heading">
                    Setores da loja
                </h3>

                <p className="mt-1 text-sm text-muted-text">
                    {podeGerenciar
                        ? "Selecione os setores da loja e cadastre seus responsáveis."
                        : "Setores configurados para esta loja."}
                </p>
            </div>

            {erro && (
                <div className="mb-4 rounded-xl border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                    {erro}
                </div>
            )}

            {mensagem && (
                <div className="mb-4 rounded-xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950 px-4 py-3 text-sm text-green-700 dark:text-green-300">
                    {mensagem}
                </div>
            )}

            {setores.length === 0 ? (
                <div className="rounded-xl bg-muted-surface px-4 py-6 text-center text-sm text-muted-text">
                    Nenhum setor ativo cadastrado.
                </div>
            ) : (
                <div className="space-y-3">
                    {setores.map((setor) => (
                        <div
                            key={setor.id}
                            className={`rounded-xl border px-4 py-3 transition ${
                                podeGerenciar ? "hover:bg-muted-surface" : ""
                            } ${
                                setor.associado
                                    ? "border-[#12223f]/20 bg-muted-surface"
                                    : "border-ui-border"
                            }`}
                        >
                            <label className={`flex items-center gap-3 ${podeGerenciar ? "cursor-pointer" : "cursor-default"}`}>
                            <input
                                type="checkbox"
                                checked={setor.associado}
                                onChange={() =>
                                    alternarSetor(setor.id)
                                }
                                disabled={
                                    !podeGerenciar || salvando
                                }
                                className="h-4 w-4 accent-[#12223f]"
                            />

                            <div className="min-w-0">
                                <p className="text-sm font-semibold text-foreground">
                                    {setor.nome}
                                </p>

                                {setor.descricao && (
                                    <p className="mt-0.5 text-xs text-muted-text">
                                        {setor.descricao}
                                    </p>
                                )}
                            </div>
                            </label>
                            {setor.associado && (
                                <div className="mt-3 grid gap-3 border-t border-ui-border pt-3 sm:grid-cols-2">
                                    {([
                                        ["gerente_setor_nome", "Gerente do setor"],
                                        ["encarregado_nome", "Encarregado do setor"],
                                    ] as const).map(([campo, titulo]) => (
                                        <div key={campo}>
                                            <label htmlFor={`${setor.id}-${campo}`} className="mb-1 block text-xs font-semibold text-muted-text">{titulo}</label>
                                            {podeGerenciar ? (
                                                <input
                                                    id={`${setor.id}-${campo}`}
                                                    type="text"
                                                    value={setor[campo] ?? ""}
                                                    onChange={event => alterarResponsavel(setor.id, campo, event.target.value)}
                                                    maxLength={200}
                                                    disabled={salvando}
                                                    placeholder="Nome do responsável"
                                                    className="w-full rounded-lg border border-ui-border bg-surface px-3 py-2.5 text-sm text-foreground outline-none focus:ring-2 focus:ring-[#22365b]/30"
                                                />
                                            ) : (
                                                <p className="text-sm text-foreground break-words">{setor[campo] || "Não informado"}</p>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            )}
                        </div>
                    ))}
                </div>
            )}

            {podeGerenciar && setores.length > 0 && (
                <div className="mt-5 flex justify-end">
                    <button
                        type="button"
                        onClick={salvarSetores}
                        disabled={salvando}
                        className="rounded-xl bg-[#c22a2e] px-5 py-3 text-sm font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-50"
                    >
                        {salvando
                            ? "Salvando..."
                            : "Salvar Setores"}
                    </button>
                </div>
            )}
        </div>
    );
}