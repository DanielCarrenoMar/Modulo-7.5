# Manual de Diseño — Módulo 7.5

Guía oficial de identidad visual, sistema de color, tokens semánticos y patrones de interfaz para **Módulo 7.5** (PWA móvil _local-first_ para estudiantes de la UCAB).

---

## 1. Principios de Diseño

1. **Claridad académica y foco móvil**: Jerarquía limpia pensada para lectura rápida en pantallas pequeñas (`max-w-md`), sin ruido visual ni elementos decorativos innecesarios.
2. **Identidad sobria e institucional**: Tonos azul pizarra, azul institucional y cian técnico que transmiten confianza, precisión y orden académico; rojo reservado estrictamente a alertas y acciones destructivas.
3. **Paridad real entre modo claro y modo oscuro**: Ambos temas comparten el mismo sistema de tokens semánticos (`--surface-*`, `--text-*`, `--brand-*`, `--danger-*`), garantizando legibilidad, contraste y consistencia visual sin clases de color arbitrarias.
4. **Accesibilidad ante todo**: Contraste conforme a WCAG 2.1 AA en textos, controles interactivos y estados de foco visibles.

---

## 2. Sistema de Color

### 2.1 Paleta Clara (Light Mode)

| Rol semántico                             | Nombre             | Hex       | Uso principal                                                                                                                    |
| ----------------------------------------- | ------------------ | --------- | -------------------------------------------------------------------------------------------------------------------------------- |
| **Texto principal / Marca base**          | Azul Pizarra       | `#334452` | Títulos, texto primario, íconos neutros, logotipo en modo claro                                                                  |
| **Primario (Brand Primary)**              | Azul Institucional | `#3463A7` | Botones primarios (CTA), pestañas activas, opción seleccionada, foco principal                                                   |
| **Superficie base**                       | Blanco Puro        | `#FFFFFF` | Tarjetas, cabecera fija, barra de navegación inferior, texto sobre botones primarios y de peligro                                |
| **Secundario / Acento (Brand Secondary)** | Azul Cian          | `#1B77AD` | Enlaces, ítem activo en navegación inferior, badges informativos (notas base 20, fechas límite), tarjetas de redirección externa |
| **Peligro / Error (Danger)**              | Rojo Alerta        | `#D62927` | Mensajes de error, fallos de sincronización, acciones destructivas (cerrar sesión / borrar token)                                |

#### Superficies y tintes derivados (Modo Claro)

Para mantener profundidad visual sutil sin introducir colores ajenos a la paleta base, las superficies secundarias y bordes se derivan directamente de `#334452`, `#FFFFFF`, `#3463A7`, `#1B77AD` y `#D62927`:

| Token                      | Valor / Derivación                                     | Uso                                                       |
| -------------------------- | ------------------------------------------------------ | --------------------------------------------------------- |
| `--surface-bg`             | `color-mix(in srgb, #334452 4%, #ffffff)` (`#F7F8F9`)  | Lienzo base de la aplicación y campos de entrada          |
| `--surface-card`           | `#FFFFFF`                                              | Tarjetas, barra superior y barra inferior                 |
| `--surface-elevated`       | `color-mix(in srgb, #334452 7%, #ffffff)` (`#F1F3F5`)  | Estados hover sutiles y contenedores anidados             |
| `--surface-border`         | `color-mix(in srgb, #334452 16%, #ffffff)` (`#DFE3E7`) | Bordes de tarjetas, inputs y divisores                    |
| `--text-secondary`         | `color-mix(in srgb, #334452 72%, #ffffff)` (`#5C6A76`) | Subtítulos, códigos de materia y metadatos                |
| `--brand-primary-hover`    | `color-mix(in srgb, #3463A7 86%, #000000)` (`#2C5590`) | Hover/active en botones primarios                         |
| `--brand-secondary-soft`   | `color-mix(in srgb, #1B77AD 10%, #ffffff)`             | Fondos suaves de badges y tarjetas de redirección externa |
| `--brand-secondary-border` | `color-mix(in srgb, #1B77AD 28%, #ffffff)`             | Bordes de tarjetas externas y elementos destacados        |
| `--danger-soft`            | `color-mix(in srgb, #D62927 8%, #ffffff)`              | Fondo de alertas y botones destructivos suaves            |
| `--danger-border`          | `color-mix(in srgb, #D62927 30%, #ffffff)`             | Borde de alertas y botones destructivos                   |

---

### 2.2 Paleta Oscura (Dark Mode)

| Rol semántico                                 | Nombre         | Hex       | Uso principal                                                                                   |
| --------------------------------------------- | -------------- | --------- | ----------------------------------------------------------------------------------------------- |
| **Fondo base (`--surface-bg`)**               | Obsidiana Azul | `#0F141A` | Lienzo principal de la aplicación, `theme-color` y fondo PWA                                    |
| **Superficie de tarjeta (`--surface-card`)**  | Noche Pizarra  | `#161E26` | Tarjetas, header sticky y barra de navegación inferior                                          |
| **Superficie elevada (`--surface-elevated`)** | Acero Profundo | `#222E3A` | Inputs, bloques anidados (estadísticas), hover de botones secundarios                           |
| **Bordes y divisores (`--surface-border`)**   | Azul Pizarra   | `#334452` | Contornos de tarjetas, separadores y bordes de controles (puente visual con el modo claro)      |
| **Primario (`--brand-primary`)**              | Azul Luminoso  | `#5282C6` | Botones primarios (CTA), pestañas activas, controles seleccionados                              |
| **Secundario (`--brand-secondary`)**          | Cian Nocturno  | `#3B9AD1` | Enlaces, pestaña activa en navegación inferior, badges de notas, fechas límite, bordes en hover |
| **Peligro / Error (`--danger`)**              | Coral Alerta   | `#EA5452` | Mensajes de error, alertas de red/PAT y botón destructivo                                       |
| **Texto principal (`--text-primary`)**        | Blanco Niebla  | `#F1F5F9` | Títulos, contenido principal y etiquetas activas                                                |
| **Texto secundario (`--text-secondary`)**     | Gris Pizarra   | `#94A3B8` | Descripciones, subtítulos, metadatos e íconos inactivos                                         |

---

### 2.3 Equivalencias Claro ↔ Oscuro

| Token semántico      | Modo Claro                                  | Modo Oscuro |
| -------------------- | ------------------------------------------- | ----------- |
| `--surface-bg`       | `#F7F8F9` _(4% `#334452` sobre `#FFFFFF`)_  | `#0F141A`   |
| `--surface-card`     | `#FFFFFF`                                   | `#161E26`   |
| `--surface-elevated` | `#F1F3F5` _(7% `#334452` sobre `#FFFFFF`)_  | `#222E3A`   |
| `--surface-border`   | `#DFE3E7` _(16% `#334452` sobre `#FFFFFF`)_ | `#334452`   |
| `--text-primary`     | `#334452`                                   | `#F1F5F9`   |
| `--text-secondary`   | `#5C6A76` _(72% `#334452` sobre `#FFFFFF`)_ | `#94A3B8`   |
| `--brand-primary`    | `#3463A7`                                   | `#5282C6`   |
| `--brand-primary-fg` | `#FFFFFF`                                   | `#FFFFFF`   |
| `--brand-secondary`  | `#1B77AD`                                   | `#3B9AD1`   |
| `--danger`           | `#D62927`                                   | `#EA5452`   |

---

### 2.4 Matriz de Contraste (WCAG 2.1)

| Combinación                             | Ratio aprox.          | Nivel |
| --------------------------------------- | --------------------- | ----- |
| `#334452` sobre `#FFFFFF`               | **9.8 : 1**           | AAA   |
| `#3463A7` sobre `#FFFFFF` (y viceversa) | **6.1 : 1**           | AA+   |
| `#1B77AD` sobre `#FFFFFF` (y viceversa) | **5.0 : 1**           | AA    |
| `#D62927` sobre `#FFFFFF` (y viceversa) | **5.1 : 1**           | AA    |
| `#F1F5F9` sobre `#0F141A`               | **16.8 : 1**          | AAA   |
| `#F1F5F9` sobre `#161E26`               | **14.7 : 1**          | AAA   |
| `#94A3B8` sobre `#0F141A`               | **7.5 : 1**           | AAA   |
| `#94A3B8` sobre `#161E26`               | **6.6 : 1**           | AA+   |
| `#3B9AD1` sobre `#0F141A` / `#161E26`   | **6.0 : 1 / 5.1 : 1** | AA    |
| `#EA5452` sobre `#0F141A` / `#161E26`   | **5.2 : 1 / 4.5 : 1** | AA    |

> **Regla de contraste**: Nunca usar `#5282C6` ni `#3B9AD1` como fondo con texto `#94A3B8`. Los botones primarios siempre llevan texto `--brand-primary-fg` (`#FFFFFF`) con peso `font-semibold`.

---

## 3. Tokens en Código (CSS + Tailwind CSS v4)

Los tokens se centralizan en `apps/web/src/styles/app.css` como variables CSS bajo `:root` (claro) y `.dark` (oscuro), y se exponen también mediante `@theme inline` para utilidades nativas de Tailwind v4 (`bg-surface-card`, `text-brand-secondary`, `border-surface-border`, etc.).

```css
:root {
  color-scheme: light;
  --surface-bg: color-mix(in srgb, #334452 4%, #ffffff);
  --surface-card: #ffffff;
  --surface-elevated: color-mix(in srgb, #334452 7%, #ffffff);
  --surface-border: color-mix(in srgb, #334452 16%, #ffffff);
  --text-primary: #334452;
  --text-secondary: color-mix(in srgb, #334452 72%, #ffffff);
  --brand-primary: #3463a7;
  --brand-primary-hover: color-mix(in srgb, #3463a7 86%, #000000);
  --brand-primary-fg: #ffffff;
  --brand-secondary: #1b77ad;
  --brand-secondary-hover: color-mix(in srgb, #1b77ad 86%, #000000);
  --brand-secondary-soft: color-mix(in srgb, #1b77ad 10%, #ffffff);
  --brand-secondary-border: color-mix(in srgb, #1b77ad 28%, #ffffff);
  --danger: #d62927;
  --danger-soft: color-mix(in srgb, #d62927 8%, #ffffff);
  --danger-border: color-mix(in srgb, #d62927 30%, #ffffff);
}

.dark {
  color-scheme: dark;
  --surface-bg: #0f141a;
  --surface-card: #161e26;
  --surface-elevated: #222e3a;
  --surface-border: #334452;
  --text-primary: #f1f5f9;
  --text-secondary: #94a3b8;
  --brand-primary: #5282c6;
  --brand-primary-hover: color-mix(in srgb, #5282c6 88%, #ffffff);
  --brand-primary-fg: #ffffff;
  --brand-secondary: #3b9ad1;
  --brand-secondary-hover: color-mix(in srgb, #3b9ad1 88%, #ffffff);
  --brand-secondary-soft: color-mix(in srgb, #3b9ad1 16%, #161e26);
  --brand-secondary-border: color-mix(in srgb, #3b9ad1 36%, #334452);
  --danger: #ea5452;
  --danger-soft: color-mix(in srgb, #ea5452 14%, #161e26);
  --danger-border: color-mix(in srgb, #ea5452 38%, #334452);
}
```

### Regla estricta de implementación

- **Prohibido** usar paletas genéricas de Tailwind (`sky-*`, `rose-*`, `slate-*`, `zinc-*`, `amber-*`) en componentes de producto.
- **Obligatorio** consumir siempre los tokens semánticos (`var(--...)` o las clases generadas por `@theme inline`).

### 3.1 Extensibilidad: Paletas Predefinidas y Paletas Personalizadas Locales (Fase 2)

Gracias a que toda la interfaz consume exclusivamente los tokens semánticos anteriores (`--surface-*`, `--text-*`, `--brand-*`, `--danger-*`), en **Fase 2** el sistema de apariencia se extiende sin modificar componentes individuales:

- **Paletas por defecto**: los modos **Claro**, **Oscuro** y **Sistema** definidos en la Sección 2 permanecen como configuración base y siempre restaurables.
- **Paletas predefinidas**: catálogo curado de paletas aplicables que sobreescriben los tokens semánticos sobre `:root` (respetando contraste y `color-scheme`).
- **Paletas personalizadas locales**: el usuario puede crear, editar, duplicar y eliminar sus propias paletas desde Ajustes con vista previa en vivo; los tokens derivados (`-hover`, `-soft`, `-border`) se calculan automáticamente a partir de los colores base.
- **Almacenamiento estrictamente local**: tanto la paleta seleccionada como las paletas creadas/modificadas se guardan únicamente en el dispositivo del usuario y **nunca se sincronizan ni envían a ningún servidor**.

---

## 4. Tipografía

Se utiliza la pila tipográfica del sistema (`ui-sans-serif, system-ui, sans-serif`) con `antialiased` para rendimiento instantáneo y apariencia nativa en iOS y Android.

| Nivel                       | Clase Tailwind                                  | Uso                                                          |
| --------------------------- | ----------------------------------------------- | ------------------------------------------------------------ |
| **Display / Onboarding**    | `text-2xl font-bold tracking-tight`             | Título principal en pantalla de bienvenida                   |
| **Título de vista (H2)**    | `text-lg font-semibold`                         | Encabezado principal de cada pestaña o vista                 |
| **Marca en Header (H1)**    | `text-base font-bold tracking-tight`            | Nombre `modulo 7.5` en barra superior                        |
| **Título de tarjeta (H3)**  | `text-sm font-semibold`                         | Nombres de materias, módulos, tareas y secciones             |
| **Cuerpo**                  | `text-sm leading-relaxed`                       | Descripciones, contenido HTML sanitizado, inputs             |
| **Metadatos / Etiquetas**   | `text-xs font-medium`                           | Códigos de curso, fechas límite, navegación inferior, badges |
| **Subencabezados de lista** | `text-xs font-semibold tracking-wide uppercase` | Separadores internos en módulos                              |

---

## 5. Espaciado, Radios y Elevación

- **Contenedor móvil**: `mx-auto max-w-md px-4` con separación vertical estándar `space-y-4` entre secciones y `space-y-3` entre tarjetas de una lista.
- **Radios de borde**:
  - Tarjetas y estados vacíos: `rounded-2xl` (`16px`).
  - Botones, inputs, pestañas, filas clicables y badges: `rounded-xl` (`12px`).
- **Elevación y bordes**:
  - Jerarquía basada en contraste de superficie (`bg` → `card` → `elevated`) y borde de `1px` (`border-[var(--surface-border)]`), complementada con `shadow-xs` en tarjetas y `backdrop-blur-sm` en barras fijas (`header` y `BottomNav`).

---

## 6. Catálogo de Componentes

### 6.1 Botones

- **Primario**: `bg-[var(--brand-primary)] text-[var(--brand-primary-fg)] hover:bg-[var(--brand-primary-hover)]` — acciones principales (Conectar PAT, Exportar `.ics`, tab activo, tema seleccionado).
- **Secundario / Outline**: `border border-[var(--surface-border)] bg-[var(--surface-card)] text-[var(--text-primary)] hover:border-[var(--brand-secondary)] hover:bg-[var(--surface-elevated)]`.
- **Destructivo**: `border border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)] hover:brightness-95 dark:hover:brightness-110`.

### 6.2 Tarjetas (`Card`) y Bloques Anidados

- **Tarjeta base**: `rounded-2xl border border-[var(--surface-border)] bg-[var(--surface-card)] p-4 shadow-xs`.
- **Tarjeta clicable**: añade `transition hover:border-[var(--brand-secondary)]`.
- **Bloque anidado** (ej. estadísticas de notas): `rounded-xl bg-[var(--surface-elevated)] p-2.5`.
- **Tarjeta de redirección externa (`ExternalRedirectCard`)**: `border-[var(--brand-secondary-border)] bg-[var(--brand-secondary-soft)]` con CTA en `--brand-primary`.

### 6.3 Navegación

- **Header sticky (`AppShell`)**: fondo `bg-[var(--surface-card)]/95` con `border-b border-[var(--surface-border)]`.
- **Barra inferior (`BottomNav`)**: 4 destinos; estado activo en `text-[var(--brand-secondary)] font-semibold`, inactivo en `text-[var(--text-secondary)]`.
- **Enlaces de retorno y acción inline**: `text-[var(--brand-secondary)] hover:underline`.

### 6.4 Campos de Formulario y Estados de Feedback

- **Inputs**: `border border-[var(--surface-border)] bg-[var(--surface-elevated)] text-[var(--text-primary)] focus:border-[var(--brand-primary)] focus:ring-2 focus:ring-[var(--brand-primary)]/20`.
- **Alertas de error**: `border-[var(--danger-border)] bg-[var(--danger-soft)] text-[var(--danger)]`.
- **Badges informativos (notas base 20)**: `bg-[var(--brand-secondary-soft)] text-[var(--brand-secondary)] border border-[var(--brand-secondary-border)]`.
- **Favorito activo (estrella)**: `border-[var(--brand-primary)] bg-[var(--brand-primary)] text-[var(--brand-primary-fg)]`.

### 6.5 Logotipo y Metadatos PWA

- **Logotipo**: En modo claro se renderiza en `#334452` (mediante color de marca) y en modo oscuro en `#F1F5F9` / `#FFFFFF`.
- **`theme-color` (`index.html`)**: `#ffffff` en modo claro y `#0f141a` en modo oscuro.
- **`manifest.webmanifest`**: `background_color` y `theme_color` configurados en `#0f141a`.
