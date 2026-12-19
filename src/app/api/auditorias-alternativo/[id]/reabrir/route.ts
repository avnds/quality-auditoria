// API exclusiva da execução alternativa (V2). O contrato original permanece intacto.
import { NextResponse } from "next/server";
import db from "@/lib/db";
import { requirePermissionV2 as requirePermission } from "@/lib/auditorias-v2/autorizacao-servidor";
import { forbiddenResponse, unauthorizedResponse } from "@/lib/auth/auth-response";
import { prefixoReabertura } from "@/lib/auditorias/reabertura";

type RouteContext = { params: Promise<{ id: string }> };

export async function POST(request: Request, context: RouteContext) {
    try {
        const auth = await requirePermission("auditorias.corrigir");
        if (!auth.autorizado) {
            return auth.motivo === "NAO_AUTENTICADO"
                ? unauthorizedResponse()
                : forbiddenResponse();
        }

        const usuario = auth.usuario;
        if (usuario.perfil !== "MASTER" && usuario.perfil !== "SUPERVISORA") {
            return forbiddenResponse();
        }
        const acessoRelatorio = await requirePermission("relatorios.visualizar");
        if (!acessoRelatorio.autorizado) return forbiddenResponse();

        const { id } = await context.params;
        let body: { motivo?: unknown; versaoId?: unknown; finalizadaEm?: unknown };
        try {
            const json = await request.json();
            if (!json || typeof json !== "object" || Array.isArray(json)) throw new Error();
            body = json;
        } catch {
            return NextResponse.json({ success: false, message: "Dados de reabertura inválidos." }, { status: 400 });
        }

        const motivo = typeof body.motivo === "string" ? body.motivo.trim() : "";
        const versaoId = typeof body.versaoId === "string" ? body.versaoId.trim() : "";
        const finalizadaEm = body.finalizadaEm;
        if (!motivo || motivo.length > 2000 || !versaoId ||
            (finalizadaEm !== null && typeof finalizadaEm !== "string")) {
            return NextResponse.json({
                success: false,
                message: "Informe o motivo da reabertura (até 2000 caracteres) e a versão atual da auditoria.",
            }, { status: 400 });
        }

        const transacao = await db.transaction("write");
        try {
            const result = await transacao.execute({
                sql: `
                    SELECT id, numero, status, finalizada_em
                    FROM auditoria_versoes
                    WHERE auditoria_id = ?
                    ORDER BY numero DESC
                    LIMIT 1
                `,
                args: [id],
            });
            const versao = result.rows[0];
            if (!versao) {
                await transacao.rollback();
                return NextResponse.json({ success: false, message: "Auditoria não encontrada." }, { status: 404 });
            }
            if (versao.status !== "FINALIZADA" || versao.id !== versaoId ||
                versao.finalizada_em !== finalizadaEm) {
                await transacao.rollback();
                return NextResponse.json({
                    success: false,
                    message: "A auditoria não está mais na finalização visualizada. Atualize a página.",
                }, { status: 409 });
            }

            const alterada = await transacao.execute({
                sql: `
                    UPDATE auditoria_versoes
                    SET status = 'ABERTA',
                        enviada_em = NULL,
                        finalizada_em = NULL,
                        finalizada_por = NULL,
                        motivo_devolucao = ?
                    WHERE id = ? AND auditoria_id = ? AND status = 'FINALIZADA'
                      AND finalizada_em IS ?
                `,
                args: [motivo, versaoId, id, finalizadaEm],
            });
            if (alterada.rowsAffected !== 1) {
                await transacao.rollback();
                return NextResponse.json({
                    success: false,
                    message: "A auditoria já foi alterada. Atualize a página.",
                }, { status: 409 });
            }

            await transacao.execute({
                sql: `
                    INSERT INTO auditoria_historico (
                        id, auditoria_id, usuario_id, acao, detalhes, criado_em
                    )
                    VALUES (?, ?, ?, 'DEVOLVIDA', ?, strftime('%Y-%m-%dT%H:%M:%fZ','now'))
                `,
                args: [
                    crypto.randomUUID(), id, usuario.id,
                    `${prefixoReabertura(versaoId)}: versão ${versao.numero} reaberta para execução. Motivo: ${motivo}`,
                ],
            });
            await transacao.commit();
            return NextResponse.json({ success: true, auditoriaId: id, versaoId, status: "ABERTA" });
        } catch (error) {
            try { await transacao.rollback(); } catch { /* preserva o erro original */ }
            throw error;
        }
    } catch (error) {
        console.error("Erro ao reabrir auditoria:", error);
        return NextResponse.json({
            success: false,
            message: "Não foi possível reabrir a auditoria.",
        }, { status: 500 });
    }
}
