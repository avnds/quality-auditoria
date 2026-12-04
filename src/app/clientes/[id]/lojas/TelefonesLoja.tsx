"use client";

import { useEffect, useState } from "react";

type Telefone = {
    id: string;
    loja_id: string;
    numero: string;
    tipo: string | null;
    principal: number;
};

type TelefonesLojaProps = {
    lojaId: string;
    podeGerenciar: boolean;
    onChanged?: () => void;
};

export default function TelefonesLoja({
    lojaId,
    podeGerenciar,
    onChanged,
}: TelefonesLojaProps) {
    const [telefones, setTelefones] = useState<Telefone[]>([]);
    const [carregando, setCarregando] = useState(true);

    const [numero, setNumero] = useState("");
    const [tipo, setTipo] = useState("");
    const [principal, setPrincipal] = useState(false);

    const [editandoId, setEditandoId] = useState<string | null>(null);
    const [numeroEdicao, setNumeroEdicao] = useState("");
    const [tipoEdicao, setTipoEdicao] = useState("");
    const [principalEdicao, setPrincipalEdicao] = useState(false);

    const [salvando, setSalvando] = useState(false);
    const [excluindoId, setExcluindoId] = useState<string | null>(null);

    const [erro, setErro] = useState("");
    const [sucesso, setSucesso] = useState("");

    async function carregarTelefones() {
        try {
            setErro("");

            const response = await fetch(
                `/api/telefones?loja_id=${lojaId}`
            );

            const dados = await response.json();

            if (!response.ok) {
                setErro(
                    dados.message ??
                    "Não foi possível carregar os telefones."
                );
                return;
            }

            setTelefones(dados.telefones ?? []);
        } catch (error) {
            console.error("Erro ao carregar telefones:", error);
            setErro("Não foi possível carregar os telefones.");
        } finally {
            setCarregando(false);
        }
    }

    useEffect(() => {
        carregarTelefones();
    }, [lojaId]);

    function validarNumero(valor: string) {
        const numeroLimpo = valor.replace(/\D/g, "");

        if (!numeroLimpo) {
            return "Informe o número do telefone.";
        }

        if (numeroLimpo.length < 10 || numeroLimpo.length > 11) {
            return "Informe um telefone válido com DDD.";
        }

        return "";
    }

    async function handleAdicionar() {
        setErro("");
        setSucesso("");

        const erroNumero = validarNumero(numero);

        if (erroNumero) {
            setErro(erroNumero);
            return;
        }

        setSalvando(true);

        try {
            const response = await fetch("/api/telefones", {
                method: "POST",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    loja_id: lojaId,
                    numero: numero.trim(),
                    tipo: tipo || null,
                    principal,
                }),
            });

            const dados = await response.json();

            if (!response.ok) {
                setErro(
                    dados.message ??
                    "Não foi possível cadastrar o telefone."
                );
                return;
            }

            setNumero("");
            setTipo("");
            setPrincipal(false);

            await carregarTelefones();
            onChanged?.();

            setSucesso("Telefone cadastrado com sucesso.");
        } catch (error) {
            console.error("Erro ao cadastrar telefone:", error);
            setErro("Não foi possível cadastrar o telefone.");
        } finally {
            setSalvando(false);
        }
    }

    function iniciarEdicao(telefone: Telefone) {
        setErro("");
        setSucesso("");

        setEditandoId(telefone.id);
        setNumeroEdicao(telefone.numero);
        setTipoEdicao(telefone.tipo ?? "");
        setPrincipalEdicao(telefone.principal === 1);
    }

    function cancelarEdicao() {
        setEditandoId(null);
        setNumeroEdicao("");
        setTipoEdicao("");
        setPrincipalEdicao(false);
    }

    async function handleEditar() {
        if (!editandoId) {
            return;
        }

        setErro("");
        setSucesso("");

        const erroNumero = validarNumero(numeroEdicao);

        if (erroNumero) {
            setErro(erroNumero);
            return;
        }

        setSalvando(true);

        try {
            const response = await fetch(
                `/api/telefones/${editandoId}`,
                {
                    method: "PUT",
                    headers: {
                        "Content-Type": "application/json",
                    },
                    body: JSON.stringify({
                        numero: numeroEdicao.trim(),
                        tipo: tipoEdicao || null,
                        principal: principalEdicao,
                    }),
                }
            );

            const dados = await response.json();

            if (!response.ok) {
                setErro(
                    dados.message ??
                    "Não foi possível atualizar o telefone."
                );
                return;
            }

            cancelarEdicao();

            await carregarTelefones();
            onChanged?.();

            setSucesso("Telefone atualizado com sucesso.");
        } catch (error) {
            console.error("Erro ao atualizar telefone:", error);
            setErro("Não foi possível atualizar o telefone.");
        } finally {
            setSalvando(false);
        }
    }

    async function handleExcluir(telefone: Telefone) {
        setErro("");
        setSucesso("");

        const confirmar = window.confirm(
            `Deseja realmente excluir o telefone ${telefone.numero}?`
        );

        if (!confirmar) {
            return;
        }

        setExcluindoId(telefone.id);

        try {
            const response = await fetch(
                `/api/telefones/${telefone.id}`,
                {
                    method: "DELETE",
                }
            );

            const dados = await response.json();

            if (!response.ok) {
                setErro(
                    dados.message ??
                    "Não foi possível excluir o telefone."
                );
                return;
            }

            if (editandoId === telefone.id) {
                cancelarEdicao();
            }

            await carregarTelefones();
            onChanged?.();

            setSucesso("Telefone excluído com sucesso.");
        } catch (error) {
            console.error("Erro ao excluir telefone:", error);
            setErro("Não foi possível excluir o telefone.");
        } finally {
            setExcluindoId(null);
        }
    }

    return (
        <section className="mt-8 rounded-2xl border border-ui-border bg-surface shadow-sm">
            <div className="border-b border-ui-border px-5 py-4 sm:px-6">
                <h2 className="text-lg font-semibold text-heading">
                    Telefones
                </h2>

                <p className="mt-1 text-sm text-muted-text">
                    Telefones de contato desta loja.
                </p>
            </div>

            <div className="space-y-5 p-5 sm:p-6">
                {podeGerenciar && (
                    <div className="rounded-xl border border-ui-border bg-muted-surface p-4">
                        <h3 className="mb-4 text-sm font-semibold text-heading">
                            Adicionar telefone
                        </h3>

                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                            <div className="sm:col-span-2">
                                <label className="mb-1 block text-sm font-semibold text-foreground">
                                    Número *
                                </label>

                                <input
                                    type="text"
                                    value={numero}
                                    onChange={(e) =>
                                        setNumero(e.target.value)
                                    }
                                    disabled={salvando}
                                    placeholder="(85) 99999-9999"
                                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-2 focus:ring-[#12223f]/10 disabled:bg-muted-surface"
                                />
                            </div>

                            <div>
                                <label className="mb-1 block text-sm font-semibold text-foreground">
                                    Tipo
                                </label>

                                <select
                                    value={tipo}
                                    onChange={(e) =>
                                        setTipo(e.target.value)
                                    }
                                    disabled={salvando}
                                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-2 focus:ring-[#12223f]/10 disabled:bg-muted-surface"
                                >
                                    <option value="">
                                        Selecione
                                    </option>
                                    <option value="Celular">
                                        Celular
                                    </option>
                                    <option value="WhatsApp">
                                        WhatsApp
                                    </option>
                                    <option value="Fixo">
                                        Fixo
                                    </option>
                                </select>
                            </div>
                        </div>

                        <div className="mt-4 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
                            <label className="flex items-center gap-2 text-sm text-foreground">
                                <input
                                    type="checkbox"
                                    checked={principal}
                                    onChange={(e) =>
                                        setPrincipal(e.target.checked)
                                    }
                                    disabled={salvando}
                                    className="h-4 w-4 rounded border-ui-border"
                                />

                                Telefone principal
                            </label>

                            <button
                                type="button"
                                onClick={handleAdicionar}
                                disabled={salvando}
                                className="w-full rounded-lg bg-[#12223f] px-5 py-3 font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                            >
                                {salvando
                                    ? "Salvando..."
                                    : "Adicionar telefone"}
                            </button>
                        </div>
                    </div>
                )}

                {erro && (
                    <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm text-red-700 dark:text-red-300">
                        {erro}
                    </div>
                )}

                {sucesso && (
                    <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950 px-4 py-3 text-sm text-green-700 dark:text-green-300">
                        {sucesso}
                    </div>
                )}

                {carregando ? (
                    <p className="text-sm text-muted-text">
                        Carregando telefones...
                    </p>
                ) : telefones.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-ui-border px-5 py-8 text-center">
                        <p className="text-sm font-medium text-muted-text">
                            Nenhum telefone cadastrado.
                        </p>
                    </div>
                ) : (
                    <div className="space-y-3">
                        {telefones.map((telefone) => {
                            const editando =
                                editandoId === telefone.id;

                            return (
                                <div
                                    key={telefone.id}
                                    className="rounded-xl border border-ui-border px-4 py-4"
                                >
                                    {editando ? (
                                        <div className="space-y-4">
                                            <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                                                <div className="sm:col-span-2">
                                                    <label className="mb-1 block text-sm font-semibold text-foreground">
                                                        Número *
                                                    </label>

                                                    <input
                                                        type="text"
                                                        value={
                                                            numeroEdicao
                                                        }
                                                        onChange={(e) =>
                                                            setNumeroEdicao(
                                                                e.target.value
                                                            )
                                                        }
                                                        disabled={salvando}
                                                        className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-2 focus:ring-[#12223f]/10 disabled:bg-muted-surface"
                                                    />
                                                </div>

                                                <div>
                                                    <label className="mb-1 block text-sm font-semibold text-foreground">
                                                        Tipo
                                                    </label>

                                                    <select
                                                        value={
                                                            tipoEdicao
                                                        }
                                                        onChange={(e) =>
                                                            setTipoEdicao(
                                                                e.target
                                                                    .value
                                                            )
                                                        }
                                                        disabled={
                                                            salvando
                                                        }
                                                        className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-2 focus:ring-[#12223f]/10 disabled:bg-muted-surface"
                                                    >
                                                        <option value="">
                                                            Selecione
                                                        </option>
                                                        <option value="Celular">
                                                            Celular
                                                        </option>
                                                        <option value="WhatsApp">
                                                            WhatsApp
                                                        </option>
                                                        <option value="Fixo">
                                                            Fixo
                                                        </option>
                                                    </select>
                                                </div>
                                            </div>

                                            <label className="flex items-center gap-2 text-sm text-foreground">
                                                <input
                                                    type="checkbox"
                                                    checked={
                                                        principalEdicao
                                                    }
                                                    onChange={(e) =>
                                                        setPrincipalEdicao(
                                                            e.target
                                                                .checked
                                                        )
                                                    }
                                                    disabled={salvando}
                                                    className="h-4 w-4 rounded border-ui-border"
                                                />

                                                Telefone principal
                                            </label>

                                            <div className="flex flex-wrap gap-4">
                                                <button
                                                    type="button"
                                                    onClick={
                                                        handleEditar
                                                    }
                                                    disabled={salvando}
                                                    className="text-sm font-semibold text-heading hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                                                >
                                                    {salvando
                                                        ? "Salvando..."
                                                        : "Salvar"}
                                                </button>

                                                <button
                                                    type="button"
                                                    onClick={
                                                        cancelarEdicao
                                                    }
                                                    disabled={salvando}
                                                    className="text-sm font-semibold text-muted-text hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                                                >
                                                    Cancelar
                                                </button>
                                            </div>
                                        </div>
                                    ) : (
                                        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
                                            <div>
                                                <div className="flex flex-wrap items-center gap-2">
                                                    <span className="font-semibold text-foreground">
                                                        {
                                                            telefone.numero
                                                        }
                                                    </span>

                                                    {telefone.tipo && (
                                                        <span className="rounded-full bg-muted-surface px-2.5 py-1 text-xs font-medium text-muted-text">
                                                            {
                                                                telefone.tipo
                                                            }
                                                        </span>
                                                    )}

                                                    {telefone.principal ===
                                                        1 && (
                                                            <span className="rounded-full bg-green-100 dark:bg-green-950 px-2.5 py-1 text-xs font-semibold text-green-700 dark:text-green-300">
                                                                Principal
                                                            </span>
                                                        )}
                                                </div>
                                            </div>

                                            {podeGerenciar && (
                                                <div className="flex flex-wrap items-center gap-4">
                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            iniciarEdicao(
                                                                telefone
                                                            )
                                                        }
                                                        disabled={
                                                            salvando ||
                                                            excluindoId !==
                                                            null
                                                        }
                                                        className="text-sm font-semibold text-heading hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                                                    >
                                                        Editar
                                                    </button>

                                                    <button
                                                        type="button"
                                                        onClick={() =>
                                                            handleExcluir(
                                                                telefone
                                                            )
                                                        }
                                                        disabled={
                                                            salvando ||
                                                            excluindoId !==
                                                            null
                                                        }
                                                        className="text-sm font-semibold text-red-600 dark:text-red-300 hover:underline disabled:cursor-not-allowed disabled:opacity-50"
                                                    >
                                                        {excluindoId ===
                                                            telefone.id
                                                            ? "Excluindo..."
                                                            : "Excluir"}
                                                    </button>
                                                </div>
                                            )}
                                        </div>
                                    )}
                                </div>
                            );
                        })}
                    </div>
                )}
            </div>
        </section>
    );
}