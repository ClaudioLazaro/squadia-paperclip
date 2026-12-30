import { ArrowRight, CheckCircle2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { INPUT_CLS } from "./constants";
import type { SquadiaController } from "./useSquadia";
import { useSquadiaText } from "@/i18n/squadia-text";

export function Wizard({ squadia: s }: { squadia: SquadiaController }) {
  const tr = useSquadiaText();
  const b = s.bizForm;
  const first = s.wizardStep === 1;
  function field(key: keyof Omit<typeof b, "isConfigured">, label: string, hint: string, required = false) {
    return (
      <label className="grid gap-1.5 text-sm font-medium">
        {tr(label)}
        <input
          className={INPUT_CLS}
          value={b[key] ?? ""}
          placeholder={tr(hint)}
          maxLength={300}
          required={required}
          pattern={required ? ".*\\S.*" : undefined}
          onChange={(e) => s.setBizForm({ ...b, [key]: e.target.value })}
        />
      </label>
    );
  }
  return (
    <section className="mx-auto max-w-2xl space-y-5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-sm text-muted-foreground">
          {tr("Seu negócio")} · {first ? "1" : "2"} / 2
        </span>
        <Button
          variant="ghost"
          disabled={s.savingContext}
          onClick={() => {
            if (first && s.state) s.setBizForm(s.state.businessContext);
            if (!first) s.setTab("hoje");
            s.setWizardOpen(false);
          }}
        >
          {first ? tr("Fazer depois") : tr("Ir ao início")}
        </Button>
      </div>
      <div className="flex gap-1.5" aria-hidden>
        <div className="h-1 flex-1 rounded bg-primary" />
        <div className={first ? "h-1 flex-1 rounded bg-muted" : "h-1 flex-1 rounded bg-primary"} />
      </div>
      {first ? (
        <form className="space-y-5" onSubmit={(e) => void s.handleSaveContext(e, true)}>
          <h2 className="text-2xl font-semibold">{tr("O que você quer divulgar?")}</h2>
          <p className="text-sm text-muted-foreground">
            {tr(
              "A agência usa estas respostas para preparar sua primeira proposta. Você pode editar tudo depois.",
            )}
          </p>
          {field("businessName", "Nome do negócio", "Ex. Pizzaria do Bairro", true)}
          {field("mainOfferName", "Produto ou serviço", "Ex. Combo de pizza para duas pessoas", true)}
          {field("location", "Onde você atende?", "Ex. Morumbi, São Paulo")}
          {field("idealCustomer", "Quem você quer alcançar?", "Ex. Famílias que pedem delivery")}
          <details>
            <summary>{tr("Mais detalhes da oferta")}</summary>
            <div className="grid gap-4 py-4 sm:grid-cols-2">
              {field("segment", "Segmento", "Ex. Alimentação")}
              {field("mainOfferPrice", "Preço", "Ex. R$ 79")}
              {field("differential", "Diferencial", "Ex. Entrega em 30 minutos")}
              {field("painPoints", "Dificuldades dos clientes", "Ex. Entrega demorada")}
              {field("goal90Days", "Meta para 90 dias", "Ex. Aumentar pedidos recorrentes")}
              {field("toneOfVoice", "Tom de voz", "Ex. Direto e informal")}
            </div>
          </details>
          <Button type="submit" disabled={s.savingContext}>
            {s.savingContext ? tr("Salvando...") : tr("Salvar e continuar")}
            <ArrowRight />
          </Button>
        </form>
      ) : (
        <div className="space-y-5">
          <CheckCircle2 className="size-8 text-primary" />
          <h2 className="text-2xl font-semibold">{tr("Confira a base da sua campanha")}</h2>
          <dl className="space-y-3">
            {[
              [tr("Oferta"), b.mainOfferName],
              [tr("Público"), b.idealCustomer],
              [tr("Área de atendimento"), b.location],
            ].map(([label, v]) => (
              <div key={label}>
                <dt className="text-sm text-muted-foreground">{label}</dt>
                <dd>{v || tr("A definir com a agência")}</dd>
              </div>
            ))}
          </dl>
          <p>{tr("Agora escolha uma meta e quanto pretende investir. Planejar não inicia gastos.")}</p>
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => s.setWizardStep(1)}>
              {tr("Editar")}
            </Button>
            <Button
              onClick={() => {
                s.setTab("campanhas");
                s.setWizardOpen(false);
              }}
            >
              {tr("Planejar campanha")}
              <ArrowRight />
            </Button>
          </div>
        </div>
      )}
    </section>
  );
}
