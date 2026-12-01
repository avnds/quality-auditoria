CREATE TABLE IF NOT EXISTS evidencias_operacoes (
    operacao_id TEXT PRIMARY KEY,
    evidencia_id TEXT NOT NULL,
    auditoria_versao_id TEXT NOT NULL,
    usuario_id TEXT NOT NULL,
    tipo TEXT NOT NULL CHECK (tipo IN ('adicionar', 'substituir')),
    concluida_em TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);

CREATE INDEX IF NOT EXISTS idx_evidencias_operacoes_evidencia
    ON evidencias_operacoes(evidencia_id);
