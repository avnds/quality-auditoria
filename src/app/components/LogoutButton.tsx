"use client";

import { registrosDoUsuarioOffline } from "@/lib/offline/registro-auditoria";
import { bloquearAcessoOffline } from "@/lib/offline/bloquear-acesso";

import { useState } from "react";
import { useRouter } from "next/navigation";

export default function LogoutButton({ usuarioId }: { usuarioId: string }) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);

    async function handleLogout() {
        setLoading(true);
        const chaveLogout = "quality:logout:" + usuarioId;
        const prazo = String(Date.now() + 120000);

        try {
            localStorage.setItem(chaveLogout, prazo);
            const pendencias = await registrosDoUsuarioOffline(usuarioId);
            if ((pendencias.respostas || pendencias.evidencias) && !window.confirm(`Existem ${pendencias.respostas} resposta(s) e ${pendencias.evidencias} fotografia(s) pendentes. Sair e descartar os dados não sincronizados?`)) {
                setLoading(false);
                return;
            }
            localStorage.setItem(chaveLogout, String(Date.now() + 120000));
            const response = await fetch("/api/auth/logout", {
                method: "POST",
            });

            if (!response.ok) {
                throw new Error("Falha ao realizar logout.");
            }

            await bloquearAcessoOffline();
            try {
                await registrosDoUsuarioOffline(usuarioId, true);
            } catch (erroLocal) {
                console.error("Não foi possível limpar os registros locais:", erroLocal);
                window.alert("Sessão encerrada, mas não foi possível limpar os dados locais. O acesso offline foi bloqueado.");
            }
            router.push("/login");
            router.refresh();
        } catch (error) {
            console.error("Erro ao sair:", error);
            setLoading(false);
        } finally {
            localStorage.removeItem(chaveLogout);
            window.dispatchEvent(new Event("quality:offline:tentar-novamente"));
        }
    }

    return (
        <button
            type="button"
            onClick={handleLogout}
            disabled={loading}
            className="rounded-lg bg-[#c22a2e] px-5 py-3 font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60"
        >
            {loading ? "Saindo..." : "Sair"}
        </button>
    );
}