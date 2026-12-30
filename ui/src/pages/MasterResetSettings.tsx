import { useEffect, useId, useState } from "react";
import {
  AlertTriangle,
  Database,
  FileX2,
  History,
  Link2,
  Loader2,
  RotateCcw,
  ShieldAlert,
  Sparkles,
  Trash2,
} from "lucide-react";
import { useBreadcrumbs } from "@/context/BreadcrumbContext";
import { useSquadiaText } from "@/i18n/squadia-text";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

const RESET_CONFIRMATION = "RESETAR TUDO";

type TauriInvoke = (command: string, args?: Record<string, unknown>) => Promise<unknown>;

function resolveTauriInvoke(): TauriInvoke | null {
  const candidate = (
    window as unknown as {
      __TAURI__?: { core?: { invoke?: unknown } };
    }
  ).__TAURI__?.core?.invoke;
  return typeof candidate === "function" ? (candidate as TauriInvoke) : null;
}

export function MasterResetSettings() {
  const tr = useSquadiaText();
  const { setBreadcrumbs } = useBreadcrumbs();
  const inputId = useId();
  const hintId = useId();
  const [confirmation, setConfirmation] = useState("");
  const [removeComponents, setRemoveComponents] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tauriInvoke = resolveTauriInvoke();
  const canSubmit =
    confirmation.trim() === RESET_CONFIRMATION && !resetting && tauriInvoke !== null;

  useEffect(() => {
    setBreadcrumbs([
      { label: "Settings", href: "/company/settings" },
      { label: "Master Reset" },
    ]);
  }, [setBreadcrumbs]);

  async function handleReset() {
    if (!tauriInvoke) {
      setError(tr("Master Reset está disponível apenas no aplicativo desktop SquadIA."));
      return;
    }
    if (confirmation.trim() !== RESET_CONFIRMATION) return;

    setError(null);
    setResetting(true);
    try {
      const response = (await tauriInvoke("master_reset", {
        confirmation: confirmation.trim(),
        removeComponents,
      })) as { ok?: boolean; restarting?: boolean } | null;
      if (!response || response.ok !== true) {
        throw new Error(tr("O aplicativo não aceitou o pedido de reset."));
      }
      // The desktop shell closes this server and restarts the app; keep the
      // blocking overlay visible until the new process loads the fresh UI.
    } catch (err) {
      setResetting(false);
      const message = err instanceof Error ? err.message : String(err);
      setError(tr("Falha ao iniciar o Master Reset: {message}", { message }));
    }
  }

  return (
    <div className="max-w-3xl space-y-8">
      {resetting ? (
        <div
          role="alertdialog"
          aria-modal="true"
          aria-labelledby="master-reset-progress-title"
          className="fixed inset-0 z-50 flex items-center justify-center bg-background/95 backdrop-blur-sm"
        >
          <div className="mx-4 flex max-w-md flex-col items-center gap-4 text-center">
            <Loader2 className="h-10 w-10 animate-spin text-destructive" />
            <h2 id="master-reset-progress-title" className="text-lg font-semibold">
              {tr("Master Reset em andamento...")}
            </h2>
            <p className="text-sm text-muted-foreground">
              {tr("Fechando o servidor local, apagando os dados e reiniciando o SquadIA. Aguarde alguns instantes...")}
            </p>
          </div>
        </div>
      ) : null}

      <div className="space-y-2">
        <div className="flex items-center gap-2">
          <RotateCcw className="h-5 w-5 text-destructive" />
          <h1 className="text-lg font-semibold">{tr("Master Reset")}</h1>
        </div>
        <p className="text-sm text-muted-foreground">
          {tr("Restaurar o SquadIA ao estado de fábrica")}
        </p>
      </div>

      <div className="space-y-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4">
        <div className="flex items-start gap-3">
          <AlertTriangle className="mt-0.5 h-5 w-5 shrink-0 text-destructive" />
          <p className="text-sm text-muted-foreground">
            {tr("Esta ação é irreversível e não pode ser desfeita. O aplicativo será reiniciado automaticamente e abrirá como uma instalação nova, com a empresa SquadIA, os 6 agentes e as skills padrão recriados do zero.")}
          </p>
        </div>
      </div>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="flex items-center gap-2 text-sm font-medium">
            <Trash2 className="h-4 w-4 text-destructive" />
            {tr("O que será removido permanentemente")}
          </CardTitle>
        </CardHeader>
        <CardContent className="space-y-2.5 pt-0 text-sm text-muted-foreground">
          <p className="flex items-start gap-2">
            <Database className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {tr("Banco de dados local (empresas, agentes, tarefas, histórico, aprovações, rotinas e configurações)")}
            </span>
          </p>
          <p className="flex items-start gap-2">
            <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {tr("Artefatos e criações do Estúdio Criativo, HyperFrames e 3D (arquivos, uploads, jobs, previews, renders, modelos e assets)")}
            </span>
          </p>
          <p className="flex items-start gap-2">
            <History className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {tr("Conversas, atividades, auditoria, relatórios, leads e agendamentos do Instagram")}
            </span>
          </p>
          <p className="flex items-start gap-2">
            <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {tr("Integrações e conexões externas (tokens OAuth criptografados, campanhas, agendamentos e webhooks)")}
            </span>
          </p>
          <p className="flex items-start gap-2">
            <FileX2 className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {tr("Contexto personalizado do SquadIA e personalizações do bundle de agentes e skills")}
            </span>
          </p>
          <p className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-muted-foreground" />
            <span>
              {tr("Caches e armazenamento local do aplicativo (localStorage, cookies, sessões e service workers)")}
            </span>
          </p>
        </CardContent>
      </Card>

      <Card>
        <CardHeader className="pb-3">
          <CardTitle className="text-sm font-medium">{tr("O que será mantido")}</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3 pt-0 text-sm text-muted-foreground">
          <p>{tr("A porta local do servidor e a chave mestra de criptografia")}</p>
          <p>{tr("O runtime do runner do Paperclip")}</p>
          <p>{tr("Os componentes baixados (Blender, FFmpeg, HyperFrames, ReaVideo), a menos que você marque a opção abaixo")}</p>
          <div className="flex items-start gap-2.5 border-t border-border pt-3">
            <Checkbox
              id="master-reset-remove-components"
              checked={removeComponents}
              onCheckedChange={(checked) => setRemoveComponents(checked === true)}
              disabled={resetting}
            />
            <div className="space-y-1">
              <Label htmlFor="master-reset-remove-components" className="cursor-pointer font-normal">
                {tr("Remover também os componentes baixados (Blender, FFmpeg, HyperFrames, ReaVideo)")}
              </Label>
              <p className="text-xs text-muted-foreground">
                {tr("Libera mais espaço em disco. Eles serão baixados novamente quando forem usados.")}
              </p>
            </div>
          </div>
        </CardContent>
      </Card>

      <div className="max-w-xl space-y-3 rounded-lg border border-destructive/30 p-4">
        <div className="space-y-1.5">
          <Label htmlFor={inputId} className="text-sm">
            {tr("Para confirmar, digite RESETAR TUDO:")}
          </Label>
          <Input
            id={inputId}
            aria-describedby={hintId}
            value={confirmation}
            onChange={(event) => {
              setConfirmation(event.target.value);
              if (error) setError(null);
            }}
            placeholder={RESET_CONFIRMATION}
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="characters"
            spellCheck={false}
            disabled={resetting}
          />
          <p id={hintId} className="text-xs text-muted-foreground">
            {tr("Digite a frase exatamente em letras maiúsculas. O botão será liberado quando ela coincidir.")}
          </p>
        </div>

        {!tauriInvoke ? (
          <p className="text-xs text-amber-600 dark:text-amber-400">
            {tr("Master Reset está disponível apenas no aplicativo desktop SquadIA.")}
          </p>
        ) : null}

        {error ? (
          <p role="alert" className="text-xs text-destructive">
            {error}
          </p>
        ) : null}

        <Button
          variant="destructive"
          disabled={!canSubmit}
          onClick={() => void handleReset()}
        >
          {resetting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
          {resetting ? tr("Iniciando Master Reset...") : tr("Executar Master Reset")}
        </Button>
      </div>
    </div>
  );
}
