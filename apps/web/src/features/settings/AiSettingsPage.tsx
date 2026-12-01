import { useNavigate } from "react-router";
import { AiProviderConfigForm } from "../ai/AiProviderConfigForm.tsx";
import { SettingsGroup } from "./component/SettingsShared.tsx";

export function AiSettingsPage() {
  const navigate = useNavigate();

  return (
    <div className="space-y-4">
      <SettingsGroup
        title="Proveedor y modelo (BYOK)"
        footer="Tu API key se guarda únicamente de forma local en este navegador y nunca se almacena en el servidor."
      >
        <div className="p-4">
          <AiProviderConfigForm
            onSaved={() => {
              void navigate("/settings");
            }}
          />
        </div>
      </SettingsGroup>
    </div>
  );
}
