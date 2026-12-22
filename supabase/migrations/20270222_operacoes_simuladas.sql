begin;
-- Consultas antigas permanecem legíveis, mas os clientes não podem enviar valores manuais.
revoke execute on function public.simular_motor(uuid,uuid,jsonb,uuid),public.simular_bases(uuid,jsonb,jsonb)
 from public,anon,authenticated,service_role;

create table private.simulacoes_comerciais(
 id uuid primary key default gen_random_uuid(),tipo text not null,operacao uuid not null,
 modelo uuid not null references private.composicoes, criterio text not null,versao bigint not null,
 memoria jsonb not null, autor uuid not null default auth.uid(), criado timestamptz not null default clock_timestamp(),
 unique(tipo,operacao,versao));
revoke all on private.simulacoes_comerciais from public,anon,authenticated,service_role;
create trigger preservar_comercial before update or delete or truncate on private.simulacoes_comerciais
 for each statement execute function private.fiscal_imutavel();

-- Os preços de compra vêm da nota, nunca do custo médio ou do custo carregado.
create function private.documento_simulado(tipo text,op uuid) returns jsonb
language plpgsql stable set search_path='' as $$
declare cab jsonb; itens jsonb;
begin
 if tipo='VENDA' then
 select jsonb_build_object('numero',v.numero,'data',v.data_venda,'total',v.total::text,'subtotal',v.subtotal::text,
 'desconto_cabecalho',v.desconto::text,'frete',v.frete_valor::text,'status',v.status,'atualizado',v.atualizado_em,
 'cancelada',exists(select from private.cancelamentos_venda where venda_id=op),
 'retorno',exists(select from public.movimentacoes_estoque m where m.tipo='entrada' and (m.venda_id=op or exists(select from public.itens_venda iv where iv.venda_id=op and iv.id=m.item_venda_id))))
 into cab from public.vendas v where v.id=op;
 select jsonb_agg(jsonb_build_object('item',i.id,'produto',i.produto_id,'nome',p.nome,
 'quantidade',i.quantidade::text,'unitario',i.preco_unitario::text,'desconto',i.desconto::text,
 'total',i.total_item::text,'saida',s.movimento,'quantidade_vinculada',s.quantidade::text,
 'estorno',exists(select from private.estornos_comerciais e where e.saida=s.movimento)) order by i.id)
 into itens from public.itens_venda i left join public.produtos p on p.id=i.produto_id
 left join private.saidas_comerciais s on s.item=i.id and s.produto=i.produto_id and s.venda=op where i.venda_id=op;
 elsif tipo='COMPRA' then
 select jsonb_build_object('data',c.data_entrada,'emissao',c.emissao,'total',c.total::text,
 'frete',c.frete::text,'externo',c.transportadora is not null,'seguro',c.seguro::text,'despesas',c.despesas::text,
 'desconto',c.desconto::text,'retorno',exists(select from public.movimentacoes_estoque x where x.compra_id=op and x.tipo<>'entrada'))
 into cab from private.compras_revenda c where c.id=op;
 select jsonb_agg(jsonb_build_object('item',x.id,'produto',x.produto_id,'nome',p.nome,'quantidade',x.quantidade::text,
 'unitario',x.custo_unitario_nota::text,'lote',l.id,'quantidade_vinculada',l.quantidade::text) order by x.id)
 into itens from public.movimentacoes_estoque x join private.compras_revenda c on c.id=x.compra_id
 left join public.produtos p on p.id=x.produto_id left join private.lotes_comerciais l
 on l.entrada=x.id and l.compra=c.id and l.produto=x.produto_id and l.fornecedor=c.fornecedor and l.documento=c.documento
 where x.compra_id=op and x.tipo='entrada';
 end if;
 if cab is null then raise exception 'Operação não encontrada';end if;
 return cab||jsonb_build_object('itens',coalesce(itens,'[]'),'id',op,'tipo',tipo);
end $$;

create function private.avaliar_comercial(m private.composicoes,op uuid,criterio text,finalidade text)
returns jsonb language plpgsql stable set search_path='' set timezone='UTC' as $$
declare tipo text:=m.contexto->>'operacao';doc jsonb:=private.documento_simulado(tipo,op);
 d date:=(doc->>'data')::date;rev private.revisoes_base; falhas text[]:='{}';i jsonb;k text;v numeric;
 bruto numeric:=0;liquido numeric:=0;pesos jsonb:='{}';individuais jsonb:='{}';comuns jsonb;partes jsonb;
 t jsonb;p jsonb;e jsonb;fracoes jsonb;lotes jsonb;rateio jsonb;f jsonb;l jsonb;linhas jsonb:='[]';
 evidencias jsonb:='[]';soma numeric:=0;credito numeric;nao_rec numeric;ok boolean;atendidos int:=0;esperados int;
begin
 if coalesce(criterio,'') not in ('VALOR','QUANTIDADE','IGUAL') then raise exception 'Escolha um critério de rateio';end if;
 if tipo='COMPRA' and coalesce(finalidade,'') not in ('REVENDA','PRODUCAO','USO_CONSUMO','ATIVO','CONSUMO_FINAL','REMESSA','RETORNO','OUTRA') then raise exception 'Informe a finalidade da hipótese de compra';end if;
 select * into rev from private.revisoes_base where modelo=m.id order by versao desc limit 1;
 if rev.aprovado is not true then falhas:=array_append(falhas,'Parecer do modelo pendente');end if;
 if d is null or d not between m.inicio and m.fim or exists(select from private.composicoes x where x.serie=m.serie and x.versao>m.versao)
 then falhas:=array_append(falhas,'Modelo superado ou fora da vigência');end if;
 if exists(select from private.composicoes x where x.contexto=m.contexto and x.serie<>m.serie and d between x.inicio and x.fim
 and x.versao=(select max(y.versao) from private.composicoes y where y.serie=x.serie)
 and (select r.aprovado from private.revisoes_base r where r.modelo=x.id order by r.versao desc limit 1) is not false)
 then falhas:=array_append(falhas,'Modelos conflitantes');end if;
 if doc->>'retorno'='true' or doc->>'cancelada'='true' or (tipo='VENDA' and doc->>'status' is distinct from 'pedido_confirmado')
 then falhas:=array_append(falhas,'Operação não confirmada, cancelada ou devolvida');end if;
 esperados:=jsonb_array_length(doc->'itens')*jsonb_array_length(m.tributos);
 if esperados=0 then falhas:=array_append(falhas,'Operação sem itens');end if;
 comuns:=jsonb_build_object('frete',doc->>'frete');
 if tipo='COMPRA' then comuns:=comuns||jsonb_build_object('desconto',doc->>'desconto','seguro',doc->>'seguro','despesas',doc->>'despesas');end if;
 if exists(select from jsonb_each_text(comuns) where value is null or value::numeric<0)
 or doc->>'total' is null then falhas:=array_append(falhas,'Valores comerciais incompletos');end if;
 for i in select value from jsonb_array_elements(doc->'itens') loop
 k:=i->>'item';
 v:=round((i->>'quantidade')::numeric*(i->>'unitario')::numeric,2);
 if pesos ? k or v is null or (i->>'quantidade')::numeric<=0 or v<0 or i->>'nome' is null
 or (i->>'quantidade_vinculada')::numeric is distinct from (i->>'quantidade')::numeric
 or i->>'estorno'='true' or (tipo='VENDA' and (i->>'desconto' is null or (i->>'desconto')::numeric not between 0 and v
 or (i->>'total')::numeric is distinct from v-(i->>'desconto')::numeric))
 then falhas:=array_append(falhas,'Item inconsistente, estornado ou sem vínculo · '||k);end if;
 bruto:=bruto+v;
 liquido:=liquido+case when tipo='VENDA' then (i->>'total')::numeric else v end;
 individuais:=individuais||jsonb_build_object(k,jsonb_build_object('mercadoria',v::text)||
 case when tipo='VENDA' then jsonb_build_object('desconto',i->>'desconto') else '{}'::jsonb end);
 pesos:=pesos||jsonb_build_object(k,case criterio when 'IGUAL' then '1' when 'VALOR' then v::text else i->>'quantidade' end);
 end loop;
 if tipo='VENDA' then
 if (doc->>'subtotal')::numeric is distinct from bruto or (doc->>'desconto_cabecalho')::numeric is distinct from 0
 or (doc->>'total')::numeric is distinct from liquido+(doc->>'frete')::numeric
 then falhas:=array_append(falhas,'Venda não conciliada');end if;
 elsif (doc->>'total')::numeric is distinct from bruto+(doc->>'seguro')::numeric+(doc->>'despesas')::numeric
 -(doc->>'desconto')::numeric+ (case when doc->>'externo'='true' then 0 else (doc->>'frete')::numeric end)
 then falhas:=array_append(falhas,'Compra não conciliada');end if;
 if not exists(select from jsonb_each_text(pesos) where value::numeric>0) then falhas:=array_append(falhas,'Rateio sem peso positivo');end if;
 if cardinality(falhas)=0 then
 partes:=private.ratear_base(comuns,pesos);
 for i in select value from jsonb_array_elements(doc->'itens') loop
 k:=i->>'item';
 partes:=jsonb_set(partes,array[k],(partes->k)||(individuais->k));
 for t in select value from jsonb_array_elements(m.tributos) loop
 p:=m.contexto||jsonb_build_object('data',d,'tributo_id',t->>'tributo','condicao',t->>'condicao','beneficio',t->>'beneficio')
 ||case when tipo='VENDA' then jsonb_build_object('saida',i->>'saida') else jsonb_build_object('lote',i->>'lote','finalidade',finalidade) end;
 e:=private.fiscal_evidencia(p);
 evidencias:=evidencias||jsonb_build_array(jsonb_build_object('item',k,'parametros',p,'evidencia',e));
 fracoes:=nullif(e#>'{resultado,fracoes}','null');
 if e#>>'{produto,id}' is distinct from i->>'produto' or coalesce(jsonb_array_length(fracoes),0)=0
 or exists(select from jsonb_each_text(t->'componentes') where value<>'excluir' and not (partes->k ? key))
 then falhas:=array_append(falhas,(t->>'codigo')||' · '||k||' · '||coalesce(e#>>'{resultado,motivo}','Componente ou evidência ausente'));continue;end if;
 select jsonb_object_agg(x->>'lote',case when tipo='COMPRA' then i->>'quantidade' else x->>'quantidade' end)
 into lotes from jsonb_array_elements(fracoes) x;
 if (select sum(value::numeric) from jsonb_each_text(lotes)) is distinct from (i->>'quantidade')::numeric
 or (select count(*) from jsonb_object_keys(lotes))<>jsonb_array_length(fracoes)
 then falhas:=array_append(falhas,'Frações não conciliadas · '||k);continue;end if;
 rateio:=private.ratear_base(partes->k,lotes);ok:=true;
 for f in select value from jsonb_array_elements(fracoes) loop
 l:=private.tratar_base(t,f||jsonb_build_object('quantidade',lotes->>(f->>'lote')),rateio->(f->>'lote'));
 linhas:=linhas||jsonb_build_array(l||jsonb_build_object('item',k,'produto',i->>'nome'));
 if l->>'simulado' is null or l->'motivos'<>'[]' then ok:=false;
 else soma:=soma+(l->>'simulado')::numeric;
 if l->>'credito' is not null then credito:=coalesce(credito,0)+(l->>'credito')::numeric;end if;
 if l->>'recuperacao'='NAO_RECUPERAVEL' then nao_rec:=coalesce(nao_rec,0)+(l->>'simulado')::numeric;end if;
 end if;
 end loop;
 if ok then atendidos:=atendidos+1;else falhas:=array_append(falhas,(t->>'codigo')||' · '||k||' · fração pendente');end if;
 end loop;
 end loop;
 end if;
 ok:=cardinality(falhas)=0 and atendidos=esperados;
 return jsonb_build_object('motor','3.3.0','documento',doc,'modelo',to_jsonb(m),'parecer',to_jsonb(rev),'criterio',criterio,
 'finalidade',finalidade,'mercadorias',bruto::text,'pesos',pesos,'rateio',partes,'evidencias',evidencias,'linhas',linhas,
 'atendidos',atendidos,'esperados',esperados,'bloqueios',falhas,'soma_simulada',case when ok then soma::text end,
 'creditos',case when ok then credito::text end,'nao_recuperavel',case when ok then nao_rec::text end,'definitivo',false);
end $$;

create function public.simular_comercial(p_modelo uuid,p_operacao uuid,p_criterio text,p_finalidade text,p_anterior uuid)
returns jsonb language plpgsql security definer set search_path='' as $$
declare m private.composicoes; r private.simulacoes_comerciais; n bigint; tp text;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict m from private.composicoes where id=p_modelo;
 tp:=m.contexto->>'operacao';
 n:=private.proxima_fiscal('comercial/'||tp||'/'||p_operacao);
 if p_anterior is distinct from (select id from private.simulacoes_comerciais where tipo=tp and operacao=p_operacao order by versao desc limit 1)
 then raise exception 'Outra simulação foi registrada. Atualize antes de repetir.';end if;
 insert into private.simulacoes_comerciais(tipo,operacao,modelo,criterio,versao,memoria)
 values(tp,p_operacao,m.id,p_criterio,n,private.avaliar_comercial(m,p_operacao,p_criterio,case when tp='COMPRA' then p_finalidade end)) returning * into r;
 return to_jsonb(r);
end $$;

create function public.consultar_simulacao(p_id uuid) returns jsonb
language plpgsql stable security definer set search_path='' as $$
declare r private.simulacoes_comerciais;m private.composicoes;atual boolean;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict r from private.simulacoes_comerciais where id=p_id;
 select * into strict m from private.composicoes where id=r.modelo;
 begin
 atual:=not exists(select from private.simulacoes_comerciais where tipo=r.tipo and operacao=r.operacao and versao>r.versao)
 and r.memoria=private.avaliar_comercial(m,r.operacao,r.criterio,r.memoria->>'finalidade');
 exception when others then atual:=false;
 end;
 return to_jsonb(r)||jsonb_build_object('atual',atual);
end $$;

create function public.painel_comercial() returns jsonb
language plpgsql stable security definer set search_path='' as $$
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 return jsonb_build_object('operacoes',coalesce((select jsonb_agg(to_jsonb(x) order by data desc,rotulo) from (
 select v.id,'VENDA' tipo,v.data_venda data,'Venda '||v.numero||' · '||v.total||' · '||v.status rotulo from public.vendas v
 union all select c.id,'COMPRA',c.data_entrada,'Compra '||coalesce(cc.codigo::text,left(c.id::text,8))||' · '||c.total
 from private.compras_revenda c left join public.compras_codigos cc on cc.compra_id=c.id) x),'[]'),
 'modelos',coalesce((select jsonb_agg(to_jsonb(m) order by criado desc) from private.composicoes m where not exists
 (select from private.composicoes x where x.serie=m.serie and x.versao>m.versao)),'[]'),
 'historico',coalesce((select jsonb_agg(to_jsonb(h)-'memoria' order by versao desc) from private.simulacoes_comerciais h),'[]'));
end $$;
revoke all on function private.documento_simulado(text,uuid),private.avaliar_comercial(private.composicoes,uuid,text,text),
 public.simular_comercial(uuid,uuid,text,text,uuid),public.consultar_simulacao(uuid),public.painel_comercial() from public,anon,authenticated,service_role;
grant execute on function public.simular_comercial(uuid,uuid,text,text,uuid),public.consultar_simulacao(uuid),public.painel_comercial() to authenticated;
notify pgrst,'reload schema';
commit;
