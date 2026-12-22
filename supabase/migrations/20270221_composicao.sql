begin;
-- Versões independentes por contexto e janela. Sobreposições distintas são conflitos.
create table private.composicoes(
 id uuid primary key default gen_random_uuid(), serie text not null, versao bigint not null,
 contexto jsonb not null, inicio date not null, fim date not null,
 tributos jsonb not null, motivo text not null check(length(trim(motivo)) between 5 and 300),
 autor uuid not null default auth.uid(), criado timestamptz not null default clock_timestamp(),
 unique(serie,versao),check(isfinite(inicio) and isfinite(fim) and fim>=inicio));
create table private.revisoes_base(
 id uuid primary key default gen_random_uuid(), modelo uuid not null references private.composicoes,
 versao bigint not null, aprovado boolean not null, fonte text not null check(length(trim(fonte)) between 5 and 300),
 autor uuid not null default auth.uid(), criado timestamptz not null default clock_timestamp(),unique(modelo,versao));
create table private.memorias_base(
 id uuid primary key default gen_random_uuid(), modelo uuid not null references private.composicoes,
 versao bigint not null, memoria jsonb not null,autor uuid not null default auth.uid(),
 criado timestamptz not null default clock_timestamp(),unique(modelo,versao));
create trigger preservar_base before update or delete or truncate on private.composicoes
 for each statement execute function private.fiscal_imutavel();
create trigger preservar_revisao_base before update or delete or truncate on private.revisoes_base
 for each statement execute function private.fiscal_imutavel();
create trigger preservar_memoria_base before update or delete or truncate on private.memorias_base
 for each statement execute function private.fiscal_imutavel();
revoke all on private.composicoes,private.revisoes_base,private.memorias_base from public,anon,authenticated,service_role;

create function private.contexto_base(p jsonb) returns jsonb language sql immutable set search_path='' as $$
 select p-array['data','saida','lote','finalidade','tributo_id','condicao','beneficio']::text[]
$$;

-- Maiores restos. Quociente e resíduo exatos, desempate pela chave comercial estável.
create function private.ratear_base(valores jsonb,pesos jsonb) returns jsonb language sql immutable set search_path='' as $$
 with pares as (
 select v.key componente,p.key alvo,v.value::numeric*100 centavos,p.value::numeric peso,
 sum(p.value::numeric) over(partition by v.key) total
 from jsonb_each_text(valores) v cross join jsonb_each_text(pesos) p
 ), cotas as (
 select *,div(centavos*peso,total) piso,
 row_number() over(partition by componente order by mod(centavos*peso,total) desc, alvo collate "C") pos from pares
 ), ajustes as (
 select *,centavos-sum(piso) over(partition by componente) sobra from cotas
 ), partes as (
 select alvo,jsonb_object_agg(componente,((piso+(pos<=sobra)::int)*0.01)::text) parte from ajustes group by alvo
 ) select jsonb_object_agg(alvo,parte) from partes
$$;

create function public.modelo_base(p_captura uuid,p_inicio date,p_fim date,p_tributos jsonb,p_motivo text,p_anterior uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare ctx jsonb; k text; n bigint; t jsonb; lista jsonb:='[]'; codigo_t text; novo uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select private.contexto_base(parametros) into strict ctx from private.fiscal_snapshots where id=p_captura;
 k:=jsonb_build_array(ctx,p_inicio,p_fim)::text;
 n:=private.proxima_fiscal('base/'||k);
 if p_anterior is distinct from (select id from private.composicoes where serie=k order by versao desc limit 1)
 then raise exception 'Versão anterior divergente';end if;
 if jsonb_typeof(p_tributos) is distinct from 'array' or jsonb_array_length(p_tributos) not between 1 and 40
 then raise exception 'Informe os tributos esperados';end if;
 for t in select value from jsonb_array_elements(p_tributos) loop
 select codigo into codigo_t from public.fiscal_tributos where id=(t->>'tributo')::uuid;
 if codigo_t is null or lista @> jsonb_build_array(jsonb_build_object('tributo',(t->>'tributo')::uuid))
 or coalesce(t->>'metodo','') not in ('DIRETO','REDUCAO','DIFERIMENTO','AMBOS')
 or coalesce(t->>'arredondamento','') not in ('MEIO_PAR','MEIO_ACIMA','TRUNCAR')
 or coalesce(t->>'condicao','') !~ '^[A-Z0-9_-]{1,64}$'
 or coalesce(t->>'beneficio','') !~ '^[A-Z0-9_-]{1,64}$'
 or coalesce(t->>'recuperacao','') not in ('POTENCIAL','NAO_RECUPERAVEL','PENDENTE')
 or (t->>'credito' is not null and (t->>'recuperacao'<>'POTENCIAL' or jsonb_typeof(t->'credito')<>'string'
 or t->>'credito' !~ '^[0-9]{1,3}([.][0-9]{1,6})?$' or (t->>'credito')::numeric>100))
 or jsonb_typeof(t->'componentes') is distinct from 'object'
 or not (t->'componentes' ?& array['mercadoria','desconto','frete','seguro','despesas'])
 or exists(select from jsonb_each_text(t->'componentes') where key !~ '^[a-z][a-z0-9_]{0,39}$' or coalesce(value,'') not in ('+','-','excluir'))
 or not exists(select from jsonb_each_text(t->'componentes') where value='+')
 then raise exception 'Configuração incompleta, inválida ou repetida';end if;
 lista:=lista||jsonb_build_array(jsonb_build_object('tributo',(t->>'tributo')::uuid,'codigo',codigo_t,
 'metodo',t->>'metodo','arredondamento',t->>'arredondamento','condicao',t->>'condicao','beneficio',t->>'beneficio',
 'recuperacao',t->>'recuperacao','credito',t->>'credito','componentes',t->'componentes'));
 end loop;
 if exists(select from jsonb_array_elements(lista) a cross join lateral jsonb_object_keys(a->'componentes') b
 where exists(select from jsonb_array_elements(lista) d where not (d->'componentes' ? b)))
 then raise exception 'Declare a inclusão ou exclusão de cada componente em todos os tributos';end if;
 insert into private.composicoes(serie,versao,contexto,inicio,fim,tributos,motivo)
 values(k,n,ctx,p_inicio,p_fim,lista,p_motivo) returning id into novo;
 return novo;
end $$;

create function public.revisar_base(p_modelo uuid,p_anterior uuid,p_aprovado boolean,p_fonte text)
returns uuid language plpgsql security definer set search_path='' as $$
declare n bigint; k text; novo uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select serie into strict k from private.composicoes where id=p_modelo;
 update private.filas_fiscais set ultima=ultima where chave='base/'||k;
 n:=private.proxima_fiscal('revisao_base/'||p_modelo);
 if p_modelo<>(select id from private.composicoes where serie=k order by versao desc limit 1)
 or p_anterior is distinct from (select id from private.revisoes_base where modelo=p_modelo order by versao desc limit 1)
 then raise exception 'Modelo ou parecer superado';end if;
 insert into private.revisoes_base(modelo,versao,aprovado,fonte) values(p_modelo,n,p_aprovado,p_fonte) returning id into novo;
 return novo;
end $$;

create function private.tratar_base(t jsonb,f jsonb,valores jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare b numeric; l jsonb; c jsonb; credito text; motivos jsonb;
begin
 select sum((valores->>key)::numeric * case value when '+' then 1 when '-' then -1 else 0 end)
 into b from jsonb_each_text(t->'componentes');
 l:=private.motor_linha(t||'{"base":"VALOR"}',f,jsonb_build_object('valor',b::text));
 c:=l->'conta';motivos:=l->'motivos';
 if b<0 then motivos:=motivos||'["base_negativa"]';end if;
 if t->>'recuperacao'='PENDENTE' then motivos:=motivos||'["recuperacao_pendente"]';end if;
 if t->>'recuperacao'='POTENCIAL' and t->>'credito' is null then motivos:=motivos||'["credito_sem_parametro"]';end if;
 if c->>'valor' is not null and t->>'credito' is not null then
 credito:=private.motor_decimal((c->>'valor')::numeric,(t->>'credito')::numeric,null,null,'DIRETO',t->>'arredondamento')->>'valor';
 end if;
 return l||jsonb_build_object('motivos',motivos,'componentes',valores,'original',b::text,
 'ajustada',c->>'base_ajustada','reducao_valor',(b-(c->>'base_ajustada')::numeric)::text,
 'bruto',c->>'bruto','diferido',((c->>'bruto')::numeric-(c->>'antes_arredondamento')::numeric)::text,
 'simulado',c->>'valor','credito',credito,'recuperacao',t->>'recuperacao','tributo',t->>'codigo');
end $$;

create function private.calcular_bases(m private.composicoes,itens jsonb,valores jsonb)
returns jsonb language plpgsql stable set search_path='' set timezone='UTC' as $$
declare
 rev private.revisoes_base; a private.fiscal_snapshots; s private.fiscal_snapshots;
 d date; modo text; venda uuid; alvo text; entrada record; pesos jsonb:='{}'; chaves jsonb:='{}';
 partes jsonb; lotes jsonb; parcelas jsonb; t jsonb; f jsonb; linha jsonb;
 linhas jsonb:='[]'; falhas jsonb:='[]'; soma numeric:=0; creditos numeric; ok boolean; atendidos int:=0;
begin
 select * into rev from private.revisoes_base where modelo=m.id order by versao desc limit 1;
 if rev.aprovado is not true then falhas:=falhas||'["modelo_sem_parecer_favoravel"]';end if;
 if jsonb_typeof(itens) is distinct from 'object' or itens='{}' or jsonb_typeof(valores) is distinct from 'object'
 or exists(select from jsonb_each(itens) where jsonb_typeof(value)<>'string' or value#>>'{}' !~ '^[0-9]{1,12}([.][0-9]{1,6})?$' or (value#>>'{}')::numeric<=0)
 or exists(select from jsonb_each(valores) where jsonb_typeof(value)<>'string' or value#>>'{}' !~ '^[0-9]{1,13}([.][0-9]{1,2})?$')
 or exists(select from jsonb_object_keys(m.tributos#>'{0,componentes}') k where not valores ? k)
 or exists(select from jsonb_object_keys(valores) k where not (m.tributos#>'{0,componentes}') ? k)
 then raise exception 'Informe os componentes em reais com até duas casas e pesos positivos para todos os itens';end if;
 for entrada in select * from jsonb_each_text(itens) loop
 select * into strict a from private.fiscal_snapshots where id=entrada.key::uuid;
 alvo:=coalesce(a.parametros->>'saida',a.parametros->>'lote');
 if d is null then d:=a.data_referencia;modo:=a.modo;venda:=(a.evidencia#>>'{venda,id}')::uuid;end if;
 if pesos ? alvo or a.modo<>modo or a.data_referencia<>d or private.contexto_base(a.parametros)<>m.contexto
 or (modo='venda' and venda is distinct from (a.evidencia#>>'{venda,id}')::uuid)
 or not m.tributos @> jsonb_build_array(jsonb_build_object('tributo',a.parametros->>'tributo_id'))
 then raise exception 'Item duplicado ou contexto divergente';end if;
 pesos:=pesos||jsonb_build_object(alvo,entrada.value);chaves:=chaves||jsonb_build_object(alvo,a.id);
 end loop;
 if modo='venda' and exists(select from public.itens_venda i where i.venda_id=venda and not exists
 (select from private.saidas_comerciais x where x.item=i.id and pesos ? x.movimento::text))
 then falhas:=falhas||'["venda_incompleta"]';end if;
 if d not between m.inicio and m.fim or exists(select from private.composicoes x where x.serie=m.serie and x.versao>m.versao)
 then falhas:=falhas||'["modelo_fora_da_vigencia_ou_superado"]';end if;
 if exists(select from private.composicoes x where x.contexto=m.contexto and x.serie<>m.serie and d between x.inicio and x.fim
 and x.versao=(select max(y.versao) from private.composicoes y where y.serie=x.serie)
 and (select r.aprovado from private.revisoes_base r where r.modelo=x.id order by r.versao desc limit 1) is not false)
 then falhas:=falhas||'["modelos_conflitantes"]';end if;
 partes:=private.ratear_base(valores,pesos);
 for entrada in select * from jsonb_each_text(chaves) order by key loop
 alvo:=entrada.key;
 select * into strict a from private.fiscal_snapshots where id=entrada.value::uuid;
 select jsonb_object_agg(x->>'lote',coalesce(x->>'quantidade','1')) into lotes
 from jsonb_array_elements(nullif(a.evidencia#>'{resultado,fracoes}','null')) x where x->>'lote' is not null;
 if a.evidencia is distinct from private.fiscal_evidencia(a.parametros) then falhas:=falhas||'["evidencia_desatualizada"]';continue;end if;
 if lotes is null then falhas:=falhas||'["pendencia_documental"]';continue;end if;
 parcelas:=private.ratear_base(partes->alvo,lotes);
 for t in select value from jsonb_array_elements(m.tributos) loop
 select * into s from private.fiscal_snapshots h where h.serie=concat_ws('/',a.modo,alvo,t->>'tributo') order by versao desc limit 1;
 if s.id is null or (s.parametros->>'tributo_id'=a.parametros->>'tributo_id' and s.id<>a.id)
 or (s.parametros-array['tributo_id','condicao','beneficio'])<>(a.parametros-array['tributo_id','condicao','beneficio'])
 or s.parametros->>'condicao' is distinct from t->>'condicao' or s.parametros->>'beneficio' is distinct from t->>'beneficio'
 or s.evidencia is distinct from private.fiscal_evidencia(s.parametros)
 or (select jsonb_object_agg(x->>'lote',coalesce(x->>'quantidade','1')) from jsonb_array_elements(nullif(s.evidencia#>'{resultado,fracoes}','null')) x where x->>'lote' is not null) is distinct from lotes
 then falhas:=falhas||jsonb_build_array((t->>'codigo')||' · captura ausente, divergente ou desatualizada · '||alvo);continue;end if;
 ok:=true;
 for f in select value from jsonb_array_elements(nullif(s.evidencia#>'{resultado,fracoes}','null')) loop
 linha:=private.tratar_base(t,f,parcelas->(f->>'lote'));
 linhas:=linhas||jsonb_build_array(linha||jsonb_build_object('item',alvo,'produto',s.evidencia#>>'{produto,nome}','snapshot',s.id,'versao',s.versao));
 if linha->'motivos'<>'[]' or linha->>'simulado' is null then ok:=false;
 else soma:=soma+(linha->>'simulado')::numeric;
 if linha->>'credito' is not null then creditos:=coalesce(creditos,0)+(linha->>'credito')::numeric;end if;
 end if;
 end loop;
 if ok then atendidos:=atendidos+1;else falhas:=falhas||jsonb_build_array((t->>'codigo')||' · fração pendente · '||alvo);end if;
 end loop;
 end loop;
 return jsonb_build_object('motor','3.2.0','modelo',to_jsonb(m),'parecer',to_jsonb(rev),'modo',modo,'data',d,
 'entradas',itens,'valores',valores,'rateio',partes,'linhas',linhas,'bloqueios',falhas,
 'esperados',jsonb_array_length(m.tributos)*(select count(*) from jsonb_object_keys(itens)),'atendidos',atendidos,
 'soma_simulada',case when falhas='[]' then soma::text end,'creditos_simulados',case when falhas='[]' then creditos::text end,'definitivo',false);
end $$;

create function public.simular_bases(p_modelo uuid,p_itens jsonb,p_valores jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m private.composicoes; r private.memorias_base; n bigint;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict m from private.composicoes where id=p_modelo;
 n:=private.proxima_fiscal('memoria_base/'||m.id);
 insert into private.memorias_base(modelo,versao,memoria) values(m.id,n,private.calcular_bases(m,p_itens,p_valores)) returning * into r;
 return to_jsonb(r);
end $$;

create function public.painel_bases() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 return jsonb_build_object('modelos',coalesce((select jsonb_agg(to_jsonb(m) order by criado desc) from private.composicoes m),'[]'),
 'pareceres',coalesce((select jsonb_agg(to_jsonb(r) order by criado desc) from private.revisoes_base r),'[]'),
 'historico',coalesce((select jsonb_agg(to_jsonb(h) order by criado desc) from private.memorias_base h),'[]'),
 'capturas',public.painel_motor()->'capturas');
end $$;
revoke all on function private.contexto_base(jsonb),private.ratear_base(jsonb,jsonb),private.tratar_base(jsonb,jsonb,jsonb),
 private.calcular_bases(private.composicoes,jsonb,jsonb),public.modelo_base(uuid,date,date,jsonb,text,uuid),
 public.revisar_base(uuid,uuid,boolean,text),public.simular_bases(uuid,jsonb,jsonb),public.painel_bases() from public,anon,authenticated,service_role;
grant execute on function public.modelo_base(uuid,date,date,jsonb,text,uuid),public.revisar_base(uuid,uuid,boolean,text),
 public.simular_bases(uuid,jsonb,jsonb),public.painel_bases() to authenticated;
notify pgrst,'reload schema';
commit;
