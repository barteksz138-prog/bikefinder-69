import { DISCORD_API } from "../lib/discord-bot.js";

const { DISCORD_APPLICATION_ID, DISCORD_GUILD_ID, DISCORD_BOT_TOKEN } = process.env;
if (![DISCORD_APPLICATION_ID, DISCORD_GUILD_ID].every((id) => /^\d{17,20}$/.test(id ?? "")) || !DISCORD_BOT_TOKEN) {
  throw new Error("Ustaw DISCORD_APPLICATION_ID, DISCORD_GUILD_ID i DISCORD_BOT_TOKEN.");
}

const response = await fetch(DISCORD_API + "/applications/" + DISCORD_APPLICATION_ID
    + "/guilds/" + DISCORD_GUILD_ID + "/commands", {
  method: "POST",
  headers: { Authorization: "Bot " + DISCORD_BOT_TOKEN, "Content-Type": "application/json" },
  body: JSON.stringify({
    name: "panel",
    description: "Wyświetl panel Bike Finder 68 w tym kanale",
    type: 1,
    default_member_permissions: "32",
  }),
  signal: AbortSignal.timeout(8000),
});
if (!response.ok) throw new Error("Nie udało się zarejestrować /panel: HTTP " + response.status);
console.log("Zarejestrowano /panel.");
