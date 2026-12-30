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
import { useSquadiaText } from "@/i18n/squadia-text";

export function Wizard({ squadia }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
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
    <section className="squadia-wizard squadia-brand-card space-y-5 rounded-2xl border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <h2 className="text-lg font-semibold text-foreground">
            {tr("Assistente Inicial da sua Agência (3 passos simples)")}
          </h2>
          <p className="text-xs text-muted-foreground">
            {tr("Sem jargão técnico. Você pode pular qualquer etapa opcional e voltar depois.")}
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => setWizardOpen(false)}>
          {tr("Fechar wizard")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        {[
          { step: 1 as const, label: "1. Conte sobre seu negócio", icon: Store },
          { step: 2 as const, label: "2. Escolha seus canais", icon: Plug },
          { step: 3 as const, label: "3. Escolha o próximo passo", icon: Rocket },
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
                  ? "squadia-step-active text-foreground"
                  : "border-border bg-background text-muted-foreground hover:text-foreground"
              }`}
            >
              <Icon className="size-4 shrink-0" />
              <span>{tr(item.label)}</span>
            </button>
          );
        })}
      </div>

      {wizardStep === 1 && (
        <form onSubmit={(e) => void handleSaveContext(e, true)} className="space-y-4">
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div>
              <label className={LABEL_CLS}>{tr("Nome do negócio *")}</label>
              <input
                className={INPUT_CLS}
                required
                value={bizForm.businessName}
                onChange={(e) => setBizForm({ ...bizForm, businessName: e.target.value })}
                placeholder={tr("Ex: Clínica Sorriso")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Segmento / o que vocês fazem")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.segment}
                onChange={(e) => setBizForm({ ...bizForm, segment: e.target.value })}
                placeholder={tr("Ex: Odontologia estética em São Paulo")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Qual é o seu maior diferencial?")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.differential}
                onChange={(e) => setBizForm({ ...bizForm, differential: e.target.value })}
                placeholder={tr("Ex: Avaliação 3D sem compromisso")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Tom de voz e meta de 90 dias")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.goal90Days}
                onChange={(e) => setBizForm({ ...bizForm, goal90Days: e.target.value })}
                placeholder={tr("Ex: Dobrar agendamentos pelo WhatsApp")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Quem é o cliente ideal?")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.idealCustomer}
                onChange={(e) => setBizForm({ ...bizForm, idealCustomer: e.target.value })}
                placeholder={tr("Ex: Adultos 28-55 anos que buscam implantes")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Principais dores (separe por ;)")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.painPoints}
                onChange={(e) => setBizForm({ ...bizForm, painPoints: e.target.value })}
                placeholder={tr("Ex: Medo de dor; Pouco tempo; Preço confuso")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Nome da oferta principal")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.mainOfferName}
                onChange={(e) => setBizForm({ ...bizForm, mainOfferName: e.target.value })}
                placeholder={tr("Ex: Avaliação Sorriso 3D")}
              />
            </div>
            <div>
              <label className={LABEL_CLS}>{tr("Preço / faixa de investimento")}</label>
              <input
                className={INPUT_CLS}
                value={bizForm.mainOfferPrice}
                onChange={(e) => setBizForm({ ...bizForm, mainOfferPrice: e.target.value })}
                placeholder={tr("Ex: R$ 190 abatível no tratamento")}
              />
            </div>
          </div>
          <div className="flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={() => setWizardStep(2)}>
              {tr("Pular por enquanto")}
            </Button>
            <Button type="submit" disabled={savingContext}>
              {savingContext ? tr("Salvando...") : tr("Salvar e continuar")}
              <ArrowRight className="ml-1.5 size-4" />
            </Button>
          </div>
        </form>
      )}

      {wizardStep === 2 && (
        <div className="space-y-4">
          <p>{tr("Você pode preparar uma estratégia agora e conectar suas contas antes de publicar.")}</p>
          {!st?.metaConfigured && <Button disabled={!!squadia.oauthBusy} onClick={()=>void squadia.handleStartOAuth("meta")}>{tr("Conectar com a Meta")}</Button>}
          {squadia.oauthUrl && <Button variant="outline" onClick={()=>void squadia.refreshState()}>{tr("Atualizar conexão")}</Button>}
          <details><summary className="cursor-pointer mb-3">{tr("Configuração manual avançada")}</summary>
          <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
            <div className="space-y-3 rounded-xl border border-border p-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold">{tr("Meta Ads & Instagram")}</h3>
                <span className="text-xs text-muted-foreground">
                  {st?.metaConfigured ? tr("Conectado") : tr("Opcional")}
                </span>
              </div>
              <input
                className={INPUT_CLS}
                type="password"
                placeholder={tr("Token de acesso Meta (EAA...)")}
                value={metaFields.accessToken}
                onChange={(e) => setMetaFields({ ...metaFields, accessToken: e.target.value })}
              />
              <input
                className={INPUT_CLS}
                placeholder={tr("ID da Conta de Anúncios (act_123...)")}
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
                  {savingProvider === "meta" ? tr("Salvando...") : tr("Salvar")}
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
                  {st?.whatsappConfigured ? tr("Conectado") : tr("Opcional")}
                </span>
              </div>
              <select
                className={INPUT_CLS}
                value={waProvider}
                onChange={(e) => setWaProvider(e.target.value as "cloud_api" | "evolution")}
              >
                <option value="cloud_api">{tr("Meta WhatsApp Cloud API")}</option>
                <option value="evolution">{tr("Evolution API (QR Code)")}</option>
              </select>
              {waProvider === "cloud_api" ? (
                <>
                  <input
                    className={INPUT_CLS}
                    type="password"
                    placeholder={tr("Token WhatsApp Cloud API")}
                    value={waFields.accessToken}
                    onChange={(e) => setWaFields({ ...waFields, accessToken: e.target.value })}
                  />
                  <input
                    className={INPUT_CLS}
                    placeholder={tr("Phone Number ID")}
                    value={waFields.phoneNumberId}
                    onChange={(e) => setWaFields({ ...waFields, phoneNumberId: e.target.value })}
                  />
                </>
              ) : (
                <>
                  <input
                    className={INPUT_CLS}
                    placeholder={tr("URL Evolution API")}
                    value={waFields.evolutionUrl}
                    onChange={(e) => setWaFields({ ...waFields, evolutionUrl: e.target.value })}
                  />
                  <input
                    className={INPUT_CLS}
                    placeholder={tr("Instância")}
                    value={waFields.evolutionInstance}
                    onChange={(e) =>
                      setWaFields({ ...waFields, evolutionInstance: e.target.value })
                    }
                  />
                  <input
                    className={INPUT_CLS}
                    type="password"
                    placeholder={tr("API Key Evolution")}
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
                  {savingProvider === "whatsapp" ? tr("Salvando...") : tr("Salvar")}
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
          </details>
          <div className="flex justify-between">
            <Button type="button" variant="outline" onClick={() => setWizardStep(1)}>
              {tr("Voltar")}
            </Button>
            <Button type="button" onClick={() => setWizardStep(3)}>
              {tr("Continuar")}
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
              className="squadia-quick-card rounded-xl border bg-background p-4 text-left"
            >
              <Megaphone className="mb-2 size-5 text-[color:var(--squadia-cyan)]" />
              <div className="text-sm font-semibold">{tr("Criar primeira campanha")}</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Sempre criada em PAUSADO na Meta Ads para sua aprovação.")}
              </p>
            </button>
            <button
              type="button"
              onClick={() => navigate("/chats")}
              className="squadia-quick-card rounded-xl border bg-background p-4 text-left"
            >
              <MessageCircle className="mb-2 size-5 text-[color:var(--squadia-blue)]" />
              <div className="text-sm font-semibold">{tr("Falar com a agência")}</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Peça um diagnóstico ou tire dúvidas com a equipe.")}
              </p>
            </button>
            <button
              type="button"
              onClick={() => navigate("/studio")}
              className="squadia-quick-card rounded-xl border bg-background p-4 text-left"
            >
              <Plug className="mb-2 size-5 text-[color:var(--squadia-violet)]" />
              <div className="text-sm font-semibold">{tr("Revisar materiais")}</div>
              <p className="mt-1 text-xs text-muted-foreground">
                {tr("Confira imagens, vídeos e páginas criadas para o seu negócio.")}
              </p>
            </button>
          </div>
          <div className="flex justify-between">
            <Button type="button" variant="outline" onClick={() => setWizardStep(2)}>
              {tr("Voltar")}
            </Button>
            <Button type="button" onClick={() => setWizardOpen(false)}>
              <CheckCircle2 className="mr-1.5 size-4" />
              {tr("Abrir minha Agência")}
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
