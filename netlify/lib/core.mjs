// Storage-agnostic playbook logic. `store` is a Netlify Blobs store (or a test double with the same methods).
// Layout: "index" = { rev, order:[teamId] }, "team/<id>" = { id, name, plays:[...] }.
const fail = (status, message) => Object.assign(new Error(message), { status });
const okId = (v) => typeof v === "string" && /^[a-z0-9-]{1,60}$/i.test(v);
const okName = (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 80;
const MAX_TEAMS = 30, MAX_PLAYS = 80, MAX_PLAY_BYTES = 60000;

function checkPlay(p) {
  if (!p || !okId(p.id) || !okName(p.name)) throw fail(400, "Play needs an id and a name.");
  if (!["off", "def", "press"].includes(p.cat)) throw fail(400, "Unknown play category.");
  if (typeof p.pos !== "object" || !Array.isArray(p.steps)) throw fail(400, "Play is missing its positions or steps.");
  if (JSON.stringify(p).length > MAX_PLAY_BYTES) throw fail(413, "That play is too large to save.");
  return p;
}
function checkTeam(t) {
  if (!t || !okId(t.id) || !okName(t.name)) throw fail(400, "Team needs an id and a name.");
  const plays = Array.isArray(t.plays) ? t.plays.map(checkPlay) : [];
  if (plays.length > MAX_PLAYS) throw fail(413, "Too many plays for one team.");
  return { id: t.id, name: t.name.trim(), plays };
}

export async function readDb(store) {
  const idx = await store.get("index", { type: "json" });
  if (!idx) return { rev: 0, teams: null };
  const teams = [];
  for (const id of idx.order) {
    const t = await store.get("team/" + id, { type: "json" });
    if (t) teams.push(t);
  }
  return { rev: idx.rev, teams };
}

// Read a team, change it, and write it back only if nobody else wrote in between.
async function mutateTeam(store, id, change) {
  if (!okId(id)) throw fail(400, "Bad team id.");
  for (let attempt = 0; attempt < 4; attempt++) {
    const entry = await store.getWithMetadata("team/" + id, { type: "json" });
    if (!entry) throw fail(404, "That team no longer exists.");
    const team = entry.data;
    change(team);
    const res = await store.setJSON("team/" + id, team, { onlyIfMatch: entry.etag });
    if (!res || res.modified !== false) return;
  }
  throw fail(409, "Someone else is saving right now. Try again.");
}

export async function applyOp(store, body) {
  const op = body && body.op;
  if (!op || typeof op.type !== "string") throw fail(400, "Bad request.");
  let idx = await store.get("index", { type: "json" });
  if (!idx) {
    // First coach action ever: start the store from the built-in playbook the page sent along.
    idx = { rev: 0, order: [] };
    for (const raw of Array.isArray(body.init) ? body.init.slice(0, MAX_TEAMS) : []) {
      const t = checkTeam(raw);
      await store.setJSON("team/" + t.id, t);
      idx.order.push(t.id);
    }
  }
  switch (op.type) {
    case "ping":
      break;
    case "saveTeam": {
      const t = op.team;
      if (!t || !okId(t.id) || !okName(t.name)) throw fail(400, "Team needs a name.");
      const existing = await store.get("team/" + t.id, { type: "json" });
      if (!existing && idx.order.length >= MAX_TEAMS) throw fail(413, "Too many teams.");
      await store.setJSON("team/" + t.id, { id: t.id, name: t.name.trim(), plays: existing ? existing.plays : [] });
      if (!idx.order.includes(t.id)) idx.order.push(t.id);
      break;
    }
    case "deleteTeam":
      if (!okId(op.id)) throw fail(400, "Bad team id.");
      await store.delete("team/" + op.id);
      idx.order = idx.order.filter((x) => x !== op.id);
      break;
    case "savePlay": {
      const play = checkPlay(op.play);
      await mutateTeam(store, op.teamId, (team) => {
        const i = team.plays.findIndex((p) => p.id === play.id);
        if (i >= 0) team.plays[i] = play;
        else if (team.plays.length >= MAX_PLAYS) throw fail(413, "Too many plays for one team.");
        else team.plays.push(play);
      });
      break;
    }
    case "deletePlay":
      await mutateTeam(store, op.teamId, (team) => {
        team.plays = team.plays.filter((p) => p.id !== op.id);
      });
      break;
    default:
      throw fail(400, "Unknown action.");
  }
  idx.rev++;
  await store.setJSON("index", idx);
  return readDb(store);
}
