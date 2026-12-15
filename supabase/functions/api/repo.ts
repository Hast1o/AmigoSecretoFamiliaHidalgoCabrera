export type EventRow = {
  id: string;
  slug: string;
  name: string;
  price_text: string;
  suggestions_count: number;
  exchange_date: string | null;
  password_hash: string;
  /** Contraseña de organizador. null en eventos creados antes de existir. */
  admin_password_hash: string | null;
  status: "open" | "drawn";
  created_at: string;
};
export type ParticipantRow = {
  id: string;
  event_id: string;
  name: string;
  email: string;
  ideas: string[];
};
export type AssignmentRow = {
  event_id: string;
  giver_id: string;
  receiver_id: string;
  emailed_at: string | null;
};

/** Acceso a datos. Implementado con Supabase (supabaseRepo.ts) y en memoria para pruebas. */
export interface Repo {
  getEventBySlug(slug: string): Promise<EventRow | null>;
  getEventById(id: string): Promise<EventRow | null>;
  createEvent(row: Omit<EventRow, "id" | "status" | "created_at">): Promise<EventRow>;
  listParticipants(eventId: string): Promise<ParticipantRow[]>;
  getParticipant(id: string): Promise<ParticipantRow | null>;
  /** Inserta o actualiza por (event_id, email normalizado). Devuelve true si actualizó. */
  upsertParticipant(eventId: string, p: { name: string; email: string; ideas: string[] }): Promise<boolean>;
  deleteParticipant(id: string): Promise<void>;
  /** Atómico: false si el evento ya estaba sorteado. */
  performDraw(eventId: string, pairs: { giver_id: string; receiver_id: string }[]): Promise<boolean>;
  listAssignments(eventId: string): Promise<AssignmentRow[]>;
  markEmailed(eventId: string, giverId: string, error: string | null): Promise<void>;
}
