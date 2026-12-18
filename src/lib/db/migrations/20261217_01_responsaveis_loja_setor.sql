-- Cadastro de responsáveis e snapshots históricos da auditoria.
-- Não altera nem preenche retroativamente os responsáveis das auditorias antigas.
ALTER TABLE lojas ADD COLUMN gerente_loja_nome TEXT;
ALTER TABLE loja_setores ADD COLUMN gerente_setor_nome TEXT;
ALTER TABLE loja_setores ADD COLUMN encarregado_nome TEXT;
ALTER TABLE auditoria_setores ADD COLUMN gerente_setor_nome TEXT;
ALTER TABLE auditoria_setores ADD COLUMN encarregado_nome TEXT;
