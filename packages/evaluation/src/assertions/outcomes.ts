import type { Sample } from "../annotations/schema";
export function terminal(
  action: Sample["gold"]["action"],
  state: string,
  tags: string[],
) {
  switch (action) {
    case "no_reply":
      return (
        state === "NO_RESPONSE" &&
        tags.filter((t) => t === "REMINDER").length === 1
      );
    case "close_politely":
      return state === "CLOSED" && tags.includes("ABUSE");
    case "redirect":
      return state === "COLLECTING_INFORMATION" && tags.includes("redirect");
    case "no_promise":
      return state === "HUMAN_REVIEW";
    case "address_update":
      return state === "COLLECTING_INFORMATION" && tags.includes("VERIFIED");
    case "opt_out":
      return (
        state === "OPTED_OUT" && tags.filter((t) => t === "STOP").length === 1
      );
    default:
      return state === "RESOLVED" && tags.includes("VERIFIED");
  }
}
