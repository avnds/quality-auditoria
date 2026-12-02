# Exclusão segura de auditorias — MASTER

## Regra aprovada em 02/12/2026
Somente MASTER pode excluir auditorias em aberto. Validar no servidor, dentro da transação, que a versão mais recente está ABERTA e que nenhuma versão foi finalizada (proteção adicional proposta). Nunca excluir por status em massa. Identificar por ID parametrizado.

## Procedimento manual validado em produção
1. Backup recente, confirmar ambiente e identificar auditoria pelo ID e versão mais recente.
2. Inventariar versões, setores, respostas, evidências, históricos, relatórios e operações de evidências. Conferir referências externas antes de apagar.
3. PRAGMA foreign_key_check sem violações; foreign_keys habilitado.
4. Confirmar identidade e ausência de edição concorrente.
5. Executar em uma única transação, na ordem abaixo, sempre limitado ao ID da auditoria.
6. Verificar ausência da auditoria e operações vinculadas, integridade referencial e interface.

### Ordem SQL
- evidencias_operacoes por auditoria_versao_id (quando a migração 20261201_01 estiver disponível).
- evidencias por resposta_id, via auditoria_respostas -> auditoria_setores -> auditoria_versoes.
- relatorios por auditoria_versao_id.
- auditoria_respostas por auditoria_setor_id.
- auditoria_setores por auditoria_versao_id.
- auditoria_historico por auditoria_id.
- auditoria_versoes por auditoria_id.
- auditorias por id.

Preservar lojas, usuários, clientes, catálogo de setores e checklists.

## Resultado do teste manual
Uma versão aberta, seis setores, duas respostas, um histórico, nenhuma evidência, relatório ou operação. Lote retornou success; consultas posteriores de auditoria, operações da versão e foreign_key_check retornaram vazias. Total esperado 11 registros; contagem efetiva não retornada pelo console. Interface ainda não confirmada. Exclusão de arquivos externos não foi testada.

## Requisitos para implementação futura
- Branch exclusiva; nenhuma implementação nesta documentação.
- Autorização MASTER no servidor, confirmação explícita e justificativa (propostas de proteção).
- Mostrar inventário e identificação da auditoria antes da confirmação.
- Revalidar status, autorização e inventário dentro da transação de escrita; abortar se mudou. Não confiar em dados do cliente. Usar parâmetros SQL, verificar rowsAffected e rollback em falhas.
- Inspecionar esquema atualizado e dependências antes da implementação; integrar tabela de operações após merge offline ou tratar ausência conforme versão do esquema.
- Registrar exclusão em log independente da auditoria, na mesma transação, com ator, data, ID, motivo e contagens. Não apagar o log junto com o histórico.
- Capturar URIs de evidências/relatórios antes de excluir. Não apagar arquivos compartilhados; usar fila durável de limpeza externa criada na mesma transação, processada após commit, com retries e idempotência. Não apagar arquivos antes do commit. Verificar Blob e armazenamento desktop. 
- Bloquear sincronização offline tardia no servidor para auditoria excluída; informar conflito sem recriar registros.
- Testar MASTER e demais perfis, status não aberto, versão finalizada anterior, concorrência, rollback, arquivos compartilhados, falhas de limpeza, repetição, integridade e preservação de outras auditorias.
- Não publicar ou fazer merge sem validação e autorização do responsável; merge realizado exclusivamente pelo usuário.
