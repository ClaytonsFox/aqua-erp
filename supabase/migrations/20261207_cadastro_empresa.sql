create table public.empresa (
  id smallint primary key default 1 check (id = 1),
  razao_social text not null check (btrim(razao_social) <> ''),
  nome_fantasia text,
  cpf_cnpj text,
  endereco text,
  numero text,
  complemento text,
  bairro text,
  cidade text,
  uf text check (uf is null or uf ~ '^[A-Z]{2}$'),
  cep text,
  telefone text,
  email text
);

alter table public.empresa enable row level security;
revoke all on public.empresa from anon, authenticated;
grant select, insert, update on public.empresa to authenticated;

create policy "equipe le empresa" on public.empresa
  for select to authenticated using ((select private.usuario_ativo()));
create policy "administrador cadastra empresa" on public.empresa
  for insert to authenticated with check ((select private.eh_administrador()));
create policy "administrador edita empresa" on public.empresa
  for update to authenticated using ((select private.eh_administrador()))
  with check ((select private.eh_administrador()));
