"use client";

import { registrosDoUsuarioOffline as registrosV1 } from "@/lib/offline/registro-auditoria";
import { registrosDoUsuarioOffline as registrosV2 } from "@/lib/offline-v2/registro-auditoria";
import { bloquearAcessoOfflineV2 } from "@/lib/offline-v2/bloquear-acesso";
import { useRef, useState } from "react";
import { possuiCapturaTemporaria } from "@/lib/offline-v2/capturas-temporarias";
import { useRouter } from "next/navigation";

export default function LogoutButtonV2({ usuarioId }: { usuarioId: string }) {
    const router = useRouter();
    const [loading, setLoading] = useState(false);
    const ocupado = useRef(false);

    function possuiRascunhosNaoGravados() {
        const consulta = new CustomEvent("quality:offline:v2:verificar-rascunhos", { cancelable: true, detail: usuarioId });
        window.dispatchEvent(consulta);
        return consulta.defaultPrevented;
    }

    async function handleLogout() {
        if (ocupado.current) return;
        if (possuiCapturaTemporaria(usuarioId) || possuiRascunhosNaoGravados()) {
            window.alert("Existem respostas ou capturas ainda não gravadas. Volte à auditoria e resolva os salvamentos antes de sair.");
            return;
        }
        ocupado.current = true;
        setLoading(true);
        const chaveLogout = "quality:logout:" + usuarioId;
        let sessaoEncerrada = false;
        try {
            localStorage.setItem(chaveLogout, String(Date.now() + 120000));
            const [v1, v2] = await Promise.all([registrosV1(usuarioId), registrosV2(usuarioId)]);
            if (v1.respostas || v1.evidencias || v2.respostas || v2.evidencias) {
                const linhas = [
                    v1.respostas || v1.evidencias ? `Auditorias: ${v1.respostas} resposta(s), ${v1.evidencias} foto(s).` : "",
                    v2.respostas || v2.evidencias ? `Auditar: ${v2.respostas} resposta(s), ${v2.evidencias} foto(s).` : "",
                ].filter(Boolean).join("\n");
                if (!window.confirm("Existem dados não sincronizados:\n\n" + linhas + "\n\nDeseja sair e descartar essas pendências?") ||
                    !window.confirm("Confirma definitivamente o descarte dos dados que ainda estão neste dispositivo?")) return;
            }
            if (possuiCapturaTemporaria(usuarioId) || possuiRascunhosNaoGravados()) {
                window.alert("Há respostas ou capturas ainda não gravadas. Saída cancelada para preservá-las.");
                return;
            }
            localStorage.setItem(chaveLogout, String(Date.now() + 120000));
            const response = await fetch("/api/auth/logout", { method: "POST" });
            if (!response.ok) throw new Error("Falha ao realizar logout.");
            sessaoEncerrada = true;
            await bloquearAcessoOfflineV2();
            // Só exclui dados depois do logout confirmado e consentimento acima.
            const resultados = await Promise.allSettled([
                registrosV1(usuarioId, true), registrosV2(usuarioId, true),
            ]);
            if (resultados.some(r => r.status === "rejected")) {
                window.alert("Sessão encerrada, mas parte dos dados locais não pôde ser removida. O acesso foi bloqueado.");
            }
            router.push("/login");
            router.refresh();
        } catch (erro) {
            console.error("Erro ao sair:", erro);
            window.alert("Não foi possível concluir a saída de forma segura. Nenhuma pendência foi descartada sem confirmação.");
            if (sessaoEncerrada) router.push("/login");
        } finally {
            localStorage.removeItem(chaveLogout);
            window.dispatchEvent(new Event("quality:offline:tentar-novamente"));
            window.dispatchEvent(new Event("quality:offline:v2:tentar-novamente"));
            if (!sessaoEncerrada) { ocupado.current = false; setLoading(false); }
        }
    }
    return (
        <button type="button" onClick={handleLogout} disabled={loading}
            className="rounded-lg bg-[#c22a2e] px-5 py-3 font-semibold text-white transition hover:opacity-90 disabled:cursor-not-allowed disabled:opacity-60">
            {loading ? "Saindo..." : "Sair"}
        </button>
    );
}
