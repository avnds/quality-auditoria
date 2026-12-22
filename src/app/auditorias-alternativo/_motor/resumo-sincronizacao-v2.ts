// Projeção exclusivamente visual; não acessa o banco, a rede nem altera a fila.
type Foto = { operacaoId: string; tipo: string; evidenciaId?: string };
type Entrada = {
    idsConfirmados: readonly string[];
    fotosLocais: readonly Foto[];
    capturas: readonly Foto[];
    disponivel: boolean;
    verificando: boolean;
    online: boolean;
    respostasPendentes: number;
    operacoesFotoPendentes: number;
    respostasNaoGravadasAdicionais: number;
    atencao: boolean;
    enviando: boolean;
};

export function resumirSincronizacaoV2(entrada: Entrada) {
    const confirmadas = new Set(entrada.idsConfirmados);
    const operacoes = new Map<string, Foto>();
    for (const foto of [...entrada.fotosLocais, ...entrada.capturas]) {
        if (foto.tipo === "adicionar" || foto.tipo === "substituir") operacoes.set(foto.operacaoId, foto);
    }
    // A evidência antiga continua visível até a confirmação da substituição,
    // mas não deve ser contada como a nova fotografia já enviada.
    for (const foto of operacoes.values()) {
        if (foto.tipo === "substituir" && foto.evidenciaId) confirmadas.delete(foto.evidenciaId);
        // Uma adição usa o ID idempotente da operação no servidor. Se o GET
        // já trouxe a foto, mas a confirmação local ainda não foi concluída,
        // mantenha-a pendente sem contar a mesma fotografia duas vezes.
        if (foto.tipo === "adicionar") confirmadas.delete(foto.operacaoId);
    }
    const idsLocais = new Set(entrada.fotosLocais.map(f => f.operacaoId));
    const capturasAdicionais = new Set(entrada.capturas.filter(c => !idsLocais.has(c.operacaoId)).map(c => c.operacaoId)).size;
    const pendencias = entrada.respostasPendentes + entrada.operacoesFotoPendentes +
        entrada.respostasNaoGravadasAdicionais + capturasAdicionais;
    const totalFotos = confirmadas.size + operacoes.size;
    const percentual = totalFotos ? Math.floor(100 * confirmadas.size / totalFotos) : 0;
    const estado: "atencao" | "offline" | "conferindo" | "pendente" | "concluido" = entrada.atencao || (!entrada.disponivel && !entrada.verificando) ? "atencao" :
        !entrada.online ? "offline" :
        !entrada.disponivel ? "conferindo" : pendencias > 0 ? "pendente" : "concluido";
    const rotulo = estado === "atencao" ? "Requer atenção" :
        estado === "offline" ? "Sem conexão" :
        estado === "conferindo" ? "Conferindo pendências" :
        estado === "pendente" ? (capturasAdicionais > 0 ? "Gravando no celular" : entrada.enviando ? "Enviando fotos" : "Na fila de sincronização") :
        "Tudo sincronizado";
    return {
        estado, rotulo, pendencias: entrada.disponivel ? pendencias : null,
        confirmadas: entrada.disponivel ? confirmadas.size : null,
        totalFotos: entrada.disponivel ? totalFotos : null,
        percentual: entrada.disponivel ? percentual : null,
    };
}

export type ResumoSincronizacaoV2 = ReturnType<typeof resumirSincronizacaoV2>;
