begin;

alter table public.produtos
  add column dre_receita text references public.plano_contas_gerencial(codigo) check (dre_receita in ('1.01','1.02','1.03')),
  add column dre_cmv text references public.plano_contas_gerencial(codigo) check (dre_cmv in ('3.01','3.02','3.03')),
  add column dre_centro_id uuid references public.centros_custo(id),
  add check (num_nonnulls(dre_receita,dre_cmv,dre_centro_id) in (0,3));

create function private.proteger_classificacao_produto_dre() returns trigger
language plpgsql security definer set search_path='' as $$
begin
  if (tg_op='INSERT' and new.dre_receita is not null) or
     (tg_op='UPDATE' and (new.dre_receita,new.dre_cmv,new.dre_centro_id)
       is distinct from (old.dre_receita,old.dre_cmv,old.dre_centro_id)) then
    if not (select private.tem_permissao('administracao')) then
      raise exception 'Somente administradores podem alterar a classificação contábil do produto.';
    end if;
  end if;
  return new;
end;
$$;
create trigger proteger_classificacao_produto_dre before insert or update on public.produtos
for each row execute function private.proteger_classificacao_produto_dre();

create function public.configurar_dre_produto(p_produto uuid,p_receita text,p_cmv text,p_centro uuid)
returns void language plpgsql security definer set search_path='' as $$
begin
  if not (select private.tem_permissao('administracao')) then raise exception 'Acesso restrito à administração.'; end if;
  if p_centro is not null and not exists (select from public.centros_custo where id=p_centro and ativo) then
    raise exception 'Selecione um centro de custo ativo.';
  end if;
  update public.produtos set dre_receita=p_receita,dre_cmv=p_cmv,dre_centro_id=p_centro where id=p_produto;
  if not found then raise exception 'Produto não encontrado.'; end if;
end;
$$;
revoke all on function public.configurar_dre_produto(uuid,text,text,uuid) from public,anon,authenticated;
grant execute on function public.configurar_dre_produto(uuid,text,text,uuid) to authenticated;

insert into public.categorias_financeiras(codigo,nome,compra_estoque)
values ('compra-estoque-revenda','Compra de mercadoria para revenda',true) on conflict do nothing;

create or replace function private.registrar_dre_venda() returns trigger
language plpgsql security definer set search_path='' as $$
declare taxas numeric;
begin
  if new.status='pedido_confirmado' and old.status is distinct from new.status then
    select coalesce(sum(valor_taxa),0) into taxas from public.financeiro
      where venda_id=new.id and status<>'cancelado';
    insert into private.dre_venda_itens(item_id,venda_id,competencia,receita,cmv,centro_id,bruto,desconto,custo,taxa,custo_ausente)
    with itens as (
      select i.*, p.custo_medio, coalesce(p.dre_receita,m.receita) receita,
        coalesce(p.dre_cmv,m.cmv) cmv, coalesce(p.dre_centro_id,m.centro_id) centro_id,
        sum(i.total_item) over(order by i.id) acumulado, sum(i.total_item) over() total_itens,
        row_number() over(order by i.id) posicao
      from public.itens_venda i join public.produtos p on p.id=i.produto_id
      left join public.classificacao_produto_dre m on m.categoria=p.categoria
      where i.venda_id=new.id
    ), pesos as (
      select *, case when total_itens>0 then acumulado/total_itens else 1 end peso,
        case when total_itens>0 then (acumulado-total_item)/total_itens when posicao=1 then 0 else 1 end anterior
      from itens
    )
    select id,new.id,new.data_venda,receita,cmv,centro_id,
      total_item+coalesce(desconto,0)+round(new.frete_valor*peso,2)-round(new.frete_valor*anterior,2),
      coalesce(desconto,0),round(quantidade*custo_medio,2),
      round(taxas*peso,2)-round(taxas*anterior,2),custo_medio<=0
    from pesos;
  elsif new.status='cancelada' and old.status='pedido_confirmado' then
    update private.dre_venda_itens set cancelada_em=(now() at time zone 'America/Sao_Paulo')::date
      where venda_id=new.id and cancelada_em is null;
  end if;
  return new;
end;
$$;

commit;
