import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_SERVICE_ROLE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
const FOOTBALL_DATA_TOKEN = process.env.FOOTBALL_DATA_TOKEN;
const COMPETITIONS =
  process.env.COMPETITIONS || "SA,CL,PL,PD,FL1,BL1,DED,PPL,ELC,WC";
const DAYS_AHEAD = Number(process.env.DAYS_AHEAD || "10");

if (!SUPABASE_URL || !SUPABASE_SERVICE_ROLE_KEY || !FOOTBALL_DATA_TOKEN) {
  console.error("Mancano una o più variabili d'ambiente.");
  process.exit(1);
}

const supabase = createClient(SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY);

function formatDateYMD(dateObj) {
  return dateObj.toISOString().slice(0, 10);
}

function mapMatchBucket(status) {
  if (status === "IN_PLAY" || status === "PAUSED") {
    return "LIVE";
  }
  if (status === "SCHEDULED" || status === "TIMED") {
    return "PRE_PARTITA";
  }
  return "ALTRO";
}

async function run() {
  const now = new Date();
  const dateFrom = formatDateYMD(now);
  const envDateTo = process.env.DATE_TO || "2027-05-31";
  const maxDateTo = formatDateYMD(
    new Date(now.getTime() + DAYS_AHEAD * 24 * 60 * 60 * 1000)
  );
  const dateTo = envDateTo < maxDateTo ? envDateTo : maxDateTo;

  const url = `https://api.football-data.org/v4/matches?competitions=${encodeURIComponent(
    COMPETITIONS
  )}&dateFrom=${dateFrom}&dateTo=${dateTo}`;

  const res = await fetch(url, {
    headers: { "X-Auth-Token": FOOTBALL_DATA_TOKEN }
  });

  if (!res.ok) {
    const body = await res.text();
    throw new Error(
      `Errore API football-data.org: ${res.status} - ${body.slice(0, 300)}`
    );
  }

  const data = await res.json();
  const matches = Array.isArray(data.matches) ? data.matches : [];

  const rows = matches
    .filter((m) =>
      ["IN_PLAY", "PAUSED", "SCHEDULED", "TIMED"].includes(m.status)
    )
    .map((m) => ({
      external_id: String(m.id),
      competition_code: m.competition?.code || "GEN",
      league: m.competition?.name || "Campionato",
      home_team: m.homeTeam?.shortName || m.homeTeam?.name || "Casa",
      away_team: m.awayTeam?.shortName || m.awayTeam?.name || "Trasferta",
      kickoff_at: m.utcDate,
      status: mapMatchBucket(m.status),
      home_score: m.score?.fullTime?.home ?? 0,
      away_score: m.score?.fullTime?.away ?? 0,
      updated_at: new Date().toISOString()
    }));

  if (rows.length > 0) {
    const { error } = await supabase
      .from("fixtures_feed")
      .upsert(rows, { onConflict: "external_id" });
    if (error) throw error;
  }

  console.log(
    `Sincronizzate ${rows.length} partite dal ${dateFrom} al ${dateTo}.`
  );
}

run().catch((err) => {
  console.error(err.message);
  process.exit(1);
});
