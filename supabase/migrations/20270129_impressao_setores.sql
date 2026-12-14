begin;
set local lock_timeout='5s';
do $$begin
 if to_regprocedure('public.atender_pedido_sessao(uuid,integer,text,text,uuid,uuid,integer)') is null
 or not exists(select from public.empresas where codigo='EMP-000001' and nome='AquaERP - HOMOLOGACAO')
 then raise exception 'Requer homologação fase 12'; end if;
end$$;

-- A estação piloto usa a conta administradora ativa já habilitada na empresa de teste.
insert into private.expedicao_servicos(empresa_id,usuario_id)
 select v.empresa_id,v.usuario_id from public.empresa_usuarios v
 join public.empresas e on e.id=v.empresa_id
 join public.contas_usuario c on c.id=v.usuario_id
 join private.pre_venda_participantes p using(empresa_id,usuario_id)
 where e.codigo='EMP-000001' and e.ativa and v.ativo and v.perfil='administrador'
 and c.nivel_acesso='administrador' and c.status='ativo' and c.arquivado_em is null
 on conflict do nothing;

create function public.tomar_ordem_setor(p_setor text) returns public.expedicao_fila
language plpgsql security definer set search_path='' as $$
declare ordem public.expedicao_fila; empresa uuid:=private.empresa_atual();
begin
 if empresa is null or private.acesso_servico_expedicao() is not true then raise exception 'Acesso de expedição necessário.'; end if;
 if p_setor is null or p_setor not in ('caixa','expedicao') then raise exception 'Setor inválido.'; end if;
 -- Serializa somente a reserva da primeira ordem ainda não enviada do setor.
 select * into ordem from public.expedicao_fila
 where empresa_id=empresa and enviada_em is null and (tipo='liberar')=(p_setor='caixa')
 order by id limit 1 for update;
 if not found or ordem.tomada_em is not null then return null; end if;
 update public.expedicao_fila set tomada_por=private.identidade_operacional(), tomada_em=clock_timestamp(), tentativa_id=gen_random_uuid()
 where id=ordem.id and empresa_id=empresa and tomada_em is null and enviada_em is null returning * into ordem;
 return ordem;
end$$;
grant create on schema public to aqua_operacao;
alter function public.tomar_ordem_setor(text) owner to aqua_operacao;
revoke create on schema public from aqua_operacao;
revoke all on function public.tomar_ordem_setor(text) from public,anon;
grant execute on function public.tomar_ordem_setor(text) to authenticated;
-- Impede que o agente antigo consuma as duas filas na mesma impressora.
revoke execute on function public.tomar_ordem_expedicao() from public,anon,authenticated;
notify pgrst,'reload schema';
commit;
select count(*) as estacoes_fase13 from private.expedicao_servicos;
