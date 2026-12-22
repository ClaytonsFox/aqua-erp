begin;
-- Homologação 5.2. Uma decisão nunca grava no domínio operacional.
create table private.revisoes52(
 seq bigint generated always as identity primary key,
 arquivo uuid not null references private.xml_arquivos, autor uuid not null,
 instante timestamptz not null default clock_timestamp(), motivo text not null,
 acao text not null check(acao in ('vincular','aprovar','anotar','invalidar')),
 chave jsonb, vinculo jsonb, evidencia jsonb not null);
create index revisoes52_doc on private.revisoes52(arquivo,seq desc);
create index revisoes52_cod on private.revisoes52(chave,seq desc);
revoke all on private.revisoes52 from public,anon,authenticated,service_role;
create trigger preservar52 before update or delete or truncate on private.revisoes52
 for each statement execute function private.fiscal_imutavel();

create function private.documento52(s text) returns text language sql immutable set search_path='' as $$
 select case when s ~ '^[0-9./ -]+$' and length(n) in (11,14) then n end
 from (select regexp_replace(s,'[^0-9]','','g') n) x
$$;
create function private.fator52(u text,d text,f numeric) returns boolean language sql immutable set search_path='' as $$
 select coalesce(f>0 and f<=1000000 and case
 when u in ('SC','SACO','SC1','SC5','SC25') then d='kg' and f in(1,5,25) and (u in ('SC','SACO') or u='SC'||f::int)
 when u in ('CX','CAIXA','EMB','PCT','EMBALAGEM') then d in ('kg','milheiro') or (d='unidade' and trunc(f)=f)
 when u='KG' then d='kg' and f=1
 when u in ('UN','UND','UNIDADE','CENTENA','CEN','CENT','MIL','MILHEIRO') then
 d in ('milheiro','unidade') and f*(case d when 'milheiro' then 1000 else 1 end)=
 case when u in ('MIL','MILHEIRO') then 1000 when u in ('CENTENA','CEN','CENT') then 100 else 1 end
 else false end,false)
$$;
revoke all on function private.fator52(text,text,numeric),private.documento52(text) from public,anon,authenticated,service_role;

create function public.conciliar52(p_hash text,p_decisao jsonb default null,p_taxa text default null)
returns jsonb language plpgsql security definer set search_path='' as $$
declare
 a private.xml_arquivos; j jsonb; doc xml; ns text[][]:=array[array['n','http://www.portalfiscal.inf.br/nfe']];
 emp text; revisao text; orig text; parceiros jsonb; fornecedor text; conflito boolean; bloqueio text;
 catalogo jsonb; versoes jsonb; provas jsonb; token text; historico jsonb; ac text:=p_decisao->>'acao';
 i jsonb; k text; chave_item jsonb; vinc jsonb; nova jsonb; chave_nova jsonb; prod jsonb; un text; f numeric;
 linhas jsonb:='[]'; cobertos int:=0; itens int; avisos text[]:='{}'; erro text;
 pesos jsonb:='{}'; parcelas jsonb; pg jsonb; total numeric; soma numeric; extras jsonb:='{}'; partes jsonb; calculado numeric;
 custo numeric; qtd numeric; taxa numeric; memoria jsonb; completo boolean; aprovado boolean; r record;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 select * into strict a from private.xml_arquivos where hash=p_hash;
 if p_decisao is not null then
 if jsonb_typeof(p_decisao)<>'object' or jsonb_typeof(p_decisao->'motivo') is distinct from 'string' then raise exception 'Justificativa obrigatória';end if;
 perform pg_advisory_xact_lock(520052);
 if a.chave is not null then perform pg_advisory_xact_lock(hashtextextended('xml51/chave/'||a.chave,0));end if;
 end if;
 j:=a.dados;
 select exists(select from private.xml_arquivos where chave=a.chave and id<>a.id) into conflito;
 select private.documento52(cpf_cnpj),xmin::text into emp,revisao from public.empresa where id=1;
 orig:=private.documento52(j->>'origem');
 select coalesce(jsonb_agg(jsonb_build_object('id',id,'nome',nome_razao_social,'tipo',tipo,'ativo',ativo,'rev',xmin::text) order by id),'[]') into parceiros
 from public.clientes_fornecedores where private.documento52(cpf_cnpj)=orig;
 fornecedor:=case when jsonb_array_length(parceiros)=0 then 'Desconhecido'
 when jsonb_array_length(parceiros)>1 then 'Conflito cadastral'
 when parceiros#>>'{0,tipo}'='cliente' or parceiros#>>'{0,ativo}'<>'true' then 'Cadastro incompatível'
 when lower(trim(parceiros#>>'{0,nome}')) is distinct from lower(trim(j->>'emitente')) then 'Razão social divergente'
 else 'Identificado' end;
 bloqueio:=case when conflito then 'Quarentena por chave'
 when a.chave is null or a.hash<>encode(sha256(a.original),'hex') then 'Chave ou integridade inválida'
 when emp is null or private.documento52(j->>'destino') is distinct from emp then 'Destinatário divergente ou ausente'
 when fornecedor<>'Identificado' then fornecedor end;
 select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'codigo',p.codigo,'nome',p.nome,'un',p.unidade_medida,'rev',p.xmin::text,
 'ncm',c.ncm,'gtin',c.gtin,'classificacao',c.id,'fiscal',c.xmin::text) order by p.id),'[]') into catalogo
 from public.produtos p left join public.fiscal_classificacoes c on c.produto_id=p.id and c.estado='validado'
 and (case when pg_input_is_valid(left(j->>'emissao',10),'date') then left(j->>'emissao',10)::date end) between c.inicio and coalesce(c.fim,'infinity'::date) where p.ativo;
 select coalesce(jsonb_agg(to_jsonb(t) order by t.chave),'[]') into versoes from (
 select distinct on (v.chave) v.chave,v.vinculo,v.seq,
 exists(select from private.xml_arquivos w where w.chave=fonte.chave and w.id<>fonte.id) quarentena
 from private.revisoes52 v join private.xml_arquivos fonte on fonte.id=v.arquivo
 where v.chave->>0=orig and v.chave in (
 select jsonb_build_array(orig,value->>'codigo',upper(trim(value->>'unidade'))) from jsonb_array_elements(j->'itens'))
 order by v.chave,v.seq desc)t;
 if p_taxa is not null then
 if p_taxa !~ '^[0-9]{1,3}([.][0-9]{1,6})?$' or p_taxa::numeric>100 then raise exception 'Taxa de ensaio inválida';end if;
 taxa:=p_taxa::numeric;
 end if;
 provas:=jsonb_build_object('versao','5.2.0','hash',p_hash,'empresa',emp,'revisao',revisao,'partes',parceiros,'conflito',conflito,
 'catalogo',encode(sha256(convert_to(catalogo::text,'UTF8')),'hex'),'versoes',versoes);
 select coalesce(jsonb_agg(jsonb_build_object('seq',seq,'autor',autor,'motivo',motivo,'instante',instante,'acao',acao,'vinculo',vinculo,'chave',chave) order by seq desc),'[]')
 into historico from private.revisoes52 where arquivo=a.id;
 token:=encode(sha256(convert_to(provas::text||coalesce(p_taxa,'')||'/'||coalesce(historico#>>'{0,seq}','0'),'UTF8')),'hex');
 if p_decisao is not null and (p_decisao->>'token' is distinct from token or
 coalesce(length(trim(p_decisao->>'motivo')),0) not between 5 and 500) then raise exception 'Evidência alterada ou justificativa inválida. Reabra o documento';end if;
 doc:=xmlparse(document ltrim(convert_from(a.original,'UTF8'),chr(65279)));
 select coalesce(jsonb_agg(to_jsonb(t)),'[]') into parcelas from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe/n:cobr/n:dup' passing doc columns numero text path 'n:nDup', vencimento text path 'n:dVenc',valor text path 'n:vDup')t;
 pg:=to_jsonb(xpath('//n:infNFe/n:pag | //n:infNFe/n:cobr',doc,ns)::text[]);
 itens:=jsonb_array_length(j->'itens');
 if not coalesce(pg_input_is_valid(left(j->>'emissao',10),'date'),false) or jsonb_array_length(j->'problemas')>0 or itens=0 then avisos:=array_append(avisos,'Pendências da estrutura ou consistência 5.1');end if;
 if j->>'total' ~ '^[0-9]{1,13}[.][0-9]{2}$' then total:=(j->>'total')::numeric;end if;
 if xpath_exists('//n:infNFe/n:pag',doc,ns) then
 select sum(case when valor ~ '^[0-9]{1,13}[.][0-9]{2}$' then valor::numeric*(case when campo='vTroco' then -1 else 1 end) end),
 bool_or(coalesce(valor,'') !~ '^[0-9]{1,13}[.][0-9]{2}$') invalido into r
 from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe/n:pag/n:detPag | //n:infNFe/n:pag/n:vTroco' passing doc
 columns campo text path 'local-name(.)',valor text path 'n:vPag | self::n:vTroco')t;
 if r.invalido or r.sum is null or r.sum is distinct from total then
 avisos:=array_append(avisos,'Pagamentos líquidos divergem ou exigem revisão');end if;
 end if;
 if jsonb_array_length(parcelas)>0 then
 select sum(case when value->>'valor' ~ '^[0-9]{1,13}[.][0-9]{2}$' then (value->>'valor')::numeric end) into soma from jsonb_array_elements(parcelas);
 if soma is distinct from total or exists(select from jsonb_array_elements(parcelas) where coalesce(value->>'valor','') !~ '^[0-9]{1,13}[.][0-9]{2}$' or nullif(value->>'vencimento','') is null)
 then avisos:=array_append(avisos,'Duplicatas divergem ou estão incompletas');end if;
 end if;
 foreach k in array array['mercadorias','frete','seguro','desconto','outros'] loop
 if coalesce(j->>k,'0.00') !~ '^[0-9]{1,13}[.][0-9]{2}$' then avisos:=array_append(avisos,'Campo inválido '||k);continue;end if;
 extras:=extras||jsonb_build_object(k,coalesce(j->>k,'0.00'));
 end loop;
 calculado:=(extras->>'mercadorias')::numeric+(extras->>'frete')::numeric+(extras->>'seguro')::numeric+(extras->>'outros')::numeric-(extras->>'desconto')::numeric;
 if total is null or calculado is distinct from total then avisos:=array_append(avisos,'Total divergente ou composição tributária a revisar');end if;
 for i in select value from jsonb_array_elements(j->'itens') loop
 if i->>'item' is not null and i->>'valor' ~ '^[0-9]{1,13}[.][0-9]{2}$' and i->>'incluir'='1' then pesos:=pesos||jsonb_build_object(i->>'item',i->>'valor');end if;
 end loop;
 foreach k in array array['frete','desconto','seguro','outros'] loop
 select sum(case when value->>k ~ '^[0-9]{1,13}[.][0-9]{2}$' then (value->>k)::numeric end) into soma from jsonb_array_elements(j->'itens');
 if (soma is not null and soma is distinct from (extras->>k)::numeric) or exists(
 select from jsonb_array_elements(j->'itens') where value->>k is not null and value->>k !~ '^[0-9]{1,13}[.][0-9]{2}$')
 then avisos:=array_append(avisos,'Soma dos itens divergente em '||k);end if;
 end loop;
 if jsonb_array_length(j->'problemas')=0 and calculado>=0 and (extras->>'mercadorias')::numeric>0 and
 (select count(*) from jsonb_object_keys(pesos))=itens then
 partes:=private.ratear_base(extras-'mercadorias',pesos);
 else avisos:=array_append(avisos,'Rateio indisponível');end if;

 -- Soma somente folhas comparáveis. Toda a árvore continua disponível no XML.
 for r in with campos as (
 select * from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe/n:det/n:imposto//*[not(*)] | //n:infNFe/n:total//*[not(*)]' passing doc
 columns nome text path 'local-name(.)', cab boolean path 'boolean(ancestor::n:total)', valor text path 'text()'))
 select nome from campos where nome in ('vICMS','vIPI','vPIS','vCOFINS','vIBS','vCBS') group by nome
 having bool_or(cab) and bool_or(not cab) and
 (bool_or(coalesce(valor,'') !~ '^[0-9]{1,13}[.][0-9]{2}$') or
 sum(case when valor ~ '^[0-9]{1,13}[.][0-9]{2}$' then valor::numeric*(case when cab then 1 else -1 end) end)<>0)
 loop avisos:=array_append(avisos,'Revisar tributo '||r.nome);end loop;
 for r in select * from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe/n:det' passing doc columns pos for ordinality,ut text path 'n:prod/n:uTrib',
 qt text path 'n:prod/n:qTrib',vt text path 'n:prod/n:vUnTrib',ean text path 'n:prod/n:cEANTrib',
 arvore xml path '.') loop
 i:=j->'itens'->(r.pos-1);k:=i->>'item';un:=upper(trim(i->>'unidade'));
 chave_item:=jsonb_build_array(orig,i->>'codigo',un);
 select value->'vinculo' into vinc from jsonb_array_elements(versoes) where value->'chave'=chave_item and not (value->>'quarentena')::boolean;
 if ac='vincular' and p_decisao->>'item'=k then
 if coalesce(p_decisao->>'fator','') !~ '^[0-9]{1,7}([.][0-9]{1,10})?$' then raise exception 'Fator inválido';end if;
 chave_nova:=chave_item;
 select value into prod from jsonb_array_elements(catalogo) where value->>'id'=p_decisao->>'produto';
 if prod is null or nullif(trim(i->>'codigo'),'') is null then raise exception 'Produto ausente';end if;
 nova:=jsonb_build_object('fornecedor',parceiros#>>'{0,id}','produto',prod,'fator',p_decisao->>'fator','descricao',i->>'nome','gtin',i->>'gtin','ncm',i->>'ncm','ut',r.ut,'ean',r.ean);
 vinc:=nova;
 end if;
 prod:=vinc->'produto';f:=(vinc->>'fator')::numeric;
 erro:=null;qtd:=null;custo:=null;memoria:=partes->k;
 if vinc is null then erro:='Associação pendente';
 elsif vinc->>'fornecedor' is distinct from parceiros#>>'{0,id}' or not catalogo @> jsonb_build_array(prod) or vinc->>'descricao' is distinct from i->>'nome'
 or vinc->>'gtin' is distinct from i->>'gtin' or vinc->>'ncm' is distinct from i->>'ncm'
 or vinc->>'ut' is distinct from r.ut or vinc->>'ean' is distinct from r.ean then erro:='Cadastro ou XML alterado';
 elsif not private.fator52(un,prod->>'un',f) then erro:='Conversão incompatível';
 elsif coalesce(i->>'quantidade','') !~ '^[0-9]{1,11}([.][0-9]{1,4})?$'
 or coalesce(i->>'unitario','') !~ '^[0-9]{1,11}([.][0-9]{1,10})?$'
 or coalesce(i->>'valor','') !~ '^[0-9]{1,13}[.][0-9]{2}$' then erro:='Dados numéricos inválidos';
 else
 qtd:=(i->>'quantidade')::numeric*f;
 if qtd<=0 or (prod->>'un'='unidade' and trunc(qtd)<>qtd)
 or round((i->>'quantidade')::numeric*(i->>'unitario')::numeric,2)<>(i->>'valor')::numeric then erro:='Quantidade ou valor divergente';
 elsif num_nonnulls(r.ut,r.qt,r.vt)>0 then
 if coalesce(r.qt,'') !~ '^[0-9]{1,11}([.][0-9]{1,4})?$' or coalesce(r.vt,'') !~ '^[0-9]{1,11}([.][0-9]{1,10})?$' or r.ut is null then erro:='Unidade tributável incompleta';
 elsif r.qt::numeric<=0 or round(r.qt::numeric*r.vt::numeric,2)<>(i->>'valor')::numeric
 or (case when upper(trim(r.ut))=un then r.qt::numeric*f<>qtd
 when upper(trim(r.ut)) in ('CX','CAIXA','EMB','PCT','EMBALAGEM','SC','SACO') then true
 else not private.fator52(upper(trim(r.ut)),prod->>'un',qtd/nullif(r.qt::numeric,0)) end)
 then erro:='Conversão tributável divergente';end if;
 end if;
 end if;
 if ac='vincular' and p_decisao->>'item'=k and erro is not null then raise exception '%',erro;end if;
 if prod is not null and ((prod->>'ncm' is not null and i->>'ncm' is not null and prod->>'ncm'<>i->>'ncm')
 or (prod->>'gtin' is not null and i->>'gtin' ~ '^[0-9]+$' and prod->>'gtin'<>i->>'gtin' and prod->>'gtin' is distinct from r.ean))
 then avisos:=array_append(avisos,'NCM ou GTIN divergente no item '||k);end if;
 if erro is null and bloqueio is null then
 cobertos:=cobertos+1;
 custo:=(i->>'valor')::numeric+(memoria->>'frete')::numeric+(memoria->>'seguro')::numeric+
 (memoria->>'outros')::numeric-(memoria->>'desconto')::numeric;
 if custo<0 then avisos:=array_append(avisos,'Custo negativo '||k);custo:=null;end if;
 end if;
 linhas:=linhas||jsonb_build_array(i||jsonb_build_object('tributavel',jsonb_build_array(r.ut,r.qt,r.vt,r.ean),
 'xml',r.arvore::text,'vinculo',vinc,'erro',coalesce(bloqueio,erro),'rateio',memoria,
 'convertida',case when erro is null then qtd::text end,'custo',custo::text,'por_unidade',round(custo/nullif(qtd,0),10)::text,
 'credito_hipotetico',case when custo is not null and taxa is not null then private.motor_decimal(custo,taxa,null,null,'DIRETO','MEIO_ACIMA') end));
 end loop;
 completo:=bloqueio is null and cobertos=itens and itens>0 and cardinality(avisos)=0;
 select coalesce((select acao='aprovar' and evidencia->'provas'=provas from private.revisoes52
 where arquivo=a.id order by seq desc limit 1),false) and completo into aprovado;
 if p_decisao is not null then
 if taxa is not null or ac is null or ac not in ('anotar','invalidar','aprovar','vincular') or
 (ac='aprovar' and not completo) or (ac='vincular' and (nova is null or bloqueio is not null))
 then raise exception 'Ação bloqueada por pendências';end if;
 insert into private.revisoes52(arquivo,autor,motivo,acao,chave,vinculo,evidencia)
 values(a.id,auth.uid(),p_decisao->>'motivo',ac,chave_nova,nova,jsonb_build_object('provas',provas,'token',token,'avisos',avisos,'itens',case when ac='aprovar' then linhas end));
 return public.conciliar52(p_hash,null,p_taxa);
 end if;
 return jsonb_build_object('token',token,'fornecedor',fornecedor,'parceiros',parceiros,'empresa',emp,'bloqueio',bloqueio,
 'estrutura',j->>'estrutura','xsd','Pendente • pacote oficial indisponível','autenticidade','Não verificada',
 'avisos',avisos,'itens',linhas,'cobertos',cobertos,'catalogo',catalogo,'parcelas',parcelas,'pagamentos',pg,
 'totais',to_jsonb(xpath('//n:infNFe/n:total',doc,ns)::text[]),'calculado',calculado::text,'total',total::text,
 'aprovado',aprovado,'completo',completo,'historico',historico,'apto_real',false,'definitivo',false);
end $$;
revoke all on function public.conciliar52(text,jsonb,text) from public,anon,authenticated,service_role;
grant execute on function public.conciliar52(text,jsonb,text) to authenticated;
notify pgrst,'reload schema';
commit;
