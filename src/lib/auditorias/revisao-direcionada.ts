// Contrato compartilhado pelos dois motores; não contém armazenamento offline.
export type ItemRevisao = {
    auditoriaSetorId: string;
    checklistItemId: string;
    comentario?: string;
};

export type RevisaoDirecionada = {
    id: string;
    itens: ItemRevisao[];
};

export class RevisaoInvalida extends Error {
    constructor(message: string) {
        super(message);
        this.name = "RevisaoInvalida";
    }
}

function identificador(valor: unknown): valor is string {
    return typeof valor === "string" && valor.length > 0 && valor.length <= 200 && valor === valor.trim();
}

export function chaveItemRevisao(item: ItemRevisao): string {
    return JSON.stringify([item.auditoriaSetorId, item.checklistItemId]);
}

export function validarItensRevisao(valor: unknown): ItemRevisao[] {
    if (!Array.isArray(valor) || valor.length === 0) {
        throw new RevisaoInvalida("Selecione pelo menos um item para revisão.");
    }
    const itens: ItemRevisao[] = [];
    const chaves = new Set<string>();
    for (const item of valor) {
        if (!item || typeof item !== "object" ||
            !identificador(item.auditoriaSetorId) || !identificador(item.checklistItemId)) {
            throw new RevisaoInvalida("Item de revisão inválido.");
        }
        const valido: ItemRevisao = { auditoriaSetorId: item.auditoriaSetorId, checklistItemId: item.checklistItemId };
        if (item.comentario !== undefined) {
            if (typeof item.comentario !== "string" || item.comentario.trim().length > 2000) {
                throw new RevisaoInvalida("O comentário de revisão deve ter até 2000 caracteres.");
            }
            valido.comentario = item.comentario.trim();
        }
        const chave = chaveItemRevisao(valido);
        if (chaves.has(chave)) throw new RevisaoInvalida("A lista de revisão contém itens duplicados.");
        chaves.add(chave);
        itens.push(valido);
    }
    return itens;
}

// Novas devoluções exigem instruções individuais. A leitura de devoluções
// antigas e a confirmação da consultora continuam aceitando pares sem comentário.
export function validarSolicitacoesRevisao(valor: unknown): ItemRevisao[] {
    const itens = validarItensRevisao(valor);
    if (itens.some(item => !item.comentario)) {
        throw new RevisaoInvalida("Informe o comentário de cada item marcado para revisão.");
    }
    return itens;
}

// Apenas NULL representa uma devolução legada sem seleção por item.
// Uma configuração inválida não pode liberar alterações na auditoria inteira.
export function lerRevisaoDirecionada(valor: unknown): RevisaoDirecionada | null {
    if (valor === null) return null;
    let dados: unknown;
    try {
        if (typeof valor !== "string") throw new Error();
        dados = JSON.parse(valor);
    } catch {
        throw new RevisaoInvalida("Não foi possível identificar a solicitação de revisão.");
    }
    if (!dados || typeof dados !== "object" || !("id" in dados) || !identificador(dados.id) || !("itens" in dados)) {
        throw new RevisaoInvalida("Solicitação de revisão inválida.");
    }
    return { id: dados.id, itens: validarItensRevisao(dados.itens) };
}

export function validarItensDaVersao(itens: ItemRevisao[], itensAtivos: ItemRevisao[]): void {
    const permitidos = new Set(itensAtivos.map(chaveItemRevisao));
    if (itens.some(item => !permitidos.has(chaveItemRevisao(item)))) {
        throw new RevisaoInvalida("Um ou mais itens não pertencem à versão atual da auditoria.");
    }
}

export function validarConfirmacoesRevisao(
    revisao: RevisaoDirecionada,
    revisaoId: unknown,
    confirmacoes: unknown,
): void {
    if (revisao.id !== revisaoId) {
        throw new RevisaoInvalida("A solicitação de revisão mudou. Atualize a auditoria para continuar.");
    }

    const itens = validarItensRevisao(confirmacoes);
    const esperados = new Set(revisao.itens.map(chaveItemRevisao));

    if (itens.length !== esperados.size || itens.some(item => !esperados.has(chaveItemRevisao(item)))) {
        throw new RevisaoInvalida("Confirme a revisão de todos os itens solicitados antes de reenviar.");
    }
}

export type ConfirmacoesRevisaoLocal = { id: string; itens: ItemRevisao[] };

export function removerConfirmacaoItem(
    confirmacoes: ConfirmacoesRevisaoLocal | undefined,
    itemId: string,
): ConfirmacoesRevisaoLocal | undefined {
    if (!confirmacoes) return undefined;
    return { ...confirmacoes, itens: confirmacoes.itens.filter(item => item.checklistItemId !== itemId) };
}
