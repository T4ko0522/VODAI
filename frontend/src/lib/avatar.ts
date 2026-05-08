import sharp from "sharp";

const COLORS = [
  "#F87171", // red
  "#FB923C", // orange
  "#FBBF24", // amber
  "#A3E635", // lime
  "#34D399", // emerald
  "#22D3EE", // cyan
  "#60A5FA", // blue
  "#A78BFA", // violet
  "#F472B6", // pink
];

function getColorFromString(str: string): string {
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return COLORS[Math.abs(hash) % COLORS.length] ?? "#000000";
}

function getInitial(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) {
    return "?";
  }

  const chars = [...trimmed];
  return chars[0]?.toUpperCase() ?? "?";
}

function generateAvatarSvg(name: string): string {
  const initial = getInitial(name);
  const bgColor = getColorFromString(name);

  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 128 128" width="128" height="128">
  <rect width="128" height="128" fill="${bgColor}" rx="64"/>
  <text x="64" y="64" dy="0.35em" text-anchor="middle" fill="white" font-family="system-ui, -apple-system, sans-serif" font-size="56" font-weight="600">${initial}</text>
</svg>`;
}

export async function generateAvatarPng(name: string): Promise<Uint8Array> {
  const svg = generateAvatarSvg(name);
  const svgBuffer = new TextEncoder().encode(svg);

  return sharp(svgBuffer)
    .resize(256, 256)
    .png()
    .toBuffer();
}
