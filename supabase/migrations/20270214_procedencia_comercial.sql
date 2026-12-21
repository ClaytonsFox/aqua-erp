begin;
-- O saldo físico continua exclusivamente no ERP. Apenas referências e baixas documentais.
lock table public.produtos, public.movimentacoes_estoque in share row exclusive mode;
create sequence private.ordem_comercial;
create table private.lotes_comerciais (
 id uuid primary key default gen_random_uuid(),
 ordem bigint unique not null default nextval('private.ordem_comercial'),
 produto uuid not null references public.produtos,
 entrada uuid unique references public.movimentacoes_estoque,
 quantidade numeric(14,3) not null check(quantidade>0),
 compra uuid references private.compras_revenda,
 fornecedor uuid references public.clientes_fornecedores,
 documento text,
 autor uuid default auth.uid(), instante timestamptz not null default clock_timestamp()
);
create index lotes_comerciais_produto on private.lotes_comerciais(produto,ordem);
create table private.producao_comercial (
 lote uuid primary key references private.lotes_comerciais,
 registro text not null check(length(trim(registro)) between 1 and 100),
 operacional uuid references public.lotes_operacionais_estoque,
 autor uuid not null default auth.uid(), instante timestamptz not null default clock_timestamp()
);
create table private.saidas_comerciais (
 movimento uuid primary key references public.movimentacoes_estoque,
 ordem bigint unique not null default nextval('private.ordem_comercial'),
 produto uuid not null references public.produtos,
 item uuid references public.itens_venda,
 venda uuid references public.vendas,
 quantidade numeric(14,3) not null check(quantidade>0),
 coberta numeric(14,3) not null check(coberta between 0 and quantidade),
 autor uuid default auth.uid(), instante timestamptz not null default clock_timestamp()
);
create index saidas_comerciais_produto on private.saidas_comerciais(produto,ordem);
create index saidas_comerciais_item on private.saidas_comerciais(item);
create table private.estornos_comerciais (
 saida uuid primary key references private.saidas_comerciais,
 retorno uuid unique not null references public.movimentacoes_estoque,
 ordem bigint unique not null default nextval('private.ordem_comercial'),
 autor uuid default auth.uid(), instante timestamptz not null default clock_timestamp()
);
-- A chave da confirmação também protege contra sessões com snapshots antigos
-- que tentem conciliar a mesma saída usando conjuntos disjuntos de lotes.
create table private.confirmacoes_comerciais (
 saida uuid primary key references private.saidas_comerciais,
 autor uuid not null default auth.uid(), instante timestamptz not null default clock_timestamp()
);
create table private.alocacoes_comerciais (
 saida uuid references private.confirmacoes_comerciais,
 lote uuid references private.lotes_comerciais,
 quantidade numeric(14,3) not null check(quantidade>0),
 autor uuid not null default auth.uid(), instante timestamptz not null default clock_timestamp(),
 primary key(saida,lote)
);
create index alocacoes_por_lote on private.alocacoes_comerciais(lote);
revoke all on private.lotes_comerciais,private.producao_comercial,private.saidas_comerciais,
 private.estornos_comerciais,private.confirmacoes_comerciais,private.alocacoes_comerciais from public,anon,authenticated;

insert into private.lotes_comerciais(produto,quantidade)
 select id,estoque_atual from public.produtos where estoque_atual>0;

create function private.registrar_procedencia() returns trigger
language plpgsql security definer set search_path='' as $$
declare alvo uuid; saldo numeric; c private.compras_revenda;
begin
 if tg_table_name='produtos' then
   if new.estoque_atual>0 then
     insert into private.lotes_comerciais(produto,quantidade) values(new.id,new.estoque_atual);
   end if;
   return new;
 end if;
 -- O gatilho BEFORE do ERP já bloqueou o produto e aplicou a movimentação.
 if new.tipo='saida' then
   select estoque_atual into strict saldo from public.produtos where id=new.produto_id;
   insert into private.saidas_comerciais(movimento,produto,item,venda,quantidade,coberta)
   values(new.id,new.produto_id,new.item_venda_id,new.venda_id,new.quantidade,
     greatest(0,least(new.quantidade,saldo+new.quantidade)));
 elsif new.tipo='entrada' then
   if new.item_venda_id is not null then
     select s.movimento into alvo from private.saidas_comerciais s
      where s.item=new.item_venda_id and s.venda=new.venda_id and s.produto=new.produto_id
        and s.quantidade=new.quantidade and not exists
        (select from private.estornos_comerciais e where e.saida=s.movimento)
      order by s.ordem desc limit 1;
     if found then
       insert into private.estornos_comerciais(saida,retorno) values(alvo,new.id);
       return new;
     end if;
   end if;
   select * into c from private.compras_revenda where id=new.compra_id;
   insert into private.lotes_comerciais(produto,entrada,quantidade,compra,fornecedor,documento)
   values(new.produto_id,new.id,new.quantidade,c.id,c.fornecedor,nullif(trim(c.documento),''));
 end if;
 return new;
end $$;
revoke all on function private.registrar_procedencia() from public,anon,authenticated;
create trigger procedencia_inicial after insert on public.produtos
 for each row execute function private.registrar_procedencia();
create trigger procedencia_movimento after insert on public.movimentacoes_estoque
 for each row execute function private.registrar_procedencia();

create function public.registrar_producao_comercial(p_lote uuid,p_registro text,p_operacional uuid default null)
returns void language plpgsql security definer set search_path='' as $$
declare l private.lotes_comerciais;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 select * into strict l from private.lotes_comerciais where id=p_lote;
 perform 1 from public.produtos where id=l.produto for update;
 if l.entrada is null or l.compra is not null or not exists (
   select from public.movimentacoes_estoque m where m.id=l.entrada and m.venda_id is null
    and m.compra_id is null and m.parceiro_id is null and m.tipo='entrada'
 ) or exists(select from private.alocacoes_comerciais where lote=p_lote)
 or (p_operacional is not null and not exists(select from public.lotes_operacionais_estoque
     where id=p_operacional and produto_id=l.produto))
 then raise exception 'Entrada incompatível com produção ou já utilizada'; end if;
 insert into private.producao_comercial(lote,registro,operacional) values(p_lote,trim(p_registro),p_operacional);
end $$;

-- Uma conciliação integral por saída. A ordem evita comprometer unidades de saídas anteriores.
create function public.alocar_procedencia(p_saida uuid,p_lotes jsonb)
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
   select l.quantidade-coalesce((select sum(b.quantidade) from private.alocacoes_comerciais b
     left join private.estornos_comerciais e on e.saida=b.saida
     where b.lote=l.id and (e.ordem is null or e.ordem>s.ordem)),0)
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

create function public.consultar_procedencia(p_produto uuid)
returns jsonb language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito'; end if;
 return jsonb_build_object(
 'operacionais',coalesce((select jsonb_agg(jsonb_build_object('id',id,'nome',nome,'viveiro',viveiro))
  from public.lotes_operacionais_estoque where produto_id=p_produto),'[]'),
 'lotes',coalesce((select jsonb_agg(to_jsonb(l)||jsonb_build_object(
  'procedencia',case when p.lote is not null then 'propria'
   when l.compra is not null and l.documento is not null then 'terceiros' else 'pendente' end,
  'producao',to_jsonb(p),'nome_fornecedor',f.nome_razao_social,
  'data',m.data_movimentacao,'pode_registrar',m.id is not null and m.venda_id is null
    and m.parceiro_id is null and l.compra is null and p.lote is null
    and not exists(select from private.alocacoes_comerciais where lote=l.id),
  'nao_alocada',l.quantidade-coalesce((select sum(a.quantidade) from private.alocacoes_comerciais a
   where a.lote=l.id and not exists(select from private.estornos_comerciais where saida=a.saida)),0)
 ) order by l.ordem) from private.lotes_comerciais l
 left join private.producao_comercial p on p.lote=l.id
 left join public.movimentacoes_estoque m on m.id=l.entrada
 left join public.clientes_fornecedores f on f.id=l.fornecedor where l.produto=p_produto),'[]'),
 'saidas',coalesce((select jsonb_agg(to_jsonb(s)||jsonb_build_object(
  'estorno',to_jsonb(e),'numero',v.numero,'data',m.data_movimentacao,'origem',m.origem,
  'alocacoes',coalesce((select jsonb_agg(to_jsonb(a)) from private.alocacoes_comerciais a
    where a.saida=s.movimento),'[]')
 ) order by s.ordem) from private.saidas_comerciais s
 left join private.estornos_comerciais e on e.saida=s.movimento
 left join public.vendas v on v.id=s.venda
 join public.movimentacoes_estoque m on m.id=s.movimento where s.produto=p_produto),'[]'));
end $$;
revoke all on function public.consultar_procedencia(uuid), public.registrar_producao_comercial(uuid,text,uuid),
 public.alocar_procedencia(uuid,jsonb) from public,anon,authenticated;
grant execute on function public.consultar_procedencia(uuid), public.registrar_producao_comercial(uuid,text,uuid),
 public.alocar_procedencia(uuid,jsonb) to authenticated;
notify pgrst,'reload schema';
commit;
