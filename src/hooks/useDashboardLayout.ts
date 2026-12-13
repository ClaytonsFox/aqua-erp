"use client";

import { useEffect, useState } from "react";
import { arrayMove } from "@dnd-kit/sortable";
import { createClient } from "@/lib/supabase/client";
import { defaultLayouts } from "@/config/defaultLayouts";
import type { DashboardLayout, DashboardRole, WidgetLayout } from "@/types/dashboard";

function normalize(value: unknown, role: DashboardRole): WidgetLayout[] {
  const preset = defaultLayouts[role];
  if (!Array.isArray(value)) return preset;
  const items = preset.map(item => {
    const saved = value.find(entry => entry?.widget_id === item.widget_id);
    return {
      ...item,
      position: Number.isSafeInteger(saved?.position) ? saved.position : preset.length + item.position,
      visible: typeof saved?.visible === "boolean" ? saved.visible : item.visible,
      col_span: saved?.col_span === 1 || saved?.col_span === 2 || saved?.col_span === 3 ? saved.col_span : item.col_span,
    };
  });
  return items.sort((a, b) => a.position - b.position).map((item, position) => ({ ...item, position }));
}

export function useDashboardLayout(userId: string, userRole: DashboardRole) {
  const [saved, setSaved] = useState<DashboardLayout>(defaultLayouts);
  const [draft, setDraft] = useState<DashboardLayout>(defaultLayouts);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [canSave, setCanSave] = useState(false);

  useEffect(() => {
    let active = true;
    async function load() {
      setLoading(true);
      setError("");
      setCanSave(false);
      try {
        const { data, error } = await createClient().from("user_dashboard_preferences")
          .select("layout_config").eq("user_id", userId).maybeSingle();
        if (!active) return;
        if (error) throw error;
        const config: DashboardLayout = {};
        for (const role of Object.keys(defaultLayouts) as DashboardRole[]) {
          config[role] = normalize(data?.layout_config?.[role], role);
        }
        setSaved(config);
        setDraft(config);
        setCanSave(true);
      } catch {
        if (active) setError("As preferências estão indisponíveis. Exibindo o layout padrão.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, [userId]);

  function reorder(role: DashboardRole, from: string, to: string) {
    setDraft(current => {
      const items = current[role] ?? defaultLayouts[role];
      const start = items.findIndex(item => item.widget_id === from);
      const end = items.findIndex(item => item.widget_id === to);
      if (start < 0 || end < 0 || start === end) return current;
      return { ...current, [role]: arrayMove(items, start, end).map((item, position) => ({ ...item, position })) };
    });
  }

  function toggle(role: DashboardRole, id: string) {
    setDraft(current => ({
      ...current,
      [role]: (current[role] ?? defaultLayouts[role]).map(item =>
        item.widget_id === id ? { ...item, visible: !item.visible } : item),
    }));
  }

  async function save() {
    if (!canSave || saving) return false;
    setSaving(true);
    setError("");
    try {
      const { error } = await createClient().from("user_dashboard_preferences").upsert({
        user_id: userId, role: userRole, layout_config: draft, updated_at: new Date().toISOString(),
      }, { onConflict: process.env.NEXT_PUBLIC_AQUA_AMBIENTE === "homologacao" ? "empresa_id,user_id" : "user_id" });
      if (error) throw error;
      setSaved(draft);
      return true;
    } catch {
      setError("Não foi possível salvar o layout. Tente novamente.");
      return false;
    } finally {
      setSaving(false);
    }
  }

  return { draft, saved, loading, saving, error, canSave, reorder, toggle, save, reset: () => setDraft(saved) };
}
