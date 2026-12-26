-- Exclusivo do executor postgresFiscal. Nunca instalar como migração do ERP.
begin;
create function private.laboratorio53() returns void language plpgsql set search_path='' as $$
begin
 if (current_database() ~ '^fiscal_teste_[0-9a-f]{32}$' and inet_server_addr()='127.0.0.1'::inet
 and inet_server_port()=55438 and exists(select from pg_database where datname='fiscal_template'
 and shobj_description(oid,'pg_database')='xicotti-lab-descartavel')) is not true
 then raise exception 'Exige banco descartável do laboratório';end if;
end $$;
select private.laboratorio53();

-- Impede também a corrida inversa com documento numérico digitado manualmente.
create unique index documento53 on private.compras_revenda
(fornecedor, nullif(ltrim(regexp_replace(documento,'[^0-9]','','g'),'0'),''))
where documento ~* '^[[:space:]]*(NF-?E?)?[[:space:]./-]*[0-9]+[[:space:]]*$';
-- Catálogo positivo, alimentado apenas por fixtures do laboratório.
create table private.revenda53(produto uuid primary key references public.produtos);
revoke all on private.revenda53 from public,anon,authenticated,service_role;

create table private.previas53(
 id uuid primary key default gen_random_uuid(), autor uuid not null, criado timestamptz default clock_timestamp(),
 memoria jsonb not null
);
create table private.lancamentos53(
 chave text primary key, hash text unique not null, previa uuid unique not null references private.previas53,
 compra uuid unique not null references private.compras_revenda, autor uuid not null,
 instante timestamptz default clock_timestamp(), comprovante jsonb not null
);
revoke all on private.previas53,private.lancamentos53 from public,anon,authenticated,service_role;

create function public.receber53(p_hash text,p_recebimento jsonb,p_previa uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
<<receber53>>
declare
 a private.xml_arquivos; e jsonb; i jsonb; r jsonb; p public.produtos; plano jsonb; idp uuid;
 itens jsonb:='[]'; linhas jsonb:='[]'; parcelas jsonb; fornecedor uuid; numero text;
 entrada date; emissao date; qtd numeric; unitario numeric; total numeric; acumulado numeric:=0;
 anterior numeric:=0; parcial numeric; compra uuid:=gen_random_uuid(); recibo jsonb; titulos jsonb; categoria jsonb; doc xml;
 ns text[]:=array[array['n','http://www.portalfiscal.inf.br/nfe']];
begin
 perform private.laboratorio53();
 if auth.uid() is null or private.eh_administrador() is not true or private.tem_permissao('estoque') is not true
 or private.tem_permissao('financeiro') is not true then raise exception 'Acesso restrito'; end if;
 if current_setting('transaction_isolation')<>'read committed' then raise exception 'Exige read committed';end if;
 if p_recebimento->>'situacao' is distinct from 'integral' or p_recebimento->>'destino' is distinct from 'revenda'
 then raise exception 'Somente recebimento integral para revenda. Parcial, cancelamento, devolução, consumo e imobilizado bloqueados';end if;
 if length(trim(coalesce(p_recebimento->>'motivo','')))<5 or p_recebimento->'parcelas_aprovadas' is distinct from 'true'::jsonb
 then raise exception 'Documente a conferência e aprove as duplicatas';end if;
 select * into strict a from private.xml_arquivos where hash=p_hash;
 if private.documento52(a.dados->>'origem') is distinct from '00000000000000'
 or private.documento52(a.dados->>'destino') is distinct from '11111111111111'
 then raise exception 'Somente participantes fictícios';end if;
 -- Serializa inclusive com a entrada manual. Escopo deliberadamente pequeno de laboratório.
 perform pg_advisory_xact_lock(hashtextextended('conciliacao521/00000000000000',0));
 lock table private.xml_arquivos,private.revisoes52,public.empresa,public.clientes_fornecedores in share mode;
 lock table private.compras_revenda,public.produtos,public.movimentacoes_estoque,public.financeiro in share row exclusive mode;
 if exists(select from private.lancamentos53 where chave=a.chave or hash=p_hash) then raise exception 'XML já lançado';end if;
 e:=public.conciliar52(p_hash);
 doc:=xmlparse(document ltrim(convert_from(a.original,'UTF8'),chr(65279)));
 if not xpath_exists('//n:nfeProc/n:protNFe/n:infProt[n:cStat="100"]/n:nProt',doc,ns)
 or not xpath_exists('//n:infNFe/n:ide[n:tpAmb="2" and n:tpNF="1" and n:finNFe="1"]',doc,ns)
 or xpath_exists('//n:infNFe/n:pag | //n:evento | //n:retEvento | //n:infNFe/n:det/n:prod/n:rastro',doc,ns)
 then raise exception 'Exige compra normal fictícia com protocolo e duplicatas, sem pagamentos, eventos ou rastros externos';end if;
 fornecedor:=(e#>>'{parceiros,0,id}')::uuid;
 numero:=(a.dados->>'numero')::int::text;
 emissao:=left(a.dados->>'emissao',10)::date;
 entrada:=(p_recebimento->>'entrada')::date;
 total:=(e->>'total')::numeric;
 if entrada is null or entrada<emissao or entrada>(now() at time zone 'America/Sao_Paulo')::date or total<=0
 then raise exception 'Data de entrada ou total inválido';end if;
 if exists(select from private.compras_revenda c where c.fornecedor=receber53.fornecedor and
 (regexp_replace(c.documento,'[^0-9]','','g')=a.chave or
 regexp_replace(c.documento,'[^0-9]','','g') ~ ('^0*'||numero||'$')
 or (not exists(select from private.lancamentos53 feito where feito.compra=c.id) and c.total=receber53.total and (c.emissao=receber53.emissao or c.data_entrada=entrada))))
 or exists(select from public.movimentacoes_estoque m where m.parceiro_id=fornecedor and m.tipo='entrada' and
 (regexp_replace(m.documento_referencia,'[^0-9]','','g') ~ ('^0*'||numero||'$') or m.documento_referencia=a.chave))
 then raise exception 'Possível compra manual duplicada. Revisão obrigatória';end if;
 if e->'aprovado' is distinct from 'true'::jsonb or e->>'token' is distinct from p_recebimento->>'token'
 then raise exception 'Conciliação pendente ou alterada';end if;
 if jsonb_array_length(e->'parcelas') not between 1 and 12 or exists(
 select from jsonb_array_elements(e->'parcelas') x where nullif(trim(x->>'numero'),'') is null
 or (x->>'valor')::numeric<=0 or (x->>'vencimento')::date<emissao or not isfinite((x->>'vencimento')::date))
 or (select count(distinct x->>'numero') from jsonb_array_elements(e->'parcelas') x)<>jsonb_array_length(e->'parcelas')
 then raise exception 'Duplicatas obrigatórias, únicas e válidas';end if;
 parcelas:=e->'parcelas';
 if jsonb_typeof(p_recebimento->'itens') is distinct from 'array' or jsonb_array_length(p_recebimento->'itens')<>jsonb_array_length(e->'itens')
 then raise exception 'Confira todos os itens';end if;
 for i in select value from jsonb_array_elements(e->'itens') loop
   select value into strict r from jsonb_array_elements(p_recebimento->'itens') where value->>'item'=i->>'item';
   qtd:=(i->>'convertida')::numeric;
   if (r->>'quantidade')::numeric is distinct from qtd or nullif(trim(r->>'lote'),'') is null
   then raise exception 'Quantidade divergente ou lote ausente';end if;
   select * into strict p from public.produtos where id=(i#>>'{vinculo,produto,id}')::uuid and ativo;
   perform 1 from private.revenda53 where produto=p.id for share;
   if not found then raise exception 'Item sem destinação de revenda validada';end if;
   if itens @> jsonb_build_array(jsonb_build_object('produto_id',p.id)) then raise exception 'Múltiplos lotes por produto bloqueados';end if;
   unitario:=round((i->>'valor')::numeric/qtd,2);
   acumulado:=acumulado+(i->>'valor')::numeric;
   parcial:=round(total*acumulado/(a.dados->>'mercadorias')::numeric,2);
   if round(unitario*qtd,2) is distinct from (i->>'valor')::numeric or parcial-anterior is distinct from (i->>'custo')::numeric
    or parcial<=anterior then raise exception 'Precisão ou rateio incompatível com o ERP';end if;
   itens:=itens||jsonb_build_object('produto_id',p.id,'quantidade',qtd,'custo',unitario);
   linhas:=linhas||jsonb_build_object('produto',p.nome,'id',p.id,'lote',r->>'lote','antes',p.estoque_atual,
    'depois',p.estoque_atual+qtd,'un',p.unidade_medida,'aquisicao',parcial-anterior,'medio_anterior',p.custo_medio,
    'medio_previsto',round((greatest(p.estoque_atual,0)*p.custo_medio+parcial-anterior)/(greatest(p.estoque_atual,0)+qtd),2),
    'preco',p.preco_venda,'rateio',i->'rateio');
   anterior:=parcial;
 end loop;
 if anterior is distinct from total then raise exception 'Total incompatível';end if;
 select jsonb_build_object('codigo',codigo,'conta',conta_gerencial,'compra_estoque',compra_estoque)
 into strict categoria from public.categorias_financeiras
 where codigo='compra-estoque-revenda' and ativo and compra_estoque for share;
 plano:=jsonb_build_object('hash',p_hash,'chave',a.chave,'recebimento',p_recebimento,'linhas',linhas,
 'revisao',e#>>'{historico,0,seq}','contabil',jsonb_build_object('estoque',total,'fornecedores',total,'credito_fiscal',null,'categoria',categoria,'escriturado',false),
 'compra',jsonb_build_object('fornecedor',fornecedor,'documento',numero,'emissao',emissao,'entrada',entrada,
 'frete',coalesce(a.dados->>'frete','0'),'seguro',coalesce(a.dados->>'seguro','0'),
 'despesas',coalesce(a.dados->>'outros','0'),'desconto',coalesce(a.dados->>'desconto','0'),
 'itens',itens,'boletos',parcelas,'total',total));
 if p_previa is null then
  insert into private.previas53(autor,memoria) values(auth.uid(),plano) returning id into idp;
  return plano||jsonb_build_object('previa',idp);
 end if;
 if not exists(select from private.previas53 where id=p_previa and autor=auth.uid() and memoria=plano
 and criado>clock_timestamp()-interval '15 minutes') then raise exception 'Prévia vencida ou alterada';end if;
 perform public.registrar_compra_boletos(compra,plano->'compra');
 select jsonb_agg(jsonb_build_object('id',l.id,'entrada',l.entrada,'produto',l.produto,'quantidade',l.quantidade,
 'medio',pr.custo_medio,'custo',m.custo_total_compra)) into recibo
 from private.lotes_comerciais l join public.movimentacoes_estoque m on m.id=l.entrada
 join public.produtos pr on pr.id=l.produto join jsonb_array_elements(linhas) x on x->>'id'=pr.id::text
 where l.compra=receber53.compra and l.fornecedor=receber53.fornecedor and l.documento=numero
 and pr.estoque_atual=(x->>'depois')::numeric and pr.preco_venda is not distinct from (x->>'preco')::numeric
 and pr.custo_medio=(x->>'medio_previsto')::numeric and m.custo_total_compra=(x->>'aquisicao')::numeric;
 if jsonb_array_length(recibo) is distinct from jsonb_array_length(itens)
 or (select sum(valor_original) from public.financeiro where compra_id=compra and tipo='pagar') is distinct from total
 then raise exception 'Impactos divergentes';end if;
 select jsonb_agg(jsonb_build_object('id',f.id,'valor',f.valor_original,'vencimento',f.vencimento) order by f.numero_parcela)
 into titulos from public.financeiro f where f.compra_id=compra and f.categoria=receber53.categoria->>'codigo'
 and f.tipo='pagar' and f.parceiro_id=fornecedor;
 if jsonb_array_length(titulos) is distinct from jsonb_array_length(parcelas)
 then raise exception 'Títulos divergentes';end if;
 insert into private.lancamentos53 values(a.chave,p_hash,p_previa,compra,auth.uid(),default,jsonb_build_object('lotes',recibo,'titulos',titulos));
 return plano||jsonb_build_object('operacao',compra,'lotes',recibo,'titulos',titulos);
end $$;
revoke all on function public.receber53(text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.receber53(text,jsonb,uuid) to authenticated;
commit;
