begin;

create function public.comprovante_para_impressao(p_id bigint,p_tentativa uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare comprovante jsonb;
begin
  if not private.acesso_servico_expedicao() then raise exception 'Acesso ao serviço de impressão necessário.'; end if;
  select jsonb_build_object(
    'numero',v.numero,'data',v.data_venda,'criado_em',v.criado_em,'subtotal',v.subtotal,'frete',v.frete_valor,
    'total',v.total,'condicao',v.condicao_pagamento,'parcelas',v.parcelas,'observacoes',v.observacoes,
    'vendedor',split_part(btrim(u.nome),' ',1),
    'cliente',c.nome_razao_social,'documento_cliente',c.cpf_cnpj,
    'empresa', (select jsonb_build_object('nome',coalesce(nullif(btrim(e.nome_fantasia),''),e.razao_social),
      'documento',e.cpf_cnpj,'endereco',concat_ws(' - ',nullif(concat_ws(', ',e.endereco,e.numero),''),e.complemento,e.bairro),
      'cidade',concat_ws(', ',nullif(concat_ws(' - ',e.cidade,e.uf),''),e.cep),'fone',e.telefone,'email',e.email)
      from public.empresa e where e.id=1),
    'itens',(select coalesce(jsonb_agg(jsonb_build_object('codigo',p.codigo,'produto',p.nome,'unidade',p.unidade_medida,
      'quantidade',i.quantidade,'preco',i.preco_unitario,'total',i.total_item) order by i.id),'[]'::jsonb)
      from public.itens_venda i join public.produtos p on p.id=i.produto_id where i.venda_id=v.id))
  into comprovante
  from public.expedicao_fila f join public.pre_vendas pv on pv.id=f.pre_venda_id
  join public.vendas v on v.id=pv.venda_id
  left join public.usuarios u on u.id=v.criado_por
  left join public.clientes_fornecedores c on c.id=v.cliente_id
  where f.id=p_id and f.tentativa_id=p_tentativa and f.tomada_por=auth.uid()
    and f.enviada_em is null and f.tipo='liberar' and pv.status='convertida' and v.status='pedido_confirmado';
  if comprovante is null then raise exception 'Comprovante indisponível para esta solicitação de impressão.'; end if;
  return comprovante;
end;
$$;
revoke all on function public.comprovante_para_impressao(bigint,uuid) from public,anon,authenticated;
grant execute on function public.comprovante_para_impressao(bigint,uuid) to authenticated;
notify pgrst, 'reload schema';
commit;
