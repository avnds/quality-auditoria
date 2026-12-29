-- Escopo da devolução para correção na versão atual, compartilhado por V1 e V2.
-- NULL preserva as auditorias existentes, inclusive devoluções anteriores.
ALTER TABLE auditoria_versoes
    ADD COLUMN revisao_direcionada TEXT
    CHECK (revisao_direcionada IS NULL OR json_valid(revisao_direcionada));
