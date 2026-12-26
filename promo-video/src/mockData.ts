import type {
  CalendarDeadlineEvent,
  CanvasCourse,
  CanvasFile,
  CustomScheduleBlock,
  MatchedScheduleBlock,
  ResolvedScheduleMetadata,
  ScheduleCustomization,
} from "@modulo7/shared";
import { cloneDefaultScheduleCustomization } from "@modulo7/shared";

export const PROMO_COURSES: readonly (CanvasCourse & { color: string })[] = [
  {
    id: 15600,
    name: "Investigación de Operaciones.",
    course_code: "202715-15600",
    is_favorite: true,
    color: "#0284c7",
  },
  {
    id: 16570,
    name: "Inteligencia Artificial: Aprendizaje...",
    course_code: "202715-16570",
    is_favorite: true,
    color: "#2c4488",
  },
  {
    id: 17088,
    name: "Ciberseguridad Ofensiva.",
    course_code: "202715-17088",
    is_favorite: true,
    color: "#8b2d8b",
  },
  {
    id: 16569,
    name: "Desarrollo de Software.",
    course_code: "202715-16569",
    is_favorite: true,
    color: "#ec188c",
  },
];

export const PROMO_COURSE_COLORS: Readonly<Record<number, string>> = {
  15600: "#0284c7",
  16570: "#2c4488",
  17088: "#8b2d8b",
  16569: "#ec188c",
  17152: "#64748b",
  17076: "#dc2626",
};

export const PROMO_SCANNER_ITEMS: readonly {
  id: string;
  label: string;
  weight: string;
  weightClass: string;
  highlightBg: string;
}[] = [
  {
    id: "sl-1",
    label: "Jue 03 Dic · Parcial 2 · Redes",
    weight: "25%",
    weightClass: "text-indigo-400",
    highlightBg: "#1e2a54",
  },
  {
    id: "sl-2",
    label: "Mar 08 Dic · Examen Lab · Cap. 5",
    weight: "20%",
    weightClass: "text-purple-400",
    highlightBg: "#361c42",
  },
  {
    id: "sl-3",
    label: "Jue 10 Dic · Examen 2 · Simplex",
    weight: "20%",
    weightClass: "text-sky-400",
    highlightBg: "#12344a",
  },
  {
    id: "sl-4",
    label: "Mar 15 Dic · Proyecto COIL",
    weight: "15%",
    weightClass: "text-pink-400",
    highlightBg: "#421834",
  },
  {
    id: "sl-5",
    label: "Jue 17 Dic · Defensa Dashboard BI",
    weight: "20%",
    weightClass: "text-teal-400",
    highlightBg: "#123a3c",
  },
];

export const PROMO_CALENDAR_EVENTS: readonly {
  event: CalendarDeadlineEvent;
  formattedDueDate: string;
  daysRemaining: number;
  daysRemainingLabel: string;
  scheduleInfo: ResolvedScheduleMetadata;
  weekGroup: string;
}[] = [
  {
    weekGroup: "SEMANA DEL 7 DE DICIEMBRE",
    event: {
      uid: "promo-ev-1",
      courseId: 17088,
      courseName: "Ciberseguridad Ofensiva.",
      title: "Examen Lab · Capítulo 5",
      dueAt: "2026-12-08T14:00:00.000Z",
      source: "canvas_assignment",
      weightPercent: 20,
      color: "#8b2d8b",
    },
    formattedDueDate: "Mar 8 dic • 10:00 AM",
    daysRemaining: 3,
    daysRemainingLabel: "En 3 días",
    scheduleInfo: {
      startTime: "10:00",
      endTime: "11:50",
      room: "AR-11",
      nrc: "17088",
      professor: "Silva, Romel",
    },
  },
  {
    weekGroup: "SEMANA DEL 7 DE DICIEMBRE",
    event: {
      uid: "promo-ev-2",
      courseId: 15600,
      courseName: "Inv. de Operaciones.",
      title: "Examen 2 · Método Simplex",
      dueAt: "2026-12-10T18:00:00.000Z",
      source: "custom_event",
      weightPercent: 20,
      color: "#0284c7",
    },
    formattedDueDate: "Jue 10 dic • 2:00 PM",
    daysRemaining: 5,
    daysRemainingLabel: "En 5 días",
    scheduleInfo: {
      startTime: "14:00",
      endTime: "15:50",
      room: "AR-15",
      nrc: "15600",
      professor: "Medina, Luz",
    },
  },
  {
    weekGroup: "SEMANA DEL 14 DE DICIEMBRE",
    event: {
      uid: "promo-ev-3",
      courseId: 16569,
      courseName: "Desarrollo de Software.",
      title: "Entrega Final · Proyecto COIL",
      dueAt: "2026-12-15T23:59:00.000Z",
      source: "canvas_assignment",
      weightPercent: 15,
      color: "#ec188c",
    },
    formattedDueDate: "Mar 15 dic • 11:59 PM",
    daysRemaining: 10,
    daysRemainingLabel: "En 10 días",
    scheduleInfo: {
      startTime: "08:00",
      endTime: "09:50",
      room: "AR-12",
      nrc: "16569",
      professor: "Bello, Carlos",
    },
  },
  {
    weekGroup: "SEMANA DEL 14 DE DICIEMBRE",
    event: {
      uid: "promo-ev-4",
      courseId: 17152,
      courseName: "Inteligencia de Negocios.",
      title: "Defensa Dashboard BI",
      dueAt: "2026-12-17T18:00:00.000Z",
      source: "custom_event",
      weightPercent: 20,
      color: "#20666b",
    },
    formattedDueDate: "Jue 17 dic • 2:00 PM",
    daysRemaining: 12,
    daysRemainingLabel: "En 12 días",
    scheduleInfo: {
      startTime: "14:00",
      endTime: "15:50",
      room: "LBDAT",
      nrc: "17152",
      professor: "Salazar, Magby",
    },
  },
];

export const PROMO_CALENDAR_DOTS: ReadonlyMap<string, readonly string[]> = new Map([
  ["2026-12-03", ["#2c4488"]],
  ["2026-12-08", ["#8b2d8b"]],
  ["2026-12-10", ["#0284c7"]],
  ["2026-12-11", ["#20666b"]],
  ["2026-12-12", ["#ec188c"]],
  ["2026-12-15", ["#ec188c"]],
  ["2026-12-17", ["#20666b"]],
  ["2026-12-22", ["#0284c7"]],
]);

export const PROMO_SCHEDULE_BLOCKS: readonly MatchedScheduleBlock[] = [
  {
    id: "sb-1",
    nrc: "16570",
    courseId: 16570,
    courseName: "Inteligencia Artificial",
    canvasCourseName: "Inteligencia Artificial",
    professor: "Lárez Mata, Jesús",
    dayOfWeek: 1,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 8 * 60,
    endMinutes: 9 * 60 + 50,
    room: "LBDAT",
    matchSource: "nrc",
  },
  {
    id: "sb-2",
    nrc: "16569",
    courseId: 16569,
    courseName: "Desarrollo de Software",
    canvasCourseName: "Desarrollo de Software",
    professor: "Bello, Carlos",
    dayOfWeek: 3,
    startTime: "08:00",
    endTime: "09:50",
    startMinutes: 8 * 60,
    endMinutes: 9 * 60 + 50,
    room: "AR-12",
    matchSource: "nrc",
  },
  {
    id: "sb-3",
    nrc: "17088",
    courseId: 17088,
    courseName: "Ciberseguridad Ofensiva",
    canvasCourseName: "Ciberseguridad Ofensiva",
    professor: "Silva Briceño, Romel",
    dayOfWeek: 1,
    startTime: "10:00",
    endTime: "11:50",
    startMinutes: 10 * 60,
    endMinutes: 11 * 60 + 50,
    room: "AR-11",
    matchSource: "nrc",
  },
  {
    id: "sb-4",
    nrc: "15600",
    courseId: 15600,
    courseName: "Investigación de Operaciones",
    canvasCourseName: "Investigación de Operaciones",
    professor: "Medina Cuida, Luz",
    dayOfWeek: 1,
    startTime: "13:00",
    endTime: "14:50",
    startMinutes: 13 * 60,
    endMinutes: 14 * 60 + 50,
    room: "AR-15",
    matchSource: "nrc",
  },
  {
    id: "sb-5",
    nrc: "17152",
    courseId: 17152,
    courseName: "Inteligencia de Negocios",
    canvasCourseName: "Inteligencia de Negocios",
    professor: "Salazar Sánchez, M.",
    dayOfWeek: 2,
    startTime: "13:00",
    endTime: "14:50",
    startMinutes: 13 * 60,
    endMinutes: 14 * 60 + 50,
    room: "LBDAT",
    matchSource: "nrc",
  },
  {
    id: "sb-6",
    nrc: "17076",
    courseId: 17076,
    courseName: "Inglés Técnico",
    canvasCourseName: "Inglés Técnico",
    professor: "Franco, Elena",
    dayOfWeek: 3,
    startTime: "13:00",
    endTime: "14:50",
    startMinutes: 13 * 60,
    endMinutes: 14 * 60 + 50,
    room: "AR-08",
    matchSource: "nrc",
  },
];

export const PROMO_CUSTOM_SCHEDULE_BLOCKS: readonly CustomScheduleBlock[] = [
  {
    id: "custom-study",
    title: "Estudio Grupal",
    dayOfWeek: 2,
    startTime: "10:00",
    endTime: "11:50",
    startMinutes: 10 * 60,
    endMinutes: 11 * 60 + 50,
    room: "Biblioteca",
    secondaryText: "Repaso Simplex",
    color: "#20666b",
  },
];

export const PROMO_SCHEDULE_CUSTOMIZATION: ScheduleCustomization = {
  ...cloneDefaultScheduleCustomization(),
  canvasTheme: "default",
  blockStyle: "pastel",
};

export const PROMO_NOTEBOOK_FILES: readonly CanvasFile[] = [
  {
    id: 901,
    display_name: "Plan_Evaluación.pdf",
    filename: "Plan_Evaluación.pdf",
    "content-type": "application/pdf",
    url: "https://modulo7.ucab.edu.ve/files/901",
    size: 428_032,
  },
  {
    id: 902,
    display_name: "Guía_Simplex.pdf",
    filename: "Guía_Simplex.pdf",
    "content-type": "application/pdf",
    url: "https://modulo7.ucab.edu.ve/files/902",
    size: 1_842_176,
  },
  {
    id: 903,
    display_name: "Casos_Estudio.pdf",
    filename: "Casos_Estudio.pdf",
    "content-type": "application/pdf",
    url: "https://modulo7.ucab.edu.ve/files/903",
    size: 964_608,
  },
];
