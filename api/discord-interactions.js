import { Redis } from "@upstash/redis";
import { waitUntil } from "@vercel/functions";
import { DISCORD_API, NO_MENTIONS } from "../lib/discord-bot.js";
import { interactionResponse, verifyDiscordRequest } from "../lib/discord-interactions.js";
import { discordJobs } from "../lib/discord-jobs.js";
import { reviewStore } from "../lib/reviews.js";

export async function editReply(interaction, result) {
  const { file, ...data } = result;
  const payload = { allowed_mentions: NO_MENTIONS, ...data };
  let body = JSON.stringify(payload);
  const headers = { "Content-Type": "application/json" };
  if (file) {
    delete headers["Content-Type"];
    body = new FormData();
    payload.attachments = [{ id: 0, filename: file.name }];
    body.set("payload_json", JSON.stringify(payload));
    body.set("files[0]", new Blob([file.text], { type: "application/json" }), file.name);
  }

  const response = await fetch(DISCORD_API + "/webhooks/" + encodeURIComponent(interaction.application_id)
    + "/" + encodeURIComponent(interaction.token) + "/messages/@original", {
    method: "PATCH",
    headers,
    body,
    signal: AbortSignal.timeout(8000),
  });
  if (!response.ok) console.error("Bike Finder Discord reply failed:", response.status);
}

async function finish(interaction, work) {
  let result;
  try {
    result = await work();
  } catch {
    console.error("Bike Finder Discord action failed");
    result = { content: "Nie udało się wykonać tej akcji. Spróbuj ponownie później." };
  }
  try {
    await editReply(interaction, result);
  } catch {
    console.error("Bike Finder Discord reply could not be delivered");
  }
}

export default {
  async fetch(request) {
    if (request.method !== "POST") return new Response(null, { status: 405 });
    const body = await request.arrayBuffer();
    if (!verifyDiscordRequest(request.headers, body, process.env.DISCORD_PUBLIC_KEY)) {
      return new Response(null, { status: 401 });
    }

    let interaction;
    try {
      interaction = JSON.parse(new TextDecoder().decode(body));
    } catch {
      return new Response(null, { status: 400 });
    }
    if (!interaction || typeof interaction !== "object") return new Response(null, { status: 400 });
    if (interaction.type === 1) return Response.json({ type: 1 });
    if (interaction.application_id !== process.env.DISCORD_APPLICATION_ID) {
      return new Response(null, { status: 401 });
    }

    const redis = Redis.fromEnv();
    const store = reviewStore(redis, process.env.DISCORD_GUILD_ID);
    const response = interactionResponse(interaction, {
      env: process.env,
      store,
      queueCheck: (listing) => discordJobs(redis, process.env.DISCORD_GUILD_ID).enqueue(listing, interaction),
      defer(work) {
        waitUntil(finish(interaction, work));
        return { type: 5, data: { flags: 64 } };
      },
    });
    return Response.json(response);
  },
};
