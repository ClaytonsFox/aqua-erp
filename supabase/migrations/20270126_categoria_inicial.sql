begin;
set local lock_timeout='5s';
do $$begin
 if to_regclass('private.copias_empresa') is null or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer a homologação da fase 10'; end if;
end$$;

-- Nenhum cadastro existente é renomeado, reativado ou reclassificado.
create function private.iniciar_categoria_revenda() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into public.categorias_financeiras(empresa_id,codigo,nome,compra_estoque)
 values(new.empresa_id,'compra-estoque-revenda','Compra de estoque para revenda',true)
 on conflict (empresa_id,codigo) do nothing;
 return new;
end$$;
revoke all on function private.iniciar_categoria_revenda() from public,anon,authenticated,aqua_operacao;
create trigger iniciar_categoria_revenda after insert on public.configuracoes_empresa
 for each row execute function private.iniciar_categoria_revenda();

insert into public.categorias_financeiras(empresa_id,codigo,nome,compra_estoque)
 select e.id,'compra-estoque-revenda',
 case when exists(select from public.categorias_financeiras c where c.empresa_id=e.id and lower(trim(c.nome))='compra de estoque para revenda')
 then 'Compra de estoque para revenda (AquaERP)' else 'Compra de estoque para revenda' end,true
 from public.empresas e
 on conflict (empresa_id,codigo) do nothing;
commit;
select count(*) as empresas_com_revenda from public.categorias_financeiras
 where codigo='compra-estoque-revenda' and ativo and compra_estoque;
