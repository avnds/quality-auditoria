import { NextResponse } from "next/server";
import db from "@/lib/db";
import { requirePermission } from "@/lib/auth/require-permission";
import { forbiddenResponse, unauthorizedResponse } from "@/lib/auth/auth-response";

async function autorizar(permissao: string) {
    const auth = await requirePermission(permissao);
    if (!auth.autorizado) {
        return auth.motivo === "NAO_AUTENTICADO" ? unauthorizedResponse() : forbiddenResponse();
    }
    return auth.usuario.perfil === "MASTER" ? null : forbiddenResponse();
}

function falha(message: string, status: number) {
    return NextResponse.json({ success: false, message }, { status });
}

export async function GET() {
    try {
        const bloqueio = await autorizar("usuarios.visualizar");
        if (bloqueio) return bloqueio;
        const resultado = await db.execute({
            sql: `SELECT id, nome, ativo, motor_v2_liberado
                  FROM usuarios WHERE perfil = 'CONSULTOR' ORDER BY nome`,
            args: [],
        });
        return NextResponse.json({
            success: true,
            consultoras: resultado.rows.map(u => ({
                id: String(u.id), nome: String(u.nome), ativo: Number(u.ativo) === 1,
                liberado: Number(u.motor_v2_liberado) === 1,
            })),
        }, { headers: { "Cache-Control": "private, no-store" } });
    } catch (erro) {
        console.error("Erro ao consultar acesso alternativo:", erro);
        return falha("Não foi possível consultar o acesso alternativo.", 500);
    }
}

export async function PUT(request: Request) {
    try {
        const bloqueio = await autorizar("usuarios.consultor.editar");
        if (bloqueio) return bloqueio;
        const dados: unknown = await request.json().catch(() => null);
        if (!dados || typeof dados !== "object" || Array.isArray(dados)) {
            return falha("Dados inválidos.", 400);
        }
        const { usuarioId, liberado } = dados as Record<string, unknown>;
        if (typeof usuarioId !== "string" || !usuarioId.trim() || usuarioId.length > 200 ||
            typeof liberado !== "boolean") return falha("Informe a consultora e a autorização.", 400);
        const alterado = await db.execute({
            sql: `UPDATE usuarios SET motor_v2_liberado = ?, atualizado_em = CURRENT_TIMESTAMP
                  WHERE id = ? AND perfil = 'CONSULTOR'`,
            args: [liberado ? 1 : 0, usuarioId],
        });
        if (alterado.rowsAffected !== 1) return falha("Consultora não encontrada.", 404);
        return NextResponse.json({ success: true, usuarioId, liberado });
    } catch (erro) {
        console.error("Erro ao alterar acesso alternativo:", erro);
        return falha("Não foi possível alterar o acesso alternativo.", 500);
    }
}
