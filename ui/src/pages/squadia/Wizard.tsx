import {
  ArrowRight,
  CheckCircle2,
  Megaphone,
  MessageCircle,
  Plug,
  Rocket,
  Store,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { INPUT_CLS, LABEL_CLS } from "./constants";
import type { SquadiaController } from "./useSquadia";

export function Wizard({ squadia }: { squadia: SquadiaController }) {
  const {
    wizardStep,
    setWizardStep,
    setWizardOpen,
    setTab,
    navigate,
    bizForm,
    setBizForm,
    savingContext,
    handleSaveContext,
    metaFields,
    setMetaFields,
    waProvider,
    setWaProvider,
    waFields,
    setWaFields,
    savingProvider,
    testingProvider,
    handleSaveProvider,
    handleTestProvider,
    state,
  } = squadia;
  const st = state?.integrationsStatus;

  return (
    <section className="space-y-5 rounded-2xl border border-indigo-500/30 bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            Assistente Inicial da sua Agência (3 passos simples)
          </h2>
          <p className="text-xs text-muted-foreground">
            Sem jargão técnico. Você pode pular qualquer etapa opcional e voltar depois.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setWizardOpen(false)}>
          Fechar wizard
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          { step: 1 as const, label: "1. Conte sobre seu negócio", icon: Store },
          { step: 2 as const, label: "2. Conecte Meta & WhatsApp", icon: Plug },
          { step: 3 as const, label: "3. Ative sua agência", icon: Rocket },
        ].map((item) => {
          const Icon = item.icon;
          const active = wizardStep === item.step;
          return (
            <button
              key={item.step}
              type="button"
              onClick={() => setWizardStep(item.step)}
              className={`flex items-center gap-2 rounded-lg border px-3 py-2.5 text-left text-xs font-medium transition ${
                active
                  ? "border-indigo-500 bg-indigo-500/10 text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-4 shrink-0" />
              <span>{item.label}</span>
            </button>
          );
        })}
      </div>

      {wizardStep === 1 && (
        <form onSubmit={(e) => void handleSaveContext(e, true)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className={LABEL_CLS}>Nome do negócio *</label>
              <input
                className={INPUT_CLS}
                required
                value={bizForm.businessName}
                onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })}
                placeholder="Ex: Clínica Sorriso"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Segmento / o que vocês fazem</label>
              <input
                className={INPUT_CLS}
                value={bizForm.segment}
                onChange={(e) => setBizForm({ ...bizForm, segment: e.target.value })}
                placeholder="Ex: Odontologia estética em São Paulo"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Qual é o seu maior diferencial?</label>
              <input
                className={INPUT_CLS}
                value={bizForm.differential}
                onChange={(e) => setBizForm({ ...bizForm, differential: e.target.value })}
                placeholder="Ex: Avaliação 3D sem compromisso"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Tom de voz e meta de 90 dias</label>
              <input
                className={INPUT_CLS}
                value={bizForm.goal90Days}
                onChange={(e) => setBizForm({ ...bizForm, goal90Days: e.target.value })}
                placeholder="Ex: Dobrar agendamentos pelo WhatsApp"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Quem é o cliente ideal?</label>
              <input
                className={INPUT_CLS}
                value={bizForm.idealCustomer}
                onChange={(e) => setBizForm({ ...bizForm, idealCustomer: e.target.value })}
                placeholder="Ex: Adultos 28-55 anos que buscam implantes"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Principais dores (separe por ;)</label>
              <input
                className={INPUT_CLS}
                value={bizForm.painPoints}
                onChange={(e) => setBizForm({ ...bizForm, painPoints: e.target.value })}
                placeholder="Ex: Medo de dor; Pouco tempo; Preço confuso"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Nome da oferta principal</label>
              <input
                className={INPUT_CLS}
                value={bizForm.mainOfferName}
                onChange={(e) => setBizForm({ ...bizForm, mainOfferName: e.target.value })}
                placeholder="Ex: Avaliação Sorriso 3D"
              />
            </div>
            <div>
              <label className={LABEL_CLS}>Preço / faixa de investimento</label>
              <input
                className={INPUT_CLS}
                value={bizForm.mainOfferPrice}
                onChange={(e) => setBizForm({ ...bizForm, mainOfferPrice: e.target.value })}
                placeholder="Ex: R$ 190 abatível no tratamento"
              />
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setWizardStep(2)}>
              Pular por enquanto
            </Button>
            <Button type="submit" disabled={savingContext}>
              {savingContext ? "Salvando..." : "Salvar e continuar"}
              <ArrowRight className="ml-1.5 size-4" />
            </Button>
          </div>
        </form>
      )}

      {wizardStep === 2 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-border p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">Meta Ads &amp; Instagram</h3>
                <span className="text-xs text-muted-foreground">
                  {st?.metaConfigured ? "Conectado" : "Opcional"}
                </span>
              </div>
              <input
                className={INPUT_CLS}
                type="password"
                placeholder="Token de acesso Meta (EAA...)"
                value={metaFields.accessToken}
                onChange={(e) => setMetaFields({ ...metaFields, accessToken: e.target.value })}
              />
              <input
                className={INPUT_CLS}
                placeholder="ID da Conta de Anúncios (act_123...)"
                value={metaFields.adAccountId}
                onChange={(e) => setMetaFields({ ...metaFields, adAccountId: e.target.value })}
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingProvider === "meta"}
                  onClick={() => void handleSaveProvider("meta", metaFields)}
                >
                  {savingProvider === "meta" ? "Salvando..." : "Salvar"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingProvider === "meta"}
                  onClick={() => void handleTestProvider("meta")}
                >
                  {testingProvider === "meta" ? "Testando..." : "Testar"}
                </Button>
              </div>
            </div>

            <div className="space-y-3 rounded-xl border border-border p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">WhatsApp Business</h3>
                <span className="text-xs text-muted-foreground">
                  {st?.whatsappConfigured ? "Conectado" : "Opcional"}
                </span>
              </div>
              <select
                className={INPUT_CLS}
                value={waProvider}
                onChange={(e) => setWaProvider(e.target.value as "cloud_api" | "evolution")}
              >
                <option value="cloud_api">Meta WhatsApp Cloud API</option>
                <option value="evolution">Evolution API (QR Code)</option>
              </select>
              {waProvider === "cloud_api" ? (
                <>
                  <input
                    className={INPUT_CLS}
                    type="password"
                    placeholder="Token WhatsApp Cloud API"
                    value={waFields.accessToken}
                    onChange={(e) => setWaFields({ ...waFields, accessToken: e.target.value })}
                  />
                  <input
                    className={INPUT_CLS}
                    placeholder="Phone Number ID"
                    value={waFields.phoneNumberId}
                    onChange={(e) => setWaFields({ ...waFields, phoneNumberId: e.target.value })}
                  />
                </>
              ) : (
                <>
                  <input
                    className={INPUT_CLS}
                    placeholder="URL Evolution API"
                    value={waFields.evolutionUrl}
                    onChange={(e) => setWaFields({ ...waFields, evolutionUrl: e.target.value })}
                  />
                  <input
                    className={INPUT_CLS}
                    placeholder="Instância"
                    value={waFields.evolutionInstance}
                    onChange={(e) =>
                      setWaFields({ ...waFields, evolutionInstance: e.target.value })
                    }
                  />
                  <input
                    className={INPUT_CLS}
                    type="password"
                    placeholder="API Key Evolution"
                    value={waFields.evolutionApiKey}
                    onChange={(e) =>
                      setWaFields({ ...waFields, evolutionApiKey: e.target.value })
                    }
                  />
                </>
              )}
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={savingProvider === "whatsapp"}
                  onClick={() =>
                    void handleSaveProvider("whatsapp", { provider: waProvider, ...waFields })
                  }
                >
                  {savingProvider === "whatsapp" ? "Salvando..." : "Salvar"}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={testingProvider === "whatsapp"}
                  onClick={() => void handleTestProvider("whatsapp")}
                >
                  {testingProvider === "whatsapp" ? "Testando..." : "Testar"}
                </Button>
              </div>
            </div>
          </div>
          <div className="flex justify-between">
            <Button type="button" variant="outline" onClick={() => setWizardStep(1)}>
              Voltar
            </Button>
            <Button type="button" onClick={() => setWizardStep(3)}>
              Continuar
              <ArrowRight className="ml-1.5 size-4" />
            </Button>
          </div>
        </div>
      )}

      {wizardStep === 3 && (
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
            <button
              type="button"
              onClick={() => {
                setWizardOpen(false);
                setTab("campanhas");
              }}
              className="rounded-xl border border-border bg-background p-4 text-left transition hover:border-indigo-500"
            >
              <Megaphone className="mb-2 size-5 text-indigo-500" />
              <div className="text-sm font-semibold">Criar primeira campanha</div>
              <p className="mt-1 text-xs text-muted-foreground">
                Sempre criada em PAUSADO na Meta Ads para sua aprovação.
              </p>
            </button>
            <button
              type="button"
              onClick={() => navigate("/chats")}
              className="rounded-xl border border-border bg-background p-4 text-left transition hover:border-indigo-500"
            >
              <MessageCircle className="mb-2 size-5 text-emerald-500" />
              <div className="text-sm font-semibold">Conversar com o CEO</div>
              <p className="mt-1 text-xs text-muted-foreground">
                Use o chat nativo do Paperclip com todos os 4 especialistas.
              </p>
            </button>
            <button
              type="button"
              onClick={() => navigate("/apps")}
              className="rounded-xl border border-border bg-background p-4 text-left transition hover:border-indigo-500"
            >
              <Plug className="mb-2 size-5 text-amber-500" />
              <div className="text-sm font-semibold">Explorar plugins do Paperclip</div>
              <p className="mt-1 text-xs text-muted-foreground">
                Adicione Slack, HubSpot, Notion, Google Sheets e +100 integrações.
              </p>
            </button>
          </div>
          <div className="flex justify-between">
            <Button type="button" variant="outline" onClick={() => setWizardStep(2)}>
              Voltar
            </Button>
            <Button type="button" onClick={() => setWizardOpen(false)}>
              <CheckCircle2 className="mr-1.5 size-4" />
              Abrir minha Agência
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
