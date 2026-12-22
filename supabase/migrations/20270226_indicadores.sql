begin;
-- O motor recebe somente a captura reconstruída no banco. Valores de saída em centavos inteiros.
create function private.centavos43(x text) returns numeric language plpgsql immutable set search_path='' as $$
begin
 if x is null or x !~ '^[0-9]{1,16}([.][0-9]{1,2}0*)?$' then raise exception 'Valor ausente ou inválido';end if;
 return trunc(x::numeric*100);
end $$;

create function private.margem43(v jsonb,d jsonb) returns jsonb language plpgsql immutable set search_path='' as $$
declare i jsonb;l jsonb; a jsonb; b jsonb; pesos jsonb; partes jsonb; proprios jsonb; comum jsonb;
 linhas jsonb:='[]'; fixo numeric; fp numeric; custo numeric; variavel numeric; liquido numeric; mc numeric;
 impostos numeric:=0; chave text; total numeric:=0; pesos_itens jsonb:='{}';c text;
begin
 if v->>'devolucao' is not null then return jsonb_build_object('classe','Devolvidas','erro','Devolução integral','linhas',linhas);end if;
 if v->>'status'='cancelada' or exists(select from jsonb_array_elements(v->'itens') x where x->>'cancelada_em' is not null)
 then return jsonb_build_object('classe','Canceladas','erro','Cancelamento','linhas',linhas);end if;
 if v->>'status' is distinct from 'pedido_confirmado' or (v->>'retorno')::boolean then raise exception 'Situação ou retorno pendente';end if;
 if v->>'tributos' is null then raise exception 'Simulação fiscal pendente';end if;
 if d->>'validado' is distinct from 'sim' or exists(select from unnest(array[d->>'fonte',d->>'canal',d->>'atividade',coalesce(v->>'vendedor',d->>'vendedor')]) x where nullif(trim(x),'') is null)
 then raise exception 'Falta conferência documental';end if;
 for i in select value from jsonb_array_elements(v->'itens') loop
 liquido:=private.centavos43(i->>'bruto')-private.centavos43(i->>'desconto');
 if liquido<0 then raise exception 'Receita negativa';end if;
 total:=total+liquido;pesos_itens:=pesos_itens||jsonb_build_object(i->>'item',liquido);
 end loop;
 if total<=0 or total<>private.centavos43(v->>'total') then raise exception 'Receita divergente';end if;
 comum:=jsonb_build_object('comissao',case when v->>'comissao_id' is null then d->>'comissao' else v->>'comissao' end,
 'comercial',d->>'comercial','entrega',d->>'entrega','fixas',d->>'fixas');
 perform private.centavos43(value) from jsonb_each_text(comum);
 a:=private.ratear_base(comum,pesos_itens);
 for i in select value from jsonb_array_elements(v->'itens') loop
 chave:=i->>'item';
 if i->>'competencia' is null or nullif(trim(d->>('especie'||chave)),'') is null or nullif(trim(d->>('fase'||chave)),'') is null then raise exception 'Classificação pendente';end if;
 if jsonb_typeof(i->'lotes') is distinct from 'array' then raise exception 'Lotes pendentes';end if;
 select jsonb_object_agg(x->>'id',x->>'qtd'),jsonb_object_agg(x->>'id',x->>'qtd') filter(where x->>'origem'='propria')
 into pesos,proprios from jsonb_array_elements(i->'lotes') x;
 if pesos is null or (select sum(value::numeric) from jsonb_each_text(pesos))<>(i->>'qtd')::numeric
 or (select count(*) from jsonb_object_keys(pesos))<>jsonb_array_length(i->'lotes')
 or exists(select from jsonb_array_elements(i->'lotes') x where (x->>'qtd')::numeric<=0 or coalesce(x->>'origem','') not in ('propria','terceiros'))
 then raise exception 'Lotes inconsistentes';end if;
 fixo:=private.centavos43(d->>('fixo'||chave));
 if fixo>0 and proprios is null then raise exception 'Sem produção própria';end if;
 partes:=private.ratear_base(jsonb_build_object('f',fixo*0.01),proprios);
 perform private.centavos43(i->>k) from unnest(array['bruto','desconto','cmv','taxa']) k;
 b:=private.ratear_base((a->chave)||jsonb_build_object('bruta',i->>'bruto','desconto',i->>'desconto','cmv',i->>'cmv','taxa',i->>'taxa'),pesos);
 for l in select value from jsonb_array_elements(i->'lotes') loop
 c:=l->>'id';
 select jsonb_object_agg(key,private.centavos43(value)::text) into comum from jsonb_each_text(b->c);
 fp:=case when l->>'origem'='propria' then private.centavos43(partes#>>array[c,'f']) else 0 end;
 custo:=(comum->>'cmv')::numeric;variavel:=custo-fp;
 if variavel<0 then raise exception 'Fixo superior ao CMV';end if;
 liquido:=(comum->>'bruta')::numeric-(comum->>'desconto')::numeric;
 impostos:=impostos+private.centavos43(l->>'tributos');
 mc:=liquido-variavel-(comum->>'taxa')::numeric-(comum->>'comissao')::numeric-(comum->>'comercial')::numeric-(comum->>'entrega')::numeric-private.centavos43(l->>'tributos');
 linhas:=linhas||jsonb_build_array(jsonb_build_object('item',chave,'grupo',jsonb_build_object(
 'produto',(i->>'nome')||' · '||(i->>'produto'),'especie',d->>('especie'||chave),'fase',d->>('fase'||chave),
 'procedencia',l->>'origem','lote',c,'cliente',coalesce(v->>'cliente','Avulso')||' · '||coalesce(v->>'cliente_id',v->>'id'),
 'vendedor',coalesce(v->>'vendedor',d->>'vendedor'),'canal',d->>'canal','atividade',d->>'atividade','periodo',left(i->>'competencia',7)),
 'valores',comum||jsonb_build_object('receita',liquido::text,'variavel',variavel::text,'tributos',private.centavos43(l->>'tributos')::text,
 'contribuicao',mc::text,'producaoFixa',fp::text,'resultado',(mc-fp-(comum->>'fixas')::numeric)::text)));
 end loop;
 end loop;
 if impostos<>private.centavos43(v->>'tributos') then raise exception 'Tributos divergentes';end if;
 return jsonb_build_object('classe','Conciliadas','linhas',linhas);
exception when raise_exception then return jsonb_build_object('classe','Pendentes','erro',sqlerrm,'linhas','[]'::jsonb);
end $$;
create or replace function public.gravar_margens(p_inicio date,p_fim date,p_base jsonb,p_dados jsonb)
returns uuid language plpgsql security definer set search_path='' as $$
declare n bigint; r jsonb; chave uuid; plano private.cenarios_preco; v jsonb; d jsonb; planos jsonb:='{}';i jsonb; id_plano text; documento text; faixa jsonb; quando timestamptz;
 resultado jsonb; indicadores jsonb; todos jsonb:='{}'; cobertura jsonb; comparacoes jsonb; conc jsonb; observada numeric;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 n:=private.proxima_fiscal('margens/'||p_inicio||'/'||p_fim);
 r:=public.ler_margens(p_inicio,p_fim);
 if r is distinct from p_base then raise exception 'Base alterada. Consulte novamente';end if;
 if jsonb_typeof(p_dados) is distinct from 'object' then raise exception 'Dados inválidos';end if;

 for v in select value from jsonb_array_elements(r->'vendas') loop
 d:=p_dados->(v->>'id');
 if d is not null and (jsonb_typeof(d)<>'object' or exists(select from jsonb_each(d) where jsonb_typeof(value)<>'string')) then raise exception 'Campos inválidos';end if;
 resultado:=private.margem43(v,d);comparacoes:='{}';
 if resultado->>'classe'='Conciliadas' then
 select criado_em into quando from public.vendas where id=(v->>'id')::uuid;
 for i in select value from jsonb_array_elements(v->'itens') loop
 id_plano:=d->>('plano'||(i->>'item'));
 documento:=d->>('vinculo'||(i->>'item'));
 if jsonb_array_length(v->'itens')=1 then id_plano:=d->>'plano';documento:=d->>'vinculo';end if;
 if nullif(id_plano,'') is null then continue;end if;
 select * into strict plano from private.cenarios_preco where id=id_plano::uuid;
 select l into faixa from jsonb_array_elements(plano.memoria->'linhas') l where (l#>>'{entrada,volume}')::numeric=(i->>'qtd')::numeric;
 if (plano.produto::text=i->>'produto' and plano.memoria->>'completo'='true' and length(trim(documento))>4
 and plano.memoria#>>'{config,medida}'=i->>'unidade' and plano.memoria#>>'{config,canal}'=d->>'canal'
 and (v->>'data_venda')::date between (plano.memoria#>>'{config,inicio}')::date and (plano.memoria#>>'{config,fim}')::date
 and not exists(select from jsonb_array_elements(i->'lotes') l where not (plano.memoria#>'{config,lotes}' ? (l->>'id')))
 and faixa->>'margem_contribuicao' is not null) is not true then raise exception 'Vínculo de planejamento incompatível';end if;
 select round(100*sum((l#>>'{valores,contribuicao}')::numeric)/nullif(sum((l#>>'{valores,receita}')::numeric),0),4)
 into observada from jsonb_array_elements(resultado->'linhas') l where l->>'item'=i->>'item';
 if observada is null then continue;end if;
 planos:=planos||jsonb_build_object(case when jsonb_array_length(v->'itens')=1 then v->>'id' else i->>'item' end,to_jsonb(plano));
 comparacoes:=comparacoes||jsonb_build_object(i->>'item',jsonb_build_object('tipo',
 case when plano.instante<=quando and (plano.instante at time zone 'America/Sao_Paulo')::date<=(v->>'data_venda')::date then 'Planejada' else 'Retrospectiva' end,
 'registro',quando,'cenario',plano.instante,'margem',faixa->>'margem_contribuicao','observada',observada::text));
 end loop;
 end if;
 todos:=todos||jsonb_build_object(v->>'id',resultado||jsonb_build_object('comparacoes',comparacoes));
 end loop;
 with grupos as (select unnest(array['Elegíveis','Conciliadas','Pendentes','Canceladas','Devolvidas']) nome),
 itens as (select todos#>>array[x->>'id','classe'] classe,(x->>'total')::numeric valor from jsonb_array_elements(r->'vendas') x),
 resumo as (select nome,count(classe) qtd,coalesce(sum(valor),0) valor from grupos left join itens on classe=nome or (nome='Elegíveis' and classe in ('Conciliadas','Pendentes')) group by nome)
 select jsonb_object_agg(nome,jsonb_build_object('quantidade',qtd,'valor',round(valor,2)::text)) into cobertura from resumo;
 select jsonb_build_object('Receita conciliada',round(sum((l#>>'{valores,receita}')::numeric)/100,2)::text,
 'CMV histórico',round(sum((l#>>'{valores,cmv}')::numeric)/100,2)::text,
 'Contribuição simulada',round(sum((l#>>'{valores,contribuicao}')::numeric)/100,2)::text,
 'Resultado estimado',round(sum((l#>>'{valores,resultado}')::numeric)/100,2)::text)
 into conc from jsonb_each(todos) a cross join lateral jsonb_array_elements(a.value->'linhas') l;
 -- A DRE reconhece vendas pela competência e reversões na data de cancelamento.
 -- Os valores da coorte conciliada abaixo não são extrapolados ao período inteiro.
 with fatos as (
 select *,case when competencia between p_inicio and p_fim then 1 else 0 end entrada,
 case when cancelada_em between p_inicio and p_fim then 1 else 0 end reversao
 from private.dre_venda_itens where competencia between p_inicio and p_fim or cancelada_em between p_inicio and p_fim)
 select conc||jsonb_build_object(
 'DRE vendas líquidas do período',round(sum((bruto-desconto)*(entrada-reversao)),2)::text,
 'Reversões no período',round(sum((bruto-desconto)*reversao),2)::text,
 'CMV líquido do período',case when not bool_or(custo_ausente and entrada<>reversao) then round(sum(custo*(entrada-reversao)),2)::text end,
 'Taxas na competência',round(sum(taxa*entrada),2)::text,
 'Baixas líquidas vinculadas',(select case when count(*)=count(x->>'valor') then round(sum((x->>'valor')::numeric),2)::text end from jsonb_array_elements(r->'caixa') x),
 'Despesas variáveis conciliadas',(select round(sum((x#>>'{valores,comissao}')::numeric+(x#>>'{valores,comercial}')::numeric+
 (x#>>'{valores,entrega}')::numeric+(x#>>'{valores,taxa}')::numeric)/100,2)::text
 from jsonb_each(todos) a cross join lateral jsonb_array_elements(a.value->'linhas') x))
 into conc from fatos;
 indicadores:=jsonb_build_object('dre',public.dados_dre_gerencial(p_inicio,p_fim),'vendas',todos,'cobertura',cobertura,'conciliacao',conc,'estado',
 case when cobertura#>>'{Conciliadas,quantidade}'='0' then 'Sem cobertura' when cobertura#>>'{Pendentes,quantidade}'='0' then 'Cobertura completa' else 'Cobertura parcial' end||' · tributos simulados');
 insert into private.margens(inicio,fim,versao,anterior,autor,memoria)
 values(p_inicio,p_fim,n,(r#>>'{historico,0,id}')::uuid,auth.uid(),
 (r-'historico')||jsonb_build_object('motor','4.3.2','dados',p_dados,'planos',planos,'indicadores',indicadores)) returning id into chave;
 return chave;
end $$;
revoke all on function private.centavos43(text),private.margem43(jsonb,jsonb) from public,anon,authenticated,service_role;
notify pgrst,'reload schema';
commit;
