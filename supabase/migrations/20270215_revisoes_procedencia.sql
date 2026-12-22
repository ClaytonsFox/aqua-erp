begin;
-- Somente a projeção documental é substituída. O histórico não aceita escrita do aplicativo.
create table private.revisoes_comerciais (
 id bigint generated always as identity primary key,
 lote uuid references private.lotes_comerciais,
 saida uuid references private.saidas_comerciais,
 check ((lote is null) <> (saida is null)),
 justificativa text not null check(length(btrim(justificativa)) between 5 and 500),
 antes jsonb not null, depois jsonb not null,
 autor uuid not null default auth.uid(), instante timestamptz not null default clock_timestamp()
);
create index revisoes_lote on private.revisoes_comerciais(lote,id);
create index revisoes_saida on private.revisoes_comerciais(saida,id);
revoke all on private.revisoes_comerciais from public,anon,authenticated;

create function private.retorno_pendente(m public.movimentacoes_estoque)
returns boolean language sql immutable set search_path='' as $$
 select m.venda_id is not null or m.item_venda_id is not null or
   (coalesce(m.origem,'') || ' ' || coalesce(m.observacoes,'')) ~* '(devolu|retorno de venda|estorno de venda)'
$$;

create function private.estado_lote(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_build_object('compra',l.compra,'documento',l.documento,'fornecedor',l.fornecedor,
    'producao',to_jsonb(p),'entrada',l.entrada,'autor_entrada',l.autor,'data_entrada',l.instante)
 from private.lotes_comerciais l left join private.producao_comercial p on p.lote=l.id where l.id=p_id
$$;
create function private.estado_alocacao(p_id uuid) returns jsonb
language sql stable set search_path='' as $$
 select jsonb_agg(to_jsonb(a) order by a.lote) from private.alocacoes_comerciais a where saida=p_id
$$;
revoke all on function private.estado_alocacao(uuid),private.estado_lote(uuid),
 private.retorno_pendente(public.movimentacoes_estoque) from public,anon,authenticated;

create function public.revisar_lote_comercial(p_lote uuid,p_versao bigint,p_tipo text,
 p_referencia text,p_fornecedor uuid,p_motivo text)
returns void language plpgsql security definer set search_path='' as $$
declare l private.lotes_comerciais; m public.movimentacoes_estoque; anterior jsonb; op uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 perform 1 from public.produtos where id=(select produto from private.lotes_comerciais where id=p_lote) for update;
 select * into strict l from private.lotes_comerciais where id=p_lote for update;
 select * into m from public.movimentacoes_estoque where id=l.entrada;
 if p_versao is distinct from coalesce((select max(id) from private.revisoes_comerciais where lote=p_lote),0)
 then raise exception 'Versão desatualizada. Atualize a consulta.'; end if;
 if private.retorno_pendente(m) then raise exception 'Retorno pendente de identificação por item e lote'; end if;
 if coalesce(length(trim(p_motivo)),0) not between 5 and 500 then raise exception 'Justificativa obrigatória'; end if;
 p_referencia:=nullif(trim(p_referencia),'');
 if p_tipo is null or p_tipo not in ('propria','terceiros','pendente')
    or (p_tipo<>'pendente' and (p_referencia is null or length(p_referencia)>100))
 then raise exception 'Informe classificação e referência documental'; end if;
 anterior:=private.estado_lote(p_lote);
 select operacional into op from private.producao_comercial where lote=p_lote;
 if p_tipo='propria' and (l.compra is not null or m.parceiro_id is not null)
 then raise exception 'Entrada vinculada a compra ou parceiro'; end if;
 if p_tipo='terceiros' then
   p_fornecedor:=coalesce(p_fornecedor,l.fornecedor,m.parceiro_id);
   if (l.compra is not null and p_fornecedor is distinct from l.fornecedor)
     or (m.parceiro_id is not null and m.parceiro_id<>p_fornecedor)
     or not exists(select from public.clientes_fornecedores where id=p_fornecedor and tipo in ('ambos','fornecedor'))
   then raise exception 'Fornecedor ausente ou incompatível'; end if;
 end if;
 delete from private.producao_comercial where lote=p_lote;
 if p_tipo='propria' then
   insert into private.producao_comercial(lote,registro,operacional) values(p_lote,p_referencia,op);
 end if;
 update private.lotes_comerciais set
   documento=case when p_tipo='terceiros' then p_referencia end,
   fornecedor=case when compra is not null then fornecedor when p_tipo='terceiros' then p_fornecedor end
 where id=p_lote;
 insert into private.revisoes_comerciais(lote,antes,depois,justificativa)
 values(p_lote,anterior,private.estado_lote(p_lote),trim(p_motivo));
end $$;

create or replace function public.alocar_procedencia(p_saida uuid,p_lotes jsonb)
returns void language plpgsql security definer set search_path='' as $$
declare s private.saidas_comerciais; a record; disponivel numeric; total numeric:=0; op uuid;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 select * into strict s from private.saidas_comerciais where movimento=p_saida;
 perform 1 from public.produtos where id=s.produto for update;
 if s.coberta=0 or exists(select from private.estornos_comerciais where saida=p_saida)
 or exists(select from private.alocacoes_comerciais where saida=p_saida)
 then raise exception 'Saída estornada, conciliada ou sem cobertura'; end if;
 if exists(select from private.saidas_comerciais x where x.produto=s.produto and x.ordem<s.ordem
   and x.coberta>0 and not exists(select from private.estornos_comerciais where saida=x.movimento)
   and not exists(select from private.alocacoes_comerciais where saida=x.movimento))
 then raise exception 'Concilie primeiro as saídas anteriores do produto'; end if;
 if s.item is not null and not exists(select from public.itens_venda i where i.id=s.item
   and i.produto_id=s.produto and i.venda_id=s.venda and i.quantidade=s.quantidade)
 then raise exception 'Item incompatível'; end if;
 insert into private.confirmacoes_comerciais(saida) values(p_saida);
 select lote_id into op from public.perdas_operacionais where movimento_id=p_saida;
 for a in select * from jsonb_to_recordset(p_lotes) as j(lote uuid,quantidade numeric) loop
   if a.quantidade is null or not (a.quantidade>0 and a.quantidade<=s.coberta)
     or round(a.quantidade,3)<>a.quantidade then raise exception 'Quantidade inválida'; end if;
   -- Uma retificação retroativa precisa caber em cada instante desde a saída.
   -- Somar consumos que ocorreram em períodos disjuntos contaria unidades duas vezes.
   select l.quantidade-coalesce((
     with eventos as (
       select greatest(x.ordem,s.ordem) as ordem, b.quantidade as delta
       from private.alocacoes_comerciais b join private.saidas_comerciais x on x.movimento=b.saida
       left join private.estornos_comerciais e on e.saida=b.saida
       where b.lote=l.id and (e.ordem is null or e.ordem>s.ordem)
       union all
       select e.ordem,-b.quantidade from private.alocacoes_comerciais b
       join private.estornos_comerciais e on e.saida=b.saida where b.lote=l.id and e.ordem>s.ordem
     ), ocupacao as (select sum(delta) over(order by ordem) as usada from eventos)
     select max(usada) from ocupacao),0)
    into disponivel from private.lotes_comerciais l
    left join private.producao_comercial p on p.lote=l.id
    where l.id=a.lote and l.produto=s.produto and l.ordem<s.ordem
      and (op is null or p.operacional is null or p.operacional=op);
   if disponivel is null or a.quantidade>disponivel then raise exception 'Lote incompatível ou saldo insuficiente'; end if;
   insert into private.alocacoes_comerciais(saida,lote,quantidade) values(p_saida,a.lote,a.quantidade);
   total:=total+a.quantidade;
 end loop;
 if total<>s.coberta then raise exception 'Soma diferente da quantidade coberta da saída'; end if;
end $$;

create function public.retificar_alocacao_comercial(p_saida uuid,p_versao bigint,p_lotes jsonb,p_motivo text)
returns void language plpgsql security definer set search_path='' as $$
declare anterior jsonb;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 perform 1 from public.produtos where id=(select produto from private.saidas_comerciais where movimento=p_saida) for update;
 if p_versao is distinct from coalesce((select max(id) from private.revisoes_comerciais where saida=p_saida),0)
 then raise exception 'Versão desatualizada. Atualize a consulta.'; end if;
 if coalesce(length(trim(p_motivo)),0) not between 5 and 500 then raise exception 'Justificativa obrigatória'; end if;
 anterior:=private.estado_alocacao(p_saida);
 if anterior is null or exists(select from private.estornos_comerciais where saida=p_saida)
 then raise exception 'Saída sem confirmação ativa'; end if;
 -- Reutiliza todas as validações da confirmação. Qualquer erro restaura integralmente a versão anterior.
 delete from private.alocacoes_comerciais where saida=p_saida;
 delete from private.confirmacoes_comerciais where saida=p_saida;
 perform public.alocar_procedencia(p_saida,p_lotes);
 insert into private.revisoes_comerciais(saida,antes,depois,justificativa)
 values(p_saida,anterior,private.estado_alocacao(p_saida),trim(p_motivo));
end $$;

create or replace function public.registrar_producao_comercial(p_lote uuid,p_registro text,p_operacional uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare l private.lotes_comerciais;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 select * into strict l from private.lotes_comerciais where id=p_lote;
 perform 1 from public.produtos where id=l.produto for update;
 if exists(select from private.revisoes_comerciais where lote=p_lote)
 or exists(select from public.movimentacoes_estoque m where m.id=l.entrada and private.retorno_pendente(m))
 or l.entrada is null or l.compra is not null or not exists (
   select from public.movimentacoes_estoque m where m.id=l.entrada and m.venda_id is null
    and m.compra_id is null and m.parceiro_id is null and m.tipo='entrada'
 ) or exists(select from private.alocacoes_comerciais where lote=p_lote)
 or (p_operacional is not null and not exists(select from public.lotes_operacionais_estoque
     where id=p_operacional and produto_id=l.produto))
 then raise exception 'Entrada incompatível com produção ou já utilizada'; end if;
 insert into private.producao_comercial(lote,registro,operacional) values(p_lote,trim(p_registro),p_operacional);
end $$;


create or replace function public.consultar_procedencia(p_produto uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 return jsonb_build_object(
 'fornecedores',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nome',nome_razao_social)
     order by nome_razao_social) from public.clientes_fornecedores where tipo in ('fornecedor','ambos')),'[]'),
 'operacionais',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nome',nome,'viveiro',viveiro))
  from public.lotes_operacionais_estoque where produto_id=p_produto),'[]'),
 'lotes',coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object(
  'revisoes',coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from private.revisoes_comerciais r where r.lote=l.id),'[]'),
  'retorno_pendente',private.retorno_pendente(m),'venda_retorno',m.venda_id,'item_retorno',m.item_venda_id,
  'procedencia',case when p.lote is not null then 'propria'
   when l.fornecedor is not null and l.documento is not null then 'terceiros' else 'pendente' end,
  'producao',to_jsonb(p),'nome_fornecedor',f.nome_razao_social,
  'data',m.data_movimentacao,'pode_registrar',m.id is not null and m.venda_id is null
    and not private.retorno_pendente(m)
    and not exists(select from private.revisoes_comerciais where lote=l.id)
    and m.parceiro_id is null and l.compra is null and p.lote is null
    and not exists(select from private.alocacoes_comerciais where lote=l.id),
  'nao_alocada',l.quantidade-coalesce((select sum(a.quantidade) from private.alocacoes_comerciais a
   where a.lote=l.id and not exists(select from private.estornos_comerciais where saida=a.saida)),0)
 ) order by l.ordem) from private.lotes_comerciais l
 left join private.producao_comercial p on p.lote=l.id
 left join public.movimentacoes_estoque m on m.id=l.entrada
 left join public.clientes_fornecedores f on f.id=l.fornecedor where l.produto=p_produto),'[]'),
 'saidas',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object(
  'revisoes',coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from private.revisoes_comerciais r where r.saida=s.movimento),'[]'),
  'motivo',m.motivo_classificado,'estorno',to_jsonb(e),'numero',v.numero,'data',m.data_movimentacao,'origem',m.origem,
  'alocacoes',coalesce((select jsonb_agg(to_jsonb(a)) from private.alocacoes_comerciais a
    where a.saida=s.movimento),'[]')
 ) order by s.ordem) from private.saidas_comerciais s
 left join private.estornos_comerciais e on e.saida=s.movimento
 left join public.vendas v on v.id=s.venda
 join public.movimentacoes_estoque m on m.id=s.movimento where s.produto=p_produto),'[]'));
end $$;

revoke all on function public.revisar_lote_comercial(uuid,bigint,text,text,uuid,text),
 public.retificar_alocacao_comercial(uuid,bigint,jsonb,text) from public,anon,authenticated;
grant execute on function public.revisar_lote_comercial(uuid,bigint,text,text,uuid,text),
 public.retificar_alocacao_comercial(uuid,bigint,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
