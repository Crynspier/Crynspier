import fs from 'node:fs';
import path from 'node:path';

/**
 * Generates an original 52-week Obsidian Acoustic Contribution Waveform SVG
 * from GitHub's GraphQL contributionCalendar (logarithmic dB scaling + CSS playhead sweep).
 * Zero external dependencies — runs locally or in GitHub Actions with GITHUB_TOKEN.
 */

const LOGIN = process.env.GITHUB_USER || 'Crynspier';
const TOKEN = process.env.GITHUB_TOKEN || '';

async function fetchCalendar() {
  if (process.env.CALENDAR_JSON) {
    return JSON.parse(process.env.CALENDAR_JSON);
  }
  if (!TOKEN) {
    throw new Error('GITHUB_TOKEN (or CALENDAR_JSON) is required');
  }
  const query = `query($login:String!){
    user(login:$login){
      contributionsCollection {
        contributionCalendar {
          totalContributions
          weeks { contributionDays { contributionCount } }
        }
      }
    }
  }`;
  const res = await fetch('https://api.github.com/graphql', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'Content-Type': 'application/json',
      'User-Agent': 'crynspier-activity-wave',
    },
    body: JSON.stringify({ query, variables: { login: LOGIN } }),
  });
  if (!res.ok) {
    throw new Error(`GitHub GraphQL error: ${res.status}`);
  }
  const data = await res.json();
  const cal = data?.data?.user?.contributionsCollection?.contributionCalendar;
  if (!cal) {
    throw new Error('Missing contributionCalendar in GraphQL response');
  }
  return {
    total: cal.totalContributions,
    weeks: cal.weeks.map((w) => w.contributionDays.reduce((sum, d) => sum + d.contributionCount, 0)),
  };
}

function buildWaveSvg({ total, weeks }) {
  const count = weeks.length;
  const maxWeek = Math.max(1, ...weeks);
  const logMax = Math.log1p(maxWeek);

  const width = 860;
  const height = 104;
  const left = 36;
  const right = 36;
  const centerY = 58;
  const maxHalfH = 26;
  const usableW = width - left - right;
  const step = usableW / Math.max(1, count);
  const barW = Math.max(4, Math.min(8, step * 0.56));

  const bars = weeks
    .map((val, i) => {
      const x = (left + i * step + (step - barW) / 2).toFixed(1);
      const norm = val > 0 ? Math.log1p(val) / logMax : 0;
      const halfH = val > 0 ? Math.max(4, Math.round(norm * maxHalfH)) : 1.5;
      const y = (centerY - halfH).toFixed(1);
      const h = (halfH * 2).toFixed(1);
      const fill = norm > 0.55 ? '#e59348' : val > 0 ? '#cfd6e4' : '#242b3a';
      const opacity = val > 0 ? (0.45 + 0.52 * norm).toFixed(2) : '0.85';
      return `  <rect x="${x}" y="${y}" width="${barW.toFixed(1)}" height="${h}" rx="2" fill="${fill}" fill-opacity="${opacity}"/>`;
    })
    .join('\n');

  const today = new Date().toISOString().slice(0, 10);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${width} ${height}" width="100%" role="img" aria-label="52-week acoustic contribution waveform: ${total} contributions">
  <defs>
    <linearGradient id="scanGrad" x1="0" y1="0" x2="1" y2="0">
      <stop offset="0%" stop-color="#e59348" stop-opacity="0"/>
      <stop offset="50%" stop-color="#e59348" stop-opacity="0.28"/>
      <stop offset="100%" stop-color="#e59348" stop-opacity="0"/>
    </linearGradient>
    <clipPath id="waveClip">
      <rect x="${left}" y="28" width="${usableW}" height="60" rx="4"/>
    </clipPath>
  </defs>
  <style>
    .mono { font: 400 10.5px ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace; fill: #8792a7; letter-spacing: 0.05em; }
    .val { fill: #e59348; }
    .scan { animation: sweep 9s linear infinite; }
    @keyframes sweep {
      0% { transform: translateX(-110px); }
      100% { transform: translateX(${usableW + 110}px); }
    }
    @media (prefers-reduced-motion: reduce) {
      .scan { animation: none !important; opacity: 0; }
    }
  </style>

  <rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="10" fill="#0b0e14" stroke="#242b3a" stroke-width="1.2"/>
  <text x="${left}" y="22" class="mono">52-WEEK COMMIT WAVEFORM · LOG SCALE</text>
  <text x="${width - right}" y="22" text-anchor="end" class="mono"><tspan class="val">${total}</tspan> CONTRIBUTIONS · SYNCED ${today}</text>

  <line x1="${left}" y1="${centerY}" x2="${width - right}" y2="${centerY}" stroke="#1c2230" stroke-width="1"/>

  <g clip-path="url(#waveClip)">
${bars}
    <rect class="scan" x="${left}" y="28" width="90" height="60" fill="url(#scanGrad)"/>
  </g>
</svg>
`;
}

const cal = await fetchCalendar();
const svg = buildWaveSvg(cal);
const outPath = path.resolve(process.cwd(), 'assets/activity-wave.svg');
fs.mkdirSync(path.dirname(outPath), { recursive: true });
fs.writeFileSync(outPath, svg, 'utf8');
console.log(`Wrote ${outPath} (${cal.total} contributions across ${cal.weeks.length} weeks)`);
