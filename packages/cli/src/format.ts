import type { AskResult, Claim, Story, StorySummary } from "newsmesis";

function day(iso: string | null | undefined): string {
  return iso ? iso.slice(0, 10) : "";
}

function counts(c: { confirmed: number; unconfirmed: number; refuted: number } | null | undefined): string {
  return c ? `${c.confirmed} confirmed, ${c.unconfirmed} unconfirmed, ${c.refuted} refuted` : "";
}

function line(parts: Array<string | null | undefined>): string {
  return parts.filter((p): p is string => Boolean(p)).join(" | ");
}

export function formatSummaries(items: Array<StorySummary | AskResult>): string {
  if (items.length === 0) return "No stories found.\n";
  return (
    items
      .map((s, i) => {
        const isSummary = "claimCounts" in s && "desks" in s;
        const desk = isSummary ? (s as StorySummary).desk?.label : (s as AskResult).section;
        const published = (isSummary ? (s as StorySummary).publishedAt : (s as AskResult).publishedAt) ?? "";
        const confidence = s.confidence;
        return [
          `${i + 1}. ${s.title}`,
          `   ${s.url}`,
          `   ${line([desk, day(published), confidence ? `confidence ${confidence}` : null, counts(s.claimCounts)])}`,
          s.description ? `   ${s.description}` : null,
        ]
          .filter((l): l is string => l !== null)
          .join("\n");
      })
      .join("\n\n") + "\n"
  );
}

function claimBlock(c: Claim): string {
  const out = [`- [${c.statusLabel || c.status}] ${c.text}`, `  review: ${c.url}`];
  for (const u of c.sourceUrls) out.push(`  source: ${u}`);
  return out.join("\n");
}

export function formatStory(s: Story): string {
  const out: string[] = [];
  out.push(s.title, "=".repeat(Math.min(s.title.length, 72)));
  out.push(line([s.desk?.label, `published ${day(s.publishedAt)}`, `confidence ${s.confidence}`, s.retracted ? "RETRACTED" : null]));
  out.push(counts(s.claimCounts), s.url, "");
  if (s.whatHappened) out.push("What happened", s.whatHappened, "");
  if (s.whatWeKnow.length) out.push("What we know", ...s.whatWeKnow.map((t) => `- ${t}`), "");
  if (s.whatWeDontKnow.length) out.push("What we do not know", ...s.whatWeDontKnow.map((t) => `- ${t}`), "");
  if (s.whyItMatters) out.push("Why it matters", s.whyItMatters, "");
  if (s.sources.length) out.push("Sources", ...s.sources.map((x) => `- ${x.outlet} (${x.kind}): ${x.url}`), "");
  if (s.claims.length) out.push("Claims", ...s.claims.map(claimBlock), "");
  return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
}
