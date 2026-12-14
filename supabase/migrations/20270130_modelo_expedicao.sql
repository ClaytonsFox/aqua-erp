begin;
set local lock_timeout='5s';
do $$begin
 if to_regprocedure('public.tomar_ordem_setor(text)') is null then raise exception 'Requer filas da fase 13'; end if;
end$$;
alter table public.configuracoes_empresa add column mensagem_expedicao text not null default ''
 check (length(mensagem_expedicao)<=240);
grant update(mensagem_expedicao) on public.configuracoes_empresa to authenticated;

grant select(empresa_id,mensagem_expedicao) on public.configuracoes_empresa to aqua_operacao;
create policy ler_mensagem_expedicao on public.configuracoes_empresa for select to aqua_operacao
 using (empresa_id=private.empresa_atual());

-- A via conserva os dados da revisão, inclusive para reimpressão.
create function private.completar_via_expedicao() returns trigger
language plpgsql security invoker set search_path='' as $$
declare complemento jsonb;
begin
 if new.tipo='liberar' then return new; end if;
 -- O app grava os dados de entrega depois de criar a ordem, na mesma transação.
 select jsonb_build_object(
  'empresa_nome',coalesce(nullif(btrim(e.nome_fantasia),''),e.razao_social),
  'vendedor',u.nome,'mensagem',cfg.mensagem_expedicao,'frete_valor',p.frete_valor,
  'telefone',case when p.frete_valor>0 then c.telefone end,
  'numero_endereco',case when p.frete_valor>0 and nullif(btrim(c.endereco),'') is not null
   and (p.endereco_entrega=c.endereco or starts_with(p.endereco_entrega,c.endereco||', ')) then c.numero end)
 into strict complemento from public.pre_vendas p
 join public.clientes_fornecedores c on c.id=p.cliente_id and c.empresa_id=p.empresa_id
 left join public.usuarios u on u.id=p.vendedor_id
 left join public.empresa e on e.empresa_id=p.empresa_id
 left join public.configuracoes_empresa cfg on cfg.empresa_id=p.empresa_id
 where p.id=new.pre_venda_id and p.empresa_id=new.empresa_id;
 new.dados:=new.dados||complemento;
 return new;
end$$;
revoke all on function private.completar_via_expedicao() from public,anon,authenticated;
create trigger zz_completar_via_expedicao before insert or update of dados on public.expedicao_fila
 for each row execute function private.completar_via_expedicao();
notify pgrst,'reload schema';
commit;
select 'expedicao_fase13_ok' as modelo;
