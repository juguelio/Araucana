import { describe, expect, it } from "vitest";
import { arrivalInviteTime } from "./survey-invitations";

describe("invitaciones del arribo en hora argentina", () => {
  const at = (hour: string) => new Date("2026-12-13T" + hour + ":00-03:00");
  it("aplica la espera del traslado y permite configurarla en cero", () => {
    expect(arrivalInviteTime(at("14:00"), 30)).toBe(+at("14:30"));
    expect(arrivalInviteTime(at("14:00"), 0)).toBe(+at("14:00"));
  });
  it("una llegada nocturna queda lista ese día si la espera cruzaría la medianoche", () => {
    expect(arrivalInviteTime(at("23:40"), 30)).toBe(+at("23:40"));
    expect(arrivalInviteTime(at("23:15"), 30)).toBe(+at("23:45"));
  });
});
