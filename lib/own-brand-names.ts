import { normaliseBrandKey } from "./brand-registry.ts";

// Decides whether a name is almost the same as one of the tracked company's. Must agree with
// public.names_almost_identical() in the database, which enforces the same rule.

const lower = (value: string) => value.normalize("NFKC").trim().toLowerCase();
const plainKey = (value: string) => normaliseBrandKey(value.normalize("NFKD").replace(/[̀-ͯ]/g, "").normalize("NFKC"));

const webAddress = /^(https?:\/\/)?(www\.)?([^\s/]+?)\.(com|net|org|co|my|cn|hk|tw|sg|io|ai|biz|info)(\.(my|cn|hk|tw|sg|au|uk|jp))?\/?$/;
const companyEnding = /[\s,.(]+(sendirian\s+berhad|sdn\.?\s*bhd|sdn|bhd|berhad|pte\.?\s*ltd|co\.?,?\s*ltd|ltd|limited|inc|incorporated|llc|llp|plc|corp|corporation|gmbh|company|co)[\s.)]*$/;

/** The name without a web address ending or a company ending such as "Sdn Bhd" or "Ltd". */
function coreKey(value: string) {
  let text = lower(value).replace(webAddress, "$3");
  for (let previous = ""; previous !== text; ) {
    previous = text;
    text = text.replace(companyEnding, "").replace(/(股份有限公司|有限责任公司|有限公司)$/, "");
  }
  return plainKey(text) || plainKey(value);
}

/** One character added, missing, changed or two swapped, in Latin names of five or more characters. */
function oneCharacterApart(a: string, b: string) {
  const [longer, shorter] = a.length >= b.length ? [a, b] : [b, a];
  if (longer.length < 5 || shorter.length < 4 || longer.length - shorter.length > 1) return false;
  const latin = /^[a-z0-9ß-ɏ]+$/;
  if (!latin.test(longer) || !latin.test(shorter)) return false;
  if (longer.replace(/[0-9]/g, "") === shorter.replace(/[0-9]/g, "")) return false;
  let i = 0;
  while (i < shorter.length && longer[i] === shorter[i]) i++;
  if (longer.length > shorter.length) return longer.slice(i + 1) === shorter.slice(i);
  return longer.slice(i + 1) === shorter.slice(i + 1)
    || (longer[i] === shorter[i + 1] && longer[i + 1] === shorter[i] && longer.slice(i + 2) === shorter.slice(i + 2));
}

/** "Dr D Clinic" and "Dr K Clinic" differ in an initial, so they are different businesses. */
function initialsDiffer(a: string, b: string) {
  const words = (value: string) => lower(value).replace(/[\s.,_/()&'-]+/g, " ").trim().split(" ");
  const x = words(a), y = words(b);
  return x.length === y.length && x.some((word, i) => word !== y[i] && Math.max(word.length, y[i].length) <= 2);
}

export function namesAlmostIdentical(a: string, b: string) {
  const plainA = plainKey(a), plainB = plainKey(b), coreA = coreKey(a), coreB = coreKey(b);
  if (!plainA || !plainB) return false;
  if (plainA === plainB || coreA === coreB) return true;
  if (initialsDiffer(a, b)) return false;
  return oneCharacterApart(plainA, plainB) || oneCharacterApart(coreA, coreB);
}
