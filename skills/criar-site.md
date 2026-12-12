# Criar site

Quando o usuário pedir para criar um site ou aplicação web usando o Claude Code:

1. Use a ferramenta `pedir_claude_code(nome_projeto, pedido)` passando um nome curto de pasta (ex.: `cafeteria-aurora`) e uma especificação completa e objetiva.
2. Inclua no pedido ao Claude Code:
   - Objetivo do site, público e clima visual;
   - Seções essenciais (hero com chamada clara, cardápio/serviços, diferenciais, depoimentos ou galeria, contato/rodapé);
   - Identidade visual (paleta de cores, tipografia, responsividade desktop e celular) em **React com Vite**;
   - Conteúdo realista em português do Brasil, sem textos genéricos ou placeholders vazios;
   - Configuração `base: './'` no `vite.config`, `npm install` e `npm run build` prontos para abrir direto.
3. Assim que chamar `pedir_claude_code`, avise brevemente o usuário que o Claude Code começou em segundo plano e continue conversando normalmente.
