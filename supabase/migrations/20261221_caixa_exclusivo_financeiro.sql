begin;
set local lock_timeout = '2s';

-- Retira a capacidade de atendimento e baixa das sessões usadas pelo navegador.
revoke all on function public.travar_pre_venda_caixa(uuid,integer,boolean),
  public.converter_pre_venda(uuid,integer,text,uuid) from public, anon, authenticated, service_role;

create function public.atender_pre_venda_financeiro(
  p_operador uuid, p_id uuid, p_revisao integer, p_acao text, p_forma text default null, p_conta uuid default null
)
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_operador is null then raise exception 'Operador do Financeiro obrigatório.'; end if;
  -- A identidade vem da sessão verificada no servidor, em uma transação por chamada.
  perform set_config('request.jwt.claim.sub', p_operador::text, true);
  if not private.acesso_piloto_pre_venda('financeiro') then raise exception 'Acesso de caixa necessário.'; end if;

  case p_acao
    when 'iniciar' then perform public.travar_pre_venda_caixa(p_id,p_revisao,true);
    when 'devolver' then perform public.travar_pre_venda_caixa(p_id,p_revisao,false);
    when 'receber' then perform public.converter_pre_venda(p_id,p_revisao,p_forma,p_conta);
    else raise exception 'Ação do caixa inválida.';
  end case;
end;
$$;
revoke all on function public.atender_pre_venda_financeiro(uuid,uuid,integer,text,text,uuid) from public, anon, authenticated;
grant execute on function public.atender_pre_venda_financeiro(uuid,uuid,integer,text,text,uuid) to service_role;
notify pgrst, 'reload schema';
commit;
