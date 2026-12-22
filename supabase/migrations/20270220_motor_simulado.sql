begin;
-- Uma escrita por série detecta snapshots antigos mesmo em REPEATABLE READ.
create table private.filas_fiscais(chave text primary key, ultima bigint not null);
insert into private.filas_fiscais select 'snapshot/'||serie,max(versao) from private.fiscal_snapshots group by serie;
create function private.proxima_fiscal(k text) returns bigint
language sql volatile set search_path='' as $$
 insert into private.filas_fiscais as f values(k,1)
 on conflict(chave) do update set ultima=f.ultima+1 returning ultima
$$;
create function private.proteger_serie_fiscal() returns trigger language plpgsql set search_path='' as $$
begin
 if private.proxima_fiscal('snapshot/'||new.serie)<>new.versao then
   raise exception 'Série alterada. Reinicie a transação.' using errcode='40001';
 end if;
 return new;
end $$;
create trigger proteger_serie before insert on private.fiscal_snapshots
 for each row execute function private.proteger_serie_fiscal();

-- Pareceres legados continuam no histórico. Para o motor, exigir revisão identificada.
alter table private.fiscal_pareceres add column revisao bigint references public.fiscal_auditoria(sequencia);
create function private.revisao_regra(p_id uuid) returns bigint language sql stable set search_path='' as $$
 select max(sequencia) from public.fiscal_auditoria where versao=p_id and tabela='fiscal_matriz'
$$;
create index if not exists auditoria_regra_fiscal on public.fiscal_auditoria(versao,sequencia) where tabela='fiscal_matriz';
drop function public.registrar_parecer_fiscal(uuid,text,boolean);
create function public.registrar_parecer_fiscal(p_regra uuid,p_referencia text,p_confirmado boolean,
 p_revisao bigint,p_anterior bigint) returns void language plpgsql security definer set search_path='' as $$
declare m public.fiscal_matriz; anterior bigint;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 perform private.proxima_fiscal('parecer/'||p_regra::text);
 select * into m from public.fiscal_matriz where id=p_regra and estado='aprovada' for update;
 select max(id) into anterior from private.fiscal_pareceres where regra=p_regra;
 if m.id is null or p_revisao is null or p_revisao is distinct from private.revisao_regra(p_regra)
   or anterior is distinct from p_anterior or not exists(select from public.fiscal_auditoria
     where sequencia=p_revisao and atual=to_jsonb(m))
 then raise exception 'Regra ou parecer alterado. Atualize e revise novamente.'; end if;
 insert into private.fiscal_pareceres(regra,conteudo,referencia,confirmado,revisao)
 values(m.id,to_jsonb(m),trim(p_referencia),p_confirmado,p_revisao);
end $$;

create or replace function public.prontidao_fiscal() returns jsonb
language plpgsql stable security definer set search_path='' set timezone='UTC' as $$
declare hoje date:=(now() at time zone 'America/Sao_Paulo')::date;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 return (
 with ultimos as materialized (
  select distinct on (serie) * from private.fiscal_snapshots order by serie,versao desc
 ), atuais as materialized (
  select id,modo,parametros,evidencia,private.fiscal_evidencia(parametros) is distinct from evidencia as alterado
  from ultimos
 ), regras as (
  select m.*,private.revisao_regra(m.id)::text revisao,v.id::text parecer_id,
    m.aliquota::text taxa_exata,m.reducao::text reducao_exata,m.diferimento::text diferimento_exato,
    coalesce(v.confirmado and v.revisao=private.revisao_regra(m.id) and v.conteudo=to_jsonb(m),false) as confirmada,v.referencia parecer
  from public.fiscal_matriz m left join lateral (select * from private.fiscal_pareceres
    where regra=m.id order by id desc limit 1) v on true
 ), lotes as (
  select l.id,l.ordem,l.produto,p.nome,case
    when private.retorno_pendente(m) then 'Devolução pendente'
    when l.entrada is null and rev.abertura_unica is not true then 'Abertura sem prova integral'
    when pr.lote is null and (l.fornecedor is null or nullif(trim(l.documento),'') is null) then 'Sem procedência'
   end motivo
  from private.lotes_comerciais l join public.produtos p on p.id=l.produto
  left join public.movimentacoes_estoque m on m.id=l.entrada
  left join private.producao_comercial pr on pr.lote=l.id
  left join lateral (select abertura_unica from private.revisoes_comerciais where lote=l.id order by id desc limit 1) rev on true
 )
 select jsonb_build_object('gerado_em',statement_timestamp(),'data',hoje,'calculo_habilitado',false,
  'produtos',coalesce((select jsonb_agg(jsonb_build_object('id',p.id,'codigo',p.codigo,'nome',p.nome,
    'classificado',exists(select from public.fiscal_classificacoes c where c.produto_id=p.id
      and private.classificacao_matriz_valida(c) and hoje <@ daterange(c.inicio,c.fim,'[]'))) order by p.nome)
    from public.produtos p),'[]'),
  'lotes_pendentes',coalesce((select jsonb_agg(to_jsonb(l) order by ordem) from lotes l where motivo is not null),'[]'),
  'perfis',coalesce((select jsonb_agg(to_jsonb(f)||jsonb_build_object('completo',private.perfil_matriz_valido(f) is true))
    from public.fiscal_perfis f),'[]'),
  'classificacoes',coalesce((select jsonb_agg(to_jsonb(c)) from public.fiscal_classificacoes c),'[]'),
  'grupos',coalesce((select jsonb_agg(to_jsonb(g)) from public.fiscal_grupos g),'[]'),
  'tributos',coalesce((select jsonb_agg(to_jsonb(t)) from public.fiscal_tributos t),'[]'),
  'regras',coalesce((select jsonb_agg(to_jsonb(r) order by inicio,id) from regras r),'[]'),
  'pareceres',coalesce((select jsonb_agg(to_jsonb(p) order by id) from private.fiscal_pareceres p),'[]'),
  'sem_consulta',coalesce((select jsonb_agg(jsonb_build_object('saida',s.movimento,'numero',v.numero,'produto',p.nome))
    from private.saidas_comerciais s join public.vendas v on v.id=s.venda join public.produtos p on p.id=s.produto
    where not exists(select from private.estornos_comerciais where saida=s.movimento)
    and not exists(select from atuais a where a.modo='venda' and a.parametros->>'saida'=s.movimento::text)),'[]'),
  'consultas',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object('ultima',a.id is not null,'alterada',a.alterado)
    order by s.simulado_em desc) from private.fiscal_snapshots s left join atuais a on a.id=s.id),'[]')
 ));
end $$;

create table private.motor_modelos(
 id uuid primary key default gen_random_uuid(), operacao public.operacao_matriz not null,
 versao bigint not null, componentes jsonb not null, motivo text not null check(length(trim(motivo)) between 5 and 300),
 autor uuid not null default auth.uid(), criado_em timestamptz not null default clock_timestamp(),
 unique(operacao,versao)
);
create table private.motor_simulacoes(
 id uuid primary key default gen_random_uuid(), ancora uuid not null references private.fiscal_snapshots,
 modelo uuid not null references private.motor_modelos, versao bigint not null,
 autor uuid not null default auth.uid(), criado_em timestamptz not null default clock_timestamp(),
 memoria jsonb not null, unique(ancora,versao)
);
create trigger modelo_imutavel before update or delete or truncate on private.motor_modelos
 for each statement execute function private.fiscal_imutavel();
create trigger simulacao_imutavel before update or delete or truncate on private.motor_simulacoes
 for each statement execute function private.fiscal_imutavel();
revoke all on private.motor_modelos,private.motor_simulacoes,private.filas_fiscais from public,anon,authenticated,service_role;

-- Cobertura definida em separado. Um cálculo não escolhe quais tributos omitir.
create function public.configurar_motor(p_operacao public.operacao_matriz,p_componentes jsonb,p_motivo text,p_anterior uuid)
returns uuid language plpgsql security definer set search_path='' as $$
declare v bigint; id_novo uuid; c jsonb; itens jsonb:='[]'; tributo public.fiscal_tributos;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 v:=private.proxima_fiscal('modelo/'||p_operacao::text);
 if p_anterior is distinct from (select id from private.motor_modelos where operacao=p_operacao order by versao desc limit 1)
 then raise exception 'Modelo alterado. Atualize a configuração.'; end if;
 if jsonb_typeof(p_componentes) is distinct from 'array' or jsonb_array_length(p_componentes)=0 then
   raise exception 'Informe os tributos esperados'; end if;
 for c in select value from jsonb_array_elements(p_componentes) loop
   select * into tributo from public.fiscal_tributos where id=(c->>'tributo')::uuid;
   if tributo.id is null or itens @> jsonb_build_array(jsonb_build_object('tributo',tributo.id))
     or coalesce(c->>'base','') not in ('VALOR','UNITARIO')
     or coalesce(c->>'metodo','') not in ('DIRETO','REDUCAO','DIFERIMENTO','AMBOS')
     or coalesce(c->>'arredondamento','') not in ('MEIO_ACIMA','MEIO_PAR','TRUNCAR')
   then raise exception 'Tributo repetido, desconhecido ou configuração incompleta'; end if;
   itens:=itens||jsonb_build_array(jsonb_build_object('tributo',tributo.id,'codigo',tributo.codigo,
     'nome',tributo.nome,'base',c->>'base','metodo',c->>'metodo','arredondamento',c->>'arredondamento'));
 end loop;
 insert into private.motor_modelos(operacao,versao,componentes,motivo) values(p_operacao,v,itens,trim(p_motivo)) returning id into id_novo;
 return id_novo;
end $$;

-- Núcleo puro. Sem consultas a tabelas, sem float e sem divisão com escala implícita.
create function private.motor_decimal(base numeric,taxa numeric,reducao numeric,diferimento numeric,
 metodo text,criterio text) returns jsonb language plpgsql immutable set search_path='' as $$
declare ajustada numeric:=base; bruto numeric; devido numeric; centavos numeric; arredondado numeric;
 usa_r boolean:=metodo in ('REDUCAO','AMBOS'); usa_d boolean:=metodo in ('DIFERIMENTO','AMBOS');
 formula text:='B';
begin
 if base is null or not (base between 0 and 1e36::numeric) or taxa is null or not(taxa between 0 and 100)
   or coalesce(metodo,'') not in ('DIRETO','REDUCAO','DIFERIMENTO','AMBOS')
   or coalesce(criterio,'') not in ('MEIO_ACIMA','MEIO_PAR','TRUNCAR')
   or (usa_r and reducao is null) or (usa_d and diferimento is null)
   or (not usa_r and reducao is not null and reducao<>0)
   or (not usa_d and diferimento is not null and diferimento<>0)
   or reducao not between 0 and 100 or diferimento not between 0 and 100
 then raise exception 'Parâmetros matemáticos incompatíveis'; end if;
 if usa_r then ajustada:=base*(100-reducao)*0.01; formula:=formula||' × (1 - R/100)'; end if;
 bruto:=ajustada*taxa*0.01; devido:=bruto; formula:=formula||' × A/100';
 if usa_d then devido:=bruto*(100-diferimento)*0.01; formula:=formula||' × (1 - D/100)'; end if;
 centavos:=devido*100;
 arredondado:=case when criterio='TRUNCAR' then trunc(devido,2)
   when criterio='MEIO_PAR' and mod(centavos,1)=0.5 and mod(trunc(centavos),2)=0 then trunc(devido,2)
   else round(devido,2) end;
 return jsonb_build_object('formula',formula,'base',base::text,'base_ajustada',ajustada::text,
 'bruto',bruto::text,'antes_arredondamento',devido::text,'valor',arredondado::text);
end $$;

-- Cada combinação de tributo e fração é avaliada contra sua própria evidência.
create function private.motor_linha(cfg jsonb,fr jsonb,entrada jsonb) returns jsonb
language plpgsql stable set search_path='' as $$
declare regra_doc jsonb; parecer private.fiscal_pareceres; motivos text[]:='{}'; conta jsonb;
 quant numeric; valor numeric; base numeric; taxa numeric; red numeric; dif numeric;
 metodo text:=cfg->>'metodo'; chave text; confirmado boolean:=false; revisao bigint;
begin
 if fr->>'situacao'='ausente' then motivos:=array_append(motivos,'regra_ausente');
 elsif fr->>'situacao'='conflitante' then motivos:=array_append(motivos,'regras_conflitantes');
 elsif fr->>'situacao' is distinct from 'aplicavel' or jsonb_array_length(fr->'regras')<>1
   then motivos:=array_append(motivos,'pendencia_documental');
 else
   regra_doc:=fr#>'{regras,0}';
   taxa:=(regra_doc->>'aliquota')::numeric;red:=(regra_doc->>'reducao')::numeric;dif:=(regra_doc->>'diferimento')::numeric;
   revisao:=private.revisao_regra((regra_doc->>'id')::uuid);
   select * into parecer from private.fiscal_pareceres v where v.regra=(regra_doc->>'id')::uuid order by id desc limit 1;
   confirmado:=coalesce(parecer.confirmado and parecer.conteudo=regra_doc and parecer.revisao=revisao,false);
   if not confirmado then motivos:=array_append(motivos,'parecer_pendente'); end if;
   if taxa is null then motivos:=array_append(motivos,'aliquota_nao_informada'); end if;
   if (metodo in ('REDUCAO','AMBOS') and red is null)
     or (metodo in ('DIFERIMENTO','AMBOS') and dif is null)
     or (metodo not in ('REDUCAO','AMBOS') and red<>0)
     or (metodo not in ('DIFERIMENTO','AMBOS') and dif<>0)
   then motivos:=array_append(motivos,'tratamento_incompativel'); end if;
 end if;
 chave:=case when cfg->>'base'='VALOR' then 'valor' else 'unitario' end;
 if jsonb_typeof(entrada->chave)='string' and (entrada->>chave) ~ '^[0-9]{1,16}([.][0-9]{1,8})?$' then
   valor:=(entrada->>chave)::numeric;
 end if;
 quant:=(fr->>'quantidade')::numeric;
 if quant is null and jsonb_typeof(entrada->'quantidade')='string'
   and (entrada->>'quantidade') ~ '^[0-9]{1,14}([.][0-9]{1,3})?$' then quant:=(entrada->>'quantidade')::numeric; end if;
 if chave='valor' then base:=valor; elsif quant>0 then base:=quant*valor; end if;
 if base is null then motivos:=array_append(motivos,'base_incompleta'); end if;
 if cardinality(motivos)=0 then conta:=private.motor_decimal(base,taxa,red,dif,metodo,cfg->>'arredondamento'); end if;
 return jsonb_build_object('lote',fr->'lote','ordem',fr->'ordem','procedencia',fr->'procedencia',
   'quantidade',quant::text,'entrada',valor::text,'regra',regra_doc->'id','revisao',revisao,
   'parecer',parecer.id,'referencia',parecer.referencia,'aliquota',taxa::text,'reducao',red::text,
   'diferimento',dif::text,'zero_confirmado',confirmado and taxa is not null and taxa=0,
   'motivos',motivos,'pendencia',fr->'motivo','conta',conta);
end $$;

create function private.motor_avaliar(anc private.fiscal_snapshots,modelo private.motor_modelos,
 entradas jsonb,lote uuid) returns jsonb language plpgsql stable set search_path='' set timezone='UTC' as $$
declare
 cfg jsonb; s private.fiscal_snapshots; fr jsonb; linha jsonb; linhas jsonb;
 saida jsonb:='[]'; motivo text; soma numeric:=0; subtotal numeric;
 atendidos integer:=0; esperados int:=jsonb_array_length(modelo.componentes); completo boolean;
begin
 if modelo.operacao::text is distinct from anc.parametros->>'operacao'
    or modelo.versao<>(select max(m.versao) from private.motor_modelos m where m.operacao=modelo.operacao)
   then raise exception 'Modelo incompatível ou substituído. Atualize a tela.'; end if;
 if not modelo.componentes @> jsonb_build_array(jsonb_build_object('tributo',anc.parametros->>'tributo_id'))
 then raise exception 'Selecione uma captura de um tributo esperado'; end if;
 if lote is not null and not exists(select from jsonb_array_elements(anc.evidencia#>'{resultado,fracoes}') x where x->>'lote'=lote::text)
 then raise exception 'Fração externa à captura';end if;
 for cfg in select value from jsonb_array_elements(modelo.componentes) loop
   motivo:=null;linhas:='[]';subtotal:=0;completo:=true;
   select * into s from private.fiscal_snapshots h
     where h.serie=concat_ws('/',anc.modo,coalesce(anc.parametros->>'saida',anc.parametros->>'lote'),cfg->>'tributo')
     order by h.versao desc limit 1;
   if s.id is null then motivo:='snapshot_ausente';
   elsif (cfg->>'tributo'=anc.parametros->>'tributo_id' and s.id<>anc.id)
      or s.parametros-'tributo_id'<>anc.parametros-'tributo_id'
      or s.evidencia is distinct from private.fiscal_evidencia(s.parametros)
      or anc.evidencia is distinct from private.fiscal_evidencia(anc.parametros)
      or exists(select from private.fiscal_snapshots h where h.serie=anc.serie and h.versao>anc.versao)
     then motivo:='evidencia_desatualizada';
   elsif not exists(select from jsonb_array_elements(s.evidencia#>'{resultado,fracoes}'))
     then motivo:='pendencia_documental';
   else
     for fr in select value from jsonb_array_elements(s.evidencia#>'{resultado,fracoes}') x
       where lote is null or x->>'lote'=lote::text loop
       linha:=private.motor_linha(cfg,fr,entradas->(fr->>'lote'));
       linhas:=linhas||jsonb_build_array(linha);
       if linha#>>'{conta,valor}' is null then completo:=false;
       else subtotal:=subtotal+(linha#>>'{conta,valor}')::numeric;end if;
     end loop;
   end if;
   completo:=completo and motivo is null and jsonb_array_length(linhas)>0;
   if completo then soma:=soma+subtotal;atendidos:=atendidos+1; end if;
   saida:=saida||jsonb_build_array(jsonb_build_object('config',cfg,'snapshot',s.id,'versao',s.versao,
    'motivo',motivo,'pendencia',s.evidencia#>'{resultado,motivo}','linhas',linhas,
    'subtotal',case when completo then subtotal::text end));
 end loop;
 return jsonb_build_object('motor','3.1.0','modelo',modelo.versao,'ancora',anc.id,
   'produto',anc.evidencia#>>'{produto,nome}','item',anc.evidencia#>>'{saida,item}',
   'operacao',modelo.operacao,'data',anc.data_referencia,'modo',anc.modo,'lote',lote,
   'entradas',entradas,'tributos',saida,'esperados',esperados,'atendidos',atendidos,
   'total_simulado',case when atendidos=esperados and lote is null then soma::text end,
   'definitivo',false);
end $$;

create function public.simular_motor(p_snapshot uuid,p_modelo uuid,p_entradas jsonb,p_lote uuid default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare s private.fiscal_snapshots; m private.motor_modelos; r private.motor_simulacoes; v bigint;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 if jsonb_typeof(p_entradas) is distinct from 'object' or pg_column_size(p_entradas)>65536 then raise exception 'Entradas inválidas'; end if;
 select * into strict s from private.fiscal_snapshots where id=p_snapshot;
 select * into strict m from private.motor_modelos where id=p_modelo;
 if exists(select from jsonb_each(p_entradas) e where jsonb_typeof(e.value)<>'object'
    or e.value-array['valor','quantidade','unitario']::text[]<>'{}'::jsonb
    or not exists(select from jsonb_array_elements(s.evidencia#>'{resultado,fracoes}') f
      where f->>'lote'=e.key and (p_lote is null or p_lote::text=e.key)))
 then raise exception 'Entradas externas ao escopo';end if;
 v:=private.proxima_fiscal('simulacao/'||s.id::text);
 insert into private.motor_simulacoes(ancora,modelo,versao,memoria)
 values(s.id,m.id,v,private.motor_avaliar(s,m,p_entradas,p_lote)) returning * into r;
 return to_jsonb(r);
end $$;

create function public.painel_motor() returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 return jsonb_build_object(
 'modelos',coalesce((select jsonb_agg(to_jsonb(m) order by versao desc) from private.motor_modelos m),'[]'),
 'capturas',coalesce((select jsonb_agg(jsonb_build_object('id',s.id,'versao',s.versao,
 'modo',s.modo,'parametros',s.parametros,'produto',s.evidencia#>>'{produto,nome}',
 'venda',s.evidencia#>>'{venda,numero}','tributo',s.evidencia#>>'{tributo,codigo}',
 'fracoes',s.evidencia#>'{resultado,fracoes}') order by s.simulado_em desc)
 from (select distinct on (serie) * from private.fiscal_snapshots order by serie,versao desc) s),'[]'),
 'historico',coalesce((select jsonb_agg(to_jsonb(h) order by h.criado_em desc) from private.motor_simulacoes h),'[]'));
end $$;
revoke all on function private.proxima_fiscal(text),private.proteger_serie_fiscal(),private.revisao_regra(uuid),
 private.motor_decimal(numeric,numeric,numeric,numeric,text,text),private.motor_linha(jsonb,jsonb,jsonb),
 private.motor_avaliar(private.fiscal_snapshots,private.motor_modelos,jsonb,uuid),
 public.registrar_parecer_fiscal(uuid,text,boolean,bigint,bigint),
 public.configurar_motor(public.operacao_matriz,jsonb,text,uuid),public.simular_motor(uuid,uuid,jsonb,uuid),public.painel_motor()
 from public,anon,authenticated,service_role;
grant execute on function public.registrar_parecer_fiscal(uuid,text,boolean,bigint,bigint),
 public.configurar_motor(public.operacao_matriz,jsonb,text,uuid),public.simular_motor(uuid,uuid,jsonb,uuid),public.painel_motor() to authenticated;
notify pgrst,'reload schema';
commit;
