import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { Sidebar } from "@/components/sidebar";
import { UsuariosForm } from "./usuarios-form";
export const instant = false;

export default async function UsuariosPage() { const supabase=await createClient(); const {data:{user}}=await supabase.auth.getUser(); if(!user) redirect("/login"); const {data:me}=await supabase.from("usuarios").select("nivel_acesso,status").eq("id",user.id).single(); if(me?.nivel_acesso!=="administrador" || me.status!=="ativo") redirect("/dashboard"); const {data:users}=await supabase.from("usuarios").select("id,nome,email,cargo,status,nivel_acesso").order("nome"); return <div className="flex min-h-screen"><Sidebar admin/><main className="min-w-0 flex-1 p-6 lg:p-10"><div className="mb-8"><h1 className="text-3xl font-bold">Usuários</h1><p className="mt-2 text-slate-500">Cadastre e gerencie os acessos da equipe.</p></div><UsuariosForm users={users ?? []}/></main></div>; }
