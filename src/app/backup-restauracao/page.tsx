import { redirect } from "next/navigation";
import { getCurrentUser } from "@/lib/auth/current-user";
import { identificarAmbienteBanco } from "@/lib/db/identificar-ambiente";

type PageProps = {
    searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
};

export default async function BackupRestauracaoPage({ searchParams }: PageProps) {
    const usuario = await getCurrentUser();
    const params = await searchParams;

    if (!usuario) redirect("/login");

    if (usuario.perfil !== "MASTER") {
        return (
            <main className="min-h-screen bg-muted-surface px-4 py-8 sm:px-6 lg:px-8">
                <div className="mx-auto max-w-3xl rounded-2xl border border-red-200 dark:border-red-800 bg-surface p-6 shadow-sm sm:p-8">
                    <h1 className="text-xl font-bold text-[#c22a2e] dark:text-red-300">Acesso não permitido</h1>
                    <p className="mt-2 text-sm text-muted-text">Esta área é exclusiva para o perfil MASTER.</p>
                </div>
            </main>
        );
    }

    let ambienteBanco: "development" | "production" | "production_offline" | "unknown" = "unknown";
    try {
        ambienteBanco = identificarAmbienteBanco();
    } catch {
        // Não oferecer restauração quando a conexão não é reconhecida.
    }
    const offline = ambienteBanco === "production_offline";
    const producao = ambienteBanco === "production";
    const confirmacao = producao ? "RESTAURAR PRODUCAO" : "RESTAURAR DEV";

    return (
        <main className="min-h-screen bg-muted-surface px-4 py-8 sm:px-6 lg:px-8">
            <div className="mx-auto max-w-5xl">
                <header className="mb-8">
                    <p className="text-sm font-semibold uppercase tracking-wide text-[#c22a2e] dark:text-red-300">Administração do sistema</p>
                    <h1 className="mt-2 text-3xl font-bold text-heading sm:text-4xl">Backup e restauração</h1>
                    <div className="mt-3 h-1 w-20 rounded-full bg-[#c22a2e]" />
                    <p className="mt-4 max-w-3xl text-muted-text">Área exclusiva para backup e recuperação do banco de dados do Quality Auditoria.</p>
                </header>

                {params.restaurado === "1" && (
                    <section role="status" className="mb-6 rounded-2xl border border-green-200 dark:border-green-800 bg-green-50 dark:bg-green-950 p-5 text-green-900 dark:text-green-300">
                        <h2 className="font-bold">Restauração concluída</h2>
                        <p className="mt-1 text-sm">O backup foi restaurado e a quantidade de linhas foi conferida. Faça uma verificação funcional das telas e dos dados antes de continuar usando o ambiente.</p>
                    </section>
                )}

                <section className="mb-6 rounded-2xl border border-ui-border bg-surface p-5 shadow-sm sm:p-6">
                    <h2 className="text-xl font-bold text-heading">Backup do banco conectado</h2>
                    <p className="mt-2 text-sm leading-6 text-muted-text">O arquivo contém a estrutura e os dados do banco ao qual esta aplicação está conectada. Guarde-o em local seguro: pode conter informações internas, dados pessoais e hashes de senha. Não o compartilhe.</p>
                    <a href="/api/backup-restauracao" className="mt-4 inline-flex items-center justify-center rounded-xl bg-[#22365b] px-5 py-3 text-sm font-semibold text-white shadow-sm transition hover:bg-[#182846]">
                        Baixar backup do banco conectado
                    </a>
                    <p className="mt-3 text-xs leading-5 text-muted-text">O backup é gerado a partir do banco realmente conectado, inclusive em ambientes Preview. Confirme o destino indicado na seção de restauração. O arquivo contém dados sensíveis; armazene-o com segurança. Arquivos externos, como evidências no Vercel Blob, não são incluídos.</p>
                </section>

                {offline ? (
                    <section className="mb-6 rounded-2xl border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-5">
                        <h2 className="text-xl font-bold">PRODUÇÃO OFFLINE</h2>
                        <p className="mt-2 text-sm">A restauração local ainda não foi implementada. O fluxo de restauração DEV/PRODUÇÃO permanece indisponível neste ambiente.</p>
                    </section>
                ) : (
                <>
                <section className="mb-6 rounded-2xl border border-red-300 dark:border-red-800 bg-surface p-5 shadow-sm sm:p-6">
                    <h2 className="text-xl font-bold text-[#c22a2e] dark:text-red-300">Restaurar backup no banco {producao ? "PRODUÇÃO" : ambienteBanco === "development" ? "DEV" : "não identificado"}</h2>
                    <p className="mt-2 text-sm leading-6 text-foreground">A operação substitui a estrutura e os dados atuais do banco conectado ({producao ? "PRODUÇÃO" : ambienteBanco === "development" ? "DEV" : "não identificado"}). Use somente o arquivo de backup desejado e confirme que o backup de recuperação atual foi salvo fora do projeto.</p>
                    <div className="mt-5 rounded-xl border border-blue-200 dark:border-blue-800 bg-blue-50 dark:bg-blue-950 p-4">
                        <h3 className="font-bold text-heading">Etapa 1 — Backup de recuperação obrigatório</h3>
                        <p className="mt-2 text-sm text-foreground">Antes de restaurar, baixe uma cópia atualizada do banco {producao ? "PRODUÇÃO" : "DEV"} que será substituído. O arquivo contém dados sensíveis; guarde-o em local seguro. A autorização para restaurar vale por 10 minutos após o download ser solicitado.</p>
                        <a href="/api/backup-restauracao/preparar" className="mt-3 inline-flex items-center justify-center rounded-xl bg-[#22365b] px-5 py-3 text-sm font-semibold text-white hover:bg-[#182846]">
                            Baixar backup de recuperação e autorizar restauração
                        </a>
                    </div>
                    <h3 className="mt-6 font-bold text-[#c22a2e] dark:text-red-300">Etapa 2 — Confirmar e restaurar</h3>
                    <form action="/api/backup-restauracao/restaurar" method="post" encType="multipart/form-data" className="mt-5 space-y-4">
                        <div>
                            <label htmlFor="arquivo" className="mb-2 block text-sm font-semibold text-foreground">Arquivo JSON do backup</label>
                            <input id="arquivo" name="arquivo" type="file" accept=".json,application/json" required className="block w-full rounded-lg border border-ui-border bg-surface p-3 text-sm text-foreground file:mr-4 file:rounded-md file:border-0 file:bg-muted-surface file:px-3 file:py-2 file:font-semibold" />
                            <p className="mt-1 text-xs text-muted-text">Limite: 25 MB. O arquivo deve ter sido gerado pelo backup lógico do Quality Auditoria; backups de DEV e produção são aceitos.</p>
                        </div>
                        <div>
                            <label htmlFor="confirmacao" className="mb-2 block text-sm font-semibold text-foreground">Para confirmar, digite exatamente: {confirmacao}</label>
                            <input id="confirmacao" name="confirmacao" type="text" autoComplete="off" required pattern={confirmacao} title={`Digite exatamente ${confirmacao}`} className="block w-full rounded-lg border border-ui-border px-3 py-3 text-sm text-foreground" />
                        </div>
                        <label className="flex items-start gap-3 rounded-lg border border-amber-300 dark:border-amber-800 bg-amber-50 dark:bg-amber-950 p-4 text-sm text-amber-950">
                            <input type="checkbox" name="arquivo_recuperacao_salvo" value="confirmado" required className="mt-1" />
                            Confirmo que o backup de recuperação da etapa 1 foi baixado e está salvo em meu computador. Entendo que o sistema não consegue verificar se o download foi concluído.
                        </label>
                        {producao && (
                            <label className="flex items-start gap-3 rounded-lg border border-red-300 dark:border-red-800 bg-red-50 dark:bg-red-950 p-4 text-sm text-red-900 dark:text-red-300">
                                <input type="checkbox" name="backup_recuperacao" value="confirmado" required className="mt-1" />
                                Confirmo que gerei e guardei fora do sistema um backup de recuperação atualizado do banco de PRODUÇÃO e compreendo que os dados atuais serão substituídos.
                            </label>
                        )}
                        <button type="submit" disabled={ambienteBanco === "unknown"} className="inline-flex items-center justify-center rounded-xl bg-[#c22a2e] px-5 py-3 text-sm font-bold text-white shadow-sm transition hover:bg-red-800">
                            Substituir dados do banco {producao ? "PRODUÇÃO" : "DEV"}
                        </button>
                    </form>
                    <p className="mt-4 rounded-lg bg-red-50 dark:bg-red-950 p-3 text-sm leading-5 text-red-900 dark:text-red-300">A restauração é exclusiva do MASTER e substitui todos os dados do banco conectado. Em PRODUÇÃO, interrompa operações de usuários durante a restauração para evitar alterações simultâneas. Confirme o destino antes de enviar. A aplicação tenta reverter falhas de validação, mas não garante recuperação automática de todas as falhas de infraestrutura; preserve o backup de recuperação.</p>
                </section>

                <section className="rounded-2xl border border-ui-border bg-surface p-5 shadow-sm sm:p-6">
                    <h2 className="text-lg font-bold text-heading">Limites desta restauração</h2>
                    <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-6 text-muted-text">
                        <li>Restaura tabelas, índices e registros incluídos no arquivo.</li>
                        <li>Confere as quantidades de linhas e executa uma verificação de chaves estrangeiras antes de confirmar a transação.</li>
                        <li>Não restaura fotos e arquivos do Vercel Blob nem outros arquivos armazenados fora do Turso.</li>
                        <li>Depois da operação, valide login, auditorias, checklists e relatórios no ambiente restaurado. Sessões podem ser encerradas porque os dados de usuários e sessões também são substituídos.</li>
                    </ul>
                </section>
                </>
                )}
            </div>
        </main>
    );
}
