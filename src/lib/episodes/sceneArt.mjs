const W = 1080;
const H = 1920;
const ESCAPE = /[&<>"']/g;

function escapeText(value) {
  return String(value).replace(ESCAPE, (char) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[char]);
}

function validColor(value, fallback) {
  return /^#[0-9a-f]{6}$/i.test(value ?? "") ? value : fallback;
}

function kindForScene(scene) {
  const text = [scene?.metadata?.setting, scene?.metadata?.timePeriod, scene?.visualDescription, scene?.imagePrompt].join(" ").toLowerCase();
  if (/archive|\bdocument(?:s)?\b|inquiry|record|map|chart|table|cabin|paper|letter|investigat|ledger|barrel|compass/.test(text)) return "archive";
  if (/mountain|ridge|cliff|rock|hill|valley|summit|snow|canyon|rope descent/.test(text)) return "mountain";
  if (/ship|brig|boat|sail|ocean|sea\b|atlantic|wave|harbor|maritime|nautical|vessel|deck|cargo|water/.test(text)) return "maritime";
  if (/city|street|building|station|village|town|factory|bridge|urban/.test(text)) return "city";
  if (/portrait|family|captain|person|people|soldier|sailor|researcher|crew|witness/.test(text)) return "portrait";
  return scene?.metadata?.shotType === "detail" || scene?.metadata?.shotType === "close-up" ? "artifact" : "landscape";
}

function baseLayer(kind, colors, seed, scene) {
  const [ink, deep, light, accent] = colors;
  const horizon = 920 + (seed % 4) * 75;
  const definitions = `<defs>
    <linearGradient id="sky" x2="0" y2="1"><stop stop-color="${deep}"/><stop offset=".62" stop-color="${ink}"/><stop offset="1" stop-color="${light}"/></linearGradient>
    <linearGradient id="mist" x2="0" y2="1"><stop stop-color="${light}" stop-opacity="0"/><stop offset="1" stop-color="${light}" stop-opacity=".44"/></linearGradient>
    <radialGradient id="sun"><stop stop-color="${light}" stop-opacity=".95"/><stop offset="1" stop-color="${accent}" stop-opacity="0"/></radialGradient>
    <filter id="soft"><feGaussianBlur stdDeviation="28"/></filter>
    <pattern id="grain" width="72" height="72" patternUnits="userSpaceOnUse"><circle cx="11" cy="19" r="1.3" fill="${light}" opacity=".16"/><circle cx="51" cy="54" r="1" fill="${light}" opacity=".12"/></pattern>
  </defs><rect width="1080" height="1920" fill="url(#sky)"/>
  <circle cx="${650 + (seed % 4) * 65}" cy="${410 + (seed % 3) * 75}" r="250" fill="url(#sun)" filter="url(#soft)"/>
  <path d="M0 ${horizon - 130} Q250 ${horizon - 210} 500 ${horizon - 95} T1080 ${horizon - 160} V${horizon + 140} H0Z" fill="${light}" opacity=".12"/>
  <rect y="${horizon - 110}" width="1080" height="360" fill="url(#mist)"/>
  <rect width="1080" height="1920" fill="url(#grain)" opacity=".55"/>`;
  let scenery = "";
  if (kind === "maritime") {
    scenery = `<path d="M0 ${horizon + 60} Q140 ${horizon + 16} 270 ${horizon + 60} T540 ${horizon + 60} T810 ${horizon + 60} T1080 ${horizon + 60} V1920 H0Z" fill="${deep}" opacity=".76"/>
      <path d="M0 ${horizon + 185} Q170 ${horizon + 125} 340 ${horizon + 185} T680 ${horizon + 185} T1080 ${horizon + 185}" fill="none" stroke="${light}" stroke-opacity=".25" stroke-width="12"/>
      <path d="M0 ${horizon + 360} Q170 ${horizon + 300} 340 ${horizon + 360} T680 ${horizon + 360} T1080 ${horizon + 360}" fill="none" stroke="${accent}" stroke-opacity=".24" stroke-width="8"/>`;
  } else if (kind === "mountain" || kind === "landscape") {
    scenery = `<path d="M0 ${horizon + 120} L175 ${horizon - 70} 320 ${horizon + 40} 535 ${horizon - 255} 770 ${horizon + 68} 930 ${horizon - 80} 1080 ${horizon + 30} V1920 H0Z" fill="${ink}" opacity=".66"/>
      <path d="M0 ${horizon + 250} Q260 ${horizon + 65} 480 ${horizon + 245} T900 ${horizon + 160} T1080 ${horizon + 240} V1920 H0Z" fill="${deep}" opacity=".9"/>
      <path d="M0 ${horizon + 510} Q250 ${horizon + 420} 480 ${horizon + 530} T960 ${horizon + 470} T1080 ${horizon + 520} V1920 H0Z" fill="${ink}"/>`;
  } else if (kind === "archive") {
    scenery = `<path d="M0 250 H1080 V${horizon + 400} H0Z" fill="${ink}" opacity=".55"/><path d="M110 330 V${horizon + 260} M350 330 V${horizon + 260} M590 330 V${horizon + 260} M830 330 V${horizon + 260}" stroke="${accent}" stroke-opacity=".42" stroke-width="18"/>
      <path d="M0 ${horizon + 410} H1080 V1920 H0Z" fill="${deep}" opacity=".86"/><path d="M0 ${horizon + 410} Q540 ${horizon + 275} 1080 ${horizon + 410}" fill="none" stroke="${light}" stroke-opacity=".24" stroke-width="12"/>`;
  } else if (kind === "city") {
    scenery = Array.from({ length: 9 }, (_, i) => {
      const x = i * 130 - 20;
      const height = 210 + ((i * 97 + seed * 31) % 380);
      return `<rect x="${x}" y="${horizon - height}" width="112" height="${height + 590}" fill="${i % 2 ? deep : ink}" opacity=".85"/><path d="M${x + 21} ${horizon - height + 55}v340 M${x + 58} ${horizon - height + 55}v340 M${x + 91} ${horizon - height + 55}v340" stroke="${light}" stroke-opacity=".24" stroke-width="12"/>`;
    }).join("");
  } else {
    scenery = `<path d="M0 ${horizon + 120} Q230 ${horizon - 15} 445 ${horizon + 105} T860 ${horizon + 45} T1080 ${horizon + 100} V1920 H0Z" fill="${deep}" opacity=".82"/>`;
  }
  const caption = `<title>${escapeText(scene?.metadata?.setting ?? `Scene ${seed}`)}</title>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${definitions}${scenery}<rect width="1080" height="1920" fill="url(#grain)" opacity=".25"/>${caption}</svg>`;
}

function subjectLayer(kind, colors, seed) {
  const [ink, deep, light, accent] = colors;
  const x = 370 + (seed % 5) * 72;
  if (kind === "maritime") return `<g fill="${ink}" stroke="${deep}" stroke-width="18" stroke-linejoin="round">
    <path d="M170 1020 Q540 1105 940 1000 L830 1230 Q560 1295 285 1220Z"/>
    <path d="M525 440 V1000 M540 470 L790 900 H545Z" fill="${light}" fill-opacity=".78"/><path d="M492 560 L288 944 H500Z" fill="${accent}" fill-opacity=".88"/>
    <path d="M505 760 H810 L855 900 H495Z" fill="${deep}"/><circle cx="585" cy="825" r="22" fill="${light}"/><circle cx="675" cy="825" r="22" fill="${light}"/><circle cx="765" cy="825" r="22" fill="${light}"/>
    <path d="M520 445 H635 L615 485 H520Z" fill="${accent}"/><path d="M180 1270 Q360 1210 540 1270 T900 1270" fill="none" stroke="${light}" stroke-opacity=".6" stroke-width="13"/></g>`;
  if (kind === "mountain") return `<g fill="${deep}" stroke="${ink}" stroke-width="18" stroke-linejoin="round"><path d="M0 1310 L220 830 390 1150 650 660 1080 1360 V1920 H0Z"/><path d="M570 820 L650 660 760 925 660 885Z" fill="${light}" stroke="none"/><path d="M275 1200 Q320 1060 350 1190 L375 1315 H250Z" fill="${accent}" stroke="${light}" stroke-width="12"/><path d="M340 1230 L520 1020" fill="none" stroke="${light}" stroke-width="12" stroke-dasharray="16 18"/></g>`;
  if (kind === "archive") return `<g><path d="M90 1250 L530 1000 1000 1250 V1540 H90Z" fill="${ink}" stroke="${accent}" stroke-width="20"/><path d="M180 1215 L540 1050 910 1215" fill="none" stroke="${light}" stroke-opacity=".8" stroke-width="12"/><rect x="260" y="1165" width="545" height="300" rx="14" fill="${light}" transform="rotate(-5 530 1300)"/><path d="M340 1240 H730 M330 1300 H710 M350 1360 H640" stroke="${deep}" stroke-opacity=".55" stroke-width="17"/><circle cx="830" cy="830" r="96" fill="${accent}" fill-opacity=".58"/><path d="M830 830 L830 730 M830 830 L900 880" stroke="${light}" stroke-width="15"/></g>`;
  if (kind === "city") return `<g fill="${ink}" stroke="${accent}" stroke-width="12"><path d="M180 1120 H410 V1570 H180Z M430 920 H670 V1570 H430Z M690 1070 H920 V1570 H690Z"/><path d="M480 920 L550 800 620 920Z" fill="${light}"/><path d="M225 1190 H270 V1260 H225Z M320 1190 H365 V1260 H320Z M480 1010 H525 V1080 H480Z M575 1010 H620 V1080 H575Z M740 1150 H785 V1220 H740Z M835 1150 H880 V1220 H835Z" fill="${light}"/></g>`;
  if (kind === "portrait") return `<g><circle cx="${x}" cy="810" r="150" fill="${accent}" fill-opacity=".68"/><path d="M${x - 190} 1450 Q${x - 180} 980 ${x} 1010 Q${x + 190} 980 ${x + 210} 1450Z" fill="${ink}" stroke="${light}" stroke-opacity=".6" stroke-width="16"/><path d="M${x - 115} 810 Q${x} 910 ${x + 115} 810" fill="none" stroke="${light}" stroke-opacity=".8" stroke-width="13"/><path d="M${x - 120} 1480 L${x - 235} 1690 M${x + 130} 1475 L${x + 230} 1690" stroke="${deep}" stroke-width="28"/></g>`;
  return `<g><ellipse cx="540" cy="1320" rx="320" ry="155" fill="${deep}" stroke="${accent}" stroke-width="18"/><circle cx="540" cy="1300" r="125" fill="none" stroke="${light}" stroke-width="16"/><path d="M540 1160 V1440 M400 1300 H680 M440 1200 L640 1400 M640 1200 L440 1400" stroke="${accent}" stroke-width="13"/><circle cx="540" cy="1300" r="26" fill="${light}"/></g>`;
}

function foregroundLayer(kind, colors, seed) {
  const [ink, deep, light, accent] = colors;
  if (kind === "maritime") return `<g fill="none" stroke="${light}" stroke-opacity=".42" stroke-width="14"><path d="M-30 ${1500 + seed * 6} Q180 ${1450 + seed * 6} 360 ${1500 + seed * 6} T750 ${1500 + seed * 6} T1120 ${1500 + seed * 6}"/><path d="M-50 1660 Q170 1600 390 1660 T830 1660 T1130 1660" stroke="${accent}" stroke-opacity=".5"/><path d="M-80 1810 Q170 1750 410 1810 T850 1810 T1140 1810"/></g>`;
  if (kind === "mountain" || kind === "landscape") return `<path d="M0 1660 Q230 1530 440 1665 T850 1630 T1080 1690 V1920 H0Z" fill="${ink}" opacity=".82"/><g fill="${light}" opacity=".55">${Array.from({ length: 18 }, (_, i) => `<circle cx="${(i * 173 + seed * 47) % 1080}" cy="${1470 + (i * 97) % 360}" r="${5 + (i % 4) * 3}"/>`).join("")}</g>`;
  if (kind === "archive") return `<path d="M0 1600 Q540 1500 1080 1600 V1920 H0Z" fill="${ink}" opacity=".55"/><path d="M100 1760 H980 M155 1825 H830" stroke="${light}" stroke-opacity=".25" stroke-width="12"/>`;
  return `<path d="M0 1660 Q250 1570 480 1660 T900 1640 T1080 1680 V1920 H0Z" fill="${deep}" opacity=".58"/><g fill="${light}" opacity=".48">${Array.from({ length: 12 }, (_, i) => `<circle cx="${(i * 211 + seed * 59) % 1080}" cy="${1510 + (i * 131) % 350}" r="${4 + (i % 5) * 2}"/>`).join("")}</g>`;
}

export function classifyEpisodeScene(scene) {
  return kindForScene(scene);
}

export function createEpisodeSceneSvgLayers(scene, styleProfile, seed = scene?.order ?? 1) {
  const palette = Array.isArray(styleProfile?.palette) ? styleProfile.palette : [];
  const colors = [
    validColor(palette[0], "#172A3A"),
    validColor(palette[1], "#38556B"),
    validColor(palette[2], "#D9C8A6"),
    validColor(palette[3], "#B86945"),
  ];
  const kind = kindForScene(scene);
  const wrap = (inner) => `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">${inner}</svg>`;
  return {
    kind,
    background: wrap(baseLayer(kind, colors, Math.abs(Number(seed) || 1), scene)),
    subject: wrap(subjectLayer(kind, colors, Math.abs(Number(seed) || 1))),
    foreground: wrap(foregroundLayer(kind, colors, Math.abs(Number(seed) || 1))),
  };
}

export function sceneSvgDataUrl(svg) {
  return `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
}
