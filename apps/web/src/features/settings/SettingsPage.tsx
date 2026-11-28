import { CoursesViewSection } from "./component/CoursesViewSection.tsx";
import { LocalPalettesSection } from "./component/LocalPalettesSection.tsx";
import { OfflineStorageSection } from "./component/OfflineStorageSection.tsx";
import { SessionPrivacySection } from "./component/SessionPrivacySection.tsx";

export function SettingsPage() {
  return (
    <section className="space-y-4">
      <LocalPalettesSection />
      <OfflineStorageSection />
      <CoursesViewSection />
      <SessionPrivacySection />
    </section>
  );
}
