import { useNavigate } from "react-router";
import { PageLayout } from "../../../app/layout/PageLayout.tsx";
import { AiProviderConfigForm } from "../../ai/AiProviderConfigForm.tsx";
import { SettingsGroup } from "../component/SettingsShared.tsx";

export function AiSettingsPage() {
  const navigate = useNavigate();

  return (
    <PageLayout title="IA" isSubmodule backTo="/settings" contentWidth="narrow">
      <div className="space-y-4">
        <p className="px-1 text-sm text-[var(--text-secondary)]">
          Conecta un proveedor de IA para enriquecer la extracción automática de eventos del
          calendario a partir de los documentos de cada materia.
        </p>
        <SettingsGroup title="Conectar IA">
          <div className="p-4">
            <AiProviderConfigForm
              onSaved={() => {
                void navigate("/settings");
              }}
            />
          </div>
        </SettingsGroup>
      </div>
    </PageLayout>
  );
}
