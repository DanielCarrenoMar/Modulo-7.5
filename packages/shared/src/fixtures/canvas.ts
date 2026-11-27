import type {
  CanvasAnnouncement,
  CanvasAssignment,
  CanvasConference,
  CanvasCourse,
  CanvasCourseTab,
  CanvasCourseUser,
  CanvasFile,
  CanvasModule,
  CanvasPage,
  CanvasUserColorsResponse,
  CanvasUserProfile,
} from "../types/canvas.ts";
import { MODULO7_ORIGIN } from "../types/domain.ts";

export const fixtureProfile: CanvasUserProfile = {
  id: 40123,
  name: "Andrea Pérez",
  short_name: "Andrea",
  primary_email: "aperez.23@est.ucab.edu.ve",
  avatar_url: null,
};

export const fixtureUserColors: CanvasUserColorsResponse = {
  custom_colors: {
    course_101: "#2A7F62",
    course_102: "#C25E00",
    course_99: "#6B46C1",
  },
};

export const fixtureCourses: CanvasCourse[] = [
  {
    id: 101,
    name: "Ingeniería de Software II",
    course_code: "INF-4210",
    workflow_state: "available",
    is_favorite: true,
    image_download_url: `${MODULO7_ORIGIN}/images/courses/101-cover.jpg`,
    term: {
      id: 202625,
      name: "2026-25",
      start_at: "2026-09-15T00:00:00Z",
      end_at: "2027-02-15T00:00:00Z",
    },
    syllabus_body:
      "<h2>Plan de Evaluación</h2><p>Proyecto Final: 35% (15/01/2027)</p><p>Parcial 1: 30% (10/11/2026)</p>",
  },
  {
    id: 102,
    name: "Sistemas Distribuidos",
    course_code: "INF-4320",
    workflow_state: "available",
    is_favorite: true,
    image_download_url: null,
    term: {
      id: 202625,
      name: "2026-25",
      start_at: "2026-09-15T00:00:00Z",
      end_at: "2027-02-15T00:00:00Z",
    },
    syllabus_body: null,
  },
  {
    id: 99,
    name: "Bases de Datos I (Semestre Pasado)",
    course_code: "INF-3110",
    workflow_state: "available",
    is_favorite: false,
    term: {
      id: 202615,
      name: "2026-15",
      start_at: "2026-03-15T00:00:00Z",
      end_at: "2026-08-01T00:00:00Z",
    },
    syllabus_body: null,
  },
];

export const fixtureModulesByCourse: Record<number, CanvasModule[]> = {
  101: [
    {
      id: 1001,
      name: "Unidad 1: Arquitectura y Requisitos",
      position: 1,
      published: true,
      items: [
        {
          id: 5001,
          module_id: 1001,
          position: 1,
          title: "Introducción a la unidad",
          type: "Page",
          page_url: "introduccion-unidad-1",
          html_url: `${MODULO7_ORIGIN}/courses/101/pages/introduccion-unidad-1`,
        },
        {
          id: 5002,
          module_id: 1001,
          position: 2,
          title: "Guía de Arquitectura Limpia.pdf",
          type: "File",
          content_id: 8001,
          html_url: `${MODULO7_ORIGIN}/courses/101/files/8001`,
        },
        {
          id: 5003,
          module_id: 1001,
          position: 3,
          title: "Entrega 1: Documento de Requisitos",
          type: "Assignment",
          content_id: 9001,
          html_url: `${MODULO7_ORIGIN}/courses/101/assignments/9001`,
        },
        {
          id: 5004,
          module_id: 1001,
          position: 4,
          title: "Parcial 1 (Supervisado)",
          type: "Quiz",
          content_id: 7001,
          html_url: `${MODULO7_ORIGIN}/courses/101/quizzes/7001`,
        },
        {
          id: 5005,
          module_id: 1001,
          position: 5,
          title: "Foro de Dudas Unidad 1",
          type: "Discussion",
          content_id: 6001,
          html_url: `${MODULO7_ORIGIN}/courses/101/discussion_topics/6001`,
        },
      ],
    },
  ],
  102: [
    {
      id: 2001,
      name: "Semana 1: Consenso y Raft",
      position: 1,
      published: true,
      items: [
        {
          id: 5101,
          module_id: 2001,
          position: 1,
          title: "Paper Raft.pdf",
          type: "File",
          content_id: 8101,
          html_url: `${MODULO7_ORIGIN}/courses/102/files/8101`,
        },
      ],
    },
  ],
};

export const fixtureFilesByCourse: Record<number, CanvasFile[]> = {
  101: [
    {
      id: 8001,
      display_name: "Guía de Arquitectura Limpia.pdf",
      filename: "guia-arquitectura.pdf",
      "content-type": "application/pdf",
      url: `${MODULO7_ORIGIN}/files/8001/download?download_frd=1`,
      size: 1_240_000,
      updated_at: "2026-10-01T14:00:00Z",
    },
    {
      id: 8002,
      display_name: "Plan de Evaluación 2026-25.pdf",
      filename: "plan-evaluacion.pdf",
      "content-type": "application/pdf",
      url: `${MODULO7_ORIGIN}/files/8002/download?download_frd=1`,
      size: 310_000,
      updated_at: "2026-09-20T10:00:00Z",
    },
  ],
  102: [
    {
      id: 8101,
      display_name: "Paper Raft.pdf",
      filename: "paper-raft.pdf",
      "content-type": "application/pdf",
      url: `${MODULO7_ORIGIN}/files/8101/download?download_frd=1`,
      size: 950_000,
      updated_at: "2026-10-05T11:00:00Z",
    },
  ],
};

export const fixturePagesByCourse: Record<number, Record<string, CanvasPage>> = {
  101: {
    "introduccion-unidad-1": {
      url: "introduccion-unidad-1",
      title: "Introducción a la unidad",
      body: "<p>Bienvenidos a la <strong>Unidad 1</strong>.</p><script>alert('xss')</script>",
      updated_at: "2026-09-22T12:00:00Z",
      html_url: `${MODULO7_ORIGIN}/courses/101/pages/introduccion-unidad-1`,
    },
  },
};

export const fixtureFrontPagesByCourse: Record<number, CanvasPage> = {
  101: {
    url: "inicio",
    title: "Bienvenidos a Ingeniería de Software II",
    body: `<p><img src="${MODULO7_ORIGIN}/images/courses/101-cover.jpg" alt="Portada Ingeniería de Software II" /></p><p>En esta materia exploraremos arquitectura limpia, pruebas automatizadas y despliegue continuo.</p><p>Revisa los módulos cada semana antes de la clase.</p>`,
    updated_at: "2026-09-15T10:00:00Z",
    html_url: `${MODULO7_ORIGIN}/courses/101/pages/inicio`,
  },
};

export const fixtureAnnouncementsByCourse: Record<number, CanvasAnnouncement[]> = {
  101: [
    {
      id: 3001,
      title: "Cambio de horario laboratorio",
      message: "<p>El laboratorio del jueves se mueve a las 2:00 PM.</p>",
      posted_at: "2026-11-20T15:00:00Z",
      html_url: `${MODULO7_ORIGIN}/courses/101/discussion_topics/3001`,
      author: {
        display_name: "Prof. Carlos Méndez",
      },
    },
  ],
};

export const fixtureAssignmentsByCourse: Record<number, CanvasAssignment[]> = {
  101: [
    {
      id: 9001,
      course_id: 101,
      name: "Entrega 1: Documento de Requisitos",
      description: "<p>Subir el documento SRS en formato PDF.</p>",
      due_at: "2026-12-05T03:59:00Z",
      points_possible: 100,
      grading_type: "points",
      submission_types: ["online_upload"],
      html_url: `${MODULO7_ORIGIN}/courses/101/assignments/9001`,
      updated_at: "2026-11-15T18:30:00Z",
      published: true,
      submission: {
        id: 77001,
        assignment_id: 9001,
        score: 87.5,
        grade: "87.5",
        graded_at: "2026-11-25T20:00:00Z",
        submitted_at: "2026-11-24T22:00:00Z",
        workflow_state: "graded",
      },
      score_statistics: {
        min: 45,
        max: 98,
        mean: 76,
        lower_q: 65,
        median: 78,
        upper_q: 88,
      },
    },
    {
      id: 9002,
      course_id: 101,
      name: "Parcial 1 (Supervisado)",
      description: "<p>Evaluación supervisada en plataforma oficial.</p>",
      due_at: "2026-12-10T18:00:00Z",
      points_possible: 20,
      grading_type: "points",
      submission_types: ["online_quiz"],
      is_quiz_assignment: true,
      quiz_id: 7001,
      html_url: `${MODULO7_ORIGIN}/courses/101/quizzes/7001`,
      updated_at: "2026-11-18T12:00:00Z",
      published: true,
    },
  ],
  102: [
    {
      id: 9101,
      course_id: 102,
      name: "Laboratorio Raft",
      description: "<p>Implementar elección de líder.</p>",
      due_at: "2026-12-08T03:59:00Z",
      points_possible: 0,
      grading_type: "pass_fail",
      submission_types: ["online_url"],
      html_url: `${MODULO7_ORIGIN}/courses/102/assignments/9101`,
      updated_at: "2026-11-21T09:00:00Z",
      published: true,
    },
  ],
};

export const fixtureTabsByCourse: Record<number, CanvasCourseTab[]> = {
  101: [
    { id: "home", label: "Página de inicio", type: "internal", position: 1, visibility: "public" },
    { id: "modules", label: "Módulos", type: "internal", position: 2, visibility: "members" },
    {
      id: "announcements",
      label: "Anuncios",
      type: "internal",
      position: 3,
      visibility: "members",
    },
    {
      id: "syllabus",
      label: "Programa del curso",
      type: "internal",
      position: 4,
      visibility: "members",
    },
    { id: "people", label: "Personas", type: "internal", position: 5, visibility: "members" },
    {
      id: "conferences",
      label: "Conferencias",
      type: "internal",
      position: 6,
      visibility: "members",
      full_url: `${MODULO7_ORIGIN}/courses/101/conferences`,
    },
    { id: "grades", label: "Calificaciones", type: "internal", position: 7, visibility: "members" },
  ],
  102: [
    { id: "home", label: "Página de inicio", type: "internal", position: 1, visibility: "public" },
    { id: "modules", label: "Módulos", type: "internal", position: 2, visibility: "members" },
    {
      id: "announcements",
      label: "Anuncios",
      type: "internal",
      position: 3,
      visibility: "members",
      hidden: true,
    },
    {
      id: "people",
      label: "Personas",
      type: "internal",
      position: 4,
      visibility: "admins",
    },
  ],
};

export const fixturePeopleByCourse: Record<number, CanvasCourseUser[]> = {
  101: [
    {
      id: 50001,
      name: "Prof. Carlos Méndez",
      short_name: "Carlos Méndez",
      avatar_url: `${MODULO7_ORIGIN}/images/users/50001-avatar.png`,
      enrollments: [{ type: "TeacherEnrollment", role: "TeacherEnrollment" }],
    },
    {
      id: 40123,
      name: "Andrea Pérez",
      short_name: "Andrea",
      avatar_url: `${MODULO7_ORIGIN}/images/users/40123-avatar.png`,
      enrollments: [{ type: "StudentEnrollment", role: "StudentEnrollment" }],
    },
  ],
};

export const fixtureConferencesByCourse: Record<number, CanvasConference[]> = {
  101: [
    {
      id: 8801,
      title: "Clase en vivo: Arquitectura Limpia",
      conference_type: "BigBlueButton",
      description: "Sesión síncrona de repaso y dudas de la Unidad 1.",
      duration: 60,
      started_at: "2026-11-26T18:00:00Z",
      ended_at: null,
      join_url: `${MODULO7_ORIGIN}/courses/101/conferences/8801/join`,
    },
  ],
};
