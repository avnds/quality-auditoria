// API exclusiva da execução alternativa (V2). O contrato original permanece intacto.
import { NextResponse } from "next/server";
import db from "@/lib/db";
import { RevisaoInvalida, validarSolicitacoesRevisao } from "@/lib/auditorias/revisao-direcionada";
import { verificarItensDaVersao } from "@/lib/auditorias/revisao-direcionada-servidor";
import { requirePermissionV2 as requirePermission } from "@/lib/auditorias-v2/autorizacao-servidor";
import {
    forbiddenResponse,
    unauthorizedResponse,
} from "@/lib/auth/auth-response";

type RouteContext = {
    params: Promise<{
        id: string;
    }>;
};

export async function POST(
    request: Request,
    context: RouteContext
) {
    try {
        const resultado = await requirePermission(
            "auditorias.finalizar"
        );

        if (!resultado.autorizado) {
            if (resultado.motivo === "NAO_AUTENTICADO") {
                return unauthorizedResponse();
            }

            return forbiddenResponse();
        }

        const usuario = resultado.usuario;

        if (usuario.perfil !== "SUPERVISORA") {
            return forbiddenResponse();
        }

        const { id } = await context.params;

        let body: { motivo?: unknown; itens?: unknown; versaoId?: unknown };

        try {
            body = await request.json();
            if (!body || typeof body !== "object") throw new Error("Dados inválidos.");
        } catch {
            return NextResponse.json(
                {
                    success: false,
                    message: "Envie um motivo para a devolução.",
                },
                { status: 400 }
            );
        }

        const motivo =
            typeof body.motivo === "string"
                ? body.motivo.trim()
                : "";

        if (!motivo) {
            return NextResponse.json(
                {
                    success: false,
                    message: "O motivo da devolução é obrigatório.",
                },
                { status: 400 }
            );
        }

        if (motivo.length > 2000) {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "O motivo deve ter no máximo 2000 caracteres.",
                },
                { status: 400 }
            );
        }

        const versaoResult = await db.execute({
            sql: `
                SELECT
                    av.id,
                    av.numero,
                    av.status
                FROM auditoria_versoes av
                WHERE av.auditoria_id = ?
                  AND av.numero = (
                      SELECT MAX(av2.numero)
                      FROM auditoria_versoes av2
                      WHERE av2.auditoria_id = av.auditoria_id
                  )
                LIMIT 1
            `,
            args: [id],
        });

        if (versaoResult.rows.length === 0) {
            return NextResponse.json(
                {
                    success: false,
                    message: "Versão da auditoria não encontrada.",
                },
                { status: 404 }
            );
        }

        const versao = versaoResult.rows[0];

        if (String(versao.status) !== "ENVIADA") {
            return NextResponse.json(
                {
                    success: false,
                    message:
                        "Somente auditorias enviadas para validação podem ser devolvidas.",
                },
                { status: 409 }
            );
        }

        if (body.versaoId !== String(versao.id)) {
            return NextResponse.json({ success: false, message: "A versão mudou. Atualize a auditoria." }, { status: 409 });
        }
        const revisao = { id: crypto.randomUUID(), itens: validarSolicitacoesRevisao(body.itens) };
        const agora = new Date().toISOString();

        const transacao = await db.transaction("write");

        try {
            await verificarItensDaVersao(transacao, String(versao.id), revisao.itens);
            const atualizacao = await transacao.execute({
                sql: `
            UPDATE auditoria_versoes
            SET
                status = 'EM_CORRECAO',
                motivo_devolucao = ?,
                revisao_direcionada = ?
            WHERE id = ?
              AND status = 'ENVIADA'
              AND numero = (SELECT MAX(av2.numero) FROM auditoria_versoes av2 WHERE av2.auditoria_id = auditoria_versoes.auditoria_id)
        `,
                args: [motivo, JSON.stringify(revisao), versao.id],
            });

            if (atualizacao.rowsAffected !== 1) {
                await transacao.rollback();

                return NextResponse.json(
                    {
                        success: false,
                        message:
                            "A auditoria já foi alterada. Atualize a página antes de tentar novamente.",
                    },
                    { status: 409 }
                );
            }

            await transacao.execute({
                sql: `
            INSERT INTO auditoria_historico (
                id,
                auditoria_id,
                usuario_id,
                acao,
                detalhes,
                criado_em
            )
            VALUES (?, ?, ?, 'DEVOLVIDA', ?, ?)
        `,
                args: [
                    crypto.randomUUID(),
                    id,
                    usuario.id,
                    JSON.stringify({ versaoId: String(versao.id), versaoNumero: Number(versao.numero), motivo, revisao }),
                    agora,
                ],
            });

            await transacao.commit();
        } catch (error) {
            try {
                await transacao.rollback();
            } catch {
                // Preserva o erro original da transação.
            }

            throw error;
        }

        return NextResponse.json({
            success: true,
            auditoriaId: id,
            versaoId: String(versao.id),
            numero: Number(versao.numero),
            status: "EM_CORRECAO",
            motivoDevolucao: motivo,
            revisaoDirecionada: revisao,
        });
    } catch (error) {
        if (error instanceof RevisaoInvalida) return NextResponse.json({ success: false, message: error.message }, { status: 400 });
        console.error("Erro ao devolver auditoria:", error);

        return NextResponse.json(
            {
                success: false,
                message:
                    "Não foi possível devolver a auditoria para correção.",
            },
            { status: 500 }
        );
    }
}