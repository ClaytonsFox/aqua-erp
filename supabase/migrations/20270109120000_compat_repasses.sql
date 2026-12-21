-- Compatibilidade de instalações novas. 20270110 procura este SELECT em uma linha.
-- Não reaplicar o bloco financeiro em bancos onde a transferência já ocorreu.
begin;
do $$
declare
  original text;
  trecho constant text := E'      select a.* into adquirente\n      from public.adquirentes_cartoes a';
  esperado constant text := '      select a.* into adquirente from public.adquirentes_cartoes a';
begin
  if to_regprocedure('private.gerar_repasses_aprovados()') is not null then
    return;
  end if;
  original := pg_get_functiondef('public.processar_status_venda()'::regprocedure);
  if strpos(original, esperado) > 0 then return; end if;
  if strpos(original, trecho) = 0 or split_part(original, trecho, 3) <> '' then
    raise exception 'Revisar a versão de processar_status_venda antes da migração 20270110.';
  end if;
  execute replace(original, trecho, esperado);
end $$;
commit;
