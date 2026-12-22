# XICOTTI Fiscal 1.0 · Fase 5.1

Leitura e custódia de XML de compras para revisão do Albert. Base feat/fiscal-fase-4-4 no commit bd36ca4. A pendência do dashboard está no PR #14. O PR #10 continua isolado. Não houve merge, implantação, acesso à produção, uso de A1, consulta a serviços fiscais ou início da Fase 5.2.

## Roteiro administrativo

1. Entrar com administrador ativo em Empresa → Fiscal → XML de compras.
2. Selecionar até 20 arquivos fictícios por vez e importar. Cada arquivo segue em uma transação própria. O processamento sequencial informa o resultado individual e continua após um erro.
3. Pesquisar pelo nome do arquivo, emitente, número, chave ou hash. A central retorna até 15 arquivos por página.
4. Examinar os itens, os campos tributários, os avisos, o autor, o instante, o SHA-256 e o histórico. A central mostra os 15 eventos recentes e o detalhe mostra até 50 eventos da mesma chave. A retenção no banco independe desses limites.

![Central com lote fictício](central.png)

## Escopo do leitor 5.1.0

| Entrada | Suporte nesta fase |
|---|---|
| XML 1.0 UTF-8 com ou sem BOM | Até 1 MiB por arquivo, até 990 itens, 40 mil ocorrências de abertura de marcação, profundidade limitada |
| NFe e nfeProc 4.00 | NF-e modelo 55, namespace http://www.portalfiscal.inf.br/nfe, exclusivamente tpAmb 2 |
| Identificação | Chave numérica de 44 dígitos, modelo, série, número, UF, datas, documento e nome das partes, dados de protocolo disponíveis |
| Produtos | Número do item, código do emitente, descrição, NCM, CFOP, GTIN, unidade, quantidade, preço, produto, desconto, frete, seguro e outras despesas |
| Tributos e totais | Grupo pai, campo e conteúdo textual das folhas de imposto e total, inclusive extensões de IBS/CBS. O original conserva hierarquia, atributos e campos desconhecidos |
| Fora do perfil | NFC-e, CT-e, NFS-e, eventos isolados, distribuição compactada, ZIP, versões anteriores e codificações diferentes. Chaves não numéricas exigem revisão |

**Referências de leiaute.** Os arquivos de entrada de referência são nfe_v4.00.xsd e procNFe_v4.00.xsd, com leiauteNFe_v4.00.xsd, tiposBasico_v4.00.xsd e os esquemas auxiliares correspondentes ao pacote. O [catálogo oficial de esquemas](https://www.nfe.fazenda.gov.br/PORTAL/listaConteudo.aspx?AspxAutoDetectCookieSupport=1&tipoConteudo=BMPFMBoln3w%3D) permite identificar as revisões do PL 010, incluindo 010b e 010f. A [NT 2025.002 sobre a reforma](https://www.nfe.fazenda.gov.br/Portal/exibirArquivo.aspx?AspxAutoDetectCookieSupport=1&conteudo=YtdheW9Fohk%3D) descreve os grupos de IBS/CBS e a dependência DFeTiposBasicos_v1.00.xsd. A versão 4.00 por si só não identifica uma revisão de pacote. O leitor não seleciona tratamentos por pacote nem preenche códigos ou alíquotas.

### Três avaliações distintas

- **Estrutura mínima.** PostgreSQL nativo com libxml, XMLPARSE e XMLTABLE. Verifica formação, namespace, envelope, versão, modelo, ambiente, blocos e campos selecionados. Os exemplos atendem ao perfil mínimo local. Não há validação integral dos XSD oficiais, de assinatura XML ou de todos os tipos e cardinalidades do leiaute.
- **Consistência documental.** Verifica o dígito da chave, componentes identificadores, presença de campos, sequência dos itens, formatos de quantidade e preço, divergência de quantidade vezes preço acima de um centavo e soma dos itens com indTot 1 contra vProd. Os testes não certificam o valor fiscal final, a identidade cadastral do destinatário, a validade de CNPJ ou uma regra tributária. Ausência vira nulo e zero informado permanece texto decimal. O operador deve conferir destinatário e contexto de compra antes de qualquer futura conciliação.
- **Autenticidade fiscal.** Sempre não verificada. Mesmo um protocolo com cStat 100 é conteúdo declarado. Não há consulta, autorização, manifestação, certificado ou assinatura. A leitura permanece sem efeitos contábeis.

![Detalhe da importação individual](itens.png)

## Custódia e segurança

A migração 20270228 cria funções administrativas e estruturas privadas. O servidor limita o tamanho antes e depois de decodificar, exige UTF-8 e barra declarações especiais antes do parser, inclusive DTD, entidades externas, instruções adicionais, comentários e CDATA. O uso é conservador e pode recusar XML legítimo com esses recursos. Não há resolução remota de esquemas. Nomes, valores e descrições são apresentados como texto. O servidor rejeita XML incompatível mesmo se o navegador for ignorado.

O bytea original é imutável. A coluna SHA-256 é gerada pelo banco sobre os bytes recebidos. A leitura de detalhe reconfere o hash. O administrador pode recuperar o original em base64 pela RPC central_xml51 com p_id e p_original verdadeiro. Alteração e exclusão pelas rotinas da aplicação são proibidas. Não há política de descarte automático nesta fase.

Há uma reserva única por chave e um arquivo por hash. A repetição dos bytes acrescenta somente um evento. A mesma chave com bytes distintos preserva ambas as evidências e bloqueia todas as variantes para revisão. Travas transacionais e unicidade protegem a concorrência. O histórico retém rejeições do parser com nome, autor, instante, hash e motivo, sem guardar conteúdo incompatível. Falhas antes da análise, como tamanho ou extensão recusados, aparecem no envio. Arquivos com lacunas aceitáveis ficam pendentes. Nenhuma situação autoriza lançamento.

A visão privada xml_itens_pendentes identifica arquivo, chave, hash, posição, partes, código do fornecedor, GTIN, quantidade, unidade, valor e impedimentos. A posição preserva a referência até quando nItem for inconsistente. Reservar vínculos futuros em estruturas distintas, sem modificar a evidência. Não foi criada conciliação, geração de títulos, atualização de produtos, custo, estoque ou DRE.

![Bloqueio por divergência no celular](conflito.png)

## Homologação

[Resultados](resultados.txt) · PostgreSQL 140 testes aprovados. PGlite 125 aprovados e uma suíte de XML omitida explicitamente pela dependência de libxml. Após adicionar a visão privada e os totais extensíveis, os sete testes específicos passaram novamente no PostgreSQL. Build Next, TypeScript e ESLint do módulo passaram.

Os testes verificam BOM, bytes, hash independente, zero e nulo, itens, totais, concorrência em duas sessões, chave conflitante, permissões de operador, administrador inativo e anônimo, imutabilidade e comparação dos controles operacionais. O Chrome autenticado em loopback exercitou importação individual e lote, busca, filtro, item, conflito e apresentação no celular. A demonstração usa documentos sintéticos de scripts/xml-ficticio.mjs.

Para reproduzir em base descartável, executar node --test --test-concurrency=1 scripts/*.test.mjs com FISCAL_PG_LOCAL=1 e a credencial temporária do cluster de laboratório em FISCAL_LAB_PASSWORD. A suíte visual scripts/xml-visual.cjs requer Playwright, Chrome, aplicação em 127.0.0.1 porta 3521, gateway na porta 35561 e FISCAL_SENHA_FICTICIA. Use uma base vazia de XML ou outra faixa inédita de XML_NUMERO.

Antes de ampliar esse escopo, revisar com o proprietário a custódia, a versão local de esquemas e os critérios de identificação do destinatário. Uma eventual desativação deve retirar o acesso às RPCs e à tela, mantendo as evidências. Aguardar revisão técnica e aprovação.
