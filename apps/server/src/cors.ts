/** Permite orígenes exactos y comodines como https://*.vercel.app (Hobby: cada deploy tiene URL propia). */
export function originAllowed(origin: string | undefined, rawOrigins: string): boolean {
  if (rawOrigins.trim() === '*' || !origin) return true;
  const patterns = rawOrigins.split(',').map(s => s.trim()).filter(Boolean);
  return patterns.some(pattern => pattern.includes('*')
    ? new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(origin)
    : pattern === origin);
}
