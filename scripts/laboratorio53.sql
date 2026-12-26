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
-- Custo médio e custo do movimento já são numeric(26,12) no ERP.
alter table public.movimentacoes_estoque alter column custo_unitario_nota type numeric(26,12);

-- Chave completa, referência manual 55/série/número ou número sem série (reserva todas).
create function private.identidade531(d text) returns int[] language sql immutable set search_path='' as $$
 select case
 when d ~ '^[0-9]{44}$' then array[substr(d,21,2)::int,substr(d,23,3)::int,substr(d,26,9)::int]
 when d ~ '^[0-9]{2}/[0-9]{1,3}/[0-9]{1,9}$' then string_to_array(d,'/')::int[]
 when d ~* '^[[:space:]]*(NF-?E?)?[[:space:]./-]*[0-9]{1,9}[[:space:]]*$'
 then array[55,-1,regexp_replace(d,'[^0-9]','','g')::int] end
$$;
create table private.reservas531(
 emitente text, modelo int, numero int, series int[] not null,
 primary key(emitente,modelo,numero)
);
revoke all on private.reservas531 from public,anon,authenticated,service_role;
create function private.reservar531() returns trigger language plpgsql security definer set search_path='' as $$
declare k int[]:=private.identidade531(trim(new.documento)); emissor text;
begin
 select private.documento52(cpf_cnpj) into emissor from public.clientes_fornecedores where id=new.fornecedor;
 if k is null or emissor is null then raise exception 'Documento manual sem identificação segura';end if;
 if length(trim(new.documento))=44 and substr(trim(new.documento),7,14)<>emissor
 then raise exception 'Emitente divergente';end if;
 insert into private.reservas531 as r values(emissor,k[1],k[3],array[k[2]])
 on conflict(emitente,modelo,numero) do update set series=r.series||excluded.series
 where k[2]<>-1 and not (r.series && array[-1,k[2]]);
 if not found then raise exception 'Documento já registrado';end if;
 return new;
end $$;
create trigger reservar531 before insert on private.compras_revenda for each row execute function private.reservar531();
revoke all on function private.reservar531(),private.identidade531(text) from public,anon,authenticated,service_role;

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
 entrada date; emissao date; qtd numeric; unitario numeric; total numeric; ident int[]; lote jsonb; lotes jsonb;
 pesos jsonb; partes jsonb; saldo numeric; valor numeric; medio numeric; seq int:=0;
 grupo uuid; mov uuid; conferido jsonb;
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
 ident:=private.identidade531(a.chave);
 if ident is null or ident is distinct from array[55,(a.dados->>'serie')::int,numero::int] then raise exception 'Identidade divergente';end if;
 if exists(select from private.compras_revenda c
 join public.clientes_fornecedores cf on cf.id=c.fornecedor
 cross join lateral (select private.identidade531(trim(c.documento)) k) d
 where private.documento52(cf.cpf_cnpj)=substr(a.chave,7,14)
 and (k is null or (k[1]=ident[1] and k[3]=ident[3] and k[2] in (-1,ident[2]))))
 or exists(select from public.movimentacoes_estoque m
 cross join lateral (select private.identidade531(trim(m.documento_referencia)) k) d
 where m.parceiro_id=fornecedor and m.tipo='entrada' and m.compra_id is null
 and (k is null or (k[1]=ident[1] and k[3]=ident[3] and k[2] in (-1,ident[2]))))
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
   select * into strict p from public.produtos where id=(i#>>'{vinculo,produto,id}')::uuid and ativo;
   perform 1 from private.revenda53 where produto=p.id for share;
   if not found then raise exception 'Item sem destinação de revenda validada';end if;
   if p.estoque_atual<0 then raise exception 'Saldo negativo exige revisão';end if;
   lotes:=coalesce(r->'lotes',jsonb_build_array(r));
   if jsonb_array_length(lotes) not between 1 and 100 or exists(
     select from jsonb_array_elements(lotes) l where nullif(trim(l->>'lote'),'') is null
     or coalesce(l->>'quantidade','') !~ '^[0-9]{1,11}([.][0-9]{1,3})?$'
     or (l->>'quantidade')::numeric<=0
     or (p.unidade_medida='unidade' and mod((l->>'quantidade')::numeric,1)<>0))
   or (select sum((l->>'quantidade')::numeric) from jsonb_array_elements(lotes) l) is distinct from qtd
   then raise exception 'Quantidade divergente ou lote ausente';end if;
   select jsonb_object_agg(upper(trim(l->>'lote')),l->>'quantidade') into pesos from jsonb_array_elements(lotes) l;
   partes:=private.ratear_base(jsonb_build_object('aquisicao',i->>'custo'),pesos);
   if (select sum((value->>'aquisicao')::numeric) from jsonb_each(partes)) is distinct from (i->>'custo')::numeric
   then raise exception 'Custo do item divergente';end if;
   unitario:=round((i->>'valor')::numeric/qtd,12);
   itens:=itens||jsonb_build_object('produto_id',p.id,'quantidade',qtd,'custo',unitario,'bruto',i->>'valor');
   select (x->>'depois')::numeric,(x->>'valor_final')::numeric,(x->>'medio_previsto')::numeric into saldo,valor,medio
     from jsonb_array_elements(linhas) with ordinality j(x,n) where x->>'id'=p.id::text order by n desc limit 1;
   if not found then saldo:=p.estoque_atual;valor:=p.valor_estoque;medio:=p.custo_medio;end if;
   for lote in select value from jsonb_array_elements(lotes) loop
    if exists(select from jsonb_array_elements(linhas) x where x->>'id'=p.id::text and upper(x->>'lote')=upper(trim(lote->>'lote')))
    then raise exception 'Lote repetido para o produto';end if;
    qtd:=(lote->>'quantidade')::numeric;
    parcial:=(partes#>>array[upper(trim(lote->>'lote')),'aquisicao'])::numeric;
    if parcial is null or parcial<=0 then raise exception 'Lote sem valor conciliável';end if;
    valor:=valor+parcial;
    linhas:=linhas||jsonb_build_object('item',i->>'item','produto',p.nome,'id',p.id,'lote',trim(lote->>'lote'),
     'antes',saldo,'depois',saldo+qtd,'quantidade',qtd,'un',p.unidade_medida,'aquisicao',parcial,
     'medio_anterior',medio,'valor_final',valor,'medio_previsto',round(valor/(saldo+qtd),12),
     'unitario_nota',unitario::text,'unitario_lote',round(parcial/qtd,12)::text,
     'preco',p.preco_venda,'rateio_item',i->'rateio');
    saldo:=saldo+qtd; medio:=round(valor/saldo,12); anterior:=anterior+parcial;
   end loop;
 end loop;
 if anterior is distinct from total then raise exception 'Total incompatível';end if;
 select jsonb_build_object('codigo',codigo,'conta',conta_gerencial,'compra_estoque',compra_estoque)
 into strict categoria from public.categorias_financeiras
 where codigo='compra-estoque-revenda' and ativo and compra_estoque for share;
 plano:=jsonb_build_object('hash',p_hash,'chave',a.chave,'recebimento',p_recebimento,'linhas',linhas,
 'revisao',e#>>'{historico,0,seq}','contabil',jsonb_build_object('estoque',total,'fornecedores',total,'credito_fiscal',null,'categoria',categoria,'escriturado',false),
 'identidade',jsonb_build_object('emitente',substr(a.chave,7,14),'modelo',ident[1],'serie',ident[2],'numero',ident[3]),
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
 -- Caminho de laboratório. Usa as tabelas, numeração e gatilhos do ERP sem
 -- passar pelo rateio proporcional obrigatório do formulário manual.
 insert into private.compras_revenda(id,fornecedor,documento,data_entrada,total,parcelas,criado_por,
    emissao,frete,seguro,despesas,desconto)
 values(compra,fornecedor,a.chave,entrada,total,jsonb_array_length(parcelas),auth.uid(),emissao,
    (plano#>>'{compra,frete}')::numeric,(plano#>>'{compra,seguro}')::numeric,
    (plano#>>'{compra,despesas}')::numeric,(plano#>>'{compra,desconto}')::numeric);
 if jsonb_array_length(parcelas)>1 then grupo:=gen_random_uuid();end if;
 for r in select value from jsonb_array_elements(parcelas) loop
   seq:=seq+1;
   insert into public.financeiro(compra_id,tipo,descricao,parceiro_id,categoria,competencia,vencimento,
    valor_original,valor_bruto,valor_liquido,criado_por,parcelamento_id,numero_parcela)
   values(compra,'pagar','Compra para revenda · Série '||ident[2]||' NF '||numero||' · Dup '||(r->>'numero'),
    fornecedor,'compra-estoque-revenda',entrada,(r->>'vencimento')::date,
    (r->>'valor')::numeric,(r->>'valor')::numeric,(r->>'valor')::numeric,auth.uid(),grupo,seq||'/'||jsonb_array_length(parcelas));
 end loop;
 recibo:='[]';
 for r in select value from jsonb_array_elements(linhas) loop
   insert into public.movimentacoes_estoque(compra_id,produto_id,tipo,quantidade,custo_unitario,
    custo_unitario_nota,custo_total_compra,data_movimentacao,parceiro_id,origem,documento_referencia,observacoes)
   values(compra,(r->>'id')::uuid,'entrada',(r->>'quantidade')::numeric,(r->>'unitario_lote')::numeric,
    (r->>'unitario_nota')::numeric,(r->>'aquisicao')::numeric,entrada,fornecedor,'Compra para revenda',a.chave,
    'Item '||(r->>'item')||' · Lote '||(r->>'lote')) returning id into mov;
   select jsonb_build_object('id',l.id,'entrada',l.entrada,'produto',l.produto,'quantidade',l.quantidade,
    'lote',r->>'lote','item',r->>'item','medio',pr.custo_medio,'custo',m.custo_total_compra,
    'unitario',m.custo_unitario::text,'nota',m.custo_unitario_nota::text) into strict conferido
   from private.lotes_comerciais l join public.movimentacoes_estoque m on m.id=l.entrada
   join public.produtos pr on pr.id=l.produto
   where l.entrada=mov and l.compra=receber53.compra and l.fornecedor=receber53.fornecedor and l.documento=a.chave
    and pr.estoque_atual=(r->>'depois')::numeric and pr.preco_venda is not distinct from (r->>'preco')::numeric
    and pr.custo_medio=(r->>'medio_previsto')::numeric and pr.valor_estoque=(r->>'valor_final')::numeric
    and l.quantidade=(r->>'quantidade')::numeric and l.produto=(r->>'id')::uuid
    and m.valor_movimento=(r->>'aquisicao')::numeric and m.custo_unitario=(r->>'unitario_lote')::numeric
    and m.custo_total_compra=(r->>'aquisicao')::numeric and m.custo_unitario_nota=(r->>'unitario_nota')::numeric;
   recibo:=recibo||conferido;
 end loop;
 if jsonb_array_length(recibo) is distinct from jsonb_array_length(linhas)
 or (select sum(valor_original) from public.financeiro where compra_id=compra and tipo='pagar') is distinct from total
 then raise exception 'Impactos divergentes';end if;
 select jsonb_agg(jsonb_build_object('id',f.id,'numero',x->>'numero','valor',f.valor_original,'vencimento',f.vencimento) order by n)
 into titulos from public.financeiro f join jsonb_array_elements(parcelas) with ordinality j(x,n)
 on f.numero_parcela=n||'/'||jsonb_array_length(parcelas)
 where f.compra_id=compra and f.categoria=receber53.categoria->>'codigo'
 and f.tipo='pagar' and f.parceiro_id=fornecedor and f.vencimento=(x->>'vencimento')::date
 and f.valor_original=(x->>'valor')::numeric and f.valor_original=f.valor_bruto and f.valor_bruto=f.valor_liquido;
 if jsonb_array_length(titulos) is distinct from jsonb_array_length(parcelas)
 or (select count(distinct numero_parcela) from public.financeiro where compra_id=compra)<>jsonb_array_length(parcelas)
 or (select count(*) from public.financeiro where compra_id=compra)<>jsonb_array_length(parcelas)
 then raise exception 'Títulos divergentes';end if;
 insert into private.lancamentos53 values(a.chave,p_hash,p_previa,compra,auth.uid(),default,jsonb_build_object('lotes',recibo,'titulos',titulos));
 return plano||jsonb_build_object('operacao',compra,'lotes',recibo,'titulos',titulos);
end $$;
revoke all on function public.receber53(text,jsonb,uuid) from public,anon,authenticated,service_role;
grant execute on function public.receber53(text,jsonb,uuid) to authenticated;
commit;
