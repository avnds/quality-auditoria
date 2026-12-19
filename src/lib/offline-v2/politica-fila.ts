import type { EvidenciaOffline, RegistroOffline, RespostaOffline } from "./registro-auditoria";

export const MAX_RESPOSTAS_POR_CICLO = 3;
export const TIMEOUT_REQUISICAO = 15000;
export function timeoutFotografia(numeroTentativa: number): number {
    return numeroTentativa <= 1 ? 40000 : numeroTentativa === 2 ? 50000 : 90000;
}
export function esperaProgressiva(falhas: number): number {
    return Math.min(10000, 1000 * 2 ** Math.max(0, Math.min(4, falhas - 1)));
}

export type RespostaConfirmada = {
    id: string; resultado: string | null; observacao: string | null; respondido_em?: string | null;
    evidencias: { id: string; ordem: number; versao?: number }[];
};
export type ItemSnapshot = { id: string; resposta?: RespostaConfirmada | null };
export function itemSnapshot(registro: RegistroOffline, itemId: string, setorId?: string): ItemSnapshot | undefined {
    const snapshot = registro.snapshot as { setores?: { auditoria_setor_id?: string; secoes: { itens: ItemSnapshot[] }[] }[] } | undefined;
    return snapshot?.setores?.filter(s => !setorId || s.auditoria_setor_id === setorId)
        .flatMap(s => s.secoes.flatMap(secao => secao.itens)).find(i => i.id === itemId);
}
export function respostaDaFoto(registro: RegistroOffline, foto: EvidenciaOffline): RespostaConfirmada | undefined {
    // Somente a resposta do próprio item bloqueia a foto; não a auditoria inteira.
    if (Object.values(registro.respostas).some(r => r.itemId === foto.itemId)) return;
    const resposta = itemSnapshot(registro, foto.itemId)?.resposta;
    return resposta && ["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(resposta.resultado ?? "") ? resposta : undefined;
}
// O resultado pode estar gravado apenas como rascunho enquanto a
// consultora ainda precisa digitar a observação obrigatória.
export function respostaCompleta(r: Pick<RespostaOffline, "resultado" | "observacao">): boolean {
    return !["NAO_CONFORME", "PARCIALMENTE_CONFORME"].includes(r.resultado) || !!r.observacao.trim();
}
export function respostasProntas(registro: RegistroOffline, agora: number): RespostaOffline[] {
    return Object.values(registro.respostas).filter(r => !r.bloqueioEnvio && respostaCompleta(r) && (r.proximaTentativaEm ?? 0) <= agora)
        .slice(0, MAX_RESPOSTAS_POR_CICLO);
}
export function fotoPronta(registro: RegistroOffline, agora: number): EvidenciaOffline | undefined {
    return registro.evidencias.find(f => !f.bloqueioEnvio && (f.proximaTentativaEm ?? 0) <= agora && !!respostaDaFoto(registro, f));
}
// null: nenhuma ação agendada; pendências que esperam a própria resposta
// serão acordadas por gravação, reconexão, volta à página ou toque manual.
export function proximaAcaoEm(registro: RegistroOffline | null, agora: number): number | null {
    if (!registro) return null;
    const horarios = [
        ...Object.values(registro.respostas).filter(r => !r.bloqueioEnvio && respostaCompleta(r)).map(r => r.proximaTentativaEm ?? 0),
        ...registro.evidencias.filter(f => !f.bloqueioEnvio && !!respostaDaFoto(registro,f)).map(f => f.proximaTentativaEm ?? 0),
    ];
    return horarios.length ? Math.max(agora, Math.min(...horarios)) : null;
}
