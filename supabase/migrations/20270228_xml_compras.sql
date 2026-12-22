begin;
-- Arquivo de evidências. A chave identifica um único documento canônico.
-- Divergências ficam em quarentena, sem substituir bytes ou histórico.
create table private.xml_arquivos(
 id uuid primary key default gen_random_uuid(), nome text not null,
 original bytea not null check(octet_length(original) between 1 and 1048576),
 hash text generated always as (encode(sha256(original),'hex')) stored unique,
 autor uuid not null, instante timestamptz not null default clock_timestamp(),
 chave text check(chave ~ '^[0-9]{44}$'), dados jsonb not null);
create table private.xml_chaves(
 chave text primary key, documento uuid unique not null references private.xml_arquivos);
create table private.xml_eventos(
 seq bigint generated always as identity primary key, arquivo uuid references private.xml_arquivos,
 nome text not null, hash text, autor uuid not null, instante timestamptz not null default clock_timestamp(),
 evento text not null, detalhe text);
create index xml_eventos_doc on private.xml_eventos(arquivo,seq desc);
create index xml_chave_idx on private.xml_arquivos(chave);
create index xml_data_idx on private.xml_arquivos(instante desc,id);
revoke all on private.xml_arquivos,private.xml_chaves,private.xml_eventos from public,anon,authenticated,service_role;
create trigger xml_preservar before update or delete or truncate on private.xml_arquivos
 for each statement execute function private.fiscal_imutavel();
create trigger xml_reservar before update or delete or truncate on private.xml_chaves
 for each statement execute function private.fiscal_imutavel();
create trigger xml_historico before update or delete or truncate on private.xml_eventos
 for each statement execute function private.fiscal_imutavel();

-- Referências imutáveis para conciliação futura. Nenhum vínculo automático.
create view private.xml_itens_pendentes as
 select a.id arquivo,a.chave,a.hash,a.dados->>'origem' emissor,a.dados->>'destino' destinatario,
 t.ordem,t.item->>'item' numero_item,t.item->>'codigo' codigo_fornecedor,t.item->>'gtin' gtin,
 t.item->>'unidade' unidade,t.item->>'quantidade' quantidade,t.item->>'valor' valor,
 (a.chave is null or jsonb_array_length(a.dados->'problemas')>0 or
 exists(select from private.xml_arquivos b where b.chave=a.chave and b.id<>a.id)) bloqueado
 from private.xml_arquivos a cross join lateral jsonb_array_elements(a.dados->'itens') with ordinality t(item,ordem);
revoke all on private.xml_itens_pendentes from public,anon,authenticated,service_role;

create function private.ler_xml51(b bytea) returns jsonb language plpgsql immutable set search_path='' as $$
declare s text; doc xml; ns text[][]:=array[array['n','http://www.portalfiscal.inf.br/nfe']];
 h record; i record; problemas text[]:='{}'; itens jsonb:='[]'; campos jsonb; numeros text[]:='{}';
 n int:=0; soma numeric:=0; chave text; estrutura text; proc boolean; declaracao text; digito int; consistencia text[]:='{}';
begin
 s:=convert_from(b,'UTF8');
 if left(s,1)=chr(65279) then s:=substr(s,2);end if;
 -- Somente UTF-8. Remover a declaração antes do parser impede troca de codificação.
 if left(s,5)='<?xml' then
 declaracao:=left(s,strpos(s,'?>')+1);
 if declaracao !~ '^<[?]xml[[:space:]]+version[[:space:]]*=[[:space:]]*("1[.]0"|''1[.]0'')([[:space:]]+encoding[[:space:]]*=[[:space:]]*("[Uu][Tt][Ff]-8"|''[Uu][Tt][Ff]-8''))?([[:space:]]+standalone[[:space:]]*=[[:space:]]*("(yes|no)"|''(yes|no)''))?[[:space:]]*[?]>$'
 then raise exception 'Declaração XML incompatível. Use XML 1.0 UTF-8';end if;
 s:=substr(s,length(declaracao)+1);
 end if;
 if strpos(s,'<!')>0 or strpos(s,'<?')>0 or length(s)-length(replace(s,'<',''))>40000
 then raise exception 'Declaração proibida ou limite de nós excedido';end if;
 doc:=xmlparse(document s);
 proc:=xpath_exists('/n:nfeProc[@versao="4.00"]',doc,ns);
 if not (proc or xpath_exists('/n:NFe',doc,ns)) or
 cardinality(xpath('//n:NFe',doc,ns))<>1 or cardinality(xpath('//n:infNFe',doc,ns))<>1
 or not xpath_exists('/n:nfeProc/n:NFe/n:infNFe[@versao="4.00"] | /n:NFe/n:infNFe[@versao="4.00"]',doc,ns)
 or xpath_exists('//*[namespace-uri()!="http://www.portalfiscal.inf.br/nfe" and namespace-uri()!="http://www.w3.org/2000/09/xmldsig#"]',doc,ns)
 then raise exception 'Esperado NFe ou nfeProc 4.00 em namespace oficial';end if;
 if xpath_exists('//n:ide[not(parent::n:infNFe)] | //n:det[not(parent::n:infNFe)] | //n:prod[not(parent::n:det)] | //n:infNFe[count(n:ide)>1 or count(n:dest)>1 or count(n:emit)>1 or count(n:total)>1] | //n:det[count(n:prod)>1 or count(n:imposto)>1]',doc,ns)
 then raise exception 'Blocos duplicados';end if;
 if cardinality(xpath('//n:infNFe/n:det',doc,ns))>990 or xpath_exists('//*[count(ancestor::*)>32]',doc,ns)
 then raise exception 'Limite de itens ou profundidade excedido';end if;
 select * into strict h from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe' passing doc columns
 identificador text path '@Id',versao text path '@versao',modelo text path 'n:ide/n:mod',ambiente text path 'n:ide/n:tpAmb',
 operacao text path 'n:ide/n:tpNF',numero text path 'n:ide/n:nNF',serie text path 'n:ide/n:serie',
 emissao text path 'n:ide/n:dhEmi',saida text path 'n:ide/n:dhSaiEnt',uf text path 'n:ide/n:cUF',
 emitente text path 'n:emit/n:xNome',origem text path 'n:emit/n:CNPJ | n:emit/n:CPF',
 destinatario text path 'n:dest/n:xNome',destino text path 'n:dest/n:CNPJ | n:dest/n:CPF | n:dest/n:idEstrangeiro',
 mercadorias text path 'n:total/n:ICMSTot/n:vProd',total text path 'n:total/n:ICMSTot/n:vNF',
 frete text path 'n:total/n:ICMSTot/n:vFrete',desconto text path 'n:total/n:ICMSTot/n:vDesc',
 seguro text path 'n:total/n:ICMSTot/n:vSeg',outros text path 'n:total/n:ICMSTot/n:vOutro',
 protocolo text path '../../n:protNFe/n:infProt/n:nProt',chave_protocolo text path '../../n:protNFe/n:infProt/n:chNFe',
 recebimento text path '../../n:protNFe/n:infProt/n:dhRecbto',status_protocolo text path '../../n:protNFe/n:infProt/n:cStat') x;
 if h.modelo is distinct from '55' or h.ambiente is distinct from '2' then raise exception 'Somente modelo 55 de homologação (tpAmb 2)';end if;
 if h.identificador ~ '^NFe[0-9]{44}$' then chave:=substr(h.identificador,4);
 else problemas:=array_append(problemas,'Chave ausente ou malformada');end if;
 if exists(select from unnest(array[h.numero,h.serie,h.emissao,h.emitente,h.origem,h.destinatario,h.destino,h.total,h.mercadorias]) x where nullif(trim(x),'') is null)
 then problemas:=array_append(problemas,'Cabeçalho ou totais incompletos');end if;
 if chave is not null then
 select 11-mod(sum(substr(chave,g,1)::int*(2+mod(43-g,8))),11) into digito from generate_series(1,43) g;
 if right(chave,1)::int<>(case when digito>=10 then 0 else digito end) then
 consistencia:=array_append(consistencia,'Dígito da chave inválido');end if;
 end if;
 if proc and (h.protocolo is null or h.chave_protocolo is distinct from chave or h.status_protocolo is distinct from '100') then problemas:=array_append(problemas,'Protocolo ausente ou divergente');end if;
 if h.numero !~ '^[0-9]{1,9}$' or h.serie !~ '^[0-9]{1,3}$' or h.total !~ '^[0-9]{1,13}[.][0-9]{2}$'
 or h.emissao !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T' or h.operacao is distinct from '1' or h.origem=h.destino
 then problemas:=array_append(problemas,'Revisar identificação, valores ou natureza da operação');end if;
 if chave is not null and (substr(chave,21,2)<>'55' or substr(chave,23,3)<>lpad(h.serie,3,'0')
 or substr(chave,26,9)<>lpad(h.numero,9,'0') or substr(chave,7,14)<>lpad(h.origem,14,'0')
 or left(chave,2) is distinct from h.uf or substr(chave,3,4)<>substr(h.emissao,3,2)||substr(h.emissao,6,2))
 then consistencia:=array_append(consistencia,'Chave diverge do cabeçalho');end if;
 for i in select * from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe/n:det' passing doc columns item text path '@nItem',codigo text path 'n:prod/n:cProd',
 nome text path 'n:prod/n:xProd',ncm text path 'n:prod/n:NCM',cfop text path 'n:prod/n:CFOP',
 gtin text path 'n:prod/n:cEAN',unidade text path 'n:prod/n:uCom',quantidade text path 'n:prod/n:qCom',
 unitario text path 'n:prod/n:vUnCom',valor text path 'n:prod/n:vProd',incluir text path 'n:prod/n:indTot',
 desconto text path 'n:prod/n:vDesc',frete text path 'n:prod/n:vFrete',seguro text path 'n:prod/n:vSeg',
 outros text path 'n:prod/n:vOutro',imposto xml path 'n:imposto') x loop
 n:=n+1;
 if i.item is distinct from n::text or i.item=any(numeros) or exists(select from unnest(array[i.codigo,i.nome,i.unidade,i.quantidade,i.unitario,i.valor]) x where nullif(trim(x),'') is null)
 or i.quantidade !~ '^[0-9]{1,11}([.][0-9]{1,4})?$' or i.unitario !~ '^[0-9]{1,11}([.][0-9]{1,10})?$'
 or i.valor !~ '^[0-9]{1,13}[.][0-9]{2}$' or coalesce(i.incluir,'') not in ('0','1') or i.imposto is null
 then problemas:=array_append(problemas,'Item incompleto ou inválido '||n);
 else
 if i.quantidade::numeric<=0 or abs(round(i.quantidade::numeric*i.unitario::numeric,2)-i.valor::numeric)>0.01 then
 consistencia:=array_append(consistencia,'Quantidade ou preço divergente no item '||n);end if;
 if i.incluir='1' then soma:=soma+i.valor::numeric;end if;
 end if;
 numeros:=array_append(numeros,i.item);
 select jsonb_agg(to_jsonb(t)) into campos from xmltable('//*[not(*)]' passing i.imposto columns
 grupo text path 'local-name(..)',campo text path 'local-name(.)',valor text path 'text()') t;
 itens:=itens||jsonb_build_array((to_jsonb(i)-'imposto')||jsonb_build_object('tributos',campos));
 end loop;
 if n=0 then problemas:=array_append(problemas,'Sem itens');end if;
 estrutura:=case when cardinality(problemas)=0 then 'Estrutura mínima atendida' else 'Revisar estrutura e campos' end;
 problemas:=problemas||consistencia;
 if h.mercadorias ~ '^[0-9]{1,13}[.][0-9]{2}$' then
 if soma<>h.mercadorias::numeric then problemas:=array_append(problemas,'Total de mercadorias divergente');end if;
 else problemas:=array_append(problemas,'Total de mercadorias ausente ou inválido');end if;
 select jsonb_agg(to_jsonb(t)) into campos from xmltable(xmlnamespaces('http://www.portalfiscal.inf.br/nfe' as n),
 '//n:infNFe/n:total//*[not(*)]' passing doc columns grupo text path 'local-name(..)',campo text path 'local-name(.)',valor text path 'text()') t;
 return to_jsonb(h)||jsonb_build_object('campos_totais',campos)||jsonb_build_object('layout',case when proc then 'nfeProc' else 'NFe' end,'chave',chave,'itens',itens,
 'estrutura',estrutura,'consistencia',case when cardinality(problemas)=0 then 'Sem divergência nos campos conferidos' else 'Revisão necessária' end,'problemas',problemas,'autenticidade','Não verificada','leitor','5.1.0','conciliacao','Não iniciada');
end $$;
create function public.importar_xml51(p_nome text,p_base64 text) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b bytea; j jsonb; k text; a uuid; dono uuid; digest text; evento text; detalhe text;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 if p_nome is null or length(p_nome) not between 5 and 180 or p_nome ~ '[[:cntrl:]/\\]' or p_nome !~* '[.]xml$'
 then raise exception 'Nome ou extensão inválida';end if;
 if p_base64 is null or octet_length(p_base64) not between 4 and 1398104 then raise exception 'Limite de 1 MiB por arquivo';end if;
 b:=decode(p_base64,'base64');
 if octet_length(b) not between 1 and 1048576 then raise exception 'Limite de 1 MiB por arquivo';end if;
 digest:=encode(sha256(b),'hex');
 perform pg_advisory_xact_lock(hashtextextended('xml51/hash/'||digest,0));
 select id,chave into a,k from private.xml_arquivos where hash=digest;
 if found then evento:='Duplicado';
 else
 begin
 j:=private.ler_xml51(b);
 exception when raise_exception then detalhe:=sqlerrm;
 when data_exception or syntax_error or cardinality_violation then detalhe:='XML malformado, ambíguo ou codificação inválida';
 end;
 if j is null then evento:='Rejeitado';
 else
 k:=j->>'chave';
 if k is not null then perform pg_advisory_xact_lock(hashtextextended('xml51/chave/'||k,0));end if;
 insert into private.xml_arquivos(nome,original,autor,chave,dados) values(p_nome,b,auth.uid(),k,j) returning id into a;
 if k is not null then
 insert into private.xml_chaves values(k,a) on conflict do nothing returning documento into dono;
 end if;
 evento:=case when k is not null and dono is null then 'Conflito' when jsonb_array_length(j->'problemas')>0 then 'Pendente' else 'Lido' end;
 if evento='Conflito' then detalhe:='Mesma chave com bytes diferentes. Todas as versões bloqueadas.';end if;
 end if;
 end if;
 insert into private.xml_eventos(arquivo,nome,hash,autor,evento,detalhe) values(a,p_nome,digest,auth.uid(),evento,detalhe);
 return jsonb_build_object('id',a,'evento',evento,'detalhe',detalhe,'hash',digest,'chave',k);
end $$;

create function public.central_xml51(p_busca text default '',p_estado text default '',p_pagina int default 0,p_id uuid default null,p_original boolean default false)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare r jsonb;
begin
 if auth.uid() is null or private.eh_administrador() is not true then raise exception 'Acesso restrito';end if;
 if p_id is not null then
 select jsonb_build_object('dados',a.dados,'nome',a.nome,'autor',a.autor,'instante',a.instante,'hash',a.hash,
 'conflito',exists(select from private.xml_arquivos b where b.chave=a.chave and b.id<>a.id),
 'integro',encode(sha256(a.original),'hex')=a.hash,'original',case when p_original then encode(a.original,'base64') end,
 'historico',(select jsonb_agg(to_jsonb(h) order by seq desc) from (select e.* from private.xml_eventos e
 join private.xml_arquivos x on x.id=e.arquivo where x.id=a.id or x.chave=a.chave order by e.seq desc limit 50) h))
 into strict r from private.xml_arquivos a where id=p_id;
 return r;
 end if;
 if p_pagina is null or p_pagina not between 0 and 1000000 or length(p_busca)>100 then raise exception 'Filtro inválido';end if;
 with docs as (
 select a.id,a.nome,a.instante,a.hash,a.chave,a.dados->>'numero' numero,a.dados->>'emitente' emitente,a.dados->>'total' total,
 case when exists(select from private.xml_arquivos x where x.chave=a.chave and x.id<>a.id) then 'Conflito'
 when jsonb_array_length(a.dados->'problemas')>0 then 'Pendente' else 'Lido' end estado
 from private.xml_arquivos a),
 filtrado as (select * from docs where (p_estado='' or estado=p_estado) and strpos(lower(concat_ws(' ',nome,hash,chave,numero,emitente)),lower(trim(p_busca)))>0)
 select jsonb_build_object('total',(select count(*) from filtrado),
 'arquivos',coalesce((select jsonb_agg(to_jsonb(x) order by instante desc,id) from
 (select * from filtrado order by instante desc,id limit 15 offset p_pagina*15)x),'[]'),
 'eventos',coalesce((select jsonb_agg(to_jsonb(x) order by seq desc) from (select * from private.xml_eventos order by seq desc limit 15)x),'[]')) into r;
 return r;
end $$;
revoke all on function private.ler_xml51(bytea),public.importar_xml51(text,text),public.central_xml51(text,text,int,uuid,boolean) from public,anon,authenticated,service_role;
grant execute on function public.importar_xml51(text,text),public.central_xml51(text,text,int,uuid,boolean) to authenticated;
notify pgrst,'reload schema';
commit;
