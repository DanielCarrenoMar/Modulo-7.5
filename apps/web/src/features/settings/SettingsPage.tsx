import { Bell, HardDrives, Palette, ShieldCheck, SquaresFour } from "@phosphor-icons/react";
import { useQuery } from "@tanstack/react-query";
import { storageUsageQueryOptions } from "../../lib/canvas/queries.ts";
import { formatLastSyncedLabel, useLastSyncedAt } from "../../lib/pwa/connectivity.ts";
import {
  useActivePaletteId,
  useCoursesViewPreference,
  useCustomPalettes,
  useOfflineSyncEnabled,
} from "../../lib/storage/preferences.ts";
import { PREDEFINED_PALETTES } from "../../lib/theme/palettes.ts";
import { formatStorageBytes, SettingsGroup, SettingsNavRow } from "./component/SettingsShared.tsx";

export function SettingsPage() {
  const activePaletteId = useActivePaletteId();
  const customPalettes = useCustomPalettes();
  const currentCoursesView = useCoursesViewPreference();
  const offlineSyncEnabled = useOfflineSyncEnabled();
  const lastSyncedAt = useLastSyncedAt();
  const lastSyncedLabel = formatLastSyncedLabel(lastSyncedAt);

  const storageUsageQuery = useQuery(storageUsageQueryOptions());
  const courseStorageUsage = storageUsageQuery.data?.courses ?? [];
  const cachedRequestsBytes = storageUsageQuery.data?.cachedRequests.totalBytes ?? 0;
  const totalStorageBytes =
    courseStorageUsage.reduce((acc, item) => acc + item.totalBytes, 0) + cachedRequestsBytes;

  const activePaletteName =
    [...PREDEFINED_PALETTES, ...customPalettes].find((palette) => palette.id === activePaletteId)
      ?.name ?? "Sistema";

  const coursesViewLabel = currentCoursesView === "blocks" ? "Bloques" : "Lista";
  const storageSubtitle = offlineSyncEnabled
    ? "Sincronización offline activa"
    : "Sincronización offline pausada";

  return (
    <div className="space-y-4">
      <SettingsGroup title="Preferencias">
        <SettingsNavRow
          to="/settings/appearance"
          icon={Palette}
          iconColorClassName="bg-violet-500"
          title="Apariencia"
          subtitle="Paletas de colores locales"
          value={activePaletteName}
        />
        <SettingsNavRow
          to="/settings/courses"
          icon={SquaresFour}
          iconColorClassName="bg-sky-500"
          title="Vista de materias"
          subtitle="Bloques con portada o lista compacta"
          value={coursesViewLabel}
        />
        <SettingsNavRow
          to="/settings/notifications"
          icon={Bell}
          iconColorClassName="bg-amber-500"
          title="Notificaciones y calendario"
          subtitle="Alertas push, recordatorios y feed .ics"
        />
      </SettingsGroup>

      <SettingsGroup
        title="Almacenamiento y sincronización"
        footer={lastSyncedLabel ? `Última sincronización: ${lastSyncedLabel}` : undefined}
      >
        <SettingsNavRow
          to="/settings/storage"
          icon={HardDrives}
          iconColorClassName="bg-emerald-500"
          title="Datos y almacenamiento"
          subtitle={storageSubtitle}
          value={formatStorageBytes(totalStorageBytes)}
        />
      </SettingsGroup>

      <SettingsGroup title="Cuenta">
        <SettingsNavRow
          to="/settings/privacy"
          icon={ShieldCheck}
          iconColorClassName="bg-rose-500"
          title="Sesión y privacidad"
          subtitle="Token local y cierre de sesión"
        />
      </SettingsGroup>
    </div>
  );
}
