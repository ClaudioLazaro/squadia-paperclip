import { MessageCircle, Plug, Sparkles, Wand2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CampaignsTab } from "./CampaignsTab";
import { ConnectionsTab } from "./ConnectionsTab";
import { TodayTab } from "./TodayTab";
import { WhatsAppTab } from "./WhatsAppTab";
import { Wizard } from "./Wizard";
import { useSquadia } from "./useSquadia";

const TABS = [
  { id: "hoje" as const, label: "Hoje na Agência" },
  { id: "campanhas" as const, label: "Campanhas & Instagram" },
  { id: "whatsapp" as const, label: "WhatsApp & Vendas" },
  { id: "conexoes" as const, label: "Conexões & Negócio" },
];

export function SquadiaAgency() {
  const squadia = useSquadia();
  const { loading, navigate, bizForm, wizardOpen, setWizardOpen, setWizardStep, tab, setTab, notice } =
    squadia;

  if (loading) {
    return (
      <div className="mx-auto max-w-5xl p-8 text-sm text-muted-foreground">
        Carregando sua Agência SquadIA...
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6 md:p-8">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <div className="inline-flex items-center gap-1.5 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 text-xs font-medium text-indigo-600 dark:text-indigo-300">
            <Sparkles className="size-3.5" />
            Jornada Guiada dentro do Paperclip
          </div>
          <h1 className="mt-2 text-2xl font-bold tracking-tight text-foreground">
            {bizForm.businessName ? `Agência SquadIA — ${bizForm.businessName}` : "Agência SquadIA"}
          </h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Configure seu negócio, conecte Meta Ads / WhatsApp / Stack e use todo o poder e plugins do Paperclip sem complicação.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setWizardOpen(true);
              setWizardStep(1);
            }}
          >
            <Wand2 className="mr-1.5 size-4" />
            Wizard Guiado
          </Button>
          <Button variant="outline" size="sm" onClick={() => navigate("/apps")}>
            <Plug className="mr-1.5 size-4" />
            Plugins Paperclip
          </Button>
          <Button size="sm" onClick={() => navigate("/chats")}>
            <MessageCircle className="mr-1.5 size-4" />
            Falar com o Time
          </Button>
        </div>
      </header>

      {notice && (
        <div
          role="status"
          className={`rounded-lg border px-4 py-3 text-sm ${
            notice.kind === "ok"
              ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
              : "border-destructive/30 bg-destructive/10 text-destructive"
          }`}
        >
          {notice.text}
        </div>
      )}

      {wizardOpen && <Wizard squadia={squadia} />}

      {/* SUB-ABAS DA CENTRAL DA AGÊNCIA */}
      <nav className="flex flex-wrap gap-2 border-b border-border pb-3">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? "page" : undefined}
            className={`rounded-lg px-3.5 py-2 text-sm font-medium transition ${
              tab === item.id
                ? "bg-primary text-primary-foreground"
                : "border border-border bg-card text-muted-foreground hover:text-foreground"
            }`}
          >
            {item.label}
          </button>
        ))}
      </nav>

      {tab === "hoje" && <TodayTab squadia={squadia} />}
      {tab === "campanhas" && <CampaignsTab squadia={squadia} />}
      {tab === "whatsapp" && <WhatsAppTab squadia={squadia} />}
      {tab === "conexoes" && <ConnectionsTab squadia={squadia} />}
    </div>
  );
}
