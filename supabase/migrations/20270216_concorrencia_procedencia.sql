begin;
-- FOR UPDATE sozinho não invalida o snapshot de outra saída em REPEATABLE READ.
-- Registrar uma escrita por produto força a segunda transação a reiniciar nesse isolamento.
create table private.versoes_alocacao (
 produto uuid primary key references public.produtos,
 versao bigint not null
);
revoke all on private.versoes_alocacao from public,anon,authenticated;
create function private.serializar_alocacao() returns trigger
language plpgsql security definer set search_path='' as $$
begin
 insert into private.versoes_alocacao as v(produto,versao)
 select produto,1 from private.saidas_comerciais where movimento=new.saida
 on conflict(produto) do update set versao=v.versao+1;
 return new;
end $$;
revoke all on function private.serializar_alocacao() from public,anon,authenticated;
create trigger serializar before insert on private.confirmacoes_comerciais
 for each row execute function private.serializar_alocacao();

-- O identificador da saída é documental quando o próprio cadastro teve alteração direta.
-- Manter FK para todas as demais saídas, inclusive as anteriores à migração.
alter table private.saidas_comerciais
 add column ajuste_direto boolean not null default false,
 drop constraint saidas_comerciais_movimento_fkey;
alter table private.saidas_comerciais add column movimento_erp uuid generated always as
 (case when not ajuste_direto then movimento end) stored references public.movimentacoes_estoque;
alter table private.lotes_comerciais add column ajuste_direto boolean not null default false;
create function private.espelhar_ajuste_direto() returns trigger
language plpgsql security definer set search_path='' as $$
declare delta numeric:=new.estoque_atual-old.estoque_atual;
begin
 if delta>0 then
   insert into private.lotes_comerciais(produto,quantidade,ajuste_direto) values(new.id,delta,true);
 else
   insert into private.saidas_comerciais(movimento,produto,quantidade,coberta,ajuste_direto)
   values(gen_random_uuid(),new.id,-delta,greatest(0,least(old.estoque_atual,-delta)),true);
 end if;
 return new;
end $$;
revoke all on function private.espelhar_ajuste_direto() from public,anon,authenticated;
create trigger espelhar_ajuste after update of estoque_atual on public.produtos
 for each row when (pg_trigger_depth()=0 and old.estoque_atual is distinct from new.estoque_atual)
 execute function private.espelhar_ajuste_direto();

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
  'motivo',m.motivo_classificado,'estorno',to_jsonb(e),'numero',v.numero,'data',coalesce(m.data_movimentacao,(s.instante at time zone 'America/Sao_Paulo')::date),'origem',case when s.ajuste_direto then 'Ajuste direto' else m.origem end,
  'alocacoes',coalesce((select jsonb_agg(to_jsonb(a)) from private.alocacoes_comerciais a
    where a.saida=s.movimento),'[]')
 ) order by s.ordem) from private.saidas_comerciais s
 left join private.estornos_comerciais e on e.saida=s.movimento
 left join public.vendas v on v.id=s.venda
 left join public.movimentacoes_estoque m on m.id=s.movimento where s.produto=p_produto),'[]'));
end $$;


notify pgrst,'reload schema';
commit;
