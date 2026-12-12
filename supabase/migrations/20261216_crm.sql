begin;

create table public.crm_leads (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid unique references public.clientes_fornecedores(id),
  nome text not null check (btrim(nome) <> ''),
  documento text,
  inscricao_estadual text,
  caepf text,
  origem text,
  responsavel_id uuid not null default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now()
);

create table public.crm_propriedades (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  nome text not null check (btrim(nome) <> ''),
  endereco text,
  distancia_km numeric(10,2) check (distancia_km >= 0),
  restricoes_acesso text,
  requer_aeracao boolean not null default false,
  janela_recebimento text,
  unique (lead_id, id)
);

create table public.crm_tanques (
  id uuid primary key default gen_random_uuid(),
  propriedade_id uuid not null references public.crm_propriedades(id),
  nome text not null check (btrim(nome) <> ''),
  sistema text not null check (sistema in ('tanque_rede','viveiro_escavado','ras','outro')),
  area_m2 numeric(14,3) check (area_m2 > 0),
  volume_m3 numeric(14,3) check (volume_m3 > 0),
  especie text,
  fase text,
  capacidade_peixes integer check (capacidade_peixes > 0),
  unique (propriedade_id, nome)
);

create table public.crm_contatos (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  propriedade_id uuid,
  nome text not null check (btrim(nome) <> ''),
  funcao text,
  telefone text,
  email text,
  foreign key (lead_id, propriedade_id) references public.crm_propriedades(lead_id,id)
);

create table public.crm_interacoes (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  canal text not null check (canal in ('ligacao','whatsapp','visita','email','outro')),
  descricao text not null check (btrim(descricao) <> ''),
  ocorrida_em timestamptz not null default now(),
  criado_por uuid not null default auth.uid() references public.usuarios(id)
);

create table public.crm_funis (
  id uuid primary key default gen_random_uuid(),
  nome text not null unique check (btrim(nome) <> '')
);

create table public.crm_etapas (
  id uuid primary key default gen_random_uuid(),
  funil_id uuid not null references public.crm_funis(id),
  nome text not null check (btrim(nome) <> ''),
  ordem integer not null check (ordem > 0),
  probabilidade integer not null check (probabilidade between 0 and 100),
  tipo text not null default 'aberta' check (tipo in ('aberta','ganha','perdida')),
  check ((tipo <> 'ganha' or probabilidade = 100) and (tipo <> 'perdida' or probabilidade = 0)),
  unique (funil_id, ordem),
  unique (funil_id, id)
);

create table public.crm_oportunidades (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  funil_id uuid not null,
  etapa_id uuid not null,
  titulo text not null check (btrim(titulo) <> ''),
  categoria text not null check (categoria in ('alevinos','racao','equipamentos','mista','outros')),
  valor_estimado numeric(14,2) not null default 0 check (valor_estimado >= 0 and valor_estimado <> 'NaN'::numeric),
  motivo_perda text check (motivo_perda in ('preco','frete','prazo','lote_indisponivel','concorrencia','outro')),
  responsavel_id uuid not null default auth.uid() references public.usuarios(id),
  criado_em timestamptz not null default now(),
  foreign key (funil_id,etapa_id) references public.crm_etapas(funil_id,id)
);

create table public.crm_propostas (
  id uuid primary key default gen_random_uuid(),
  oportunidade_id uuid not null references public.crm_oportunidades(id),
  cliente_id uuid not null references public.clientes_fornecedores(id),
  dados_cliente jsonb not null,
  dados_entrega jsonb,
  validade date,
  condicao_pagamento text not null,
  parcelas integer not null check (parcelas between 1 and 12),
  adquirente_id uuid references public.adquirentes_cartoes(id),
  frete_modalidade text not null check (frete_modalidade in ('cif','fob')),
  frete_produto_id uuid references public.produtos(id),
  observacoes text,
  status text not null default 'rascunho' check (status in ('rascunho','aprovada','convertida')),
  venda_id uuid unique references public.vendas(id),
  aprovada_em timestamptz,
  criado_em timestamptz not null default now(),
  check ((status = 'convertida') = (venda_id is not null))
);

create table public.crm_proposta_itens (
  proposta_id uuid not null references public.crm_propostas(id) on delete cascade,
  produto_id uuid not null references public.produtos(id),
  descricao text not null,
  unidade text not null,
  quantidade numeric(14,3) not null check (quantidade > 0 and quantidade <> 'NaN'::numeric),
  preco_unitario numeric(14,2) not null check (preco_unitario >= 0 and preco_unitario <> 'NaN'::numeric),
  especificacao text,
  primary key (proposta_id,produto_id)
);

create table public.crm_tarefas (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  venda_id uuid references public.vendas(id),
  chave_automacao text,
  titulo text not null check (btrim(titulo) <> ''),
  vence_em date not null,
  responsavel_id uuid not null default auth.uid() references public.usuarios(id),
  concluida boolean not null default false,
  unique (venda_id,chave_automacao)
);

create table public.crm_eventos_pedido (
  venda_id uuid not null references public.vendas(id),
  evento text not null check (evento in ('pedido.faturado','entrega.concluida')),
  ocorrido_em date not null,
  criado_por uuid not null references public.usuarios(id),
  primary key (venda_id,evento)
);

create table public.crm_pos_venda_ciclos (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  venda_id uuid references public.vendas(id),
  produto_id uuid references public.produtos(id),
  tipo text not null check (tipo in ('alevinos','racao','equipamentos')),
  iniciado_em date not null,
  quantidade_peixes integer check (quantidade_peixes > 0),
  peso_medio_g numeric(12,3) check (peso_medio_g > 0),
  ganho_diario_g numeric(12,3) check (ganho_diario_g > 0),
  peso_alvo_g numeric(12,3) check (peso_alvo_g > 0),
  peso_medido_em date,
  biomassa_kg numeric(14,3) check (biomassa_kg > 0),
  taxa_arracoamento_pct numeric(8,4) check (taxa_arracoamento_pct > 0 and taxa_arracoamento_pct <= 100),
  estoque_medido_em date,
  saldo_racao_kg numeric(14,3) check (saldo_racao_kg >= 0),
  antecedencia_dias integer not null default 3 check (antecedencia_dias between 0 and 365),
  serie text,
  garantia_ate date,
  manutencao_em date,
  nps integer check (nps between 0 and 10),
  unique (venda_id,produto_id)
);

create table public.crm_chamados (
  id uuid primary key default gen_random_uuid(),
  lead_id uuid not null references public.crm_leads(id),
  venda_id uuid references public.vendas(id),
  assunto text not null check (btrim(assunto) <> ''),
  categoria text not null check (categoria in ('agua','mortalidade','equipamento','assistencia','outro')),
  descricao text not null check (btrim(descricao) <> ''),
  status text not null default 'aberto' check (status in ('aberto','em_andamento','resolvido')),
  criado_em timestamptz not null default now()
);

create index crm_oportunidades_etapa_idx on public.crm_oportunidades(etapa_id);
create index crm_interacoes_lead_tempo_idx on public.crm_interacoes(lead_id,ocorrida_em desc);
create index crm_tarefas_abertas_idx on public.crm_tarefas(responsavel_id,vence_em) where not concluida;
create index crm_propostas_negocio_idx on public.crm_propostas(oportunidade_id);
create index crm_pos_venda_cliente_idx on public.crm_pos_venda_ciclos(lead_id,iniciado_em desc);

with funil as (insert into public.crm_funis(nome) values ('Comercial') returning id)
insert into public.crm_etapas(funil_id,nome,ordem,probabilidade,tipo)
select id, nome, ordem, probabilidade, tipo from funil cross join (values
  ('Prospecção',1,15,'aberta'), ('Levantamento técnico',2,35,'aberta'),
  ('Orçamento enviado',3,55,'aberta'), ('Negociação',4,80,'aberta'),
  ('Fechado ganho',5,100,'ganha'), ('Fechado perdido',6,0,'perdida')
) as etapa(nome,ordem,probabilidade,tipo);

do $$
declare tabela text;
begin
  foreach tabela in array array['crm_leads','crm_propriedades','crm_tanques','crm_contatos','crm_interacoes',
    'crm_funis','crm_etapas','crm_oportunidades','crm_propostas','crm_proposta_itens','crm_tarefas',
    'crm_eventos_pedido','crm_pos_venda_ciclos','crm_chamados']
  loop
    execute format('alter table public.%I enable row level security',tabela);
    execute format('revoke all on public.%I from public, anon, authenticated',tabela);
    execute format('grant select on public.%I to authenticated',tabela);
    execute format('create policy crm_leitura on public.%I for select to authenticated using ((select private.tem_permissao(''vendas'')))',tabela);
  end loop;
  foreach tabela in array array['crm_leads','crm_propriedades','crm_tanques','crm_contatos','crm_oportunidades','crm_chamados']
  loop
    execute format('grant insert, update on public.%I to authenticated',tabela);
    execute format('create policy crm_insercao on public.%I for insert to authenticated with check ((select private.tem_permissao(''vendas'')))',tabela);
    execute format('create policy crm_edicao on public.%I for update to authenticated using ((select private.tem_permissao(''vendas''))) with check ((select private.tem_permissao(''vendas'')))',tabela);
  end loop;
  foreach tabela in array array['crm_funis','crm_etapas']
  loop
    execute format('grant insert on public.%I to authenticated',tabela);
    execute format('create policy crm_config_insercao on public.%I for insert to authenticated with check ((select private.tem_permissao(''administracao'')))',tabela);
    execute format('create policy crm_config_edicao on public.%I for update to authenticated using ((select private.tem_permissao(''administracao''))) with check ((select private.tem_permissao(''administracao'')))',tabela);
  end loop;
end $$;

grant update (nome) on public.crm_funis to authenticated;
grant update (nome,ordem,probabilidade) on public.crm_etapas to authenticated;
grant insert (lead_id,canal,descricao,ocorrida_em) on public.crm_interacoes to authenticated;
grant insert (lead_id,titulo,vence_em,responsavel_id), update (concluida) on public.crm_tarefas to authenticated;
create policy crm_interacao_insercao on public.crm_interacoes for insert to authenticated with check ((select private.tem_permissao('vendas')));
create policy crm_tarefa_insercao on public.crm_tarefas for insert to authenticated with check ((select private.tem_permissao('vendas')));
create policy crm_tarefa_edicao on public.crm_tarefas for update to authenticated using ((select private.tem_permissao('vendas'))) with check ((select private.tem_permissao('vendas')));
grant update (quantidade_peixes,peso_medio_g,ganho_diario_g,peso_alvo_g,peso_medido_em,biomassa_kg,taxa_arracoamento_pct,estoque_medido_em,saldo_racao_kg,antecedencia_dias,serie,garantia_ate,manutencao_em,nps) on public.crm_pos_venda_ciclos to authenticated;
create policy crm_ciclo_edicao on public.crm_pos_venda_ciclos for update to authenticated using ((select private.tem_permissao('vendas'))) with check ((select private.tem_permissao('vendas')));

create function private.crm_validar_etapa() returns trigger
language plpgsql security definer set search_path = '' as $$
declare tipo text;
begin
  select e.tipo into tipo from public.crm_etapas e where e.id = new.etapa_id;
  if tipo = 'perdida' and new.motivo_perda is null then raise exception 'Informe o motivo da perda.'; end if;
  if tipo <> 'perdida' then new.motivo_perda := null; end if;
  return new;
end $$;
create trigger crm_validar_etapa before insert or update on public.crm_oportunidades
for each row execute function private.crm_validar_etapa();

create function public.crm_salvar_proposta(
  p_oportunidade uuid, p_propriedade uuid, p_validade date, p_pagamento text, p_parcelas integer,
  p_adquirente uuid, p_frete text, p_frete_produto uuid, p_observacoes text, p_itens jsonb
) returns uuid language plpgsql security definer set search_path = '' as $$
declare
  cliente public.clientes_fornecedores;
  entrega jsonb;
  proposta uuid;
  lead uuid;
  item record;
  preco numeric;
begin
  if not private.tem_permissao('vendas') then raise exception 'Usuário sem acesso ao CRM.'; end if;
  if jsonb_typeof(p_itens) is distinct from 'array' or jsonb_array_length(p_itens) not between 1 and 100 then
    raise exception 'Adicione de 1 a 100 itens.'; end if;
  if p_pagamento not in ('a_vista','quinze_dias','trinta_dias','trinta_sessenta','pix','boleto','dinheiro',
    'cartao_debito','cartao_credito_vencimento','cartao_credito_parcelado','cartao_alimentacao','cartao_refeicao') then
    raise exception 'Condição de pagamento inválida.'; end if;
  if p_pagamento like 'cartao_%' and not exists (select 1 from public.adquirentes_para_venda() a where a.id=p_adquirente) then
    raise exception 'Selecione uma adquirente ativa.'; end if;
  select l.id into lead from public.crm_oportunidades o join public.crm_leads l on l.id=o.lead_id where o.id=p_oportunidade;
  select c.* into cliente from public.crm_leads l join public.clientes_fornecedores c on c.id=l.cliente_id
  where l.id=lead and c.ativo and c.tipo in ('cliente','ambos');
  if not found then raise exception 'Vincule um cliente ativo antes de elaborar a proposta.'; end if;
  if p_propriedade is not null then
    select to_jsonb(p) into entrega from public.crm_propriedades p where p.id=p_propriedade and p.lead_id=lead;
    if not found then raise exception 'Propriedade inválida para este cliente.'; end if;
  end if;
  if p_frete_produto is not null and p_frete <> 'cif' then raise exception 'O item de frete exige condição CIF.'; end if;
  if p_frete_produto is not null and not exists (
    select from jsonb_array_elements(p_itens) i where i->>'produto_id'=p_frete_produto::text
  ) then raise exception 'Inclua o produto de frete na proposta.'; end if;
  insert into public.crm_propostas(oportunidade_id,cliente_id,dados_cliente,dados_entrega,validade,condicao_pagamento,
    parcelas,adquirente_id,frete_modalidade,frete_produto_id,observacoes)
  values (p_oportunidade,cliente.id,to_jsonb(cliente),entrega,p_validade,p_pagamento,p_parcelas,p_adquirente,
    p_frete,p_frete_produto,p_observacoes) returning id into proposta;
  for item in
    select i.*, p.nome, p.unidade_medida, p.preco_venda, p.ativo
    from jsonb_to_recordset(p_itens) i(produto_id uuid, quantidade numeric(14,3), especificacao text)
    left join public.produtos p on p.id=i.produto_id order by i.produto_id
  loop
    if item.ativo is distinct from true then raise exception 'A proposta contém produto indisponível.'; end if;
    select f.preco_unitario into preco from public.produto_faixas_preco f
    where f.produto_id=item.produto_id and f.ativo and f.preco_unitario < item.preco_venda
      and f.qtd_minima <= item.quantidade and (f.qtd_maxima is null or f.qtd_maxima >= item.quantidade);
    insert into public.crm_proposta_itens values (proposta,item.produto_id,item.nome,item.unidade_medida,item.quantidade,
      coalesce(preco,item.preco_venda),item.especificacao);
  end loop;
  return proposta;
end $$;


create function public.crm_responsaveis()
returns table (id uuid,nome text) language sql stable security definer set search_path = '' as $$
  select u.id,u.nome from public.usuarios u
  where private.tem_permissao('vendas') and u.status='ativo' and u.nivel_acesso::text in ('administrador','operador','comercial')
  order by u.nome;
$$;

create function public.crm_converter_proposta(p_id uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  proposta public.crm_propostas;
  venda public.vendas;
  itens jsonb;
  observacoes text;
  etapa_ganha uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
begin
  if not private.tem_permissao('vendas') then raise exception 'Usuário sem acesso ao CRM.'; end if;
  select * into proposta from public.crm_propostas where id=p_id for update;
  if not found then raise exception 'Proposta não encontrada.'; end if;
  if proposta.venda_id is not null then return proposta.venda_id; end if;
  if proposta.validade < hoje then raise exception 'A proposta está vencida.'; end if;
  perform from public.crm_oportunidades where id=proposta.oportunidade_id for update;
  if exists (
    select from public.crm_oportunidades o join public.crm_etapas e on e.id=o.etapa_id
    where o.id=proposta.oportunidade_id and e.tipo='perdida'
  ) then raise exception 'Reabra a oportunidade antes de converter a proposta.'; end if;
  if exists (
    select from public.crm_propostas p where p.oportunidade_id=proposta.oportunidade_id
      and p.id<>p_id and p.venda_id is not null
  ) then raise exception 'Esta oportunidade já possui um pedido convertido.'; end if;
  select jsonb_agg(jsonb_build_object('produto_id',i.produto_id,'quantidade',i.quantidade,
    'preco_unitario',i.preco_unitario,'desconto',0) order by i.produto_id) into itens
  from public.crm_proposta_itens i where i.proposta_id=p_id;
  observacoes := concat_ws(E'\n',nullif(proposta.observacoes,''),'Frete: '||upper(proposta.frete_modalidade),
    case when proposta.dados_entrega is not null then 'Entrega: '||
      concat_ws(' · ',proposta.dados_entrega->>'nome',proposta.dados_entrega->>'endereco',
        proposta.dados_entrega->>'restricoes_acesso',proposta.dados_entrega->>'janela_recebimento',
        case when (proposta.dados_entrega->>'requer_aeracao')::boolean then 'requer oxigênio/aeração' end)
    end);
  venda := public.registrar_venda_com_validade(proposta.cliente_id,hoje,proposta.condicao_pagamento,proposta.parcelas,
    proposta.adquirente_id,false,true,false,observacoes,itens,null);
  update public.crm_propostas set status='convertida',venda_id=venda.id,aprovada_em=coalesce(aprovada_em,now()) where id=p_id;
  select e.id into etapa_ganha from public.crm_etapas e
    join public.crm_oportunidades o on o.funil_id=e.funil_id
    where o.id=proposta.oportunidade_id and e.tipo='ganha' order by e.ordem limit 1;
  if etapa_ganha is not null then
    update public.crm_oportunidades set etapa_id=etapa_ganha,valor_estimado=venda.total
      where id=proposta.oportunidade_id;
  end if;
  return venda.id;
end $$;

create function public.crm_registrar_evento(
  p_venda uuid, p_evento text, p_data date
) returns void language plpgsql security definer set search_path = '' as $$
declare
  venda public.vendas;
  lead public.crm_leads;
begin
  if not private.tem_permissao('vendas') then raise exception 'Usuário sem acesso ao CRM.'; end if;
  select * into venda from public.vendas where id=p_venda for update;
  if not found or venda.status <> 'pedido_confirmado' then raise exception 'Informe um pedido confirmado.'; end if;
  if p_data is null or p_data < venda.data_venda or p_data > (now() at time zone 'America/Sao_Paulo')::date then
    raise exception 'A data do evento deve estar entre a data da venda e hoje.'; end if;
  select * into lead from public.crm_leads where cliente_id=venda.cliente_id;
  if not found then raise exception 'Vincule o cliente ao CRM antes de registrar o evento.'; end if;
  insert into public.crm_eventos_pedido values (p_venda,p_evento,p_data,auth.uid())
    on conflict (venda_id,evento) do nothing;
  if not found then
    if exists (select from public.crm_eventos_pedido where venda_id=p_venda and evento=p_evento and ocorrido_em<>p_data) then
      raise exception 'Evento já registrado com outra data.';
    end if;
    return;
  end if;
  if p_evento <> 'entrega.concluida' then return; end if;
  insert into public.crm_pos_venda_ciclos(lead_id,venda_id,produto_id,tipo,iniciado_em)
    select lead.id,p_venda,p.id,p.categoria::text,p_data from public.produtos p
    where p.categoria::text in ('alevinos','racao','equipamentos') and exists (
      select from public.itens_venda i where i.venda_id=p_venda and i.produto_id=p.id
    );
  insert into public.crm_tarefas(lead_id,venda_id,chave_automacao,titulo,vence_em,responsavel_id)
    select lead.id,p_venda,'alevinos:'||dias,'Check-in de alevinos D+'||dias,p_data+dias,lead.responsavel_id
    from unnest(array[3,7,15]) dias where exists (
      select from public.crm_pos_venda_ciclos c where c.venda_id=p_venda and c.tipo='alevinos'
    );
  insert into public.crm_tarefas(lead_id,venda_id,chave_automacao,titulo,vence_em,responsavel_id)
    values (lead.id,p_venda,'satisfacao','Registrar satisfação pós-entrega',p_data+7,lead.responsavel_id);
end $$;

create function private.crm_agendar_ciclo() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  biomassa numeric := coalesce(new.biomassa_kg,new.quantidade_peixes::numeric * new.peso_medio_g / 1000);
  dias numeric;
  inicio date := (now() at time zone 'America/Sao_Paulo')::date;
  prazo date;
  titulo text;
  responsavel uuid;
begin
  if new.tipo='racao' and biomassa > 0 and new.taxa_arracoamento_pct > 0 and new.saldo_racao_kg is not null then
    dias := floor(new.saldo_racao_kg / (biomassa * new.taxa_arracoamento_pct / 100));
    if dias > 3650 then raise exception 'Revise os dados: a previsão ultrapassa dez anos.'; end if;
    prazo := coalesce(new.estoque_medido_em,inicio) + greatest(0,dias::integer - new.antecedencia_dias);
    titulo := 'Revisar recompra de ração';
  elsif new.tipo='alevinos' and new.peso_medido_em is not null and new.ganho_diario_g > 0
    and new.peso_medio_g > 0 and new.peso_alvo_g > 0 then
    dias := greatest(0,ceil((new.peso_alvo_g-new.peso_medio_g)/new.ganho_diario_g));
    if dias > 3650 then raise exception 'Revise os dados: a previsão ultrapassa dez anos.'; end if;
    prazo := new.peso_medido_em + dias::integer;
    titulo := 'Revisar granulometria da ração';
  elsif new.tipo='equipamentos' and new.manutencao_em is not null then
    prazo := new.manutencao_em;
    titulo := 'Manutenção preventiva';
  end if;
  if new.venda_id is null then return new; end if;
  if prazo is null then
    delete from public.crm_tarefas where venda_id=new.venda_id and chave_automacao='ciclo:'||new.id and not concluida;
    return new;
  end if;
  select responsavel_id into responsavel from public.crm_leads where id=new.lead_id;
  insert into public.crm_tarefas(lead_id,venda_id,chave_automacao,titulo,vence_em,responsavel_id)
    values (new.lead_id,new.venda_id,'ciclo:'||new.id,titulo,prazo,responsavel)
    on conflict (venda_id,chave_automacao) do update set vence_em=excluded.vence_em, concluida=false
    where public.crm_tarefas.vence_em is distinct from excluded.vence_em;
  return new;
end $$;
create trigger crm_agendar_ciclo after update of quantidade_peixes,peso_medio_g,biomassa_kg,taxa_arracoamento_pct,
  estoque_medido_em,saldo_racao_kg,antecedencia_dias,manutencao_em,ganho_diario_g,peso_alvo_g,peso_medido_em
on public.crm_pos_venda_ciclos for each row
when ((old.quantidade_peixes,old.peso_medio_g,old.biomassa_kg,old.taxa_arracoamento_pct,old.estoque_medido_em,
  old.saldo_racao_kg,old.antecedencia_dias,old.manutencao_em,old.ganho_diario_g,old.peso_alvo_g,old.peso_medido_em)
  is distinct from
  (new.quantidade_peixes,new.peso_medio_g,new.biomassa_kg,new.taxa_arracoamento_pct,new.estoque_medido_em,
  new.saldo_racao_kg,new.antecedencia_dias,new.manutencao_em,new.ganho_diario_g,new.peso_alvo_g,new.peso_medido_em))
execute function private.crm_agendar_ciclo();

revoke all on function private.crm_validar_etapa(), private.crm_agendar_ciclo() from public, anon, authenticated;
revoke all on function public.crm_salvar_proposta(uuid,uuid,date,text,integer,uuid,text,uuid,text,jsonb),
  public.crm_responsaveis(), public.crm_converter_proposta(uuid), public.crm_registrar_evento(uuid,text,date)
  from public, anon, authenticated;
grant execute on function public.crm_salvar_proposta(uuid,uuid,date,text,integer,uuid,text,uuid,text,jsonb),
  public.crm_responsaveis(), public.crm_converter_proposta(uuid), public.crm_registrar_evento(uuid,text,date)
  to authenticated;

notify pgrst, 'reload schema';
commit;
