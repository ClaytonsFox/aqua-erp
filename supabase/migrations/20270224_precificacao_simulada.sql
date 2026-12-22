begin;
create table private.cenarios_preco(
 id uuid primary key default gen_random_uuid(),produto uuid not null,versao bigint not null,
 anterior uuid unique references private.cenarios_preco,custo uuid not null references private.custos_gerenciais,
 autor uuid not null default auth.uid(),instante timestamptz not null default clock_timestamp(),
 memoria jsonb not null,unique(produto,versao));
revoke all on private.cenarios_preco from public,anon,authenticated,service_role;
create trigger preservar_preco before update or delete or truncate on private.cenarios_preco
 for each statement execute function private.fiscal_imutavel();

-- Valores decimais trafegam como texto. Campo vazio não vira zero.
create function private.param_preco(j jsonb,k text) returns numeric
language plpgsql immutable set search_path='' as $$
begin
 if j->>k is null or j->>k='' then return null;end if;
 if jsonb_typeof(j->k)<>'string' or (j->>k) !~ '^[0-9]{1,12}([.][0-9]{1,8})?$'
 then raise exception 'Valor inválido em %',k;end if;
 return (j->>k)::numeric;
end $$;

-- Número de medidas de venda por medida do cadastro.
create function private.fatores_preco(u text,f jsonb) returns jsonb language sql immutable set search_path='' as $$
 with base as (select case u when 'milheiro' then 1000 when 'unidade' then 1 else (f->>'unidades')::numeric end n)
 select jsonb_build_object('unidade',n::text,'centena',(n*0.01)::text,'milheiro',(n*0.001)::text,
 'kg',case when u='kg' then '1' else f->>'kg' end,
 'embalagem',case when u='saco' then '1' else f->>'embalagens' end) from base
$$;

create function private.faixa_preco(c jsonb,t jsonb,custo numeric,fatores jsonb,saldo numeric)
returns jsonb language plpgsql immutable set search_path='' as $$
declare
 q numeric:=private.param_preco(t,'volume'); alvo numeric:=private.param_preco(t,'alvo')*0.01;
 desconto numeric:=private.param_preco(t,'desconto')*0.01;
 fator numeric:=(fatores->>(c->>'medida'))::numeric; base numeric;
 taxas numeric:=(private.param_preco(c,'comissao_pct')+private.param_preco(c,'comercial_pct')+private.param_preco(c,'tributos_pct'))*0.01;
 mil numeric:=private.param_preco(c,'milheiro'); fixas numeric:=private.param_preco(c,'fixas');
 extras numeric:=private.param_preco(c,'comissao')+private.param_preco(c,'logistica')+private.param_preco(c,'comercial');
 metodo text:=c->>'metodo';v numeric; ideal numeric; piso numeric; equilibrio numeric; preco numeric; liquido numeric;
 receita numeric; contribuicao numeric;tab jsonb; falhas text[]:='{}';
begin
 if fator is null or (mil>0 and fatores->>'unidade' is null) then falhas:=array_append(falhas,'Conversão ausente');end if;
 if q is null or q<=0 or alvo is null or desconto is null or taxas is null or mil is null or fixas is null or extras is null
 then falhas:=array_append(falhas,'Parâmetros incompletos');end if;
 if taxas>=1 or desconto>=1 or (metodo<>'markup' and taxas+alvo>=1)
 then falhas:=array_append(falhas,'Percentuais inviáveis');end if;
 if q>saldo*fator then falhas:=array_append(falhas,'Volume acima do saldo selecionado');end if;
 if custo is null or custo<=0 then falhas:=array_append(falhas,'Custo sem validação');end if;
 if cardinality(falhas)>0 then return jsonb_build_object('entrada',t,'pendencias',falhas);end if;
 base:=q*custo/fator;
 if mil>0 then mil:=q*mil*(fatores->>'unidade')::numeric*0.001/fator;end if;
 v:=base+extras+mil;
 piso:=ceil(100*v/((1-taxas)*q))*0.01;
 equilibrio:=ceil(100*(v+fixas)/((1-taxas)*q))*0.01;
 ideal:=case metodo when 'markup' then (v+fixas)*(1+alvo)/(1-taxas)
 when 'margem' then (v+fixas)/(1-taxas-alvo)
 when 'contribuicao' then v/(1-taxas-alvo) end;
 preco:=ceil(100*ideal/q)*0.01;
 liquido:=round(preco*(1-desconto),2);
 if liquido=0 then return jsonb_build_object('entrada',t,'pendencias',jsonb_build_array('Preço promocional arredondado a zero'));end if;
 receita:=liquido*q;contribuicao:=receita*(1-taxas)-v;
 select jsonb_object_agg(key,case when value is not null then round(preco*fator/value::numeric,8)::text end)
 into tab from jsonb_each_text(fatores);
 return jsonb_build_object('entrada',t,'pendencias',falhas,'custo_volume',base::text,'comissao_milheiro',mil::text,
 'variaveis',v::text,'taxas',taxas::text,'fixas',fixas::text,'teorico',(ideal/q)::text,
 'sugerido',preco::text,'zero',piso::text,'equilibrio',equilibrio::text,'promocional',liquido::text,
 'receita',receita::text,'contribuicao',contribuicao::text,'resultado',(contribuicao-fixas)::text,
 'margem',round(100*(contribuicao-fixas)/nullif(receita,0),4)::text,
 'margem_contribuicao',round(100*contribuicao/nullif(receita,0),4)::text,
 'limite',trunc(100*(preco-piso)/preco,2)::text,
 'abaixo_equilibrio',liquido<equilibrio,'abaixo_zero',liquido<piso,'tabela',tab);
end $$;

create function private.saldos_preco(prod uuid) returns jsonb language sql stable set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',l.id,'ordem',l.ordem,'data',m.data_movimentacao,
 'disponivel',(l.quantidade-coalesce((select sum(a.quantidade) from private.alocacoes_comerciais a
 where a.lote=l.id and not exists(select from private.estornos_comerciais e where e.saida=a.saida)),0))::text,
 'inseguro',l.ajuste_direto or l.entrada is null or private.retorno_pendente(m)
 or coalesce(m.origem,'')||' '||coalesce(m.observacoes,'') ~* 'transfer|remanej')
 order by l.ordem),'[]') from private.lotes_comerciais l left join public.movimentacoes_estoque m on m.id=l.entrada where l.produto=prod
$$;

create function private.avaliar_preco(h private.custos_gerenciais,c jsonb) returns jsonb
language plpgsql stable set search_path='' set timezone='UTC' as $$
declare
 p public.produtos; ref text:=c->>'referencia';l jsonb;s jsonb; t jsonb; resultado jsonb;
 saldo numeric:=0; soma numeric:=0; custo numeric; anteriores numeric; minimo numeric; maximo numeric; volume numeric;
 saldos jsonb:=private.saldos_preco(h.produto); escolhidos jsonb:='[]'; linhas jsonb:='[]'; falhas text[]:='{}'; fatores jsonb;
 inicio date:=(c->>'inicio')::date;fim date:=(c->>'fim')::date;
 de date:=(c->>'de')::date; ate date:=(c->>'ate')::date; completo boolean:=true;
begin
 select * into strict p from public.produtos where id=h.produto;
 if jsonb_typeof(c->'fonte') is distinct from 'string' or jsonb_typeof(c->'fonte_tributos') is distinct from 'string'
 then falhas:=array_append(falhas,'Referências documentais ausentes');end if;
 if coalesce(ref,'') not in ('historico','periodo','medio','reposicao','producao','projetado')
 or coalesce(c->>'metodo','') not in ('markup','margem','contribuicao')
 or coalesce(c->>'medida','') not in ('unidade','centena','milheiro','kg','embalagem')
 or coalesce(c->>'canal','') not in ('varejo','atacado')
 or jsonb_typeof(c->'faixas') is distinct from 'array' or jsonb_array_length(c->'faixas') not between 1 and 40
 or jsonb_typeof(c->'lotes') is distinct from 'array' or nullif(trim(c->>'nome'),'') is null
 then raise exception 'Cenário incompleto';end if;
 if inicio is null or fim is null or not isfinite(inicio) or not isfinite(fim) or current_date not between inicio and fim
 then falhas:=array_append(falhas,'Vigência inválida');end if;
 if c->'validado' is distinct from 'true'::jsonb or nullif(trim(c->>'fonte'),'') is null
 then falhas:=array_append(falhas,'Falta validar custos, despesas e conversões');end if;
 if c->'tributos_validados' is distinct from 'true'::jsonb or nullif(trim(c->>'fonte_tributos'),'') is null
 then falhas:=array_append(falhas,'Parâmetro tributário simulado sem validação');end if;
 if c->'sem_duplicidade' is distinct from 'true'::jsonb
 or (private.param_preco(c,'logistica')>0 and coalesce(c->>'logistica_tipo','')<>'entrega')
 or (private.param_preco(c,'fixas')>0 and coalesce(c->>'fixas_tipo','')<>'comerciais')
 then falhas:=array_append(falhas,'Revise duplicidade e natureza das despesas de venda');end if;
 if h.id<>(select id from private.custos_gerenciais where produto=h.produto order by versao desc limit 1)
 or h.memoria is distinct from private.compor_custo(h.produto,h.memoria->'config')
 then falhas:=array_append(falhas,'Evidências desatualizadas. Gere uma nova composição');end if;
 if h.memoria->'pendencias'<>'[]' or not p.ativo then falhas:=array_append(falhas,'Produto ou composição pendente');end if;
 if p.estoque_atual is distinct from (select sum((x->>'disponivel')::numeric) from jsonb_array_elements(saldos) x)
 or exists(select from private.saidas_comerciais x where x.produto=p.id and not exists(select from private.estornos_comerciais e where e.saida=x.movimento)
 and x.quantidade is distinct from (select sum(a.quantidade) from private.alocacoes_comerciais a where a.saida=x.movimento))
 then falhas:=array_append(falhas,'Saldo físico e alocações não conciliados');end if;
 if ref='periodo' and (de is null or ate is null or de>ate or ate>current_date or not isfinite(de))
 then falhas:=array_append(falhas,'Período inválido');end if;
 for s in select value from jsonb_array_elements(saldos) loop
 if ref='periodo' then
 if (s->>'data') is null or (s->>'data')::date not between de and ate or (s->>'disponivel')::numeric<=0 then continue;end if;
 elsif not (c->'lotes' ? (s->>'id')) then continue;end if;
 select x into l from jsonb_array_elements(h.memoria->'lotes') x where x->>'id'=s->>'id';
 if l is null or (s->>'inseguro')::boolean or s->>'data' is null or (s->>'data')::date>current_date
 or l->>'origem'='pendente' or (ref='producao' and l->>'origem'<>'propria')
 or (s->>'disponivel')::numeric<=0 or (s->>'disponivel')::numeric>(l->>'util')::numeric
 then falhas:=array_append(falhas,'Lote sem saldo, origem ou entrada válida · '||(s->>'ordem'));continue;end if;
 escolhidos:=escolhidos||jsonb_build_array(s||jsonb_build_object('origem',l->>'origem','atribuido',l->>'atribuido','util',l->>'util'));
 saldo:=saldo+(s->>'disponivel')::numeric;
 soma:=soma+(l->>'atribuido')::numeric*(s->>'disponivel')::numeric/nullif((l->>'util')::numeric,0);
 end loop;
 if saldo<=0 or saldo>p.estoque_atual or (ref<>'periodo' and jsonb_array_length(escolhidos)<>jsonb_array_length(c->'lotes'))
 then falhas:=array_append(falhas,'Selecione saldo disponível sem repetir lotes');end if;
 custo:=case when ref='medio' then p.custo_medio when ref in ('reposicao','projetado') then private.param_preco(c,'informado')
 else soma/nullif(saldo,0) end;
 fatores:=private.fatores_preco(p.unidade_medida::text,h.memoria#>'{config,fatores}');
 for t in select value from jsonb_array_elements(c->'faixas') order by private.param_preco(value,'min') loop
 minimo:=private.param_preco(t,'min');maximo:=private.param_preco(t,'max');volume:=private.param_preco(t,'volume');
 if minimo is null or maximo is null or volume is null or minimo<=0 or minimo>maximo or volume not between minimo and maximo
 or minimo<=anteriores then raise exception 'Faixas sobrepostas, incompletas ou volume fora dos limites';end if;
 anteriores:=maximo;
 if cardinality(falhas)>0 then completo:=false;continue;end if;
 resultado:=private.faixa_preco(c,t,custo,fatores,saldo);
 if resultado->'pendencias'<>'[]' then completo:=false;end if;
 linhas:=linhas||jsonb_build_array(resultado);
 end loop;
 return jsonb_build_object('formato','4.2','nome',p.nome,'codigo',p.codigo,'unidade',p.unidade_medida,
 'versao_custo',h.versao,'config',c,'lotes',escolhidos,'saldo',saldo::text,'custo',custo::text,'fatores',fatores,
 'pendencias',falhas,'linhas',linhas,'completo',completo,'definitivo',false);
end $$;

create function public.simular_preco(p_custo uuid,p_config jsonb,p_anterior uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare h private.custos_gerenciais; n bigint; r private.cenarios_preco;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict h from private.custos_gerenciais where id=p_custo;
 n:=private.proxima_fiscal('preco/'||h.produto);
 if p_anterior is distinct from (select id from private.cenarios_preco where produto=h.produto order by versao desc limit 1)
 then raise exception 'Histórico alterado. Atualize antes de simular';end if;
 insert into private.cenarios_preco(produto,versao,anterior,custo,memoria)
 values(h.produto,n,p_anterior,h.id,private.avaliar_preco(h,p_config)) returning * into r;
 return to_jsonb(r);
end $$;

create function public.painel_precos(p_produto uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare h private.custos_gerenciais;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into h from private.custos_gerenciais where produto=p_produto order by versao desc limit 1;
 return jsonb_build_object('custo',h.id,'versao',h.versao,'medio',h.memoria->>'medio',
 'lotes',coalesce((select jsonb_agg(x||jsonb_build_object('origem',coalesce(l->>'origem','pendente')) order by (x->>'ordem')::bigint)
 from jsonb_array_elements(private.saldos_preco(p_produto)) x left join jsonb_array_elements(h.memoria->'lotes') l on l->>'id'=x->>'id'),'[]'),
 'historico',coalesce((select jsonb_agg(to_jsonb(r) order by r.versao desc) from private.cenarios_preco r where produto=p_produto),'[]'));
end $$;

create function public.conferir_preco(p_id uuid) returns boolean language plpgsql stable security definer set search_path='' as $$
declare r private.cenarios_preco; h private.custos_gerenciais;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict r from private.cenarios_preco where id=p_id;
 select * into strict h from private.custos_gerenciais where id=r.custo;
 return r.memoria=private.avaliar_preco(h,r.memoria->'config');
end $$;
revoke all on function private.param_preco(jsonb,text),private.fatores_preco(text,jsonb),private.faixa_preco(jsonb,jsonb,numeric,jsonb,numeric),
 private.avaliar_preco(private.custos_gerenciais,jsonb),public.simular_preco(uuid,jsonb,uuid),public.painel_precos(uuid),public.conferir_preco(uuid)
 from public,anon,authenticated,service_role;
grant execute on function public.simular_preco(uuid,jsonb,uuid),public.painel_precos(uuid),public.conferir_preco(uuid) to authenticated;
notify pgrst,'reload schema';
commit;
