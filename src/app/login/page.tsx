"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { Fish, LockKeyhole, Mail, LoaderCircle } from "lucide-react";
import { createClient } from "@/lib/supabase/client";

export default function LoginPage() {
  const router = useRouter(); const [email, setEmail] = useState(""); const [password, setPassword] = useState(""); const [error, setError] = useState(""); const [loading, setLoading] = useState(false);
  const [cadastro, criar] = useState(false);
  const [nome, informar] = useState("");
  const [aviso, avisar] = useState("");
  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setLoading(true);
    setError("");
    const supabase = createClient();
    try {
      if (cadastro && process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao") {
        const resposta = await supabase.auth.signUp({ email: email.trim(), password, options: { data: { nome: nome.trim() } } });
        if (resposta.error) {
          setError("Não foi possível solicitar acesso. Verifique os dados e a disponibilidade de cadastro.");
          return;
        }
        if (resposta.data.session) await supabase.auth.signOut({ scope: "local" });
        setPassword("");
        criar(false);
        avisar("Confira seu e-mail e aguarde a ativação e o vínculo pelo gestor. Se já possui conta, entre normalmente.");
        return;
      }
      const { data, error } = await supabase.auth.signInWithPassword({ email, password });
      if (error || !data.user) {
        setError(error?.message === "Invalid login credentials" ? "E-mail ou senha inválidos." : error?.message ?? "Não foi possível entrar.");
        return;
      }
      if (process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao") {
        const mobile = new URLSearchParams(window.location.search).get("destino") === "venda-mobile";
        window.location.replace(mobile ? "/selecionar-empresa?destino=venda-mobile" : "/selecionar-empresa");
        return;
      }
      const { data: profile } = await supabase.from("usuarios").select("status").eq("id", data.user.id).single();
      if (profile?.status !== "ativo") {
        await supabase.auth.signOut();
        setError("Seu acesso está pendente de ativação ou inativo. Procure o administrador.");
        return;
      }
      const destino = new URLSearchParams(window.location.search).get("destino");
      router.replace(destino === "venda-mobile" ? "/venda-mobile" : "/");
      router.refresh();
    } catch {
      setError("Não foi possível entrar. Tente novamente.");
    } finally {
      setLoading(false);
    }
  }
  return <main className="grid min-h-screen lg:grid-cols-[1.1fr_.9fr]"><section className="hidden flex-col justify-between bg-[#073b34] p-12 text-white lg:flex"><div className="flex items-center gap-3"><span className="grid h-12 w-12 place-items-center rounded-xl bg-[#27b899]"><Fish size={27}/></span><b className="text-2xl">AquaERP</b></div><div className="max-w-xl"><p className="mb-5 text-sm font-semibold uppercase tracking-[.2em] text-teal-200">Gestão que acompanha seu cultivo</p><h1 className="text-5xl font-bold leading-tight">Mais controle, melhores resultados.</h1><p className="mt-6 text-lg leading-8 text-teal-100">Produção de alevinos e engorda de tilápias em uma única plataforma.</p></div><p className="text-sm text-teal-200">Dados organizados hoje. Decisões melhores amanhã.</p></section><section className="flex items-center justify-center p-6"><form onSubmit={submit} className="w-full max-w-md rounded-3xl bg-white p-8 shadow-xl shadow-emerald-950/5 sm:p-10"><div className="mb-8 lg:hidden"><span className="grid h-12 w-12 place-items-center rounded-xl bg-[#087f6a] text-white"><Fish/></span></div><h2 className="text-3xl font-bold">{cadastro ? "Solicitar acesso" : "Bem-vindo"}</h2><p className="mt-2 text-sm text-slate-500">{cadastro ? "Use uma conta exclusiva de teste. O cadastro depende de aprovação." : "Entre para acessar a gestão da sua operação."}</p>
      {aviso && <p className="mt-3 text-teal-800" role="status">{aviso}</p>}
      {cadastro && <label className="mt-5 block text-sm font-semibold">Nome<input required maxLength={120} pattern=".*\S.*" value={nome} onChange={e => informar(e.target.value)} className="mt-2 w-full rounded-xl border border-slate-200 p-3" /></label>}<label className="mt-8 block text-sm font-semibold">E-mail<div className="relative mt-2"><Mail className="absolute left-4 top-3.5 text-slate-400" size={18}/><input required type="email" value={email} onChange={e => setEmail(e.target.value)} placeholder="voce@empresa.com" className="w-full rounded-xl border border-slate-200 py-3 pl-11 pr-4 outline-none focus:border-[#087f6a]"/></div></label><label className="mt-5 block text-sm font-semibold">Senha<div className="relative mt-2"><LockKeyhole className="absolute left-4 top-3.5 text-slate-400" size={18}/><input required minLength={cadastro ? 8 : undefined} type="password" value={password} onChange={e => setPassword(e.target.value)} placeholder="Sua senha" className="w-full rounded-xl border border-slate-200 py-3 pl-11 pr-4 outline-none focus:border-[#087f6a]"/></div></label>{error && <p className="mt-4 rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}<button disabled={loading} className="btn btn-primary mt-7 w-full">{loading && <LoaderCircle className="animate-spin" size={18}/>}{cadastro ? "Solicitar acesso" : "Entrar no sistema"}</button>
      {process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" && <button type="button" disabled={loading} onClick={() => { criar(!cadastro); setError(""); avisar(""); setPassword(""); }} className="mt-5 w-full text-sm font-semibold text-teal-800 underline">{cadastro ? "Voltar ao login" : "Solicitar uma conta de teste"}</button>}</form></section></main>;
}
