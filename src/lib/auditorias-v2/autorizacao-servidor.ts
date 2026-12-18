import db from "@/lib/db";
import { getCurrentUser } from "@/lib/auth/current-user";
import { acessoMotorV2 } from "./acesso";

/** Implementação V2 da autorização, sem alteração de requirePermission/temPermissao.
 * Equivalente à regra original: MASTER tem todas as permissões, outros perfis
 * precisam da permissão explícita. A V2 acrescenta acesso e visualização.
 * Uma consulta reúne as verificações para não repetir leituras a cada foto.
 */
export async function requirePermissionV2(permissao: string) {
    const usuario = await getCurrentUser();
    if (!usuario) return { autorizado: false as const, motivo: "NAO_AUTENTICADO" as const };
    const proibido = { autorizado: false as const, motivo: "SEM_PERMISSAO" as const, usuario };
    try {
        const resultado = await db.execute({
            sql: `SELECT u.perfil, u.ativo, u.motor_v2_liberado,
                CASE WHEN u.perfil = 'MASTER' THEN 1 ELSE EXISTS (
                    SELECT 1 FROM usuario_permissao p WHERE p.usuario_id = u.id AND p.permissao_id = ?
                ) END AS permitido,
                CASE WHEN u.perfil = 'MASTER' THEN 1 ELSE EXISTS (
                    SELECT 1 FROM usuario_permissao p WHERE p.usuario_id = u.id AND p.permissao_id = 'auditorias.visualizar'
                ) END AS pode_visualizar
                FROM usuarios u WHERE u.id = ?`,
            args: [permissao, usuario.id],
        });
        const atual = resultado.rows[0];
        if (!atual || !acessoMotorV2({
            perfil: String(atual.perfil), ativo: atual.ativo, motor_v2_liberado: atual.motor_v2_liberado,
        }) || Number(atual.permitido) !== 1 || Number(atual.pode_visualizar) !== 1) return proibido;
        // Evita utilizar um perfil que tenha mudado desde a leitura da sessão.
        return { autorizado: true as const, usuario: { ...usuario, perfil: String(atual.perfil) } };
    } catch (erro) {
        console.error("Não foi possível verificar o acesso alternativo:", erro);
        // A falha técnica não equivale a revogação. O seletor cai para a V1;
        // nas APIs o erro será tratado como indisponibilidade, sem liberar acesso.
        throw new Error("Não foi possível verificar o acesso alternativo.");
    }
}
export async function autorizarMotorV2() {
    return requirePermissionV2("auditorias.visualizar");
}
