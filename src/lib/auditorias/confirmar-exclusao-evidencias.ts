// Confirmações independentes, sempre antes de alterar a resposta ou a fila.
// O primeiro cancelamento encerra a operação sem abrir a segunda confirmação.
export function confirmarExclusaoEvidencias(
    resultado: "CONFORME" | "NAO_APLICAVEL",
    confirmar: (mensagem: string) => boolean,
    pendenciasIncertas = false,
): boolean {
    const nome = resultado === "CONFORME" ? "Conforme" : "Não Aplicável";
    const aviso = pendenciasIncertas
        ? "Não foi possível verificar todas as fotografias locais deste item."
        : "Este item possui evidências registradas ou pendentes no dispositivo.";
    return confirmar(`${aviso}\n\nAlterar para ${nome} apagará as evidências deste item e limpará a observação. Deseja continuar?`) &&
        confirmar("Confirma definitivamente a alteração?\n\nAs fotografias vinculadas à resposta serão removidas. Esta operação não pode ser desfeita pelo aplicativo.");
}
