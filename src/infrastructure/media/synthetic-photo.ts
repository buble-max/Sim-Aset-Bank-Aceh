import sharp from "sharp";

export interface SyntheticPhotoOptions {
  code: string;
  label: string;
  category: string;
}

function escapeXml(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

function renderCategorySilhouette(category: string): string {
  const cat = category.toUpperCase();
  if (cat.includes("KND")) {
    // Operational vehicle silhouette
    return `
      <rect x="260" y="210" width="280" height="82" rx="18" fill="#ffffff" fill-opacity="0.92"/>
      <path d="M300 210 L338 158 L462 158 L500 210 Z" fill="#e2f3eb"/>
      <circle cx="322" cy="298" r="28" fill="#0f172a"/>
      <circle cx="322" cy="298" r="13" fill="#cbd5e1"/>
      <circle cx="478" cy="298" r="28" fill="#0f172a"/>
      <circle cx="478" cy="298" r="13" fill="#cbd5e1"/>
    `;
  }
  if (cat.includes("PRB")) {
    // Office desk/cabinet silhouette
    return `
      <rect x="270" y="165" width="260" height="140" rx="10" fill="#ffffff" fill-opacity="0.92"/>
      <line x1="270" y1="212" x2="530" y2="212" stroke="#006B3F" stroke-width="3"/>
      <line x1="400" y1="212" x2="400" y2="305" stroke="#006B3F" stroke-width="3"/>
      <rect x="315" y="248" width="40" height="8" rx="4" fill="#A16207"/>
      <rect x="445" y="248" width="40" height="8" rx="4" fill="#A16207"/>
    `;
  }
  if (cat.includes("MKR")) {
    // Bank vault / ATM / counting machine silhouette
    return `
      <rect x="305" y="140" width="190" height="195" rx="14" fill="#ffffff" fill-opacity="0.94"/>
      <rect x="330" y="166" width="140" height="68" rx="8" fill="#003D23"/>
      <rect x="330" y="252" width="84" height="14" rx="4" fill="#A16207"/>
      <rect x="330" y="278" width="140" height="32" rx="6" fill="#e2e8f0"/>
    `;
  }
  // Default: IT/Electronics laptop & terminal silhouette
  return `
    <rect x="275" y="148" width="250" height="156" rx="12" fill="#ffffff" fill-opacity="0.94"/>
    <rect x="292" y="165" width="216" height="122" rx="6" fill="#003D23"/>
    <rect x="320" y="192" width="110" height="12" rx="4" fill="#34d399" fill-opacity="0.75"/>
    <rect x="320" y="216" width="160" height="10" rx="4" fill="#e2f3eb" fill-opacity="0.65"/>
    <rect x="320" y="236" width="128" height="10" rx="4" fill="#e2f3eb" fill-opacity="0.45"/>
    <path d="M242 312 L558 312 L538 332 L262 332 Z" fill="#e2e8f0"/>
  `;
}

/**
 * Generates an original synthetic asset photo (800x600 WebP without metadata)
 * for demo seeds and automated tests — avoiding copyrighted third-party images.
 */
export async function generateSyntheticAssetPhotoWebp(
  options: SyntheticPhotoOptions
): Promise<Buffer> {
  const safeCode = escapeXml(options.code.slice(0, 32));
  const safeLabel = escapeXml(options.label.slice(0, 48));
  const safeCategory = escapeXml(options.category.slice(0, 16));

  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="800" height="600" viewBox="0 0 800 600">
    <defs>
      <linearGradient id="bg" x1="0" y1="0" x2="1" y2="1">
        <stop offset="0%" stop-color="#003D23"/>
        <stop offset="55%" stop-color="#006B3F"/>
        <stop offset="100%" stop-color="#065f46"/>
      </linearGradient>
    </defs>
    <rect width="800" height="600" fill="url(#bg)"/>
    <rect x="36" y="36" width="728" height="528" rx="20" fill="none" stroke="#ffffff" stroke-opacity="0.18" stroke-width="2"/>
    <rect x="64" y="64" width="120" height="32" rx="8" fill="#A16207"/>
    <text x="124" y="85" text-anchor="middle" font-family="sans-serif" font-size="14" font-weight="700" fill="#ffffff">${safeCategory}</text>
    <text x="736" y="85" text-anchor="end" font-family="sans-serif" font-size="14" font-weight="600" fill="#d1fae5">FOTO ASET INVENTARIS</text>
    ${renderCategorySilhouette(options.category)}
    <rect x="64" y="424" width="672" height="104" rx="14" fill="#002b19" fill-opacity="0.72"/>
    <text x="92" y="464" font-family="monospace" font-size="22" font-weight="700" fill="#fcd34d">${safeCode}</text>
    <text x="92" y="500" font-family="sans-serif" font-size="24" font-weight="700" fill="#ffffff">${safeLabel}</text>
  </svg>`;

  return sharp(Buffer.from(svg, "utf8")).webp({ quality: 84 }).toBuffer();
}
