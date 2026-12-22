begin;
-- Histórico independente. Nenhuma FK ou escrita de volta nos registros operacionais.
create table private.custos_gerenciais(
 id uuid primary key default gen_random_uuid(), produto uuid not null, versao bigint not null,
 anterior uuid unique references private.custos_gerenciais, autor uuid not null default auth.uid(),
 instante timestamptz not null default clock_timestamp(), justificativa text not null check(length(trim(justificativa)) between 5 and 400),
 memoria jsonb not null, unique(produto,versao));
revoke all on private.custos_gerenciais from public,anon,authenticated,service_role;
create trigger preservar_custos before update or delete or truncate on private.custos_gerenciais
 for each statement execute function private.fiscal_imutavel();

-- Fatores significam unidades físicas, kg e embalagens por uma medida cadastrada.
create function private.medidas_custo(total numeric,q numeric,u text,f jsonb) returns jsonb
language plpgsql immutable set search_path='' as $$
declare n numeric; peso numeric; embalagens numeric;
begin
 if jsonb_typeof(f) is distinct from 'object' or exists(select from jsonb_each(f)
 where key not in ('unidades','kg','embalagens') or jsonb_typeof(value)<>'string'
 or value#>>'{}' !~ '^[0-9]{1,10}([.][0-9]{1,9})?$' or (value#>>'{}')::numeric<=0)
 then raise exception 'Fator de conversão inválido';end if;
 n:=(f->>'unidades')::numeric;peso:=(f->>'kg')::numeric;embalagens:=(f->>'embalagens')::numeric;
 if (u in ('unidade','milheiro') and n is not null) or (u='kg' and peso is not null) or (u='saco' and embalagens is not null)
 then raise exception 'Preserve a unidade cadastrada';end if;
 if u='unidade' then n:=1;elsif u='milheiro' then n:=1000;elsif u='kg' then peso:=1;elsif u='saco' then embalagens:=1;end if;
 if q is null or q<=0 or total is null then return null;end if;
 return jsonb_build_object('cadastro',round(total/q,8)::text,'unidade',round(total/(q*n),8)::text,
 'centena',round(total*100/(q*n),8)::text,'milheiro',round(total*1000/(q*n),8)::text,
 'kg',round(total/(q*peso),8)::text,'embalagem',round(total/(q*embalagens),8)::text);
end $$;

create function private.lotes_custo(prod uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'ordem',l.ordem,'quantidade',l.quantidade::text,
 'entrada',l.entrada,'compra',l.compra,'prova',private.estado_lote(l.id),'revisao',r.id,
 'origem',case when l.ajuste_direto or (l.entrada is null and r.abertura_unica is not true)
 or private.retorno_pendente(m) then 'pendente'
 when p.lote is not null and l.compra is null then 'propria'
 when p.lote is null and l.fornecedor is not null and nullif(trim(l.documento),'') is not null then 'terceiros'
 else 'pendente' end,
 'valor_movimento',m.valor_movimento::text,'custo_unitario',m.custo_unitario::text,
 'nota_unitario',m.custo_unitario_nota::text,'incorporado',m.custo_total_compra::text,
 'perdas',coalesce((select jsonb_agg(jsonb_build_object('evento',e.id,'movimento',a.saida,
 'tipo',e.tipo,'causa',e.causa,'quantidade',a.quantidade::text,'competencia',e.competencia,
 'prejuizo_evento',e.prejuizo::text,'custo_evento',e.custo_unitario::text) order by e.id)
 from private.alocacoes_comerciais a join public.perdas_operacionais e on e.movimento_id=a.saida
 where a.lote=l.id and not exists(select from private.estornos_comerciais x where x.saida=a.saida)),'[]'))
 order by l.ordem),'[]')
 from private.lotes_comerciais l left join private.producao_comercial p on p.lote=l.id
 left join public.movimentacoes_estoque m on m.id=l.entrada
 left join lateral (select id,abertura_unica from private.revisoes_comerciais where lote=l.id order by id desc limit 1) r on true
 where l.produto=prod
$$;

create function private.aquisicao_custo(l jsonb) returns jsonb language plpgsql stable set search_path='' as $$
declare c private.compras_revenda; nota jsonb; trib jsonb; sim uuid; pesos jsonb; rateio jsonb;
 bruto numeric; registrado numeric:=(l->>'incorporado')::numeric; esperado numeric; aliquotas jsonb;
begin
 select * into c from private.compras_revenda where id=(l->>'compra')::uuid;
 if c.id is null or c.fornecedor is distinct from (l#>>'{prova,fornecedor}')::uuid
 or c.documento is distinct from l#>>'{prova,documento}' or registrado is null
 then return jsonb_build_object('pendencia','Compra ou custo incorporado sem comprovação');end if;
 select jsonb_object_agg(id,round(quantidade*custo_unitario_nota,2)::text),sum(round(quantidade*custo_unitario_nota,2))
 into pesos,bruto from public.movimentacoes_estoque where compra_id=c.id and tipo='entrada';
 esperado:=bruto+c.frete+c.seguro+c.despesas-c.desconto;
 if not (pesos ? (l->>'entrada')) or bruto is null or bruto<=0 or esperado is null
 or esperado is distinct from c.total+(case when c.transportadora is null then 0 else c.frete end)
 or exists(select from public.movimentacoes_estoque where compra_id=c.id and
 (tipo<>'entrada' or custo_unitario_nota is null or custo_total_compra is null or valor_movimento is distinct from custo_total_compra))
 or esperado is distinct from (select sum(custo_total_compra) from public.movimentacoes_estoque where compra_id=c.id)
 then return jsonb_build_object('pendencia','Compra não conciliada');end if;
 nota:=jsonb_build_object('frete',c.frete::text,'seguro',c.seguro::text,'despesas',c.despesas::text,'desconto',c.desconto::text);
 rateio:=(private.ratear_base(nota,pesos)->(l->>'entrada'))||jsonb_build_object('mercadoria',pesos->(l->>'entrada'));
 select id into sim from private.simulacoes_comerciais where tipo='COMPRA' and operacao=c.id order by versao desc limit 1;
 if sim is not null then
 trib:=public.consultar_simulacao(sim);
 if trib->>'atual'='true' and trib#>>'{memoria,soma_simulada}' is not null then
 select jsonb_agg(x) into aliquotas from jsonb_array_elements(trib#>'{memoria,linhas}') x where x->>'item'=l->>'entrada' and x->>'lote'=l->>'id';
 end if;end if;
 return jsonb_build_object('total',registrado::text,'nota',nota,'rateio',rateio,
 'residuo',(registrado-((rateio->>'mercadoria')::numeric+(rateio->>'frete')::numeric+(rateio->>'seguro')::numeric
 +(rateio->>'despesas')::numeric-(rateio->>'desconto')::numeric))::text,
 'simulacao',sim,'tributos',aliquotas,'tributos_pendentes',aliquotas is null);
end $$;

create function private.compor_custo(prod uuid,cfg jsonb) returns jsonb language plpgsql stable set search_path='' set timezone='UTC' as $$
declare
 p public.produtos; lotes jsonb:=private.lotes_custo(prod); l jsonb; pesos jsonb; rateios jsonb:='{}'; item record;
 origem text; chave text; fonte text; valor numeric; custo numeric; inicial numeric; perdas numeric; util numeric;
 parcelas jsonb; compra jsonb; linhas jsonb:='[]'; falhas text[]:='{}'; fontes text[]:='{}'; incompleto boolean:=false;
 obrigatorios text[]:=array['racao','mao_de_obra','energia','medicamentos','insumos','manutencao','depreciacao','indiretas'];
 resumo jsonb;f jsonb:=cfg->'fatores'; classe text:=cfg->>'classe'; disposicao text:=cfg->>'perdas';
begin
 select * into strict p from public.produtos where id=prod;
 if coalesce(classe,'') not in ('alevino','juvenil','adulto','nao_aplicavel','pendente')
 or coalesce(disposicao,'') not in ('absorver','segregar')
 or jsonb_typeof(cfg->'producao') is distinct from 'object'
 or jsonb_typeof(cfg->'fonte') is distinct from 'string' or nullif(trim(cfg->>'fonte'),'') is null
 then raise exception 'Informe classificação, fonte e tratamento das perdas';end if;
 perform private.medidas_custo(null,null,p.unidade_medida::text,f);
 if classe='pendente' then falhas:=array_append(falhas,'Fase biológica pendente');end if;
 if lotes='[]' then falhas:=array_append(falhas,'Sem lotes comerciais');end if;
 if exists(select from private.lotes_comerciais l join public.movimentacoes_estoque m on m.id=l.entrada
 where l.produto=prod and (l.quantidade<>m.quantidade or m.produto_id<>prod or m.tipo<>'entrada'))
 then falhas:=array_append(falhas,'Entrada incompatível com o lote');end if;
 if exists(select from public.perdas_operacionais e where e.produto_id=prod
 and not exists(select from private.estornos_comerciais x where x.saida=e.movimento_id)
 and e.quantidade is distinct from (select sum(a.quantidade) from private.alocacoes_comerciais a where a.saida=e.movimento_id))
 then falhas:=array_append(falhas,'Perda sem alocação integral por lote');end if;
 if exists(select from public.movimentacoes_estoque x where x.produto_id=prod and x.tipo='saida'
 and x.motivo_classificado::text in ('perda','mortalidade','quebra')
 and not exists(select from public.perdas_operacionais e where e.movimento_id=x.id))
 then falhas:=array_append(falhas,'Saída de perda sem registro operacional');end if;
 if exists(select from jsonb_array_elements(lotes) x where x->>'origem'='propria') then
 if not ((cfg->'producao') ?& obrigatorios) then incompleto:=true;end if;
 for item in select * from jsonb_each(cfg->'producao') loop
 if not item.key=any(obrigatorios) then raise exception 'Componente desconhecido';end if;
 if item.value->>'valor' is null then incompleto:=true;continue;end if;
 fonte:=lower(trim(item.value->>'fonte'));
 if jsonb_typeof(item.value->'fonte') is distinct from 'string' or jsonb_typeof(item.value->'valor')<>'string' or item.value->>'valor' !~ '^[0-9]{1,12}([.][0-9]{1,2})?$'
 or coalesce(item.value->>'criterio','') not in ('quantidade','igual')
 or nullif(fonte,'') is null or fonte=any(fontes) then raise exception 'Confira valor, rateio ou referência duplicada';end if;
 fontes:=array_append(fontes,fonte);valor:=(item.value->>'valor')::numeric;
 select jsonb_object_agg(x->>'id',case when item.value->>'criterio'='igual' then '1' else x->>'quantidade' end)
 into pesos from jsonb_array_elements(lotes) x where x->>'origem'='propria';
 rateios:=rateios||jsonb_build_object(item.key,private.ratear_base(jsonb_build_object('valor',valor::text),pesos));
 end loop;
 if incompleto then falhas:=array_append(falhas,'Composição própria incompleta');end if;
 elsif cfg->'producao'<>'{}' then raise exception 'Produto sem produção própria comprovada';end if;
 for l in select value from jsonb_array_elements(lotes) loop
 origem:=l->>'origem';chave:=l->>'id';inicial:=(l->>'quantidade')::numeric;
 select coalesce(sum((x->>'quantidade')::numeric),0) into perdas from jsonb_array_elements(l->'perdas') x;
 util:=inicial-perdas;compra:=null;parcelas:=null;custo:=null;
 if origem='propria' then
 select jsonb_object_agg(key,value#>>array[chave,'valor']) into parcelas from jsonb_each(rateios);
 if not incompleto then select sum(value::numeric) into custo from jsonb_each_text(parcelas);end if;
 elsif origem='terceiros' then
 compra:=private.aquisicao_custo(l);custo:=(compra->>'total')::numeric;
 if custo is null then falhas:=array_append(falhas,'Aquisição pendente · '||chave);end if;
 else falhas:=array_append(falhas,'Procedência pendente · '||chave);end if;
 if util<=0 then falhas:=array_append(falhas,'Sem quantidade aproveitável · '||chave);end if;
 valor:=case when util>0 then case when disposicao='absorver' then custo else custo-round(custo*perdas/inicial,2) end end;
 linhas:=linhas||jsonb_build_array(l||jsonb_build_object('producao',parcelas,'aquisicao',compra,'total',custo::text,
 'perdida',perdas::text,'util',util::text,'segregado',(custo-valor)::text,'atribuido',valor::text,
 'medidas',private.medidas_custo(valor,util,p.unidade_medida::text,f)));
 end loop;
 if cardinality(falhas)=0 then
 select jsonb_agg(jsonb_build_object('origem',grupo,'quantidade',q::text,'custo',v::text,
 'medidas',private.medidas_custo(v,q,p.unidade_medida::text,f)) order by grupo) into resumo from (
 select coalesce(x->>'origem','conjunto') grupo,sum((x->>'util')::numeric) q,sum((x->>'atribuido')::numeric) v
 from jsonb_array_elements(linhas) x group by grouping sets ((x->>'origem'),())) g;
 end if;
 return jsonb_build_object('formato','4.1','produto',p.nome,'codigo',p.codigo,'categoria',p.categoria,'unidade',p.unidade_medida,
 'medio',p.custo_medio::text,'config',cfg,'lotes',linhas,'resumo',resumo,'pendencias',falhas,'definitivo',false);
end $$;

create function public.registrar_custo_gerencial(p_produto uuid,p_config jsonb,p_justificativa text,p_anterior uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare n bigint; r private.custos_gerenciais;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 n:=private.proxima_fiscal('custo/'||p_produto);
 if p_anterior is distinct from (select id from private.custos_gerenciais where produto=p_produto order by versao desc limit 1)
 then raise exception 'Versão alterada. Atualize o painel';end if;
 insert into private.custos_gerenciais(produto,versao,anterior,justificativa,memoria)
 values(p_produto,n,p_anterior,p_justificativa,private.compor_custo(p_produto,p_config)) returning * into r;
 return to_jsonb(r);
end $$;

create function public.painel_custos_gerenciais(p_produto uuid default null) returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 if p_produto is null then return jsonb_build_object('produtos',coalesce((select jsonb_agg(jsonb_build_object(
 'id',p.id,'nome',p.nome,'unidade',p.unidade_medida,'codigo',p.codigo,'classe',c.memoria#>>'{config,classe}') order by p.nome)
 from public.produtos p left join lateral (select memoria from private.custos_gerenciais where produto=p.id order by versao desc limit 1) c on true),'[]'));end if;
 return jsonb_build_object('lotes',private.lotes_custo(p_produto),'historico',coalesce((select jsonb_agg(to_jsonb(h) order by versao desc)
 from private.custos_gerenciais h where produto=p_produto),'[]'));
end $$;
revoke all on function private.medidas_custo(numeric,numeric,text,jsonb),private.lotes_custo(uuid),private.aquisicao_custo(jsonb),
 private.compor_custo(uuid,jsonb),public.registrar_custo_gerencial(uuid,jsonb,text,uuid),public.painel_custos_gerenciais(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.registrar_custo_gerencial(uuid,jsonb,text,uuid),public.painel_custos_gerenciais(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
