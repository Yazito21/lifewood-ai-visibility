// Registry identity of a company name: letters and digits of any language, case-insensitive.
// lib/brand-registry.ts (normaliseBrandKey) and public.brand_key() in the database must agree.
export function brandKey(value: string) {
  return value.normalize("NFKC").trim().toLowerCase().replace(/&/g, " and ").replace(/[^\p{L}\p{M}\p{N}]+/gu, "");
}
