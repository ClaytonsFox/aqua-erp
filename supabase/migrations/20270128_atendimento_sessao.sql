begin;
set local lock_timeout='5s';
do $$declare f text;
begin
 if to_regprocedure('private.preparar_plano_empresa()') is null or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer a homologação da fase 11'; end if;
 -- O vendedor permanece em vendas.criado_por. A autenticação e a auditoria continuam no caixa.
 select pg_get_functiondef('private.converter_pre_venda_pagamento(uuid,integer,text,uuid,uuid,integer)'::regprocedure) into strict f;
 if position('pedido.vendedor_id::text' in f)=0 then raise exception 'Revisar versão da conversão'; end if;
 f:=replace(f,'perform set_config(''request.jwt.claim.sub'', pedido.vendedor_id::text, true);','');
 f:=replace(f,'perform set_config(''request.jwt.claim.sub'', operador::text, true);','');
 if position('request.jwt.claim.sub' in f)>0 then raise exception 'Conversão incompatível'; end if;
 execute f;
end$$;

create function public.atender_pedido_sessao(p_id uuid,p_revisao integer,p_acao text,p_forma text default null,
 p_conta uuid default null,p_adquirente uuid default null,p_parcelas integer default 1) returns uuid
language plpgsql security definer set search_path='' as $$
begin
 if private.empresa_atual() is null or not private.acesso_piloto_pre_venda('financeiro') then raise exception 'Acesso de caixa necessário.'; end if;
 if p_acao in ('iniciar','devolver') then
  perform public.travar_pre_venda_caixa(p_id,p_revisao,p_acao='iniciar');
  return null;
 elsif p_acao='receber' then
  return private.converter_pre_venda_pagamento(p_id,p_revisao,p_forma,p_conta,p_adquirente,p_parcelas);
 end if;
 raise exception 'Operação de caixa inválida.';
end$$;
revoke all on function public.atender_pedido_sessao(uuid,integer,text,text,uuid,uuid,integer) from public,anon;
grant execute on function public.atender_pedido_sessao(uuid,integer,text,text,uuid,uuid,integer) to authenticated;
grant create on schema public to aqua_operacao;
alter function public.atender_pedido_sessao(uuid,integer,text,text,uuid,uuid,integer) owner to aqua_operacao;
revoke create on schema public from aqua_operacao;

-- Somente uma estação ativa designada na própria empresa pode retirar a via.
create or replace function private.acesso_servico_expedicao() returns boolean
language sql stable security definer set search_path='' as $$
 select private.acesso_piloto_pre_venda('estoque') and exists(
  select from private.expedicao_servicos where usuario_id=private.identidade_operacional()
   and empresa_id=private.empresa_atual())
$$;
grant execute on function public.acesso_app_vendas(),public.tomar_ordem_expedicao(),
 public.comprovante_para_impressao(bigint,uuid),public.confirmar_envio_expedicao(bigint,uuid) to authenticated;

-- Permitido apenas o administrador já ativo da empresa fictícia A no ensaio em navegador.
insert into private.pre_venda_participantes(empresa_id,usuario_id)
 select v.empresa_id,v.usuario_id from public.empresa_usuarios v join public.empresas e on e.id=v.empresa_id
 join public.contas_usuario c on c.id=v.usuario_id
 where e.codigo='EMP-000001' and e.ativa and v.ativo and v.perfil='administrador'
 and c.nivel_acesso='administrador' and c.status='ativo' and c.arquivado_em is null
 on conflict do nothing;
notify pgrst,'reload schema';
commit;
select count(*) as participantes_hml from private.pre_venda_participantes;
