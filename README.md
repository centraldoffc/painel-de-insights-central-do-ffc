# Painel de Insights Central do FFC

Painel de insights da Central do FFC (Feira de Santana): desempenho do Instagram
(@centraldoffc), posts com mais visualizações e comentários, marcos de cada 1k
de seguidores e o card do Programa de Crescimento Rápido para Criadores do
Facebook, com contagem automática a partir dos reels postados no Instagram.

## Estrutura

- `client/` — interface em React + TypeScript
- `server/` — ações do servidor (coleta e leitura dos insights)
- `drizzle/` — migrações do banco SQLite
- `DATA-PLAN.md` — plano de dados do app

## Observações

- Este repositório guarda só o código-fonte. O banco de dados (`app.db`), com os
  números coletados, não está incluído.
- A imagem da logo (`client/src/assets/central-do-ffc-logo.jpg`) não foi incluída
  neste envio; ela precisa ser adicionada manualmente para o cabeçalho exibir a logo.
- O app roda no ambiente de espaços do Muse, que fornece o runtime do servidor
  e o acesso ao conector do Instagram.
