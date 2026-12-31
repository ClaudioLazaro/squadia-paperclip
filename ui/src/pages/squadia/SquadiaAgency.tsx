import { useEffect, useRef } from "react";
import { Journey, Results } from "./Growth";
import { MessageCircle, Settings2, Images } from "lucide-react";
import { Button } from "@/components/ui/button";
import { ApprovalsTab } from "./ApprovalsTab";
import { CampaignsTab } from "./CampaignsTab";
import { ProjectsTab } from "./ProjectsTab";
import { ConnectionsTab } from "./ConnectionsTab";
import { TodayTab } from "./TodayTab";
import { WhatsAppTab } from "./WhatsAppTab";
import { Wizard } from "./Wizard";
import { useSquadia } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";
import type { AgencyTab } from "./constants";
import "./agency.css";

const tabs = [
  ["hoje", "Início"],
  ["agencia", "Minha agência"],
  ["projetos", "Projetos"],
  ["campanhas", "Campanhas"],
  ["whatsapp", "Clientes"],
  ["aprovacoes", "Aprovações"],
  ["resultados", "Resultados"],
  ["conexoes", "Configurações"],
] as const;

export function SquadiaAgency() {
  const tr = useSquadiaText();
  const s = useSquadia();
  const { tab, notice, setTab, wizardOpen, navigate } = s;
  const region = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!s.loading) {
      region.current?.focus({ preventScroll: true });
      const shell = region.current?.closest(".agency-view");
      if (shell && shell.getBoundingClientRect().top < 0) shell.scrollIntoView({ block: "start" });
    }
  }, [tab, wizardOpen, s.wizardStep, s.loading]);
  if (s.loading)
    return (
      <p role="status" className="p-6">
        {tr("Carregando sua Agência SquadIA...")}
      </p>
    );
  if (!s.state)
    return (
      <div role="alert" className="p-6 space-y-4">
        <p>{tr("Não foi possível abrir sua agência. Verifique se o serviço local está ativo.")}</p>
        <Button onClick={() => void s.retryState()}>{tr("Tentar novamente")}</Button>
      </div>
    );
  function configure() {
    s.setWizardStep(1);
    s.setWizardOpen(true);
  }
  return (
    <div className="agency-view mx-auto max-w-6xl space-y-5">
      <header className="flex items-center justify-between gap-2">
        <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight">
          {wizardOpen ? "SquadIA" : s.bizForm.businessName || tr("Minha agência")}
        </h1>
        {!wizardOpen && (
          <div className="flex items-center gap-2">
            <Button variant="outline" onClick={() => navigate("/chats")}>
              <MessageCircle />
              {tr("Falar com a agência")}
            </Button>
            <Button
              aria-label={tr("Configurações")}
              variant="ghost"
              size="icon"
              onClick={() => setTab("conexoes")}
            >
              <Settings2 />
            </Button>
          </div>
        )}
      </header>
      {!wizardOpen && (
        <nav aria-label={tr("Minha agência")} className="agency-nav">
          <select
            aria-label={tr("Seção")}
            value={tab}
            onChange={(e) => setTab(e.target.value as AgencyTab)}
            className="rounded-lg border bg-background p-2 text-sm"
          >
            {tabs.map(([id, label]) => (
              <option key={id} value={id}>
                {tr(label)}
              </option>
            ))}
          </select>
          {tabs.slice(0, -1).map(([id, label]) => (
            <button key={id} aria-current={tab === id ? "page" : undefined} onClick={() => setTab(id)}>
              {tr(label)}
            </button>
          ))}
          <Button variant="ghost" onClick={() => navigate("/studio")}>
            <Images />
            {tr("Materiais")}
          </Button>
        </nav>
      )}
      {notice && (
        <div
          role={notice.kind === "ok" ? "status" : "alert"}
          className={
            "agency-feedback rounded-lg border p-3 text-sm " +
            (notice.kind === "ok" ? "squadia-notice-ok" : "squadia-notice-err")
          }
        >
          {notice.text}
          <button aria-label={tr("Fechar")} onClick={s.dismiss}>
            ×
          </button>
        </div>
      )}
      <div
        tabIndex={-1}
        ref={region}
        className="space-y-5 outline-none"
        aria-label={tr(wizardOpen ? "Seu negócio" : tabs.find(([id]) => id === tab)?.[1] || "Início")}
        role="region"
      >
        {wizardOpen ? (
          <Wizard squadia={s} />
        ) : (
          <>
            {tab === "hoje" && <Results squadia={s} compact />}
            {tab === "resultados" && (
              <>
                <Results squadia={s} />
                <TodayTab squadia={s} reportsOnly />
              </>
            )}
            {tab === "agencia" && <TodayTab squadia={s} />}
            {tab === "projetos" && <ProjectsTab metaConnected={Boolean(s.state?.integrationsStatus.metaConfigured)} />}
            {tab === "aprovacoes" && <ApprovalsTab />}
            {tab === "campanhas" && (
              <>
                <Journey key={s.selectedCompanyId} squadia={s} />
                <CampaignsTab squadia={s} />
              </>
            )}
            {tab === "whatsapp" && <WhatsAppTab squadia={s} />}
            {tab === "conexoes" && (
              <>
                <h2 className="text-lg font-semibold">{tr("Configurações")}</h2>
                <Button variant="outline" onClick={configure}>
                  {tr("Configurar meu negócio")}
                </Button>
                <ConnectionsTab squadia={s} />
              </>
            )}
          </>
        )}
      </div>
    </div>
  );
}
