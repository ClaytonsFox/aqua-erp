alter table public.clientes_fornecedores
  add column if not exists tipo_pessoa text not null default 'juridica' check (tipo_pessoa in ('fisica', 'juridica')),
  add column if not exists cep text,
  add column if not exists numero text,
  add column if not exists bairro text;

create unique index if not exists clientes_fornecedores_cpf_cnpj_unico
  on public.clientes_fornecedores ((regexp_replace(cpf_cnpj, '\D', '', 'g')))
  where cpf_cnpj is not null and regexp_replace(cpf_cnpj, '\D', '', 'g') <> '';
