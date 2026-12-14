import { createClient } from "npm:@supabase/supabase-js@2";
import type { AssignmentRow, EventRow, ParticipantRow, Repo } from "./repo.ts";

function check<T>(r: { data: T; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message);
  return r.data;
}

export function supabaseRepo(url: string, serviceKey: string): Repo {
  const db = createClient(url, serviceKey, { auth: { persistSession: false } });
  return {
    async getEventBySlug(slug) {
      return check(await db.from("events").select("*").eq("slug", slug).maybeSingle()) as EventRow | null;
    },
    async getEventById(id) {
      return check(await db.from("events").select("*").eq("id", id).maybeSingle()) as EventRow | null;
    },
    async listEvents() {
      return check(await db.from("events").select("*").order("created_at", { ascending: false })) as EventRow[];
    },
    async createEvent(row) {
      return check(await db.from("events").insert(row).select("*").single()) as EventRow;
    },
    async listParticipants(eventId) {
      return check(
        await db.from("participants").select("id,event_id,name,email,ideas").eq("event_id", eventId)
          .order("created_at"),
      ) as ParticipantRow[];
    },
    async getParticipant(id) {
      return check(
        await db.from("participants").select("id,event_id,name,email,ideas").eq("id", id).maybeSingle(),
      ) as ParticipantRow | null;
    },
    async upsertParticipant(eventId, p) {
      const existing = check(
        await db.from("participants").select("id").eq("event_id", eventId).eq("email", p.email).maybeSingle(),
      ) as { id: string } | null;
      if (existing) {
        check(
          await db.from("participants").update({ ...p, updated_at: new Date().toISOString() }).eq("id", existing.id),
        );
        return true;
      }
      check(await db.from("participants").insert({ event_id: eventId, ...p }));
      return false;
    },
    async deleteParticipant(id) {
      check(await db.from("participants").delete().eq("id", id));
    },
    async performDraw(eventId, pairs) {
      return check(await db.rpc("perform_draw", { p_event_id: eventId, p_pairs: pairs })) as boolean;
    },
    async listAssignments(eventId) {
      return check(
        await db.from("assignments").select("event_id,giver_id,receiver_id,emailed_at").eq("event_id", eventId),
      ) as AssignmentRow[];
    },
    async markEmailed(eventId, giverId, error) {
      check(
        await db.from("assignments")
          .update(error ? { email_error: error } : { emailed_at: new Date().toISOString(), email_error: null })
          .eq("event_id", eventId).eq("giver_id", giverId),
      );
    },
  };
}
