import { useCallback, useEffect, useState, type FormEvent } from "react";
import { Button } from "@/components/ui/button";
import { useSquadiaText } from "@/i18n/squadia-text";
import { squadiaApi, type AgencyMemoryEntry } from "@/api/squadia";
import { CARD_CLS, INPUT_CLS } from "./constants";

const KIND_LABELS: Record<string, string> = {
  identity: "Identidade",
  positioning: "Posicionamento",
  audience: "Público",
  product: "Produto",
  offer: "Oferta",
  tone: "Tom de voz",
  approved_material: "Material aprovado",
  rejected_material: "Material rejeitado",
  fix_request: "Correção solicitada",
  campaign: "Campanha",
  creative: "Criativo",
  strategy: "Estratégia",
  result: "Resultado",
  experiment: "Experimento",
  note: "Nota",
};

export function MemoryPanel() {
  const tr = useSquadiaText();
  const [entries, setEntries] = useState<AgencyMemoryEntry[]>([]);
  const [kinds, setKinds] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [open, setOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState({ kind: "identity", title: "", content: "", source: "agência", tags: "" });
  const [query, setQuery] = useState("");

  const load = useCallback(async () => {
    try {
      const response = await squadiaApi.listMemory({ q: query || undefined });
      setEntries(response.entries);
      setKinds(response.kinds);
      setError("");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setLoading(false);
    }
  }, [query]);

  useEffect(() => {
    void load();
  }, [load]);

  function resetForm() {
    setEditingId(null);
    setForm({ kind: "identity", title: "", content: "", source: "agência", tags: "" });
  }

  async function save(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    try {
      const payload = {
        kind: form.kind,
        title: form.title.trim(),
        content: form.content.trim(),
        source: form.source.trim(),
        tags: form.tags.split(",").map((tag) => tag.trim()).filter(Boolean),
      };
      if (editingId) await squadiaApi.updateMemory(editingId, payload);
      else await squadiaApi.createMemory(payload);
      resetForm();
      setOpen(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!window.confirm(tr("Excluir esta memória permanentemente? O histórico de versões será removido."))) return;
    setBusy(true);
    try {
      await squadiaApi.deleteMemory(id);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  async function restore(entry: AgencyMemoryEntry, version: number) {
    setBusy(true);
    try {
      await squadiaApi.restoreMemory(entry.id, version);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className={CARD_CLS}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-base font-semibold">{tr("Memória da agência")}</h2>
          <p className="text-xs text-muted-foreground">
            {tr("Identidade, ofertas, materiais aprovados/rejeitados, correções, campanhas e resultados versionados só desta empresa. A equipe consulta antes de produzir.")}
          </p>
        </div>
        <Button size="sm" variant="outline" onClick={() => { setOpen((value) => !value); if (open) resetForm(); }}>
          {open ? tr("Fechar") : tr("Adicionar memória")}
        </Button>
      </div>

      {open && (
        <form className="mt-3 space-y-3 rounded-lg border p-3" onSubmit={(event) => void save(event)}>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              {tr("Tipo")}
              <select className={INPUT_CLS} value={form.kind} onChange={(event) => setForm({ ...form, kind: event.target.value })}>
                {(kinds.length > 0 ? kinds : Object.keys(KIND_LABELS)).map((kind) => (
                  <option key={kind} value={kind}>{tr(KIND_LABELS[kind] ?? kind)}</option>
                ))}
              </select>
            </label>
            <label className="text-sm">
              {tr("Título")}
              <input className={INPUT_CLS} required minLength={2} maxLength={200} value={form.title} onChange={(event) => setForm({ ...form, title: event.target.value })} />
            </label>
          </div>
          <label className="block text-sm">
            {tr("Conteúdo")}
            <textarea className={INPUT_CLS} rows={4} required minLength={2} maxLength={20000} value={form.content} onChange={(event) => setForm({ ...form, content: event.target.value })} />
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="text-sm">
              {tr("Fonte / material")}
              <input className={INPUT_CLS} maxLength={500} value={form.source} onChange={(event) => setForm({ ...form, source: event.target.value })} />
            </label>
            <label className="text-sm">
              {tr("Tags (vírgula)")}
              <input className={INPUT_CLS} value={form.tags} onChange={(event) => setForm({ ...form, tags: event.target.value })} />
            </label>
          </div>
          <div className="flex gap-2">
            <Button type="submit" size="sm" disabled={busy}>{busy ? tr("Salvando…") : editingId ? tr("Salvar correção") : tr("Salvar memória")}</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => { setOpen(false); resetForm(); }}>{tr("Cancelar")}</Button>
          </div>
        </form>
      )}

      <div className="mt-3 flex flex-wrap items-end gap-2">
        <label className="flex-1 text-xs">
          {tr("Buscar na memória")}
          <input className={INPUT_CLS} type="search" value={query} onChange={(event) => setQuery(event.target.value)} />
        </label>
        <Button variant="outline" size="sm" disabled={loading} onClick={() => void load()}>{tr("Atualizar")}</Button>
      </div>
      {error && <p role="alert" className="mt-2 text-sm text-destructive">{error}</p>}

      {loading ? (
        <p role="status" className="mt-3 text-xs text-muted-foreground">{tr("Carregando memória…")}</p>
      ) : entries.length === 0 ? (
        <p className="mt-3 text-xs text-muted-foreground">
          {tr("Nenhuma memória registrada ainda. Salve identidade, oferta, materiais aprovados e correções para a equipe reaproveitar com consistência.")}
        </p>
      ) : (
        <ul className="mt-3 space-y-2">
          {entries.map((entry) => (
            <li key={entry.id} className="rounded-lg border p-3">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <strong className="text-sm break-words">{entry.title}</strong>
                    <span className="rounded-full bg-muted px-2 py-0.5 text-xs">{tr(KIND_LABELS[entry.kind] ?? entry.kind)}</span>
                    <span className="text-xs text-muted-foreground">v{entry.version}</span>
                  </div>
                  <div className="text-xs text-muted-foreground">
                    {entry.source || tr("sem fonte")} · {new Date(entry.updatedAt).toLocaleString("pt-BR")}
                    {entry.tags.length > 0 ? ` · ${entry.tags.join(", ")}` : ""}
                  </div>
                </div>
                <div className="flex flex-wrap gap-1">
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => {
                    setEditingId(entry.id);
                    setForm({ kind: entry.kind, title: entry.title, content: entry.content, source: entry.source, tags: entry.tags.join(", ") });
                    setOpen(true);
                  }}>{tr("Corrigir")}</Button>
                  <Button variant="ghost" size="sm" disabled={busy} onClick={() => void remove(entry.id)}>{tr("Excluir")}</Button>
                </div>
              </div>
              <p className="mt-2 whitespace-pre-wrap break-words text-sm">{entry.content}</p>
              {entry.history.length > 1 && (
                <details className="mt-2">
                  <summary className="cursor-pointer text-xs font-medium">{tr("Histórico de versões")} ({entry.history.length})</summary>
                  <ul className="mt-1 space-y-1 text-xs">
                    {[...entry.history].reverse().map((version) => (
                      <li key={`${version.version}-${version.at}`} className="flex flex-wrap items-center justify-between gap-2 border-b py-1">
                        <span>v{version.version} · {version.action} · {version.actor} · {new Date(version.at).toLocaleString("pt-BR")} · {version.title}</span>
                        {version.version !== entry.version && (
                          <Button variant="ghost" size="sm" disabled={busy} onClick={() => void restore(entry, version.version)}>{tr("Restaurar")}</Button>
                        )}
                      </li>
                    ))}
                  </ul>
                </details>
              )}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
