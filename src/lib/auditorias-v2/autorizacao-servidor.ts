import db from "@/lib/db";
import { requirePermission } from "@/lib/auth/require-permission";
import { acessoMotorV2 } from "./acesso";

/** Usar nas futuras rotas e páginas exclusivas da V2, além dos vínculos da V1. */
export async function autorizarMotorV2() {
    const auth = await requirePermission("auditorias.visualizar");
    if (!auth.autorizado) return auth;
    const resultado = await db.execute({
        sql: "SELECT perfil, ativo, motor_v2_liberado FROM usuarios WHERE id = ?",
        args: [auth.usuario.id],
    });
    const usuario = resultado.rows[0];
    if (!usuario || !acessoMotorV2({
        perfil: String(usuario.perfil), ativo: usuario.ativo,
        motor_v2_liberado: usuario.motor_v2_liberado,
    })) return { autorizado: false as const, motivo: "SEM_PERMISSAO" as const, usuario: auth.usuario };
    return auth;
}
