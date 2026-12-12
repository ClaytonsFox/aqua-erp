begin;

lock table public.produtos in share row exclusive mode;
create sequence private.codigo_interno_produto_seq;

select setval(
  'private.codigo_interno_produto_seq',
  coalesce(max(substring(codigo from 5)::bigint), 0) + 1,
  false
)
from public.produtos
where codigo ~ '^PRD-[0-9]{1,15}$';

create function private.gerar_codigo_interno_produto()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  numero text;
begin
  if nullif(btrim(new.codigo), '') is not null then
    return new;
  end if;

  loop
    numero := nextval('private.codigo_interno_produto_seq')::text;
    new.codigo := 'PRD-' || lpad(numero, greatest(6, length(numero)), '0');
    exit when not exists (select 1 from public.produtos where codigo = new.codigo);
  end loop;

  return new;
end;
$$;

revoke all on function private.gerar_codigo_interno_produto() from public, anon, authenticated;
revoke all on sequence private.codigo_interno_produto_seq from public, anon, authenticated;

create trigger gerar_codigo_interno_produto
before insert on public.produtos
for each row execute function private.gerar_codigo_interno_produto();

commit;
