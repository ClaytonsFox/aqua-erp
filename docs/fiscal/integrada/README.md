# XICOTTI Fiscal 1.0 · Fase 2.4 · Homologação integrada

22/12/2026 · Base `feat/fiscal-fase-2-3` em `7b6f850` · Entrega `feat/fiscal-fase-2-4`

**Parecer para Albert e o proprietário.** Os testes locais passaram nos dois caminhos de instalação. O resultado permite revisar a integração em homologação. Não certifica regimes, códigos, alíquotas, benefícios ou a emissão de documentos. Não houve acesso ao banco produtivo, merge ou deploy. A Fase 3 não foi iniciada.

[Painel](painel.png) · [Venda registrada](venda.png) · [Hipótese](hipotese.png) · [Relatório do contador](relatorio.png) · [Tela estreita](celular.png) · [Suítes](resultados.txt)

## Como conferir

1. Como administrador ativo, abra **Minha empresa → Configuração fiscal → Prontidão fiscal e revisão contábil**. Expanda os indicadores e confira as listas. A data das classificações vigentes é a data corrente em São Paulo.
2. Abra **Matriz tributária**. Selecione o estabelecimento HML24, o tributo fictício HML24 e Lambari. Escolha a venda registrada. O sistema lê a data da venda e identifica o item, a alocação, a finalidade e a procedência de cada lote. Use o contexto fictício CONTRIBUINTE, ZZ para ambas as UFs, condição TESTE e cenário CENARIO. Registre a consulta.
3. Repita como hipótese sobre a mesma saída em 01/01/2001. A referência hipotética anterior à vigência gera pendência. A data original da venda continua visível. A hipótese por lote sem saída não possui data efetiva de venda.
4. Atualize o painel e habilite as versões anteriores. Compare os registros, autores, horários, evidências, regras e vínculos de versão. A mudança de finalidade, o encerramento de uma regra ou o estorno podem exigir reavaliação. Só uma nova consulta cria a versão seguinte.
5. Exporte **HTML** para leitura ou impressão e **JSON** para inspeção detalhada. O HTML contém perfis, regimes, modalidade IBS/CBS, classificações, vigências, operações, fundamentos, parâmetros, pendências e pareceres. Os campos tributários ausentes são apresentados como “Não informado” e persistidos como null. O JSON contém as evidências completas, inclusive todos os pareceres. Mantenha os arquivos sob controle de acesso.
6. A aprovação interna não equivale à confirmação contábil. O administrador pode registrar a referência de parecer recebido ou reabrir a pendência. Cada evento inclui a versão da regra, autor e horário. O sistema não autentica a assinatura ou o conteúdo do parecer. Nenhuma confirmação real foi atribuída ao contador.

## Histórico e segurança

A [migração aditiva](../../../supabase/migrations/20270219_homologacao_integrada.sql) adiciona duas tabelas privadas. Não altera tabelas operacionais. Cada consulta realizada na nova interface cria uma captura documental. A função de simulação da Fase 2.3 continua disponível para leitura sem gravação. Não há captura automática ao vender nem reconstrução retroativa do que era conhecido na data da venda.

- A chave de série separa modo, saída ou lote e tributo. Cada registro guarda versão, antecessor, instante do servidor, autor, data de referência, data efetiva quando vinculada, parâmetros e resultado. A serialização por série e as restrições de unicidade evitam duas versões com o mesmo número.
- A consulta registrada exige vínculo com venda e item compatíveis e rejeita data divergente. Destinatário, localidade e condições legais informados continuam sujeitos a comprovação. A data efetiva seleciona a vigência. As evidências são aquelas disponíveis na captura e incluem alocações, revisão do lote, revisão da saída, versão da finalidade, perfil, classificação e regras encontradas.
- Os registros não podem ser atualizados, truncados ou excluídos pelas rotinas do aplicativo. A consulta original permanece preservada mesmo quando um estorno é registrado. Os controles não substituem backups nem protegem contra um superusuário que desabilite gatilhos.
- O painel compara a última captura de cada série com as evidências atuais usando o mesmo contexto. Diferenças entram em **Reavaliar evidências**. Conflitos e ausências contam consultas atuais por saída e tributo, sem hipóteses, uma vez por indicador. Itens sem consulta são contados separadamente. Uma consulta não atesta cobertura de todos os tributos. Um indicador zerado não significa conformidade fiscal.

## Cenários e resultados

| Ensaio | Evidência |
| --- | --- |
| PostgreSQL 17.12 local | 78/78, sem falhas ou testes ignorados. |
| PGlite | 75/75. Os três testes com sessões independentes exigem PostgreSQL nativo. |
| Instalação vazia | Aplicação da sequência de migrações antes dos cadastros fictícios. Verificação de ausência de produtos antes da carga. |
| Atualização | Na segunda execução o laboratório já continha perfis, produtos, lotes, compras, vendas, alocações, finalidades e regras antes da migração 2.4. A homologação visual também usou uma cópia independente da base local da Fase 2.3. |
| Tilápia | Produção própria. Troca da finalidade detectada e versão anterior inalterada. |
| Lambari, pacu, tambacu e carpa-húngara | Uma unidade própria e uma adquirida por venda. Testes de contexto, conflito, devolução integral e cancelamento. |
| Outras espécies e derivados | Produto representativo para demais espécies, filé, peixe congelado e ração carnívoro adquiridos para revenda. Filé com UFs fictícias diferentes. |
| Pendências | Estoque de abertura sem prova, classificação ausente, perfil incompleto, referência ausente e conflito. Devolução parcial sem identificação continua pendente na regressão da Fase 2.1. |
| Integridade | Comparados produtos completos, preços, custos, movimentos, vendas, itens, títulos, relatório de margem e DRE antes e depois da etapa documental. Apenas o instante de emissão do relatório de vendas foi excluído da comparação. Nenhuma diferença de negócio. Devolução e cancelamento foram eventos de teste separados em base descartável. |
| Permissões | Operador e administrador inativo sem captura, parecer ou painel. Acesso anônimo ao painel negado. Escrita direta e alteração do histórico recusadas. |
| Interface | Chrome com Auth e PostgREST locais. Consulta efetiva, hipótese, exportações, HTML reaberto no navegador, JSON inspecionado e largura de 390 px simulada. TypeScript, ESLint do escopo, build Next.js local e conferência do diff. |

## Reprodução e recomendações

Usar apenas o [laboratório descartável](../final/README.md). Executar `node --test --test-concurrency=1 scripts/*.test.mjs` com FISCAL_PG_LOCAL=1 e senha temporária do laboratório para PostgreSQL, e sem essas variáveis para PGlite. A [suíte integrada](../../../scripts/integrada.test.mjs) aplica os dois caminhos e utiliza [dados sintéticos](../../../scripts/piracema-ficticia.mjs). O contribuinte, documentos, identificadores e marcadores numéricos são fictícios. Não importar essas massas em instalações reais.

Albert deve revisar a granularidade por saída e tributo, a distinção entre data da operação e conhecimento posterior e os critérios de reavaliação. Recomenda-se ensaiar volume e retenção antes de qualquer implantação. O painel atual traz o histórico completo em memória e reavalia as últimas versões. A integração herda a premissa de empresa única. Para repetir a homologação, recriar a cópia descartável, sem apagar trilhas existentes. Aguardar nova revisão e autorização do proprietário.
