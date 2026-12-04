"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";

type Usuario = {
    id: string;
    nome: string;
    email: string;
    perfil: string;
    ativo: number;
};





type EditarUsuarioFormProps = {
    usuario: Usuario;
};

export default function EditarUsuarioForm({
    usuario,
}: EditarUsuarioFormProps) {

    const router = useRouter();
    const [nome, setNome] = useState(usuario.nome);
    const [email, setEmail] = useState(usuario.email);
    const [perfil, setPerfil] = useState(usuario.perfil);
    const [ativo, setAtivo] = useState(String(usuario.ativo));

    const [salvando, setSalvando] = useState(false);
    const [mensagem, setMensagem] = useState("");
    const [erro, setErro] = useState("");

    async function handleSubmit() {
        setSalvando(true);
        setMensagem("");
        setErro("");

        try {
            const response = await fetch(`/api/usuarios/${usuario.id}`, {
                method: "PATCH",
                headers: {
                    "Content-Type": "application/json",
                },
                body: JSON.stringify({
                    nome,
                    email,
                    perfil,
                    ativo: Number(ativo),
                }),
            });

            const dados = await response.json();

            if (!response.ok) {
                setErro(dados.message ?? "Não foi possível salvar as alterações.");
                return;
            }

            setMensagem("Alterações salvas com sucesso.");

            router.push("/usuarios");
        } catch (error) {
            console.error("Erro ao salvar usuário:", error);
            setErro("Não foi possível salvar as alterações.");
        } finally {
            setSalvando(false);
        }
    }
    return (
        <div className="space-y-6">
            <div>
                <label
                    htmlFor="nome"
                    className="mb-2 block text-sm font-semibold text-foreground"
                >
                    Nome
                </label>

                <input
                    id="nome"
                    type="text"
                    value={nome}
                    onChange={(event) => setNome(event.target.value)}
                    className="w-full rounded-lg border border-ui-border px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-1 focus:ring-[#12223f]"
                    placeholder="Nome do usuário"
                />
            </div>

            <div>
                <label
                    htmlFor="email"
                    className="mb-2 block text-sm font-semibold text-foreground"
                >
                    E-mail
                </label>

                <input
                    id="email"
                    type="email"
                    value={email}
                    onChange={(event) => setEmail(event.target.value)}
                    className="w-full rounded-lg border border-ui-border px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-1 focus:ring-[#12223f]"
                    placeholder="E-mail do usuário"
                />
            </div>

            <div>
                <label
                    htmlFor="perfil"
                    className="mb-2 block text-sm font-semibold text-foreground"
                >
                    Perfil
                </label>

                <select
                    id="perfil"
                    value={perfil}
                    onChange={(event) => setPerfil(event.target.value)}
                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-1 focus:ring-[#12223f]"
                >
                    <option value="CONSULTOR">
                        Consultor
                    </option>

                    <option value="SUPERVISORA">
                        Supervisora
                    </option>
                </select>
            </div>

            <div>
                <label
                    htmlFor="status"
                    className="mb-2 block text-sm font-semibold text-foreground"
                >
                    Status
                </label>

                <select
                    id="status"
                    value={ativo}
                    onChange={(event) => setAtivo(event.target.value)}
                    className="w-full rounded-lg border border-ui-border bg-surface px-4 py-3 outline-none transition focus:border-[#12223f] focus:ring-1 focus:ring-[#12223f]"
                >
                    <option value="1">
                        Ativo
                    </option>

                    <option value="0">
                        Inativo
                    </option>
                </select>
            </div>
            {mensagem && (
                <div className="rounded-lg border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950 px-4 py-3 text-sm font-medium text-green-700 dark:text-green-300">
                    {mensagem}
                </div>
            )}

            {erro && (
                <div className="rounded-lg border border-red-200 dark:border-red-800 bg-red-50 dark:bg-red-950 px-4 py-3 text-sm font-medium text-red-700 dark:text-red-300">
                    {erro}
                </div>
            )}

            <div className="flex justify-end gap-3 border-t border-ui-border pt-6">
                <button
                    type="button"
                    onClick={() => router.push("/usuarios")}
                    className="rounded-lg border border-ui-border px-5 py-3 font-semibold text-foreground transition hover:bg-muted-surface"
                >
                    Cancelar
                </button>

                <button
                    type="button"
                    onClick={handleSubmit}
                    disabled={salvando}
                    className="rounded-lg bg-[#12223f] px-5 py-3 font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
                >
                    {salvando ? "Salvando..." : "Salvar alterações"}
                </button>
            </div>
        </div>
    );
}