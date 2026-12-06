# Instruções do projeto Quality Auditoria

## Comunicação e escopo

- Responder sempre em português brasileiro.
- Trabalhar de maneira incremental, apresentando as alterações realizadas e os resultados dos testes.
- Não implementar funcionalidades fora do escopo solicitado.

## Fluxo de trabalho com Git

- Nunca desenvolver diretamente na branch `main`.
- Criar uma branch específica para cada melhoria, somente mediante autorização prévia do proprietário.
- Solicitar autorização antes de realizar commits ou pushes.
- Avisar o proprietário antes do commit final para que ele possa ativar o Preview da Vercel.
- Nunca criar pull requests ou realizar merges. Essas operações são exclusivas do proprietário.

## Implementação e validação

- Analisar o código existente antes de implementar alterações.
- Preservar as funcionalidades e as regras de negócio existentes.
- Verificar as permissões de acesso tanto na interface quanto nas APIs.
- Preservar a compatibilidade com os modos claro e escuro.
- Preservar o funcionamento offline das auditorias.
- Executar `npx tsc --noEmit` após alterações relevantes.

## Credenciais e banco de dados

- Nunca acessar ou expor credenciais dos arquivos `.env` sem autorização.
- Nunca executar operações destrutivas no banco de dados sem autorização.

## Segurança e ambiente de produção

- Nunca alterar configurações da Vercel sem autorização.
- Nunca executar migrações diretamente no banco de produção sem autorização.
- Nunca excluir arquivos, branches, backups ou stashes sem autorização.
- Nunca utilizar `git reset --hard`, `git clean` ou `git push --force` sem autorização explícita.
- Verificar o `git status` antes de iniciar qualquer implementação.
- Não sobrescrever alterações locais realizadas pelo proprietário.
- Não atualizar dependências fora do escopo solicitado.
- Não executar `npm audit fix --force` sem autorização.
- Informar possíveis impactos das alterações sobre o ambiente de produção.
- Preservar a compatibilidade com navegadores Android, iOS e a versão desktop Electron.
- Nunca declarar que um teste passou sem efetivamente executá-lo.
