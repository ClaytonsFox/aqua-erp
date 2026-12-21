# Xicotti Fiscal 1.0 · fase 1

Base de revisão da [Issue #1](https://github.com/ClaytonsFox/aqua-erp/issues/1): main em 899e4a3. O cadastro desta base usa empresa.id = 1. A proposta não é aplicável sem adaptação a uma instalação multiempresa. Nela, revisar isolamento por organização, chaves compostas, permissões, produtos e migrações intermediárias antes de qualquer aplicação.

[Homologação final, compatibilidade e plano de implantação](docs/fiscal/final/README.md)

## Como revisar

1. Use apenas banco descartável com dados fictícios. Entre como administrador ativo e abra Minha empresa → Configuração fiscal. A tela antiga e as vendas continuam independentes do cadastro fiscal. Sem registro de empresa, complete primeiro o emitente fictício.
2. Em Perfis, informe um código estável para o estabelecimento, início de vigência e, quando conhecidos, UF, inscrições, regime principal e modalidade IBS/CBS. A modalidade é independente e pode ficar em branco. Salve como pendente. Revise os dados e a referência antes de validar. Um novo código de estabelecimento representa outra unidade.
3. Em Produtos, filtre as pendências por data, código ou nome. Use Revisar para um rascunho vigente ou Classificar para um novo período. Para cadastrar manualmente, escolha o produto, o período e os identificadores disponíveis. Sem classificação válida, o produto fica logicamente pendente, sem inserir registros em massa. Validação estrutural de NCM e origem é obrigatória para validar. CEST e GTIN são opcionais. A aplicação não verifica dígitos ou enquadramento em tabelas oficiais.
4. Cadastre o tributo uma vez. Em Regras, vincule as versões do perfil e da classificação, tributo, operação, categoria do destinatário, UF de destino e condição legal. Use códigos estáveis em maiúsculas. Registre fundamento e fonte legal com ato, dispositivo, versão e referência verificável. CFOP, CST e cClassTrib são campos contextuais opcionais, nunca atributos fixos do produto. Se faltar informação aplicável, mantenha a pendência.
5. Em Consultar vigência por operação, teste as datas de fronteira e varie o destinatário. A consulta retorna somente referências documentais, situação, alíquota nula e cálculo desabilitado. Não há regras genéricas ou resolução automática de condições. A conferência jurídica e a escolha dos códigos são humanas.
6. Abra uma versão para revisar o histórico. A tela mostra os 20 eventos mais recentes da versão com UUID do autor. Para testar restrições, repita como operador, administrador inativo e anônimo. O acesso é limitado na rota e no banco.

## Modelo e preservação

- Migração aditiva `supabase/migrations/20270213_fiscal_fase1.sql`. Sem carga de dados, alteração de tabelas operacionais ou chamada a partir de compra, venda, recebimento, estoque, cancelamento, margem ou DRE. Não emite documentos nem calcula DAS, créditos, split payment ou tributos.
- Cada período tem UUID próprio. Datas inicial e final inclusivas. Fim vazio significa vigência aberta. Exclusões GiST impedem sobreposição entre versões efetivas da mesma chave, inclusive em concorrência. Pendências podem coexistir e nunca entram na consulta. Um intervalo sem correspondência permanece pendente.
- Validações e aprovações protegem o conteúdo. Para substituir uma versão aberta, encerre-a sem retroagir (data de São Paulo), crie a seguinte e revise as regras vinculadas. Períodos fechados não são editáveis. A vigência efetiva exige a interseção com os dois vínculos validados. Encerrar um vínculo não reescreve regras antigas. Períodos futuros já fechados também são protegidos. Qualquer retificação excepcional exige revisão específica.
- O catálogo é permanente. A trilha registra inserção e alteração, antes/depois, instante e autor da sessão por gatilho transacional. RLS e privilégios vedam remoção e escrita direta da auditoria pelos usuários da aplicação. O gatilho valida a existência do produto sem introduzir uma FK que impediria exclusões no ERP. Produtos removidos conservam o UUID no histórico e deixam de resolver regras.
- Não há atualização automática de documentos anteriores nem integração com emissores. O proprietário e o contador devem confirmar regimes, modalidades, vigências, códigos, tratamentos e fontes por operação. A adequação do emissor externo segue em paralelo.

## Reprodução e reversão

Com Node 26 e dependências instaladas via `npm ci`, execute `node --test scripts/*.test.mjs`, `npm run lint` e `npm run build`. Para o build isolado use URL Supabase local e chave pública fictícia. O teste fiscal usa PGlite em memória, sem conexão externa. Simula Auth, funções de extensão, privilégios e perfis. Reproduz o esquema e as migrações datadas da base antes de aplicar a nova migração. Os arquivos são lidos sem substituições. A reprodução original falha em 20270110. A proposta inclui uma migração adicional de compatibilidade anterior a esse passo somente para o caso legado. Veja o [relatório de homologação](docs/fiscal/README.md) para repetir as duas execuções e revisar os riscos. Nenhuma migração antiga foi editada.

O teste compara o relatório de margem, DRE, itens vendidos, estoque e títulos antes e depois da migração. Exercita compra com rateio, venda e cancelamento sem cadastro fiscal, gravações fiscais, isolamento e datas. Para homologação posterior, validar também a interface, permissões PostgREST e a sequência de migrações exata em cópia sanitizada do ambiente de destino.

Antes de qualquer aplicação aprovada, verificar a base, garantir backup restaurável e testar em ambiente descartável. Pré-requisitos incluem empresa, produtos, auth.uid(), private.eh_administrador() e btree_gist. Aplicar a migração transacional antes de liberar a rota. Em falha, reverter a transação. Após commit, voltar ao aplicativo anterior e preservar o esquema fiscal e a auditoria. Para bloquear acessos durante investigação, revogar do papel authenticated os privilégios das cinco tabelas fiscais e a execução de public.consultar_fiscal_fase1 em transação revisada. Não remover tabelas ou extensões compartilhadas. Para desfazer o ensaio, descarte somente a instância efêmera.

## Fontes oficiais consultadas em 21/12/2026

- [EC 132/2023](https://www.planalto.gov.br/ccivil_03/constituicao/emendas/emc/emc132.htm) e [LC 214/2025 consolidada, com alterações da LC 227/2026](https://www.planalto.gov.br/ccivil_03/leis/lcp/lcp214.htm). A transição motiva a modelagem por períodos, sem calendário fiscal embutido.
- [Orientação da Receita sobre Simples e opção de IBS/CBS](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/setembro/simples-nacional-2027-entenda-os-novos-prazos-e-faca-sua-escolha-com-consciencia-e-tranquilidade/) e [atualização do CGSN](https://www.gov.br/receitafederal/pt-br/assuntos/noticias/2026/agosto/cgsn-atualiza-regras-do-simples-nacional-para-adequacao-a-reforma-tributaria-do-consumo). Confirmar os atos vigentes e a opção efetiva com a contabilidade.
- [Portal Nacional da NF-e, tabelas e informes](https://www.nfe.fazenda.gov.br/portal/listaConteudo.aspx?tipoConteudo=%2FNJarYc9nus%3D). Conferir novamente a versão de CST e cClassTrib aplicável na homologação. Nenhuma tabela foi importada.
