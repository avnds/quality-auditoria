/** Autorização adicional da V2: nunca substitui as permissões originais. */
export function acessoMotorV2(usuario: {
    perfil: string;
    ativo: unknown;
    motor_v2_liberado?: unknown;
}): boolean {
    if (Number(usuario.ativo) !== 1) return false;
    return usuario.perfil === "MASTER" || usuario.perfil === "SUPERVISORA" ||
        (usuario.perfil === "CONSULTOR" && Number(usuario.motor_v2_liberado) === 1);
}
